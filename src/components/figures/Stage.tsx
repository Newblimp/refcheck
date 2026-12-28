import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX } from 'preact';
import { axesAt, dragArrow, drawArrow } from '../../logic/figures/axis.ts';
import { inBox, labelBox, printable } from '../../logic/figures/geometry.ts';
import { layoutPatch } from '../../logic/figures/relabel.ts';
import { asSign } from '../../logic/figures/typeSign.ts';
import { renderSheet } from './engine.ts';
import { FlowView } from './FlowView.tsx';
import { LabelView } from './LabelView.tsx';
import { PatchView, corners } from './PatchView.tsx';
import type { FlowLayout } from '../../logic/figures/flow.ts';
import type { Axis, Box, Pt } from '../../logic/figures/geometry.ts';
import type { FigLabel, LabelPatch, Leader, Sheet } from '../../logic/figures/model.ts';
import type { NewPatch, Patch } from '../../logic/figures/relabel.ts';
import type { FigStrings } from '../../figureText.ts';
import type { FigSource } from './engine.ts';

/** The sign the next click places. */
export interface Armed {
  sign: string;
  term: string;
  /** Set when it is already on the sheet and only wants its leader line. */
  label?: FigLabel;
  /** In the text (or there is no text to compare with). */
  known: boolean;
}

/** What a click at some point would do. */
export interface Proposal {
  at: Pt;
  tips: Pt[];
  leader: Leader;
  /** A parked label that makes room, and where it goes. */
  swap: { id: number; at: Pt } | null;
}

/** 'fit' follows the size of the pane; a number is pixels per point. */
export type Zoom = 'fit' | number;

export interface StageProps {
  t: FigStrings;
  sheet: Sheet;
  source: FigSource | undefined;
  /** What to draw when the sheet is a flowchart, the step being written, and what a
   *  click on a box does. */
  flow: FlowLayout | null;
  activeStep: number | null;
  onStep: (id: number) => void;
  /** The next sheet, rendered ahead so that turning to it is instant. */
  next: { sheet: Sheet; source: FigSource } | null;
  size: number;
  zoom: Zoom;
  onZoom: (z: Zoom) => void;
  /** Receives the zoom actually shown, which 'fit' alone does not say. */
  zoomNow: { current: number };
  armed: Armed | null;
  propose: (at: Pt, bare: boolean) => Proposal | null;
  onPlace: (p: Proposal, keep: boolean) => void;
  /** Drawn by hand: from the element to where the number goes. */
  onDraw: (tip: Pt, at: Pt, keep: boolean) => void;
  onLink: (id: number, tip: Pt) => void;
  onPatch: (id: number, patch: LabelPatch) => void;
  onRemove: (id: number) => void;
  selected: number | null;
  /** The selection was made by hand, so offer what can be done with it. After a
   *  click that placed a sign the same buttons would only sit in the way of the
   *  next one. */
  picked: boolean;
  onSelect: (id: number | null) => void;
  editing: number | null;
  /** null: done with the one being written, and `on` to the next if there is one. */
  onEdit: (id: number | null, on?: boolean) => void;
  onRename: (id: number, sign: string) => void;
  onDropSign: (sign: string, at: Pt) => void;
  /** Set while a figure label is to be glued on: what a click or a box drawn there
   *  makes of it. Nothing else can be done meanwhile. */
  cover: ((where: Box | Pt) => NewPatch) | null;
  onGlue: (p: NewPatch) => void;
  onEditPatch: (id: number, change: Partial<NewPatch>) => void;
  onWrite: (id: number, text: string) => void;
  /** Arrows that show a direction are being drawn; that is all a press does then. */
  aiming: boolean;
  onAim: (axes: Axis[], keep: boolean) => void;
  /** Arrows at another place, with their signs. */
  onMoved: (labels: FigLabel[]) => void;
  /** Sign pointed at in the list. */
  hot: string | null;
  bad: Set<string>;
}

/** The drag type of a row pulled out of the sign list. */
export const SIGN_DRAG = 'text/x-refsign';

type Gesture =
  | { k: 'new'; from: Pt }
  | { k: 'label'; id: number; dx: number; dy: number }
  | { k: 'tip'; id: number; i: number }
  | { k: 'link'; id: number }
  | { k: 'cover'; from: Pt }
  | { k: 'patch'; id: number; from: Pt }
  | { k: 'corner'; id: number; i: number }
  | { k: 'aim'; from: Pt }
  | { k: 'axis'; id: number; part: 0 | 1 | null; from: Pt }
  | { k: 'pan'; left: number; top: number; step: number };

/** Pixels from the origin of an arrow that still mean it. */
const REACH = 9;
/** Pixels the pointer may tremble before a click becomes a drag. */
const SLOP = 4;
const DOUBLE_MS = 400;
const PAD = 16;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 12;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** Finished drawings, newest last. A handful covers going back and forth. */
const KEEP = 8;
const drawn = new Map<string, HTMLCanvasElement>();
function remember(key: string, canvas: HTMLCanvasElement) {
  drawn.delete(key);
  drawn.set(key, canvas);
  for (const k of drawn.keys()) {
    if (drawn.size <= KEEP) break;
    drawn.delete(k);
  }
}

// ── THE FIGURE ───────────────────────────────────────────────────────────────
// The drawing with its signs, and every gesture on it:
//
//   click an element        the armed sign, placed automatically, with its line
//   drag from an element    the same, but the number goes where it is let go —
//                           on an existing number, that one gets another line
//   drag a number / a tip   move it (a tip dropped on its number is removed)
//   double-click a number   change it
//
// A figure label glued over the printed one is moved, stretched by its corners and
// changed the same way, and drawn as a box in the first place. An arrow for a direction
// is drawn from its tail to its tip, or put with a click, two at right angles; taken by
// an end it turns, taken in between it moves, with all that start at the same point.
//
// With nothing armed a drag moves the sheet, as the middle button always does.
//
// The state that changes at pointer speed (preview, drag) lives here and not in
// the workspace, so moving the mouse never re-renders the lists around it.
export function Stage(props: StageProps) {
  const { t, sheet, source, next, size, zoom, onZoom, armed, propose, selected, editing } = props;
  const scroller = useRef<HTMLDivElement | null>(null);
  const page = useRef<HTMLDivElement | null>(null);
  const bitmap = useRef<HTMLDivElement | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const chip = useRef<HTMLDivElement | null>(null);

  const [room, setRoom] = useState({ w: 800, h: 600 });
  const [preview, setPreview] = useState<Proposal | null>(null);
  const [draft, setDraft] = useState<FigLabel[]>([]);
  const [glued, setGlued] = useState<Patch | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const z =
    zoom === 'fit'
      ? clampZoom(Math.min((room.w - PAD * 2) / sheet.w, (room.h - PAD * 2) / sheet.h))
      : zoom;

  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      // Hidden behind the text view it measures 0; keep the last real size.
      if (el.clientWidth) setRoom({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── The drawing ──
  const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
  // Quantised, so a pane that changes by a pixel does not redraw the sheet.
  const scale = Math.ceil(z * dpr * 8) / 8;
  useEffect(() => {
    const host = bitmap.current;
    if (!host) return;
    if (!source) {
      // A flowchart: nothing of the sheet before it may show through.
      host.replaceChildren();
      setBusy(false);
      return;
    }
    const key = `${source.id}#${sheet.page}@`;
    const hit = drawn.get(key + scale);
    // Until the sharp one is there, any drawing of this sheet will do.
    const stale = hit ?? [...drawn].reverse().find(([k]) => k.startsWith(key))?.[1];
    if (stale) host.replaceChildren(stale);
    else host.replaceChildren();
    setBusy(!stale);
    const abort = new AbortController();
    const ahead = () => {
      if (!next || next.sheet.w !== sheet.w) return;
      const k = `${next.source.id}#${next.sheet.page}@${scale}`;
      if (drawn.has(k)) return;
      renderSheet(next.source, next.sheet, scale, abort.signal)
        .then((c) => remember(k, c))
        .catch(() => {});
    };
    if (hit) {
      ahead();
      return () => abort.abort();
    }
    const id = setTimeout(
      () => {
        renderSheet(source, sheet, scale, abort.signal)
          .then((c) => {
            remember(key + scale, c);
            host.replaceChildren(c);
            setBusy(false);
            ahead();
          })
          .catch(() => {
            // Superseded by the next zoom step, or unreadable: the file was read
            // once to get here, so there is nothing further to report.
            if (!abort.signal.aborted) setBusy(false);
          });
      },
      stale ? 120 : 0
    );
    return () => {
      clearTimeout(id);
      abort.abort();
    };
    // The labels are part of `sheet` but not of the drawing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, sheet.id, scale, next?.sheet.id]);

  // ── Zooming about the pointer ──
  const anchor = useRef<{ p: Pt; cx: number; cy: number } | null>(null);
  const zRef = useRef(z);
  zRef.current = z;
  props.zoomNow.current = z;
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Bound by hand: the browser would zoom the page if this were passive.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = page.current?.getBoundingClientRect();
      if (!rect) return;
      const host = el.getBoundingClientRect();
      const old = zRef.current;
      anchor.current = {
        p: { x: (e.clientX - rect.left) / old, y: (e.clientY - rect.top) / old },
        cx: e.clientX - host.left,
        cy: e.clientY - host.top,
      };
      const step = Math.max(-60, Math.min(60, e.deltaY));
      onZoomRef.current(clampZoom(old * Math.exp(-step * 0.004)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  useLayoutEffect(() => {
    const a = anchor.current;
    const el = scroller.current;
    const pg = page.current;
    if (!a || !el || !pg) return;
    anchor.current = null;
    el.scrollLeft = pg.offsetLeft + a.p.x * z - a.cx;
    el.scrollTop = pg.offsetTop + a.p.y * z - a.cy;
  }, [z]);

  // Show the selected sign when it was reached from the list on a zoomed sheet.
  useEffect(() => {
    const el = scroller.current;
    const pg = page.current;
    const l = sheet.labels.find((x) => x.id === selected);
    if (!el || !pg || !l) return;
    const x = pg.offsetLeft + l.x * zRef.current;
    const y = pg.offsetTop + l.y * zRef.current;
    const seen =
      x > el.scrollLeft &&
      x < el.scrollLeft + el.clientWidth &&
      y > el.scrollTop &&
      y < el.scrollTop + el.clientHeight;
    if (!seen) el.scrollTo?.({ left: x - el.clientWidth / 2, top: y - el.clientHeight / 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, sheet.id]);

  // ── Preview ──
  const toPage = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.current?.getBoundingClientRect();
    return { x: (e.clientX - (r?.left ?? 0)) / z, y: (e.clientY - (r?.top ?? 0)) / z };
  };
  /** Where the pointer rests; null when a preview would only be in the way. */
  const hover = useRef<{ p: Pt; bare: boolean } | null>(null);
  const frame = useRef(0);
  const proposeRef = useRef(propose);
  proposeRef.current = propose;
  const schedule = useCallback(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const h = hover.current;
      setPreview(h && proposeRef.current(h.p, h.bare));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // Another sign was armed (typed, or stepped to) with the pointer at rest.
  useEffect(schedule, [propose, schedule]);
  const quiet = () => {
    hover.current = null;
    setPreview(null);
  };

  // ── Gestures ──
  const gesture = useRef<{ g: Gesture; x: number; y: number; moved: boolean } | null>(null);
  const lastClick = useRef({ id: -1, at: 0 });
  const labelAt = (p: Pt) =>
    [...sheet.labels]
      .reverse()
      .find((l) => l.sign && inBox(p, labelBox(l.sign, l, size, size * 0.3)));

  /** Kept for a chip that comes back while the pointer rests. */
  const chipAt = useRef('');
  function moveChip(e: PointerEvent) {
    chipAt.current = `translate(${e.clientX + 14}px, ${e.clientY + 16}px)`;
    if (chip.current) chip.current.style.transform = chipAt.current;
  }

  /** Ctrl+click: one more element for the number just placed or selected. */
  const addsLine = (e: PointerEvent) => (e.ctrlKey || e.metaKey) && selected !== null;

  function onPointerDown(e: JSX.TargetedPointerEvent<SVGSVGElement>) {
    if (e.button > 1) return;
    const el = e.target as Element;
    const p = toPage(e);
    const id = Number(el.closest('[data-label]')?.getAttribute('data-label') ?? NaN);
    const l = sheet.labels.find((x) => x.id === id);
    const tip = el.getAttribute('data-tip');
    const patch = Number(el.closest('[data-patch]')?.getAttribute('data-patch') ?? NaN);
    const corner = el.getAttribute('data-corner');
    const axis = el.getAttribute('data-axis');
    const pan = (): Gesture => ({
      k: 'pan',
      left: scroller.current?.scrollLeft ?? 0,
      top: scroller.current?.scrollTop ?? 0,
      step: Number(el.closest('[data-step]')?.getAttribute('data-step') ?? 0),
    });
    let g: Gesture;
    if (e.button === 1) g = pan();
    else if (props.cover) g = { k: 'cover', from: p };
    else if (props.aiming) g = { k: 'aim', from: p };
    else if (l && axis !== null)
      g = { k: 'axis', id, part: axis === '' ? null : axis === '1' ? 1 : 0, from: p };
    else if (l && tip !== null) g = { k: 'tip', id, i: Number(tip) };
    else if (l && el.hasAttribute('data-link')) g = { k: 'link', id };
    else if (l) g = { k: 'label', id, dx: l.x - p.x, dy: l.y - p.y };
    else if (patch && corner !== null) g = { k: 'corner', id: patch, i: Number(corner) };
    else if (patch) g = { k: 'patch', id: patch, from: p };
    else g = armed || addsLine(e) ? { k: 'new', from: p } : pan();
    if (e.button === 1) e.preventDefault(); // or the browser starts autoscrolling
    gesture.current = { g, x: e.clientX, y: e.clientY, moved: false };
    svg.current?.setPointerCapture?.(e.pointerId);
    quiet();
  }

  /** The glued label a gesture produces at `p`. */
  function outcomeGlued(g: Gesture, p: Pt): Patch | null {
    const between = (a: Pt): Box => ({
      x0: Math.min(a.x, p.x),
      y0: Math.min(a.y, p.y),
      x1: Math.max(a.x, p.x, Math.min(a.x, p.x) + 4),
      y1: Math.max(a.y, p.y, Math.min(a.y, p.y) + 4),
    });
    if (g.k === 'cover') return props.cover && { id: -1, ...props.cover(between(g.from)) };
    if (g.k !== 'patch' && g.k !== 'corner') return null;
    const it = sheet.patches?.find((x) => x.id === g.id);
    if (!it) return null;
    const moved = (b: Box, dx: number, dy: number): Box => ({
      x0: b.x0 + dx,
      y0: b.y0 + dy,
      x1: b.x1 + dx,
      y1: b.y1 + dy,
    });
    if (g.k === 'patch') return { ...it, box: moved(it.box, p.x - g.from.x, p.y - g.from.y) };
    // The opposite corner stays where it is, also where the text widens the box.
    const fixed = (b: Box): Pt => corners(b)[(g.i + 2) % 4] ?? p;
    const from = fixed(layoutPatch(sheet.figs, it).box);
    const next = { ...it, box: between(from) };
    const to = fixed(layoutPatch(sheet.figs, next).box);
    return { ...next, box: moved(next.box, from.x - to.x, from.y - to.y) };
  }

  /** The arrows a gesture leaves at `p`. */
  function outcomeAimed(g: Gesture, p: Pt): FigLabel[] {
    if (g.k === 'axis') return dragArrow(sheet, size, g.id, g.part, [g.from, p], REACH / z);
    if (g.k !== 'aim') return [];
    const axis = drawArrow(sheet.labels, g.from, p, REACH / z);
    return [{ id: -1, sign: '', term: '', ...p, tips: [], leader: 'none', auto: true, axis }];
  }

  /** The label a gesture produces at `p` — shown while dragging, kept on release. */
  function outcome(g: Gesture, p: Pt): FigLabel | null {
    if (g.k === 'new') {
      if (!armed) return null;
      const target = labelAt(p);
      if (target) return { ...target, tips: [...target.tips, g.from] };
      return {
        id: armed.label?.id ?? -1,
        sign: armed.sign,
        term: armed.term,
        ...p,
        tips: [...(armed.label?.tips ?? []), g.from],
        leader: 'line',
        auto: false,
      };
    }
    if (g.k !== 'label' && g.k !== 'tip' && g.k !== 'link') return null;
    const l = sheet.labels.find((x) => x.id === g.id);
    if (!l) return null;
    if (g.k === 'label') return { ...l, x: p.x + g.dx, y: p.y + g.dy, auto: false };
    const leader = l.leader === 'none' ? 'line' : l.leader;
    if (g.k === 'link') return { ...l, leader, tips: [...l.tips, p] };
    return { ...l, tips: l.tips.map((q, i) => (i === g.i ? p : q)) };
  }

  function onPointerMove(e: JSX.TargetedPointerEvent<SVGSVGElement>) {
    moveChip(e);
    const cur = gesture.current;
    if (!cur) {
      if (e.pointerType === 'touch') return; // a finger does not hover
      const overLabel = (e.target as Element).closest('[data-label],[data-patch]');
      hover.current = armed && !overLabel ? { p: toPage(e), bare: e.altKey } : null;
      schedule();
      return;
    }
    if (!cur.moved && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) < SLOP) return;
    cur.moved = true;
    if (cur.g.k === 'pan') {
      if (!scroller.current) return;
      scroller.current.scrollLeft = cur.g.left - (e.clientX - cur.x);
      scroller.current.scrollTop = cur.g.top - (e.clientY - cur.y);
      return;
    }
    const one = outcome(cur.g, toPage(e));
    setDraft(one ? [one] : outcomeAimed(cur.g, toPage(e)));
    setGlued(outcomeGlued(cur.g, toPage(e)));
  }

  function onPointerUp(e: JSX.TargetedPointerEvent<SVGSVGElement>) {
    const cur = gesture.current;
    gesture.current = null;
    setDraft([]);
    setGlued(null);
    if (!cur) return;
    const p = toPage(e);
    const { g, moved } = cur;

    if (!moved) {
      if (g.k === 'new') {
        if (addsLine(e) && selected !== null) props.onLink(selected, p);
        else {
          const plan = propose(p, e.altKey);
          if (plan) props.onPlace(plan, e.shiftKey);
        }
      } else if (g.k === 'pan') {
        if (e.button === 0 && g.step) props.onStep(g.step);
        else if (e.button === 0) props.onSelect(null);
      } else if (g.k === 'cover') {
        if (props.cover) props.onGlue(props.cover(p));
      } else if (g.k === 'aim') {
        props.onAim(axesAt(p, size), e.shiftKey);
      } else {
        const twice =
          lastClick.current.id === g.id && e.timeStamp - lastClick.current.at < DOUBLE_MS;
        lastClick.current = { id: g.id, at: e.timeStamp };
        props.onSelect(g.id);
        if (twice) props.onEdit(g.id);
      }
      return;
    }

    if (g.k === 'new') {
      const target = labelAt(p);
      if (target) props.onLink(target.id, g.from);
      else props.onDraw(g.from, p, e.shiftKey);
      return;
    }
    if (g.k === 'pan') return;
    if (g.k === 'aim' || g.k === 'axis') {
      const arrows = outcomeAimed(g, p);
      if (g.k === 'aim')
        return props.onAim(
          arrows.flatMap((l) => (l.axis ? [l.axis] : [])),
          e.shiftKey
        );
      props.onMoved(arrows);
      return props.onSelect(g.id);
    }
    const made = outcomeGlued(g, p);
    if (made && g.k === 'cover') {
      const { id: _, ...patch } = made;
      return props.onGlue(patch);
    }
    if (g.k === 'cover') return;
    if (made) {
      props.onEditPatch(g.id, { box: made.box });
      return props.onSelect(g.id);
    }
    const l = sheet.labels.find((x) => x.id === g.id);
    const done = outcome(g, p);
    if (!l || !done) return;
    const onItself = inBox(p, labelBox(l.sign, l, size, size * 0.3));
    if (g.k === 'label') props.onPatch(g.id, { x: done.x, y: done.y, auto: false });
    else if (g.k === 'link') {
      if (!onItself) props.onLink(g.id, p);
    } else if (g.k === 'tip')
      props.onPatch(g.id, { tips: onItself ? l.tips.filter((_, i) => i !== g.i) : done.tips });
    if (g.k !== 'link') props.onSelect(g.id);
  }

  const cancel = () => {
    gesture.current = null;
    setDraft([]);
    setGlued(null);
    quiet();
  };

  // ── Drawing ──
  const shown = sheet.labels.map((l) => {
    const now = draft.find((d) => d.id === l.id);
    if (now) return now;
    if (preview?.swap?.id === l.id) return { ...l, ...preview.swap.at };
    return l;
  });
  const ghost: FigLabel | null =
    preview && armed
      ? {
          id: -1,
          sign: armed.sign,
          term: '',
          ...preview.at,
          tips: preview.tips,
          leader: preview.leader,
          auto: false,
        }
      : null;
  const patches = (sheet.patches ?? []).map((p) => (glued?.id === p.id ? glued : p));
  /** What is being changed in place, and what the buttons beside the selection are for:
   *  a sign or a glued label, with the point it stands at. */
  const editLabel = sheet.labels.find((l) => l.id === editing);
  const editPatch = patches.find((p) => p.id === editing);
  const written = editPatch && layoutPatch(sheet.figs, editPatch);
  const chosen = selected === null ? undefined : sheet.labels.find((l) => l.id === selected);
  const chosenPatch = patches.find((p) => p.id === selected);
  const chosenBox = chosenPatch && layoutPatch(sheet.figs, chosenPatch).box;
  const beside = chosenBox
    ? { left: ((chosenBox.x0 + chosenBox.x1) / 2) * z, top: chosenBox.y0 * z - 8 }
    : chosen && { left: chosen.x * z, top: (chosen.y - size * 0.8) * z };
  const back = (on = false) => {
    props.onEdit(null, on);
    scroller.current?.focus({ preventScroll: true });
  };

  return (
    <div className="fig-scroll" ref={scroller} tabIndex={0} aria-label={t.stageAria}>
      <div className="fig-page" ref={page} style={{ width: sheet.w * z, height: sheet.h * z }}>
        <div className="fig-bitmap" ref={bitmap} />
        {busy && <div className="fig-busy">{t.loading}</div>}
        <svg
          ref={svg}
          className={props.cover || props.aiming ? 'covering' : armed ? 'armed' : ''}
          viewBox={`0 0 ${sheet.w} ${sheet.h}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={cancel}
          onPointerEnter={(e) => setOver(e.pointerType !== 'touch')}
          onPointerLeave={() => {
            setOver(false);
            if (!gesture.current) quiet();
          }}
          onDragOver={(e) => {
            if (e.dataTransfer?.types.includes(SIGN_DRAG)) e.preventDefault();
          }}
          onDrop={(e) => {
            const sign = e.dataTransfer?.getData(SIGN_DRAG);
            if (!sign) return;
            e.preventDefault();
            props.onDropSign(sign, toPage(e));
          }}
        >
          {[...patches, ...(glued?.id === -1 ? [glued] : [])].map((p) => (
            <PatchView
              key={p.id}
              patch={p}
              figs={sheet.figs}
              zoom={z}
              selected={selected === p.id || p.id === -1}
            />
          ))}
          {props.flow && <FlowView layout={props.flow} active={props.activeStep} />}
          {shown.map((l) =>
            // The parked label a click would connect is drawn as the preview.
            ghost && armed?.label?.id === l.id ? null : (
              <LabelView
                key={l.id}
                label={l}
                size={size}
                zoom={z}
                selected={selected === l.id || armed?.label?.id === l.id}
                hot={props.hot === l.sign}
                bad={props.bad.has(l.sign)}
              />
            )
          )}
          {draft
            .filter((d) => !sheet.labels.some((l) => l.id === d.id))
            .map((d) => (
              <LabelView key={d.id} label={d} size={size} zoom={z} ghost />
            ))}
          {ghost && !draft.length && <LabelView label={ghost} size={size} zoom={z} ghost />}
        </svg>
        {editLabel ? (
          <SignInput
            key={editLabel.id}
            t={t}
            sign={editLabel.sign}
            {...(editLabel.axis && { label: t.arrowAria, parse: asWriting })}
            style={{
              left: editLabel.x * z,
              top: editLabel.y * z,
              fontSize: size * z,
              // Or it hides the arrow it is about.
              ...(editLabel.axis && { width: '2.6em' }),
            }}
            onDone={(sign, on) => {
              const empty = !sign && !editLabel.axis;
              if (sign !== null && !empty && sign !== editLabel.sign)
                props.onRename(editLabel.id, sign);
              back(on);
            }}
          />
        ) : written ? (
          <SignInput
            key={editPatch.id}
            t={t}
            sign={written.text}
            label={t.patchAria}
            parse={asWriting}
            style={{
              left: written.at.x * z,
              top: written.at.y * z,
              fontSize: Math.max(13, written.size * z),
              width: '12em',
            }}
            onDone={(text) => {
              if (text !== null && text !== written.text) props.onWrite(editPatch.id, text);
              back();
            }}
          />
        ) : (
          beside &&
          selected !== null &&
          props.picked &&
          !draft.length &&
          !glued && (
            <div className="fig-bar" style={beside}>
              <button onClick={() => props.onEdit(selected)} title={t.edit} aria-label={t.edit}>
                ✎
              </button>
              {chosenPatch && (
                <button
                  onClick={() => props.onEditPatch(selected, turnedOn(chosenPatch))}
                  title={t.patchTurn}
                  aria-label={t.patchTurn}
                >
                  ↻
                </button>
              )}
              <button
                onClick={() => props.onRemove(selected)}
                title={t.delete}
                aria-label={t.delete}
              >
                ×
              </button>
            </div>
          )
        )}
      </div>
      {armed && (
        <div
          className={`fig-chip${over && editing === null ? ' on' : ''}`}
          style={{ transform: chipAt.current }}
          ref={chip}
          aria-hidden="true"
        >
          <b>{armed.sign}</b> {armed.known ? armed.term : <em>{t.notInText}</em>}
        </div>
      )}
    </div>
  );
}

/** Writing for a glued label, or on an arrow: anything the font has, or nothing at all. */
const asWriting = (v: string): string | null =>
  printable(v).length === v.trim().length ? printable(v) : null;

/** A quarter turn on, about the middle. */
function turnedOn({ box: b, turn }: Patch): Partial<NewPatch> {
  const [cx, cy] = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const [w, h] = [(b.y1 - b.y0) / 2, (b.x1 - b.x0) / 2];
  const box = { x0: cx - w, y0: cy - h, x1: cx + w, y1: cy + h };
  return { box, turn: ((turn + 90) % 360) as Patch['turn'] };
}

interface SignInputProps {
  t: FigStrings;
  sign: string;
  style: JSX.CSSProperties;
  label?: string;
  /** What it makes of the text; null refuses it. */
  parse?: (v: string) => string | null;
  /** The new sign, or null when it was given up; and whether Enter or Tab ended it,
   *  which goes on to the next field where several were opened. */
  onDone: (sign: string | null, on: boolean) => void;
}

/** Changing a number in place. Enter or a click elsewhere keeps it, Esc does not;
 *  something that is no reference sign is not accepted, and shown as such. */
export function SignInput(p: SignInputProps) {
  const { sign, style, onDone, parse = asSign } = p;
  const [value, setValue] = useState(sign);
  const ref = useRef<HTMLInputElement | null>(null);
  const finished = useRef(false);
  // Before the next key: a second field opens while the drafter goes on typing.
  useLayoutEffect(() => ref.current?.select(), []);
  const finish = (v: string | null, on = false) => {
    if (finished.current) return; // leaving the field on Enter blurs it as well
    finished.current = true;
    onDone(v, on);
  };
  return (
    <input
      ref={ref}
      className="fig-edit"
      style={style}
      value={value}
      aria-label={p.label ?? p.t.editAria(sign)}
      aria-invalid={parse(value) === null}
      onInput={(e) => setValue(e.currentTarget.value)}
      onBlur={() => finish(parse(value))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') finish(null);
        if ((e.key !== 'Enter' && e.key !== 'Tab') || parse(value) === null) return;
        e.preventDefault();
        finish(parse(value), true);
      }}
    />
  );
}
