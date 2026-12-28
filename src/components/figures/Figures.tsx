import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import css from '../../figures.css?inline';
import fontUrl from '../../assets/refsign-sans.ttf?url';
import { FIG } from '../../figureText.ts';
import { download } from '../../hooks/download.ts';
import { useHotkeys } from '../../hooks/useHotkeys.ts';
import { compareSigns } from '../../logic/constants.ts';
import { dragArrow, leadTo, nameArrow, newArrows } from '../../logic/figures/axis.ts';
import { bestSpot, connectParked, distribute, sizeOn } from '../../logic/figures/autoPlace.ts';
import { checkFigures, nextInQueue, sheetQueue, textSigns } from '../../logic/figures/check.ts';
import { signsByFigure } from '../../logic/figures/figureRefs.ts';
import { MIN_DIGIT_MM, digitMm } from '../../logic/figures/geometry.ts';
import { layoutFlow, stepsInText } from '../../logic/figures/flow.ts';
import {
  addChart,
  addFlow,
  addLabels,
  dropOff,
  editPatch,
  editSteps,
  findSheet,
  glue,
  isLoose,
  kept,
  moveSheet,
  overPrinted,
  patchFor,
  patchLabels,
  removeLabel,
  removeChart,
  renumber,
  renumberFigs,
  setJoin,
  setFigs,
  setOff,
  toggleSkip,
  writePatch,
} from '../../logic/figures/model.ts';
import { asSign, typeKey } from '../../logic/figures/typeSign.ts';
import { localArial } from './arial.ts';
import { inkMap, rasterFor } from './engine.ts';
import { FlowPanel } from './FlowPanel.tsx';
import { Pages } from './Pages.tsx';
import { SheetStrip } from './SheetStrip.tsx';
import { SignPalette } from './SignPalette.tsx';
import { Stage } from './Stage.tsx';
import { useFigures } from './useFigures.ts';
import { useReading } from './useReading.ts';
import type { ComponentChildren } from 'preact';
import type { FigStrings } from '../../figureText.ts';
import type { Lang } from '../../logic/constants.ts';
import type { ExtractResult } from '../../logic/extract.ts';
import type { InkMap, Surroundings } from '../../logic/figures/autoPlace.ts';
import type { Placement, SignName } from '../../logic/figures/check.ts';
import type { Axis, Pt } from '../../logic/figures/geometry.ts';
import type { FigDoc, FigLabel, LabelPatch, Leader, Sheet } from '../../logic/figures/model.ts';
import type { NewPatch } from '../../logic/figures/relabel.ts';
import type { Typed } from '../../logic/figures/typeSign.ts';
import type { FlowPanelProps, StepChange } from './FlowPanel.tsx';
import type { Armed, Proposal, Zoom } from './Stage.tsx';

export interface FiguresProps {
  lang: Lang;
  /** On screen. The editor stays mounted behind the text so that nothing — undo,
   *  zoom, the open file — is lost by going back to change a sentence. */
  active: boolean;
  desc: ExtractResult | null;
  /** The text `desc` was extracted from. */
  descText: string;
  claims: ExtractResult | null;
  refList: string;
  /** Files dropped on or picked in the app, waiting to be taken in. */
  incoming: File[] | null;
  onTaken: () => void;
  onChoose: () => void;
  /** Number of sheets, for the dot on the mode button. */
  onCount: (n: number) => void;
}

/** What the next click places, when the drafter has said so. `off` means they
 *  pressed Escape, `cover` that a figure label is next, `aim` an arrow; null means they have not
 *  said, and the queue decides. */
type Pick = { sign: string; term?: string } | { label: number } | 'off' | 'cover' | 'aim' | null;

interface Notice {
  kind: 'ok' | 'warn' | 'error';
  /** Resolved while rendering, so it follows a change of language. */
  text: (t: FigStrings) => { title: string; lines?: string[] };
  action?: { label: (t: FigStrings) => string; run: () => void };
}

const LEADERS: { id: Leader; lbl: 'leadLine' | 'leadArrow' | 'leadNone'; icon: string }[] = [
  { id: 'line', lbl: 'leadLine', icon: 'M3 17C11 6 13 18 21 7' },
  { id: 'arrow', lbl: 'leadArrow', icon: 'M3 19C10 8 12 17 20 6M12.5 5.5 20 6l-.5 7.5' },
  { id: 'none', lbl: 'leadNone', icon: 'M8 8l8 8M16 8l-8 8' },
];
const LEADER_KEYS: Record<string, Leader> = { l: 'line', a: 'arrow', n: 'none' };

// ── THE FIGURE EDITOR ────────────────────────────────────────────────────────
// Everything turns on one idea: there is always a NEXT SIGN, and a click puts it
// where it belongs. The queue decides which one (the signs chosen from the list,
// else those the description mentions with this figure), typing a number overrides
// it, and autoPlace.ts decides where the number stands. So the ordinary case costs
// one click per sign, and every departure from it — another sign, one again, one
// more line, a different place — starts from there rather than from a dialog.
export function Figures(props: FiguresProps) {
  const { lang, active, onCount } = props;
  const t = FIG[lang];
  const [notice, setNotice] = useState<Notice | null>(null);
  const figs = useFigures(
    useCallback(() => setNotice({ kind: 'error', text: (s) => ({ title: s.saveFailed }) }), [])
  );
  const { edit, addFiles, sources, ready } = figs;
  // Everything here works on the pages that are in; only the overview shows the rest.
  const all = figs.doc;
  const doc = useMemo(() => kept(all), [all]);
  const left = all.sheets.length - doc.sheets.length;
  const [arranging, setArranging] = useState(false);

  const [currentId, setCurrentId] = useState<number | null>(null);
  const sheet = findSheet(doc, currentId) ?? doc.sheets[0] ?? null;
  const index = sheet ? doc.sheets.indexOf(sheet) : -1;
  const [zoom, setZoom] = useState<Zoom>('fit');
  const zoomNow = useRef(1);
  const [pick, setPick] = useState<Pick>(null);
  /** Signs chosen from the list, in the order they were clicked: a queue made by
   *  hand, which comes before the one made from the text. */
  const [chosen, setChosen] = useState<string[]>([]);
  /** The sign placed last: the queue carries on after it. */
  const [last, setLast] = useState<string | null>(null);
  const [sel, setSel] = useState<{ id: number; picked: boolean } | null>(null);
  /** The labels being written on: the first is open, the others follow. */
  const [edits, setEdits] = useState<number[]>([]);
  const [hot, setHot] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'exporting' | null>(null);
  const [stepFocus, setStepFocus] = useState<{ id: number } | null>(null);
  const [activeStep, setActiveStep] = useState<number | null>(null);
  const typed = useRef<Typed | null>(null);
  const typeRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (ready) onCount(all.sheets.length);
  }, [ready, all.sheets.length, onCount]);

  // ── Reading scans ──
  const proseOut = useRef(0);
  const offerProse = (more: number) => {
    const n = (proseOut.current += more);
    setNotice({
      kind: 'ok',
      text: (s) => ({ title: s.proseLeft(n) }),
      action: {
        label: (s) => s.proseAdd,
        run: () => {
          setArranging(true);
          setNotice(null);
        },
      },
    });
  };
  const reading = useReading({
    ready,
    live: figs.live,
    sheets: doc.sheets,
    sources,
    current: sheet?.id ?? null,
    learn: figs.learn,
    onProse: () => offerProse(1),
  });

  // ── The check ──
  const text = useMemo(
    () => textSigns(props.desc, props.claims, props.refList),
    [props.desc, props.claims, props.refList]
  );
  const byFigure = useMemo(
    () => (props.desc ? signsByFigure(props.descText, props.desc.signData) : new Map()),
    [props.desc, props.descText]
  );
  const check = useMemo(() => checkFigures(text, doc), [text, doc]);
  const queues = useMemo(
    () =>
      new Map(
        doc.sheets.map((s) => [s.id, sheetQueue(text, check, byFigure, s, doc.skipped)] as const)
      ),
    [text, check, byFigure, doc]
  );
  const queue = (sheet && queues.get(sheet.id)) || { signs: [], described: false };
  const openCounts = useMemo(
    () => new Map([...queues].map(([id, q]) => [id, q.described ? q.signs.length : null])),
    [queues]
  );
  const bad = useMemo(() => new Set(check.unknown.map((r) => r.sign)), [check]);
  /** Terms: the text's, and for signs it does not have, what they were placed with. */
  const names = useMemo(
    () =>
      new Map(
        [...check.unknown, ...check.placed, ...text.signs].map((s) => [s.sign, s.term] as const)
      ),
    [text, check]
  );
  const isKnown = (sign: string) => text.source === 'none' || text.known.has(sign);

  const sheetName = useCallback(
    (id: number) => {
      const s = findSheet(all, id);
      const f = s?.figs.trim();
      // Only counted: say so until somebody has read or confirmed it. The caption of
      // a flowchart is written by us, so there is nothing to confirm.
      return f
        ? t.fig(f) + (s?.from === 'count' && !s.flow ? '?' : '')
        : t.sheet(doc.sheets.findIndex((x) => x.id === id) + 1);
    },
    [all, doc, t]
  );

  // ── Which sign is next ──
  const loose = useMemo(
    () =>
      (sheet?.labels ?? [])
        .filter(isLoose)
        .sort((a, b) => compareSigns(a.sign, b.sign) || a.id - b.id),
    [sheet]
  );
  const armed = useMemo<Armed | null>(() => {
    if (!sheet || sheet.flow || typeof pick === 'string') return null;
    const arm = (sign: string, term = names.get(sign) ?? ''): Armed => ({
      sign,
      term,
      label: loose.find((l) => l.sign === sign),
      known: isKnown(sign),
    });
    if (pick && 'label' in pick) {
      const label = sheet.labels.find((l) => l.id === pick.label);
      if (label) return { ...arm(label.sign, label.term), label };
    }
    if (pick && 'sign' in pick) return arm(pick.sign, pick.term ?? names.get(pick.sign));
    if (chosen[0]) return arm(chosen[0]);
    // Signs already parked on the sheet come before ones that are not there yet.
    const next = nextInQueue(loose.length ? loose : queue.signs, last);
    return next && arm(next.sign, next.term);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, pick, chosen, loose, queue, last, names]);

  const source = sheet ? sources.get(sheet.src) : undefined;
  const [ink, setInk] = useState<{ id: number; map: InkMap } | null>(null);
  useEffect(() => {
    if (!sheet || !source || !active) return;
    let alive = true;
    inkMap(source, sheet)
      .then((map) => alive && setInk({ id: sheet.id, map }))
      .catch(() => {}); // placing works without it, only less cleverly
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet?.id, source, active]);

  const size = sheet ? sizeOn(sheet, doc.size) : doc.size;
  const flow = sheet?.flow;
  const chart = useMemo(
    () => (sheet?.flow ? layoutFlow({ ...sheet, flow: sheet.flow }, size) : null),
    [sheet, size]
  );
  const sheetInk = ink && ink.id === sheet?.id ? ink.map : null;

  const propose = useCallback(
    (at: Pt, bare: boolean): Proposal | null => {
      if (!armed || !sheet) return null;
      const leader = bare ? 'none' : doc.leader;
      if (leader === 'none') return { at, tips: [], leader, swap: null };
      const { label } = armed;
      const s = {
        sheet,
        ink: sheetInk,
        size,
        labels: sheet.labels.filter((l) => l !== label),
        arrow: leader === 'arrow',
      };
      if (!label) return { at: bestSpot(s, armed.sign, at), tips: [at], leader, swap: null };
      // Moved by hand, it stays where it was put.
      const c = label.auto
        ? connectParked(s, label, at)
        : { at: { x: label.x, y: label.y }, swap: null };
      return { ...c, tips: [at], leader };
    },
    [armed, sheet, sheetInk, size, doc.leader]
  );

  // ── Editing ──
  /** A sign has been dealt with: on to the next — or not, if Shift was held. */
  const advance = (sign: string, id: number | null, keep: boolean) => {
    typed.current = null;
    setLast(sign);
    setPick(keep ? { sign, term: armed?.term } : null);
    if (chosen.includes(sign)) setChosen(chosen.filter((s) => s !== sign));
    setSel(id === null ? null : { id, picked: false });
  };

  const put = (label: Omit<Proposal, 'swap'>, swap: Proposal['swap'], keep: boolean) => {
    if (!armed || !sheet) return;
    const { sign, term } = armed;
    const where = { ...label.at, tips: label.tips, leader: label.leader, auto: false };
    const at = armed.label;
    if (at) {
      const patches = new Map<number, LabelPatch>([[at.id, where]]);
      if (swap) patches.set(swap.id, swap.at);
      edit((d) => patchLabels(d, sheet.id, patches));
      advance(sign, at.id, keep);
    } else {
      const next = edit((d) => addLabels(d, sheet.id, [{ sign, term, ...where }]));
      advance(sign, next.seq, keep);
    }
  };
  const onPlace = (p: Proposal, keep: boolean) => put(p, p.swap, keep);
  const drawnLeader: Leader = doc.leader === 'none' ? 'line' : doc.leader;
  const onDraw = (tip: Pt, at: Pt, keep: boolean) =>
    put({ at, tips: [...(armed?.label?.tips ?? []), tip], leader: drawnLeader }, null, keep);

  const onPatch = (id: number, patch: LabelPatch) =>
    sheet && edit((d) => patchLabels(d, sheet.id, new Map([[id, patch]])));
  const onLink = (id: number, tip: Pt) => {
    const l = sheet?.labels.find((x) => x.id === id);
    if (!l?.sign) return;
    const first = l.tips.length === 0 || l.leader === 'none';
    onPatch(id, {
      tips: l.leader === 'none' ? [tip] : [...l.tips, tip],
      leader: first ? drawnLeader : l.leader,
      auto: false,
    });
    if (l.axis) return setSel({ id, picked: true });
    advance(l.sign, id, false);
  };
  const onRemove = (id: number) => {
    if (!sheet) return;
    edit((d) => removeLabel(d, sheet.id, id));
    setSel(null);
    if (pick && typeof pick !== 'string' && 'label' in pick) setPick(null);
  };
  const onRename = (id: number, sign: string) => {
    const term = names.get(sign) ?? '';
    const l = sheet?.labels.find((x) => x.id === id);
    onPatch(id, l?.axis ? nameArrow(around(l), l, sign, term) : { sign, term });
  };
  const onEdit = (id: number | null, on?: boolean) => {
    const left = id !== null ? [id] : on ? edits.slice(1) : [];
    setEdits(left);
    if (left[0] !== undefined) setSel({ id: left[0], picked: true });
  };
  const onSelect = (id: number | null) => {
    setSel(id === null ? null : { id, picked: true });
    // Clicking a number that still wants its line is asking to connect it.
    const l = loose.find((x) => x.id === id);
    if (l) setPick({ label: l.id });
  };
  // ── Arrows for directions ──
  const around = (l?: FigLabel): Surroundings => ({
    sheet: sheet ?? { w: 0, h: 0 },
    ink: sheetInk,
    size,
    labels: (sheet?.labels ?? []).filter((x) => x !== l),
  });
  const onAim = (axes: Axis[], keep: boolean) => {
    if (!sheet) return;
    const next = edit((d) => addLabels(d, sheet.id, newArrows(sheet, size, axes)));
    if (!keep) setPick(null);
    // What to write on them is asked at once, one after the other; nothing is an answer.
    const ids = axes.map((_, i) => next.seq - axes.length + 1 + i);
    setSel({ id: ids[0] ?? 0, picked: true });
    setEdits(ids);
  };
  const onMoved = (labels: FigLabel[]) =>
    sheet && edit((d) => patchLabels(d, sheet.id, new Map(labels.map((l) => [l.id, l]))));
  /** Draw arrows, or stop drawing them. */
  const toggleAim = () => {
    setSel(null);
    setPick(pick === 'aim' ? null : 'aim');
  };
  // ── Figure labels over the printed ones ──
  const onGlue = (patches: NewPatch[]) => {
    if (!sheet) return;
    const next = edit((d) => glue(d, sheet.id, patches));
    setPick(null);
    setSel({ id: next.seq, picked: true });
  };
  /** Over the printed label where that was found, else wherever the drafter says. */
  const onCover = () => {
    const printed = sheet ? overPrinted(sheet) : [];
    if (printed.length) return onGlue(printed);
    setSel(null);
    setPick(pick === 'cover' ? null : 'cover');
  };
  const onEditPatch = (id: number, change: Partial<NewPatch>) =>
    sheet && edit((d) => editPatch(d, sheet.id, id, change));

  /** The number picked out by hand — not the one that was merely placed last. An
   *  arrow for the device and lines for its parts is the usual mix, and choosing
   *  the style of the next sign must not restyle the one before it. */
  const picked = sel?.picked ? sheet?.labels.find((l) => l.id === sel.id && l.sign) : undefined;
  const setLeader = (leader: Leader) =>
    edit((d) =>
      picked && sheet
        ? patchLabels(
            d,
            sheet.id,
            new Map([
              [picked.id, picked.axis ? leadTo(around(picked), picked, leader) : { leader }],
            ])
          )
        : { ...d, leader }
    );
  const setSize = (by: number) =>
    edit((d) => ({ ...d, size: Math.min(40, Math.max(6, d.size + by)) }));

  const onArm = useCallback((sign: string, term?: string) => {
    typed.current = null;
    setPick({ sign, term });
    setSel(null);
  }, []);
  const onChoose = useCallback((signs: string[], on: boolean) => {
    typed.current = null;
    setPick(null);
    setSel(null);
    setChosen((now) => {
      const rest = now.filter((s) => !signs.includes(s));
      return on ? [...now, ...signs.filter((s) => !now.includes(s))] : rest;
    });
  }, []);
  const onSkip = useCallback((sign: string) => void edit((d) => toggleSkip(d, sign)), [edit]);
  const onRenumber = useCallback(
    (from: string, to: string) => void edit((d) => renumber(d, from, to, names.get(to) ?? '')),
    [edit, names]
  );

  const openSheet = useCallback((id: number) => {
    setCurrentId(id);
    setSel(null);
    setEdits([]);
    setPick(null);
    setStepFocus(null);
    typed.current = null;
  }, []);
  const turn = (by: number) => {
    const s = doc.sheets[index + by];
    if (s) openSheet(s.id);
  };
  const onOff = useCallback(
    (ids: number[], off: boolean) => void edit((d) => setOff(d, ids, off)),
    [edit]
  );
  const onLeaveOut = useCallback((id: number) => onOff([id], true), [onOff]);
  const onMove = useCallback(
    (id: number, before: number | null) => void edit((d) => moveSheet(d, id, before)),
    [edit]
  );
  const onPages = useCallback(() => setArranging(true), []);
  const onRenumberFigs = () => {
    const after = kept(edit(renumberFigs));
    const changed = after.sheets.filter((s) => !s.flow && s.figs !== findSheet(doc, s.id)?.figs);
    const bare = changed.filter((s) => !s.patches?.length).map((s) => s.figs);
    setNotice({
      kind: 'ok',
      text: (s) => ({
        title: s.renumbered(changed.length - bare.length),
        lines: bare.length ? [s.renumberBare(bare.map(s.fig))] : [],
      }),
    });
  };
  const onJump = useCallback(
    (at: Placement) => {
      openSheet(at.sheet);
      if (at.label === null) return;
      if (findSheet(figs.live.current.now, at.sheet)?.flow) setStepFocus({ id: at.label });
      else setSel({ id: at.label, picked: true });
    },
    [openSheet, figs.live]
  );

  // ── Flowcharts ──
  /** The steps of the text no figure shows: what a new flowchart starts with. */
  const openSteps = useMemo(() => {
    const done = new Set([...check.placed.map((r) => r.sign), ...doc.skipped]);
    const all = stepsInText(props.desc ? props.descText : '', text.signs);
    return all.filter((s) => !done.has(s));
  }, [check, text, doc.skipped, props.desc, props.descText]);
  const onAddFlow = useCallback(() => {
    const { sheets } = edit((d) => addFlow(d, openSteps));
    const added = sheets[sheets.length - 1];
    if (added) openSheet(added.id);
  }, [edit, openSheet, openSteps]);
  const onSteps = (at: number, change: StepChange) =>
    void (sheet && edit((d) => editSteps(d, sheet.id, at, change)));
  const onAddChart = () => sheet && edit((d) => addChart(d, sheet.id, openSteps));
  const onRemoveChart = (at: number) => sheet && edit((d) => removeChart(d, sheet.id, at));
  const onJoin: FlowPanelProps['onJoin'] = (join) =>
    sheet && edit((d) => setJoin(d, sheet.id, join));

  // ── Distributing ──
  const park = (d: FigDoc, on: Sheet, signs: SignName[], map: InkMap | null): FigDoc => {
    const s = { sheet: on, ink: map, size: sizeOn(on, d.size), labels: on.labels };
    const spots = distribute(
      s,
      signs.map((x) => x.sign)
    );
    const leader: Leader = d.leader === 'none' ? 'line' : d.leader;
    return addLabels(
      d,
      on.id,
      spots.map((at, i) => ({
        sign: signs[i]?.sign ?? '',
        term: signs[i]?.term ?? '',
        ...at,
        tips: [],
        leader,
        auto: true,
      }))
    );
  };
  const startConnecting = () => {
    setChosen([]);
    setPick(null);
    setLast(null);
    setSel(null);
  };
  const onDistribute = () => {
    if (!sheet) return;
    edit((d) => park(d, sheet, queue.signs, sheetInk));
    startConnecting();
  };
  const onAddChosen = () => {
    if (!sheet) return;
    const signs = chosen.map((sign) => ({ sign, term: names.get(sign) ?? '' }));
    edit((d) => park(d, sheet, signs, sheetInk));
    startConnecting();
  };
  const fillable = doc.sheets.filter((s) => openCounts.get(s.id));
  const onDistributeAll = async () => {
    const maps = await Promise.all(
      fillable.map((s) => {
        const src = sources.get(s.src);
        return src ? inkMap(src, s).catch(() => null) : null;
      })
    );
    edit((d) =>
      fillable.reduce(
        (acc, s, i) => park(acc, s, queues.get(s.id)?.signs ?? [], maps[i] ?? null),
        d
      )
    );
    startConnecting();
  };

  /** ↓/↑: the next or previous sign on offer. */
  const step = (by: number) => {
    // With nothing left to place, step through everything: a sign may well be
    // wanted a second time.
    const offered: { sign: string }[] = chosen.length
      ? chosen.map((sign) => ({ sign }))
      : [...loose, ...queue.signs];
    const list = offered.length ? offered : text.signs;
    if (!list.length) return;
    const at = armed ? list.findIndex((x) => x.sign === armed.sign) : -1;
    const next =
      list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length];
    typed.current = null;
    if (next) setPick({ sign: next.sign });
  };

  // ── Files ──
  const take = async (files: File[]) => {
    setBusy('reading');
    setNotice(null);
    proseOut.current = 0;
    const { first, failed, prose, merging } = await addFiles(files);
    setBusy(null);
    if (first !== null) openSheet(first);
    if (merging) setArranging(true);
    if (failed.length)
      setNotice({
        kind: 'error',
        text: (s) => ({ title: s.failed(failed), lines: [s.failedHint] }),
      });
    else if (prose) offerProse(prose);
  };
  const takeRef = useRef(take);
  takeRef.current = take;
  const { incoming, onTaken } = props;
  useEffect(() => {
    if (!incoming) return;
    onTaken();
    void takeRef.current(incoming);
  }, [incoming, onTaken]);
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void takeRef.current(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [active]);

  const doExport = async () => {
    if (!doc.sheets.length || busy) return;
    setBusy('exporting');
    // The first export makes the browser ask about local fonts. Say what for, as
    // soon as it is clear that this is what we are waiting for.
    const asking = setTimeout(
      () => setNotice({ kind: 'ok', text: (s) => ({ title: s.askArial }) }),
      500
    );
    try {
      const [arial, { exportFigures }, font] = await Promise.all([
        localArial().finally(() => clearTimeout(asking)),
        loadExport(),
        fetch(fontUrl).then((r) => r.arrayBuffer()),
      ]);
      const used = new Set(doc.sheets.filter((s) => !s.image && !s.flow).map((s) => s.src));
      const pdfs = new Map<string, Uint8Array>();
      for (const id of used) {
        const src = sources.get(id);
        if (src) pdfs.set(id, new Uint8Array(await src.blob.arrayBuffer()));
      }
      const out = await exportFigures({
        doc,
        pdfs,
        arial,
        font: new Uint8Array(font),
        raster: (s) => {
          const src = sources.get(s.src);
          return src ? rasterFor(src, s) : Promise.reject(new Error('file is gone'));
        },
      });
      // Named after the PDF the drawings came in; one of several, or an image,
      // says nothing about the set.
      const [from, more] = [...used];
      const base = sources.get(from ?? '')?.name.replace(/\.[^.]+$/, '');
      const name = more ? 'merged-figures.pdf' : `${base || 'figures'}-signs.pdf`;
      download(out.bytes, name, 'application/pdf');
      const gaps = {
        missing: check.missing.map((s) => s.sign),
        unknown: check.unknown.map((s) => s.sign),
        loose: check.loose,
      };
      setNotice({
        kind: gaps.missing.length || gaps.unknown.length || gaps.loose ? 'warn' : 'ok',
        text: (s) => ({
          title: s.exported(name),
          lines: [
            ...s.exportGaps(gaps),
            ...(out.rasterized.length ? [s.exportRaster(out.rasterized.map(sheetName))] : []),
            ...(out.arial ? [] : [s.exportNoArial]),
          ],
        }),
      });
    } catch {
      setNotice({ kind: 'error', text: (s) => ({ title: s.exportFailed }) });
    }
    setBusy(null);
  };

  // ── Keyboard ──
  /** Undo or redo, landing where it happened: on the sheet that changed, with the
   *  sign that lost its place (or its line) ready to be placed again. */
  const travel = (move: () => FigDoc) => () => {
    const after = move();
    const changed = kept(after).sheets.filter((s) => findSheet(all, s.id) !== s);
    const at = changed.length === 1 ? changed[0] : findSheet(after, sheet?.id ?? null);
    const before = at && findSheet(all, at.id);
    if (at && before && at !== before) {
      if (at.id !== sheet?.id) openSheet(at.id);
      const again = before.labels.filter((l) => {
        if (l.axis) return false;
        const now = at.labels.find((x) => x.id === l.id);
        return !now || (isLoose(now) && !isLoose(l));
      });
      const only = again.length === 1 ? again[0] : undefined;
      if (again.length) {
        setPick(only ? { sign: only.sign } : null);
        setLast(null);
      }
    }
    setSel(null);
    setEdits([]);
  };
  const onUndo = travel(figs.undo);
  const onRedo = travel(figs.redo);
  useHotkeys(
    {
      'mod+z': onUndo,
      'mod+shift+z': onRedo,
      'mod+y': onRedo,
      'mod+s': () => void doExport(),
      'mod+f': () => typeRef.current?.focus(),
      'mod+0': () => setZoom('fit'),
    },
    active
  );
  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !sheet) return;
    const el = e.target instanceof Element ? e.target : null;
    if (el?.closest('input,textarea,select,[role=dialog]')) return;
    if (arranging) {
      if (e.key === 'Escape') setArranging(false);
      return;
    }
    const nudge = (x: number, y: number) => {
      const l = sheet.labels.find((q) => q.id === sel?.id);
      const by: Axis = [
        { x: 0, y: 0 },
        { x: x * 2, y: y * 2 },
      ];
      if (l?.axis) onMoved(dragArrow(sheet, size, l.id, null, by, 0));
      else if (l) onPatch(l.id, { x: l.x + x * 2, y: l.y + y * 2, auto: false });
      const b = sheet.patches?.find((q) => q.id === sel?.id)?.box;
      if (b && sel) {
        const box = { x0: b.x0 + x * 2, y0: b.y0 + y * 2, x1: b.x1 + x * 2, y1: b.y1 + y * 2 };
        onEditPatch(sel.id, { box });
      }
    };
    const act = (): boolean => {
      if (flow) {
        // There is nothing to place here, only sheets to turn and joins to choose.
        const by = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
        if (by) turn(by);
        if (e.key === 'a' || e.key === 'l') onJoin({ arrows: e.key === 'a' });
        return !!by || e.key === 'a' || e.key === 'l';
      }
      switch (e.key) {
        case 'ArrowDown':
          return (e.shiftKey ? nudge(0, 1) : step(1), true);
        case 'ArrowUp':
          return (e.shiftKey ? nudge(0, -1) : step(-1), true);
        case 'ArrowRight':
          return (e.shiftKey ? nudge(1, 0) : turn(1), true);
        case 'ArrowLeft':
          return (e.shiftKey ? nudge(-1, 0) : turn(-1), true);
        case 'PageDown':
          return (turn(1), true);
        case 'PageUp':
          return (turn(-1), true);
        case 'Escape':
          typed.current = null;
          setPick('off');
          setChosen([]);
          setSel(null);
          return true;
        case 'Enter':
          if (el?.closest('button,[role=button]') || !sel) return false;
          return (onEdit(sel.id), true);
        case 'Backspace': {
          // While a number is being typed this corrects it, as anywhere else.
          const rest = typed.current?.text.slice(0, -1);
          if (rest) {
            typed.current = { text: rest, at: e.timeStamp };
            return (setPick({ sign: rest }), true);
          }
          if (sel) onRemove(sel.id);
          return true;
        }
        case 'Delete':
          return (sel && onRemove(sel.id), true);
      }
      const next = typeKey(typed.current, e.key, e.timeStamp);
      if (next) {
        typed.current = next;
        const sign = asSign(next.text);
        if (sign) {
          setPick({ sign });
          setSel(null);
        }
        return true;
      }
      if (e.key === 'd') return (toggleAim(), true);
      const leader = LEADER_KEYS[e.key];
      return leader ? (setLeader(leader), true) : false;
    };
    if (act()) e.preventDefault();
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [active]);

  // ── Drawing ──
  const msg = notice?.text(t);
  const banner = notice && msg && (
    <div
      className={`imp-banner imp-${notice.kind}`}
      role={notice.kind === 'error' ? 'alert' : 'status'}
    >
      <span className="imp-main">
        <strong>{msg.title}</strong>
      </span>
      {!!msg.lines?.length && (
        <span className={notice.kind === 'warn' ? 'imp-warnings' : ''}>
          {msg.lines.map((l) => (
            <span key={l}>
              {notice.kind === 'warn' && '⚠ '}
              {l}
            </span>
          ))}
        </span>
      )}
      <span className="imp-actions">
        {notice.action && !arranging && (
          <button className="restore-btn" onClick={notice.action.run}>
            {notice.action.label(t)}
          </button>
        )}
        <button className="imp-x" onClick={() => setNotice(null)} aria-label="×">
          ×
        </button>
      </span>
    </div>
  );

  const shell = (children: ComponentChildren) => (
    <div className="figs-root" style={active ? undefined : { display: 'none' }}>
      <style>{css}</style>
      {banner}
      {children}
    </div>
  );

  if (arranging && all.sheets.length)
    return shell(
      <Pages
        t={t}
        doc={all}
        sources={sources}
        sheetName={sheetName}
        reading={reading.left > 0}
        onOff={onOff}
        onMove={onMove}
        onRenumber={onRenumberFigs}
        onForget={() => {
          edit(dropOff);
          if (!doc.sheets.length) setArranging(false);
        }}
        onOpen={(id) => {
          openSheet(id);
          setArranging(false);
        }}
        onAdd={props.onChoose}
        onExport={() => void doExport()}
        onClose={() => setArranging(false)}
        busy={!!busy}
      />
    );

  if (!sheet)
    return shell(
      <main className="figs-empty">
        <h2>{t.emptyTitle}</h2>
        <p>{busy ? t.loading : t.emptyBody}</p>
        <button className="fig-main-btn" onClick={props.onChoose} disabled={!!busy}>
          {t.choose}
        </button>
        {left > 0 && (
          <button className="file-btn" onClick={onPages}>
            {t.pagesPick(left)}
          </button>
        )}
        <button className="file-btn" onClick={onAddFlow} disabled={!ready} title={t.addFlowHint}>
          {t.emptyFlow}
        </button>
        <ol>
          {t.emptySteps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </main>
    );

  const mm = digitMm(chart?.size ?? doc.size);
  const nextSheet = doc.sheets[index + 1];
  const nextSource = nextSheet && sources.get(nextSheet.src);
  const naming = !!sheet.labels.find((l) => l.id === edits[0])?.axis;
  const styleNow = picked?.leader ?? doc.leader;

  return shell(
    <main className="figs">
      {flow ? (
        <FlowPanel
          key={sheet.id}
          t={t}
          flow={flow}
          figs={sheet.figs}
          names={names}
          bad={bad}
          open={openSteps}
          crowded={!!chart && chart.size < size}
          focus={stepFocus}
          onActive={setActiveStep}
          onEdit={onSteps}
          onJoin={onJoin}
          onAddChart={onAddChart}
          onRemoveChart={onRemoveChart}
        />
      ) : (
        <SignPalette
          t={t}
          source={text.source}
          check={check}
          queue={queue}
          here={sheetName(sheet.id)}
          sheetName={sheetName}
          armed={armed?.sign ?? null}
          chosen={chosen}
          onChoose={onChoose}
          onAddChosen={onAddChosen}
          onArm={onArm}
          onHot={setHot}
          onSkip={onSkip}
          onRenumber={onRenumber}
          onJump={onJump}
          onDistribute={onDistribute}
          allCount={fillable.length}
          onDistributeAll={onDistributeAll}
          inputRef={typeRef}
        />
      )}
      <div className="fig-mid">
        <div className="fig-tools">
          <label className="fig-name" title={t.figsHint}>
            {t.figsLbl}
            <FigsInput
              key={sheet.id}
              value={sheet.figs}
              hint={t.figsHint}
              guess={sheet.from === 'count' && !flow}
              onChange={(v) => edit((d) => setFigs(d, sheet.id, v))}
            />
            {sheet.from === 'count' && !flow && !!sheet.figs && (
              <span title={t.countedHint}>?</span>
            )}
          </label>
          {!flow && (
            <button
              className="fig-all"
              aria-pressed={pick === 'cover'}
              onClick={onCover}
              title={t.coverTitle}
            >
              {t.cover}
            </button>
          )}
          {!flow && (
            <button
              className="fig-all"
              aria-pressed={pick === 'aim'}
              onClick={toggleAim}
              title={t.arrowTitle}
            >
              {t.arrow}
            </button>
          )}
          {reading.left > 0 && (
            <span className="fig-note" role="status" title={t.scanHint}>
              {t.scanning(reading.total - reading.left + 1, reading.total)}
            </span>
          )}
          {reading.failed && (
            <span className="fig-note" role="status">
              {t.scanFailed}
            </span>
          )}
          {!flow && (
            <div className="theme-toggle" role="group" aria-label={t.leaderLbl}>
              {LEADERS.map(({ id, lbl, icon }) => (
                <button
                  key={id}
                  className={styleNow === id ? 'active' : ''}
                  aria-pressed={styleNow === id}
                  title={t[lbl]}
                  aria-label={t[lbl]}
                  onClick={() => setLeader(id)}
                >
                  <Glyph d={icon} />
                </button>
              ))}
            </div>
          )}
          <div className="fig-group" role="group" aria-label={t.sizeLbl}>
            <button onClick={() => setSize(-1)} title={t.smaller} aria-label={t.smaller}>
              A−
            </button>
            <span
              className={mm < MIN_DIGIT_MM ? 'fig-small' : ''}
              title={mm < MIN_DIGIT_MM ? t.tooSmall : t.sizeLbl}
            >
              {mm < MIN_DIGIT_MM && '⚠ '}
              {mm.toLocaleString(lang, { maximumFractionDigits: 1 })} mm
            </span>
            <button onClick={() => setSize(1)} title={t.larger} aria-label={t.larger}>
              A+
            </button>
          </div>
          <div className="fig-group">
            <button onClick={onUndo} disabled={!figs.canUndo} title={t.undo} aria-label={t.undo}>
              <Glyph d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
            </button>
            <button onClick={onRedo} disabled={!figs.canRedo} title={t.redo} aria-label={t.redo}>
              <Glyph d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
            </button>
          </div>
          <div className="fig-group">
            <button
              onClick={() => setZoom(zoomNow.current / 1.25)}
              title={t.zoomOut}
              aria-label={t.zoomOut}
            >
              −
            </button>
            <button onClick={() => setZoom('fit')} title={t.zoomFit} aria-pressed={zoom === 'fit'}>
              ⤢
            </button>
            <button
              onClick={() => setZoom(zoomNow.current * 1.25)}
              title={t.zoomIn}
              aria-label={t.zoomIn}
            >
              +
            </button>
          </div>
          <div className="spacer" />
          {busy === 'reading' && <span className="fig-note">{t.loading}</span>}
          <button
            className="fig-main-btn"
            onClick={() => void doExport()}
            onMouseEnter={warmExport}
            onFocus={warmExport}
            disabled={!!busy}
            title={t.exportHint}
          >
            {busy === 'exporting' ? t.exporting : t.export}
          </button>
        </div>
        <Stage
          t={t}
          sheet={sheet}
          source={source}
          flow={chart}
          activeStep={activeStep}
          onStep={(id) => setStepFocus({ id })}
          next={nextSheet && nextSource ? { sheet: nextSheet, source: nextSource } : null}
          size={size}
          zoom={zoom}
          onZoom={setZoom}
          zoomNow={zoomNow}
          armed={armed}
          propose={propose}
          onPlace={onPlace}
          onDraw={onDraw}
          onLink={onLink}
          onPatch={onPatch}
          onRemove={onRemove}
          selected={sel?.id ?? null}
          picked={!!sel?.picked}
          onSelect={onSelect}
          editing={edits[0] ?? null}
          onEdit={onEdit}
          onRename={onRename}
          onDropSign={(sign, at) => {
            const next = edit((d) =>
              addLabels(d, sheet.id, [
                {
                  sign,
                  term: names.get(sign) ?? '',
                  ...at,
                  tips: [],
                  leader: d.leader,
                  auto: false,
                },
              ])
            );
            // It lies where it was dropped; the next click gives it its line.
            setPick(doc.leader === 'none' ? null : { label: next.seq });
            setSel({ id: next.seq, picked: false });
          }}
          hot={hot}
          bad={bad}
          cover={pick === 'cover' ? (where) => patchFor(doc, sheet, where, size) : null}
          onGlue={(p) => onGlue([p])}
          onEditPatch={onEditPatch}
          onWrite={(id, text) => edit((d) => writePatch(d, sheet.id, id, text))}
          aiming={pick === 'aim'}
          onAim={onAim}
          onMoved={onMoved}
        />
        <div className="fig-hint" role="status">
          {flow ? (
            <span>{t.flowHint}</span>
          ) : pick === 'cover' ? (
            <span>{t.coverHint}</span>
          ) : pick === 'aim' ? (
            <span>{t.arrowHint}</span>
          ) : naming ? (
            <span>{t.arrowName}</span>
          ) : armed ? (
            <>
              <span>
                <b>{armed.sign}</b> {armed.term}
                {!armed.known && <em> ⚠ {t.notInText}</em>}
              </span>
              <span>
                {doc.leader === 'none' ? t.hintBare : armed.label ? t.hintConnect : t.hintPlace}
              </span>
              <span className="fig-more">{t.hintMore}</span>
            </>
          ) : (
            <>
              {queue.described && !queue.signs.length && pick !== 'off' && (
                <span className="fig-done">✓ {t.hintDone(sheetName(sheet.id))}</span>
              )}
              {nextSheet && pick !== 'off' && (
                <button className="restore-btn" onClick={() => turn(1)}>
                  {t.hintNext} →
                </button>
              )}
              <span className="fig-more">{t.hintIdle}</span>
            </>
          )}
        </div>
      </div>
      <SheetStrip
        t={t}
        sheets={doc.sheets}
        sources={sources}
        size={doc.size}
        current={sheet.id}
        sheetName={sheetName}
        open={openCounts}
        onOpen={openSheet}
        onRemove={onLeaveOut}
        onMove={onMove}
        left={left}
        onPages={onPages}
        onAdd={props.onChoose}
        onAddFlow={onAddFlow}
      />
    </main>
  );
}

/** pdf-lib, fetched when the pointer nears the button. A failure is not kept, so
 *  the next click tries again. */
let exporter: Promise<typeof import('../../logic/figures/exportPdf.ts')> | null = null;
const loadExport = () =>
  (exporter ??= import('../../logic/figures/exportPdf.ts').catch((e) => {
    exporter = null;
    throw e;
  }));
/** Ahead of time and unasked, so a failure here is nobody's concern yet. */
const warmExport = () => void loadExport().catch(() => {});

const Glyph = ({ d }: { d: string }) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={d} />
  </svg>
);

/** The sheet's figure numbers. Kept locally until the field is left, so typing
 *  "12" does not first switch to the signs of Fig. 1 — nor cost two undo steps. */
function FigsInput({
  value,
  hint,
  guess,
  onChange,
}: {
  value: string;
  hint: string;
  /** Nobody has confirmed it: leaving the field as it is after typing does. */
  guess: boolean;
  onChange: (v: string) => void;
}) {
  const [own, setOwn] = useState(value);
  const [touched, setTouched] = useState(false);
  // A number read off the scan must not replace what is being typed.
  useEffect(() => {
    if (!touched) setOwn(value);
  }, [value, touched]);
  return (
    <input
      value={own}
      aria-label={hint}
      size={Math.max(3, own.length)}
      onInput={(e) => {
        setTouched(true);
        setOwn(e.currentTarget.value);
      }}
      onBlur={() => {
        setTouched(false);
        if (own.trim() !== value || (guess && touched)) onChange(own.trim());
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && guess) onChange(own.trim());
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}
