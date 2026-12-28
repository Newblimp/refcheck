import { settle } from './captions.ts';
import { figNumbers } from './figureRefs.ts';
import { addSigns, chartFigs, nextSign, renumberStep, signAfter, stepSigns } from './flow.ts';
import { boxesOverlap } from './geometry.ts';
import { A4 } from './imageSheet.ts';
import { patchAt, retype } from './relabel.ts';
import type { Flow, Step } from './flow.ts';
import type { Axis, Box, Pt } from './geometry.ts';
import type { SheetReading } from './readSheet.ts';
import type { Caption, NewPatch, Patch } from './relabel.ts';

// ── FIGURE DOCUMENT ──────────────────────────────────────────────────────────
// What the drafter has built: an ordered list of sheets, each with the signs
// placed on it. Plain immutable data and functions from document to document, so
// undo is a stack of snapshots that share everything they did not change.

/** How a sign is tied to its element. 'none' is a decision (the number sits on
 *  the part itself), which is why it is not the same as having no line yet. */
export type Leader = 'line' | 'arrow' | 'none';

export interface FigLabel {
  id: number;
  sign: string;
  /** The term the sign carried when it was placed. Kept so that a sign the
   *  drafter later renumbers in the text can be followed — see check.ts. */
  term: string;
  /** Centre of the sign. */
  x: number;
  y: number;
  /** Where its leader lines end; one sign may point at several elements. */
  tips: Pt[];
  leader: Leader;
  /** The position was chosen by Distribute and nobody has moved it since, so
   *  connecting it may still trade it for a closer one. */
  auto: boolean;
  /** It is the sign of this arrow, which shows a direction (axis.ts). Then `sign` may
   *  be empty or any writing, and `auto` says that its place follows from the arrow. */
  axis?: Axis;
}

export interface Sheet {
  id: number;
  /** Id of the uploaded file this sheet comes from; empty for a flowchart. */
  src: string;
  /** Zero-based page within that file. */
  page: number;
  w: number;
  h: number;
  /** PDF user space → sheet units ([a b c d e f]). */
  matrix: number[];
  /** Where the picture sits on the sheet; null for a PDF page. */
  image: Box | null;
  /** The figure numbers on it, as written: "1", "2a, 2b". */
  figs: string;
  /** How `figs` came about. Absent when the file itself says so. `count`: nobody
   *  knows, it is the sheet's turn. `scan`: read off the picture (while the sheet is
   *  `unread`, by whoever scanned it). */
  from?: 'count' | 'scan' | 'drafter';
  /** For `scan`: the numbers as read. What `figs` says also depends on what the
   *  other sheets turn out to say — see settle(). */
  read?: string[];
  /** The picture has yet to be read (components/figures/useReading.ts). */
  unread?: boolean;
  /** Signs already printed in the drawing. */
  printed: string[];
  labels: FigLabel[];
  /** The steps of one method or two: this sheet is drawn from them (flow.ts). */
  flow?: Flow;
  /** Left out of the PDF. It keeps its place among the others and what is on it. */
  off?: boolean;
  /** A page of text, which has no figure number to be counted. */
  prose?: boolean;
  /** The figure labels printed on it, as far as they were found … */
  captions?: Caption[];
  /** … and the ones glued over them (relabel.ts). */
  patches?: Patch[];
}

export interface FigDoc {
  /** Every page there is, in the order of the PDF — see kept(). */
  sheets: Sheet[];
  /** Font size on an A4 sheet, in points. */
  size: number;
  /** Leader style for the next sign placed. */
  leader: Leader;
  /** Signs the drafter decided need no place in the figures. */
  skipped: string[];
  /** Last id handed out to a sheet or a label. */
  seq: number;
}

/** 14 pt gives 3.4 mm digits, just over the 3.2 mm the offices require. */
export const DEFAULT_SIZE = 14;

export const EMPTY_DOC: FigDoc = {
  sheets: [],
  size: DEFAULT_SIZE,
  leader: 'line',
  skipped: [],
  seq: 0,
};

/** A page with more characters of text than this is prose, not a drawing. */
export const PROSE_CHARS = 1200;

/** Waiting for its leader line. */
export const isLoose = (l: FigLabel): boolean =>
  l.leader !== 'none' && l.tips.length === 0 && !l.axis;

export const findSheet = (doc: FigDoc, id: number | null): Sheet | undefined =>
  doc.sheets.find((s) => s.id === id);

export type NewSheet = Omit<Sheet, 'id' | 'labels'>;
export type NewLabel = Omit<FigLabel, 'id'>;
export type LabelPatch = Partial<Omit<FigLabel, 'id'>>;

/** The document as it is worked on, checked and exported: without what was left out. */
export const kept = (doc: FigDoc): FigDoc =>
  doc.sheets.some((s) => s.off) ? { ...doc, sheets: doc.sheets.filter((s) => !s.off) } : doc;

/**
 * Number the sheets nobody knows the number of by their neighbours: that is how
 * drawings are filed. A number that stands on another sheet is not given twice;
 * the sheet goes without rather than claim it. Not so a flowchart: its caption is
 * ours to write, so it takes the next number nobody has, and one for each chart.
 */
function count(sheets: Sheet[]): Sheet[] {
  const leading = (s: Sheet) => figNumbers(s.figs).map((n) => parseInt(n, 10));
  const taken = new Set(sheets.flatMap((s) => (s.from === 'count' || s.off ? [] : leading(s))));
  let last = 0;
  return sheets.map((s) => {
    // Left out, it has no turn; what its drawing says stays known.
    if (s.off) return s.from === 'count' && s.figs ? { ...s, figs: '' } : s;
    if (s.from !== 'count') {
      last = Math.max(last, ...leading(s));
      return s;
    }
    const next = () => {
      if (!taken.has(last + 1)) return ++last;
      return s.flow ? (last = Math.max(last, ...taken) + 1) : '';
    };
    const figs = Array.from({ length: s.flow?.charts.length ?? 1 }, next).join(', ');
    return figs === s.figs ? s : { ...s, figs };
  });
}

export function addSheets(doc: FigDoc, sheets: NewSheet[]): FigDoc {
  let seq = doc.seq;
  const made = sheets.map((s): Sheet => ({
    ...s,
    ...(s.figs || s.prose ? {} : { from: 'count' }),
    id: ++seq,
    labels: [],
  }));
  // A flowchart made before there was any drawing follows the drawings, as its
  // number does — unless it was given one.
  const first = doc.sheets.every((s) => s.flow && s.from === 'count');
  const all = first ? [...made, ...doc.sheets] : [...doc.sheets, ...made];
  return { ...doc, sheets: count(all), seq };
}

/** How many steps a flowchart starts with when the text does not say. */
const STEPS = 3;

/** The steps with these numerals, or, without any, a few that carry on from the other
 *  flowcharts; numbered from `id` on. */
function newChart(doc: FigDoc, signs: string[], id: number): Step[] {
  const all = kept(doc).sheets.flatMap((s) => s.flow?.charts ?? []);
  const numerals = signs.length ? signs : [signAfter(all)];
  while (!signs.length && numerals.length < STEPS)
    numerals.push(nextSign(numerals[numerals.length - 1] ?? ''));
  return addSigns([], numerals, () => id++);
}

/** A new last sheet with a flowchart of the steps with these numerals. */
export function addFlow(doc: FigDoc, signs: string[]): FigDoc {
  const { w, h } = A4;
  const id = doc.seq + 1;
  const steps = newChart(doc, signs, id + 1);
  // Drawn like the one before it.
  const last = doc.sheets.flatMap((s) => s.flow ?? []).pop();
  const sheet: Sheet = {
    id,
    src: '',
    page: 0,
    w,
    h,
    matrix: [1, 0, 0, -1, 0, h],
    image: null,
    figs: '',
    from: 'count',
    printed: [],
    labels: [],
    flow: { arrows: true, ...last, charts: [steps] },
  };
  return { ...doc, sheets: count([...doc.sheets, sheet]), seq: id + steps.length };
}

/** Change the flowcharts on a sheet and with them its figure numbers. */
function withCharts(
  doc: FigDoc,
  sheet: number,
  change: (charts: Step[][]) => Step[][],
  figs: (s: Sheet) => string
): FigDoc {
  const { sheets, ...rest } = onSheet(doc, sheet, (s) =>
    s.flow ? { ...s, figs: figs(s), flow: { ...s.flow, charts: change(s.flow.charts) } } : s
  );
  return { ...rest, sheets: count(sheets) };
}

/** Numbers other sheets have for certain. */
const takenBut = (doc: FigDoc, sheet: number) =>
  new Set(
    kept(doc)
      .sheets.filter((s) => s.id !== sheet && s.from !== 'count')
      .flatMap((s) => figNumbers(s.figs))
  );

/** What a sheet of `n` flowcharts is to say as its figure numbers: one for each. */
const figsFor = (doc: FigDoc, sheet: number, figs: string, n: number) =>
  chartFigs(figs, n, takenBut(doc, sheet)).filter(Boolean).join(', ');

/** A further flowchart on a sheet that has one, with the figure number after it. */
export function addChart(doc: FigDoc, sheet: number, signs: string[]): FigDoc {
  const steps = newChart(doc, signs, doc.seq + 1);
  const next = withCharts(
    doc,
    sheet,
    (charts) => [...charts, steps],
    (s) => figsFor(doc, sheet, s.figs, (s.flow?.charts.length ?? 0) + 1)
  );
  return { ...next, seq: doc.seq + steps.length };
}

/** Take one of the flowcharts off a sheet; the other keeps the number it was given. */
export const removeChart = (doc: FigDoc, sheet: number, chart: number): FigDoc =>
  withCharts(
    doc,
    sheet,
    (charts) => charts.filter((_, i) => i !== chart),
    (s) =>
      chartFigs(s.figs, s.flow?.charts.length ?? 0)
        .filter((_, i) => i !== chart)
        .join(', ')
  );

/** Leave sheets out of the PDF, or take them back in where they were. */
export const setOff = (doc: FigDoc, ids: number[], off: boolean): FigDoc => ({
  ...doc,
  sheets: count(doc.sheets.map((s) => (ids.includes(s.id) && !s.off === off ? { ...s, off } : s))),
});

/** Forget the sheets that were left out. */
export const dropOff = (doc: FigDoc): FigDoc => ({ ...doc, sheets: kept(doc).sheets });

/** Put a sheet in front of another, or last. */
export function moveSheet(doc: FigDoc, id: number, before: number | null): FigDoc {
  const it = findSheet(doc, id);
  if (!it || id === before) return doc;
  const rest = doc.sheets.filter((s) => s.id !== id);
  const at = rest.findIndex((s) => s.id === before);
  const sheets = at < 0 ? [...rest, it] : [...rest.slice(0, at), it, ...rest.slice(at)];
  return sheets.every((s, i) => s === doc.sheets[i]) ? doc : { ...doc, sheets: count(sheets) };
}

/** Sheets numbered together: those of one PDF, or whatever came one by one. */
const family = (s: Sheet) => (s.image ? '' : s.src);

const onSheet = (doc: FigDoc, id: number, fn: (s: Sheet) => Sheet): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) => (s.id === id ? fn(s) : s)),
});

export function setFigs(doc: FigDoc, id: number, figs: string): FigDoc {
  const { sheets, ...rest } = onSheet(doc, id, ({ read: _, ...s }) => ({
    ...s,
    figs: figsFor(doc, id, figs, s.flow?.charts.length ?? 1),
    from: 'drafter',
  }));
  return { ...rest, sheets: count(sheets) };
}

export function addLabels(doc: FigDoc, sheet: number, labels: NewLabel[]): FigDoc {
  let seq = doc.seq;
  const made = labels.map((l) => ({ ...l, id: ++seq }));
  return { ...onSheet(doc, sheet, (s) => ({ ...s, labels: [...s.labels, ...made] })), seq };
}

/** Change several labels of a sheet at once (connecting one may re-park another). */
export const patchLabels = (doc: FigDoc, sheet: number, patches: Map<number, LabelPatch>): FigDoc =>
  onSheet(doc, sheet, (s) => ({
    ...s,
    labels: s.labels.map((l) => {
      const p = patches.get(l.id);
      return p ? { ...l, ...p } : l;
    }),
  }));

/** Change the steps of one flowchart of a sheet; `newId` numbers the ones put in. */
export function editSteps(
  doc: FigDoc,
  sheet: number,
  chart: number,
  change: (steps: Step[], newId: () => number) => Step[]
): FigDoc {
  let seq = doc.seq;
  const edited = (steps: Step[], i: number) => (i === chart ? change(steps, () => ++seq) : steps);
  const next = onSheet(doc, sheet, (s) =>
    s.flow ? { ...s, flow: { ...s.flow, charts: s.flow.charts.map(edited) } } : s
  );
  return { ...next, seq };
}

/** Choose what joins the boxes of a flowchart, and whether sub-steps are joined. */
export const setJoin = (doc: FigDoc, sheet: number, join: Partial<Omit<Flow, 'charts'>>): FigDoc =>
  onSheet(doc, sheet, (s) => (s.flow ? { ...s, flow: { ...s.flow, ...join } } : s));

/** Take a sign or a glued label off a sheet. */
export const removeLabel = (doc: FigDoc, sheet: number, id: number): FigDoc =>
  onSheet(doc, sheet, (s) =>
    s.patches?.some((p) => p.id === id)
      ? { ...s, patches: s.patches.filter((p) => p.id !== id) }
      : { ...s, labels: s.labels.filter((l) => l.id !== id) }
  );

// ── Figure labels ────────────────────────────────────────────────────────────

/** Glue labels onto a sheet. */
export function glue(doc: FigDoc, sheet: number, patches: NewPatch[]): FigDoc {
  let seq = doc.seq;
  const made = patches.map((p) => ({ ...p, id: ++seq }));
  const next = onSheet(doc, sheet, (s) => ({ ...s, patches: [...(s.patches ?? []), ...made] }));
  return { ...next, seq };
}

export const editPatch = (
  doc: FigDoc,
  sheet: number,
  id: number,
  change: Partial<NewPatch>
): FigDoc =>
  onSheet(doc, sheet, (s) => ({
    ...s,
    patches: s.patches?.map((p) => (p.id === id ? { ...p, ...change } : p)),
  }));

/** Write on a glued label. "Fig. 5" is the figure number of the sheet from then on. */
export function writePatch(doc: FigDoc, sheet: number, id: number, typed: string): FigDoc {
  const s = findSheet(doc, sheet);
  const p = s?.patches?.find((x) => x.id === id);
  if (!s || !p) return doc;
  const { figs, text } = retype(s.figs, p, typed);
  const next = figs === s.figs ? doc : setFigs(doc, sheet, figs);
  return editPatch(next, sheet, id, { text });
}

/** What to glue over the printed labels of a sheet that have nothing on them yet. */
export const overPrinted = (s: Sheet): NewPatch[] =>
  (s.captions ?? [])
    .filter((c) => !s.patches?.some((p) => boxesOverlap(p.box, c.box)))
    .map(({ of, ...c }) => ({ ...c, of: of.length ? of : undefined }));

/** A label put somewhere by hand: for the first figure of the sheet that has none glued
 *  on yet, worded like the others — or, when they all have one, a blank to write on. */
export function patchFor(doc: FigDoc, s: Sheet, where: Box | Pt, signs: number): NewPatch {
  const all = figNumbers(s.figs);
  const isLabel = (p: { text: string }) => p.text.includes('#');
  const given = s.patches?.filter(isLabel) ?? [];
  const free = all.findIndex((_, i) => !given.some((p) => !p.of || p.of.includes(i)));
  if (free < 0) return patchAt(where, signs, '');
  const { sheets } = kept(doc);
  const like = sheets.flatMap((x) => [...(x.captions ?? []), ...(x.patches ?? [])]).find(isLabel);
  const text = like ? like.text.slice(0, like.text.indexOf('#') + 1) : 'Fig. #';
  return patchAt(where, signs, text, all.length > 1 ? [free] : undefined);
}

/**
 * Number the figures 1, 2, 3 … in the order of the sheets, as PCT Rule 11.13(k) and
 * 37 CFR 1.84(u)(1) want it, with a label glued over every printed one that says
 * otherwise. Figs. 5a and 5b of one file stay a pair, and 5b alone needs no letter;
 * Fig. 1 of another file is another figure.
 */
export function renumberFigs(doc: FigDoc): FigDoc {
  interface Figure {
    n: number;
    /** What its views add to the number, in order: none, "a", "b". */
    views: string[];
  }
  const now = new Map<string, Figure>();
  let last = 0;
  const found = new Map<number, [Figure, view: string][]>();
  for (const s of doc.sheets) {
    if (s.off || s.prose) continue;
    if (s.from === 'count') {
      // count() gives it the number left free here.
      last += s.flow?.charts.length ?? 1;
      continue;
    }
    const its = figNumbers(s.figs).map((f): [Figure, string] => {
      const n = parseInt(f, 10);
      const view = f.slice(String(n).length);
      const key = `${family(s)} ${n}`;
      let figure = now.get(key);
      if (!figure || figure.views.includes(view)) now.set(key, (figure = { n: ++last, views: [] }));
      figure.views.push(view);
      return [figure, view];
    });
    found.set(s.id, its);
  }
  const say = ([{ n, views }, view]: [Figure, string]) => {
    const letter = 'abcdefghijklmnopqrstuvwxyz'[views.filter(Boolean).indexOf(view)] ?? '';
    return n + (views.length > 1 ? letter : '');
  };
  let next = doc;
  for (const s of doc.sheets) {
    const figs = found.get(s.id)?.map(say);
    if (!figs || figs.join() === figNumbers(s.figs).join()) continue;
    const patches = overPrinted(s);
    next = onSheet(next, s.id, ({ read: _, ...rest }) => ({
      ...rest,
      figs: figs.join(', '),
      from: 'drafter',
    }));
    if (patches.length) next = glue(next, s.id, patches);
  }
  const sheets = count(next.sheets);
  return next === doc && sheets.every((s, i) => s === doc.sheets[i]) ? doc : { ...next, sheets };
}

/** Give every label and every step carrying `from` the sign `to`, on every sheet. */
export const renumber = (doc: FigDoc, from: string, to: string, term: string): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) => {
    if (s.flow?.charts.some((c) => stepSigns(c).includes(from))) {
      const charts = s.flow.charts.map((c) => renumberStep(c, from, to));
      s = { ...s, flow: { ...s.flow, charts } };
    }
    return s.labels.some((l) => l.sign === from)
      ? { ...s, labels: s.labels.map((l) => (l.sign === from ? { ...l, sign: to, term } : l)) }
      : s;
  }),
});

export const toggleSkip = (doc: FigDoc, sign: string): FigDoc => ({
  ...doc,
  skipped: doc.skipped.includes(sign)
    ? doc.skipped.filter((s) => s !== sign)
    : [...doc.skipped, sign],
});

// ── Undo ─────────────────────────────────────────────────────────────────────

export interface History {
  past: FigDoc[];
  now: FigDoc;
  future: FigDoc[];
}

/** Take in what was read off a sheet, or that nothing could be. What the file or
 *  the drafter said about its number stands. A page of text is left out. */
export function applyReading(sheets: Sheet[], id: number, r: SheetReading | null): Sheet[] {
  const read = sheets.map((s): Sheet => {
    if (s.id !== id) return s;
    const { unread: _, ...rest } = s;
    if (!r) return rest;
    if (r.prose) return { ...rest, figs: '', from: undefined, prose: true, off: true };
    const printed = [...new Set([...s.printed, ...r.signs])];
    const captions = r.captions.map((c) => {
      const { x0, y0, x1, y1 } = c.box;
      return { ...c, box: { x0: x0 * s.w, y0: y0 * s.h, x1: x1 * s.w, y1: y1 * s.h } };
    });
    return r.figs.length && (s.from === 'count' || s.from === 'scan')
      ? { ...rest, printed, captions, read: r.figs, from: 'scan' }
      : { ...rest, printed, captions };
  });
  // Every sheet read may shed light on another of its file, a counted number on none.
  const all = new Map<number, string[]>();
  for (const f of new Set(read.map(family))) {
    const its = read.filter((s) => family(s) === f);
    settle(its.map((s) => s.read ?? (s.from === 'count' ? [] : figNumbers(s.figs)))).forEach(
      (figs, i) => all.set(its[i]?.id ?? -1, figs)
    );
  }
  return count(
    read.map((s) => {
      const figs = all.get(s.id)?.join(', ') ?? '';
      return s.read && figs !== s.figs ? { ...s, figs } : s;
    })
  );
}

const MAX_UNDO = 200;

export const startHistory = (now: FigDoc): History => ({ past: [], now, future: [] });

export const commit = (h: History, next: FigDoc): History =>
  next === h.now ? h : { past: [...h.past, h.now].slice(-MAX_UNDO), now: next, future: [] };

export function undo(h: History): History {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future] } : h;
}

export function redo(h: History): History {
  const [next, ...future] = h.future;
  return next ? { past: [...h.past, h.now], now: next, future } : h;
}

/**
 * Change the sheets in every state there is to go back to. For what is found out
 * about a sheet rather than done to it: undo takes back the drafter's last step,
 * not the reading of a number that happened to arrive after it.
 */
export function amend(h: History, change: (sheets: Sheet[]) => Sheet[]): History {
  // States share the sheets they have in common, and are compared by that.
  const made = new Map<number, Sheet[]>();
  const share = (s: Sheet): Sheet => {
    const known = made.get(s.id) ?? [];
    const twin = known.find(
      (k) =>
        k.labels === s.labels &&
        k.flow === s.flow &&
        k.figs === s.figs &&
        k.from === s.from &&
        k.unread === s.unread &&
        k.off === s.off &&
        k.patches === s.patches &&
        k.printed.join() === s.printed.join()
    );
    if (!twin) made.set(s.id, [...known, s]);
    return twin ?? s;
  };
  const on = (d: FigDoc): FigDoc => ({ ...d, sheets: change(d.sheets).map(share) });
  return { past: h.past.map(on), now: on(h.now), future: h.future.map(on) };
}
