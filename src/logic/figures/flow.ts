import { ROMAN_RE, compareSigns, isSignToken, romanToInt, signVal } from '../constants.ts';
import { SEP, figNumbers } from './figureRefs.ts';
import { CAP, arrowHead, printable, textWidth } from './geometry.ts';
import { usable } from './imageSheet.ts';
import type { SignName } from './check.ts';
import type { Box, Pt } from './geometry.ts';

// ── THE FLOWCHART OF A METHOD ────────────────────────────────────────────────
// A sheet nobody uploaded: the steps of a method as boxes, each holding its Roman
// numeral and nothing else but the boxes of its sub-steps, joined by arrows or plain
// lines and captioned like any other figure. The drafter says which step follows
// which; the drawing follows from that. So there is nothing to place, and nothing
// here that can be out of line.

export interface Step {
  id: number;
  /** The numeral, where the drafter set it. Otherwise it is the one after the step
   *  before, so a step can be put in or taken out without renumbering by hand. Of I.5
   *  only ".5" is kept inside the box of I, so that it stays the fifth in there. */
  sign?: string;
  /** The steps it follows, by id, where that is not simply the one before it. */
  after?: number[];
  /** A sub-step: it stands inside the box of the last step above that is none. */
  sub?: boolean;
}

export interface Flow {
  /** The flowcharts on the sheet, each the steps of one method and a figure of its own. */
  charts: Step[][];
  /** Arrows between the boxes, or plain lines. */
  arrows: boolean;
  /** Whether sub-steps are joined as well. Otherwise they are just boxes in the box of
   *  their step, one below the other. */
  linked?: boolean;
}

/** Two short methods share a sheet; more would leave neither room to be read. */
export const PER_SHEET = 2;

// ── Numerals ─────────────────────────────────────────────────────────────────

const ROMAN: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];
export function toRoman(n: number): string {
  let out = '';
  for (const [value, letters] of ROMAN) for (; n >= value; n -= value) out += letters;
  return out;
}

export const isRoman = (sign: string): boolean => /^[A-Z]/.test(sign) && isSignToken(sign);

/** II → III, II.1 → II.2 — and 10 → 11, for whoever numbers steps that way. */
export function nextSign(sign: string): string {
  const [head = '', sub] = sign.split('.');
  if (sub) return `${head}.${Number(sub) + 1}`;
  return isRoman(sign) ? toRoman(romanToInt(head) + 1) : String(parseInt(sign, 10) + 1);
}

/** For every step the place in the list of the one whose box it stands in, or null. */
export function hosts(steps: Step[]): (number | null)[] {
  let host: number | null = null;
  return steps.map((s, i) => {
    if (s.sub && host !== null) return host;
    host = i;
    return null;
  });
}

/** What makes `sign` a sub-step of `step`: ".1" of I.1 in I, "a" of 10a in 10. */
function tail(step: string, sign: string): string | null {
  const rest = sign.startsWith(step) ? sign.slice(step.length) : '';
  return (isRoman(step) ? /^\.\d+$/ : /^[a-z]$/).test(rest) ? rest : null;
}

/** The first sub-step of a step, and the one after another. */
function firstSub(step: string): string {
  const sub = step + (isRoman(step) ? '.1' : 'a');
  return isSignToken(sub) ? sub : nextSign(step);
}
function nextSub(sign: string): string {
  const [, n, letter] = /^(\d+)([a-y])$/.exec(sign) ?? [];
  return letter ? n + String.fromCharCode(letter.charCodeAt(0) + 1) : nextSign(sign);
}

/** Go through the steps counting: `own` says what a step is called, given what the
 *  step around it is called, or leaves it to the count. */
function number(
  steps: Step[],
  own: (i: number, around: string) => string | null | undefined
): { sign: string; counted: string; around: string }[] {
  const host = hosts(steps);
  let [step, sub] = ['', ''];
  return steps.map((_, i) => {
    if (host[i] === null) {
      const counted = step ? nextSign(step) : 'I';
      [step, sub] = [own(i, '') ?? counted, ''];
      return { sign: step, counted, around: '' };
    }
    const counted = sub ? nextSub(sub) : firstSub(step);
    sub = own(i, step) ?? counted;
    return { sign: sub, counted, around: step };
  });
}

/** The numeral of every step. */
export const stepSigns = (steps: Step[]): string[] =>
  number(steps, (i, around) => {
    const sign = steps[i]?.sign;
    if (!sign || !/^[.a-z]/.test(sign)) return sign;
    return tail(around, around + sign) && around + sign;
  }).map((x) => x.sign);

/** The steps with these numerals, set by hand only where counting would not arrive
 *  at them. */
export function withSigns(steps: Step[], signs: string[]): Step[] {
  const all = number(steps, (i) => signs[i]);
  return steps.map(({ sign: _, ...s }, i) => {
    const { sign = '', counted, around = '' } = all[i] ?? {};
    return sign === counted ? s : { ...s, sign: (around && tail(around, sign)) || sign };
  });
}

/** Where a further flowchart carries on: one numeral must not stand for two steps
 *  of an application. */
export function signAfter(charts: Step[][]): string {
  const used = charts.flatMap(stepSigns).filter(isRoman);
  const last = used.sort(compareSigns).pop();
  return last ? toRoman(Math.floor(signVal(last)) + 1) : 'I';
}

// ── What the text says ───────────────────────────────────────────────────────

/** "step II", "Schritte I, II und III": what is behind a word like that is a step,
 *  though the extraction, which has no use for the word, sees a sign without a term. */
const NAMED = new RegExp(
  `(?:[Ss]teps?|[Ss]chritt(?:e[ns]?|s)?)\\s+\\(?(${ROMAN_RE}(?:${SEP}${ROMAN_RE})*)(?![\\p{L}\\d])`,
  'gu'
);

/** The steps of the method as the text has them: its Roman numerals. `signs` are
 *  the signs with a term. */
export function stepsInText(text: string, signs: SignName[]): string[] {
  const found = new Set(signs.map((s) => s.sign).filter(isRoman));
  for (const m of text.matchAll(NAMED))
    for (const [sign] of (m[1] ?? '').matchAll(new RegExp(ROMAN_RE, 'g'))) found.add(sign);
  return [...found].sort(compareSigns);
}

// ── Which follows which ──────────────────────────────────────────────────────

/** For every step the one before it that stands where it does: beside it among the
 *  steps, or in the same box. */
function usual(steps: Step[]): number[][] {
  const host = hosts(steps);
  const last = new Map<number | null, number>();
  return steps.map((s, i) => {
    const at = host[i] ?? null;
    const before = last.get(at);
    last.set(at, s.id);
    return before === undefined ? [] : [before];
  });
}

/** For every step the ids of those it follows. */
export const follows = (steps: Step[]): number[][] =>
  usual(steps).map((ids, i) => steps[i]?.after ?? ids);

/** Set what a step follows; null for the one before it, whichever that is. */
export function setAfter(steps: Step[], id: number, after: number[] | null): Step[] {
  const before = usual(steps)[steps.findIndex((s) => s.id === id)];
  const own = after && after.join() !== before?.join() ? after : null;
  return steps.map(({ after: old, ...s }) => {
    const now = s.id === id ? own : old;
    return now ? { ...s, after: now } : s;
  });
}

/** Forget what a step followed that now stands elsewhere: no line leads into a box. */
function tidy(steps: Step[]): Step[] {
  const host = hosts(steps);
  const at = new Map(steps.map((s, i) => [s.id, host[i]]));
  return steps.reduce((all, { id, after }, i) => {
    const left = after?.filter((x) => at.get(x) === host[i]);
    return left ? setAfter(all, id, left.length || !after?.length ? left : null) : all;
  }, steps);
}

/** "I, IV", "i und iv" → the steps meant, "–" → none, "" → null: the one before.
 *  Undefined when it names a step there is not, the step itself, or one that does not
 *  stand where it does: a sub-step follows those in its box. */
export function parseAfter(steps: Step[], id: number, raw: string): number[] | null | undefined {
  const text = raw.trim();
  if (!text) return null;
  if (/^[-–—0]$/.test(text)) return [];
  const signs = stepSigns(steps);
  const host = hosts(steps);
  const own = host[steps.findIndex((s) => s.id === id)];
  const out = new Set<number>();
  for (const word of text.split(/[\s,;+&]+|\b(?:and|und|or|oder)\b/i)) {
    if (!word) continue;
    const at = [word.toUpperCase(), word].map((w) => signs.indexOf(w)).find((i) => i >= 0) ?? -1;
    const step = steps[at];
    if (!step || step.id === id || host[at] !== own) return undefined;
    out.add(step.id);
  }
  return out.size ? steps.map((s) => s.id).filter((x) => out.has(x)) : undefined;
}

// ── Editing ──────────────────────────────────────────────────────────────────

/**
 * Set a step's numeral, or with null let it be counted again. The numeral says where the
 * step stands: I.3 below step I goes into the box of that, and III comes out of it.
 */
export function setSign(steps: Step[], id: number, sign: string | null): Step[] {
  const at = steps.findIndex((s) => s.id === id);
  const signs = stepSigns(steps);
  const above = steps.reduce((last, s, i) => (i < at && !s.sub ? i : last), -1);
  const inside = !!sign && !!tail(signs[above] ?? '-', sign);
  const set = steps.map((s) => {
    if (s.id !== id) return s;
    const { sign: _, sub, ...rest } = s;
    if (!sign) return sub ? { ...rest, sub } : rest;
    // 10a below 10 may well be a step of its own; what is put in there stays.
    return inside && (sub || sign.includes('.')) ? { ...rest, sign, sub: true } : { ...rest, sign };
  });
  return tidy(withSigns(set, stepSigns(set)));
}

/** Put steps in behind another and all that is in its box, or last. */
export const insertAfter = (steps: Step[], id: number | null, more: Step[]): Step[] => {
  let at = id === null ? steps.length : steps.findIndex((s) => s.id === id) + 1;
  if (!steps[at - 1]?.sub) while (steps[at]?.sub) at++;
  return [...steps.slice(0, at), ...more, ...steps.slice(at)];
};

/** Add steps with these numerals: a sub-step in its place in the box of its step, where
 *  the chart has that, and the others last. */
export const addSigns = (steps: Step[], more: string[], newId: () => number): Step[] =>
  more.reduce((all, sign) => {
    const signs = stepSigns(all);
    const host = all.findIndex(
      (s, i) => !s.sub && sign.includes('.') && tail(signs[i] ?? '', sign)
    );
    let at = host < 0 ? all.length : host + 1;
    while (host >= 0 && all[at]?.sub && compareSigns(signs[at] ?? '', sign) < 0) at++;
    const step: Step = host < 0 ? { id: newId() } : { id: newId(), sub: true };
    return withSigns(
      [...all.slice(0, at), step, ...all.slice(at)],
      [...signs.slice(0, at), sign, ...signs.slice(at)]
    );
  }, steps);

/** Give the step called `from` the numeral `to`, and its sub-steps theirs with it. The
 *  others keep what they are called. */
export function renumberStep(steps: Step[], from: string, to: string): Step[] {
  const signs = stepSigns(steps);
  const host = hosts(steps);
  return withSigns(
    steps,
    signs.map((x, i) => {
      if (x === from) return to;
      const rest = signs[host[i] ?? -1] === from ? tail(from, x) : null;
      return rest && tail(to, to + rest) ? to + rest : x;
    })
  );
}

/**
 * Take a step out, with all that is in its box. What followed it now follows what it
 * followed. A numeral set by hand stays behind for the next step, as it belongs to the
 * place in the order: V, VI, VII without its first is V, VI.
 */
export function removeStep(steps: Step[], id: number): Step[] {
  const host = hosts(steps);
  const at = steps.findIndex((s) => s.id === id);
  const all = follows(steps);
  const mine = all[at] ?? [];
  const sign = steps[at]?.sign;
  const next = steps.findIndex((_, i) => i > at && host[i] === host[at]);
  const rest = steps
    .map((s, i) => (sign && i === next && !s.sign ? { ...s, sign } : s))
    .filter((_, i) => i !== at && host[i] !== at);
  return rest.reduce((out, s) => {
    const after = new Set(
      (all[steps.findIndex((x) => x.id === s.id)] ?? []).flatMap((x) => (x === id ? mine : [x]))
    );
    // In the order of the steps, as parseAfter has them; and nothing follows itself.
    const ids = steps.map((x) => x.id).filter((x) => after.has(x) && x !== s.id);
    return setAfter(out, s.id, ids);
  }, rest);
}

// ── Figure numbers ───────────────────────────────────────────────────────────

/** 3 → 4, 3a → 3b. */
const nextFig = (fig: string): string => {
  const letter = fig.replace(/\d/g, '');
  const n = parseInt(fig, 10);
  return letter && letter < 'z' ? n + String.fromCharCode(letter.charCodeAt(0) + 1) : `${n + 1}`;
};

/**
 * The figure number of each of `n` flowcharts on a sheet that says `figs`: "3, 4" is
 * one each. Where it names too few, the numbers count on, past those `taken`.
 */
export function chartFigs(figs: string, n: number, taken?: Set<string>): string[] {
  if (n < 2) return [figs];
  const all = figNumbers(figs);
  while (all.length && all.length < n) {
    let next = nextFig(all[all.length - 1] ?? '');
    while (taken?.has(next)) next = nextFig(next);
    all.push(next);
  }
  const rest = all.splice(n - 1).join(', ');
  return Array.from({ length: n }, (_, i) => all[i] ?? rest);
}

// ── Layout ───────────────────────────────────────────────────────────────────
// The one source of what the sheet looks like, for the screen and for the PDF.
//
// Steps stand in rows, each below the ones it follows; steps that follow the same
// one share a row. A line to the next row goes down through the gap. One that skips
// a row passes the chart on the right, and one that leads back up passes it on the
// left. So no line ever runs through a box. The sub-steps of a step are a chart of the
// same kind inside its box, which is as large as that takes.

/** A piece of text by its left end and baseline. */
export interface Word extends Pt {
  text: string;
}
export interface FlowBox {
  id: number;
  box: Box;
  sign: Word;
}
export interface FlowLayout {
  /** Font size used: the one asked for, or as large as the steps leave room for. */
  size: number;
  /** A box comes before the ones inside it. */
  boxes: FlowBox[];
  /** What joins the boxes, as corner points, and the heads of the arrows. */
  links: Pt[][];
  heads: [Pt, Pt, Pt][];
  /** "Fig. 3" below each chart, larger than the numerals — 37 CFR 1.84(u)(2). */
  captions: (Word & { size: number })[];
}

/** What is written below a chart. */
export function caption(figs: string): string {
  const text = printable(figs);
  return text && `Fig. ${text}`;
}

// All in multiples of the font size.
const BOX_W = 5;
const BOX_H = 2.2;
const PAD = 0.8;
/** Between two rows: what looks right, and the least an arrow needs. */
const GAP = 2.4;
const MIN_GAP = 1.5;
/** Between two boxes of a row, and two columns. */
const ASIDE = 2.4;
/** Between two lines that pass the chart on one side. */
const LANE = 1.4;
const CAPTION = 1.3;
const CAPTION_GAP = 2;
const MAX_COLS = 4;
/** In a box with sub-steps: for its own numeral above them, around them, and between
 *  their rows, of which so many make a column. */
const BAND = 1.9;
const EDGE = 1.1;
const SUB_GAP = 1.6;
const SUB_ROWS = 10;
/** Between sub-steps that nothing joins, either way. */
const LOOSE = 0.8;
/** Between two charts, at least: clearly more than between a chart and its caption. */
const APART = 5;

/** Where in a gap the lines run level, from the top: those leaving for the side,
 *  those coming in from it, and the ones going straight on. */
const OUT = 0.2;
const IN = 0.35;
const MID = 0.5;

interface Place {
  row: number;
  /** Place in the row, the middle of which is 0. */
  x: number;
  first: boolean;
  last: boolean;
}

/** An edge from a step to one that follows it, by their index. */
interface Edge {
  from: number;
  to: number;
}
interface Lane extends Edge {
  /** 1 passes on the right, −1 on the left. */
  side: 1 | -1;
  /** Counted from the chart outwards. */
  lane: number;
}

/** Everything about the arrangement that does not depend on measures. */
export interface Arrangement {
  rows: number;
  /** Boxes in the widest row. */
  widest: number;
  places: Place[];
  /** Edges from one row to the next. */
  near: Edge[];
  lanes: Lane[];
}

export function arrange(steps: Step[]): Arrangement {
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const edges = follows(steps).flatMap((from, to) =>
    from.flatMap((id): Edge[] => {
      const i = index.get(id);
      return i === undefined || i === to ? [] : [{ from: i, to }];
    })
  );
  // Listed later means coming later: what points back up is a repetition.
  const row: number[] = [];
  steps.forEach((_, to) => {
    row[to] = Math.max(
      0,
      ...edges.filter((e) => e.to === to && e.from < to).map((e) => (row[e.from] ?? 0) + 1)
    );
  });
  const rowOf = (i: number) => row[i] ?? 0;
  const near = edges.filter((e) => rowOf(e.to) === rowOf(e.from) + 1);

  const places: Place[] = steps.map(() => ({ row: 0, x: 0, first: true, last: true }));
  const rows = Math.max(0, ...row.map((r) => r + 1));
  let widest = 0;
  for (let r = 0; r < rows; r++) {
    // Below what they follow, so that branches do not cross.
    const above = (i: number) => {
      const xs = near.filter((e) => e.to === i).map((e) => places[e.from]?.x ?? 0);
      return xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
    };
    const here = steps
      .map((_, i) => i)
      .filter((i) => rowOf(i) === r)
      .sort((a, b) => above(a) - above(b) || a - b);
    widest = Math.max(widest, here.length);
    here.forEach((i, n) => {
      const last = n === here.length - 1;
      places[i] = { row: r, x: n - (here.length - 1) / 2, first: !n, last };
    });
  }

  // The shorter the way, the closer to the chart; ways side by side get a lane each.
  const lanes: Lane[] = [];
  const span = (e: Edge) => Math.abs(rowOf(e.to) - rowOf(e.from));
  const far = edges.filter((e) => !near.includes(e)).sort((a, b) => span(a) - span(b));
  for (const e of far) {
    const side = rowOf(e.to) > rowOf(e.from) ? 1 : -1;
    const [lo, hi] = [rowOf(e.from), rowOf(e.to)].sort((a, b) => a - b) as [number, number];
    const beside = lanes.filter((l) => {
      const [a, b] = [rowOf(l.from), rowOf(l.to)];
      return l.side === side && Math.min(a, b) <= hi && lo <= Math.max(a, b);
    });
    let lane = 0;
    while (beside.some((l) => l.lane === lane)) lane++;
    lanes.push({ ...e, side, lane });
  }
  return { rows, widest, places, near, lanes };
}

/** Whether the lines through one gap can be drawn square, sharing a level stretch,
 *  and still say who goes where: that takes groups in which everyone goes everywhere,
 *  standing side by side. Otherwise they are drawn straight across. */
function isSquare(edges: Edge[], x: (i: number) => number): boolean {
  const targets = new Map<number, number[]>();
  for (const e of edges) targets.set(e.from, [...(targets.get(e.from) ?? []), e.to]);
  const groups = new Map<string, number[]>();
  for (const [from, to] of targets) {
    const key = to.sort((a, b) => a - b).join();
    groups.set(key, [...(groups.get(key) ?? to), from]);
  }
  const extents = [...groups.values()]
    .map((g) => [Math.min(...g.map(x)), Math.max(...g.map(x))] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return extents.every((e, i) => {
    const before = extents[i - 1];
    return !before || before[1] < e[0];
  });
}

/** What of a sheet the layout depends on. */
export interface FlowSheet {
  flow: Flow;
  figs: string;
  w: number;
  h: number;
}

/** A step as it is drawn, measured in multiples of the font size. */
interface Item {
  id: number;
  sign: string;
  w: number;
  h: number;
  /** What is in its box. */
  inner: Chart | null;
}

/** A row of boxes: its column, its height, and what is above it there. */
interface Row {
  col: number;
  h: number;
  boxes: number;
  gaps: number;
}

/** A chart in so many columns, measured in multiples of the font size. */
interface Chart {
  items: Item[];
  a: Arrangement;
  name: string;
  rows: Row[];
  /** From one column to the next, and from one box of a row to the next. */
  pitch: number;
  /** Half of a column's boxes, all of them, and the room for lines on either side. */
  half: number;
  across: number;
  left: number;
  right: number;
  /** All of it, and with a caption wider than that. */
  wide: number;
  span: number;
  /** Room above the first row, where a line comes in from above. */
  head: number;
}

/** Break rows into at most `n` columns of about the same height. */
function columns(heights: number[], n: number): Row[] {
  let limit = Math.max(0, ...heights);
  for (;;) {
    // What it would take for one more row to go into some column.
    let more = Infinity;
    let at: Row = { col: 0, h: 0, boxes: 0, gaps: 0 };
    const rows = heights.map((h, i) => {
      const boxes = at.boxes + at.h;
      const tall = boxes + (at.gaps + 1) * GAP + h;
      const fits = tall <= limit + 1e-9;
      if (i && !fits) more = Math.min(more, tall);
      if (!i) at = { col: 0, h, boxes: 0, gaps: 0 };
      else if (fits) at = { col: at.col, h, boxes, gaps: at.gaps + 1 };
      else at = { col: at.col + 1, h, boxes: 0, gaps: 0 };
      return at;
    });
    if (at.col < n) return rows;
    limit = more;
  }
}

/** Only a plain sequence can go on in another column. */
const isPlain = (a: Arrangement) => a.widest < 2 && !a.lanes.length;

function measure(
  items: Item[],
  a: Arrangement,
  name: string,
  wanted: number,
  aside = ASIDE
): Chart {
  const heights = Array.from({ length: a.rows }, (_, r) =>
    Math.max(...items.filter((_, i) => a.places[i]?.row === r).map((x) => x.h))
  );
  const rows = columns(heights, wanted);
  const cols = (rows[rows.length - 1]?.col ?? 0) + 1;
  const pitch = Math.max(BOX_W, ...items.map((x) => x.w)) + aside;
  const half = (a.widest * pitch - aside) / 2;
  const across = 2 * half + (cols - 1) * pitch;
  const beside = (side: 1 | -1) =>
    LANE * Math.max(0, ...a.lanes.map((l) => (l.side === side ? l.lane + 1 : 0)));
  const [left, right] = [beside(-1), beside(1)];
  const wide = left + across + right;
  const fromAbove = a.lanes.some(({ to, side }) => {
    const p = a.places[to];
    return p?.row === 0 && !(side > 0 ? p.last : p.first);
  });
  return {
    ...{ items, a, name, rows, pitch, half, across, left, right, wide },
    span: Math.max(wide, textWidth(name, CAPTION)),
    head: fromAbove ? GAP * (1 - IN) : 0,
  };
}

/** How tall a chart is with so much between its rows. */
const tall = (c: Chart, gap: number): number =>
  c.head +
  Math.max(0, ...c.rows.map((r) => r.boxes + r.gaps * gap + r.h)) +
  (c.name ? CAPTION_GAP + CAPTION * CAP : 0);

/** The boxes of a chart, each with the chart that is in it, and how they are arranged. */
function boxesOf(steps: Step[], linked?: boolean): [Item[], Arrangement] {
  const signs = stepSigns(steps);
  const host = hosts(steps);
  const w = Math.max(BOX_W, ...signs.map((s) => textWidth(s, 1) + 2 * PAD));
  // Seen by themselves the steps in a box are steps like any others.
  const within = (at: number | null): [Item[], Arrangement] => {
    const here = steps.flatMap((_, i) => (host[i] === at ? [i] : []));
    const items = here.map((i): Item => {
      const own = { id: steps[i]?.id ?? 0, sign: signs[i] ?? '' };
      if (at !== null || !host.includes(i)) return { ...own, w, h: BOX_H, inner: null };
      const [subs, a] = within(i);
      const cols = isPlain(a) ? Math.ceil(a.rows / SUB_ROWS) : 1;
      const inner = measure(subs, a, '', cols, linked ? ASIDE : LOOSE);
      return {
        ...own,
        // Alike on both sides, so that they stand below the numeral.
        w: inner.across + 2 * Math.max(inner.left, inner.right) + 2 * EDGE,
        h: BAND + tall(inner, linked ? SUB_GAP : LOOSE) + EDGE,
        inner,
      };
    });
    const loose = at !== null && !linked;
    const a = arrange(
      here.map((i) => {
        const { id = 0, after } = steps[i] ?? {};
        return after && !loose ? { id, after } : { id };
      })
    );
    return [items, loose ? { ...a, near: [] } : a];
  };
  return within(null);
}

type Extent = [number, number];

/** Draw a chart from `y` down, in the middle between `x0` and `x1`. */
function draw(
  c: Chart,
  flow: Flow,
  size: number,
  gap: number,
  y: number,
  [x0, x1]: Extent
): Omit<FlowLayout, 'size'> {
  const { a } = c;
  const pitch = c.pitch * size;
  const half = c.half * size;
  const across = c.across * size;
  const top = y + c.head * size;
  const midX = (x0 + x1) / 2;
  // Room for a line on one side only must not push the boxes off the middle, unless
  // there is no other way.
  const left = Math.min(
    Math.max(midX - across / 2, x0 + c.left * size),
    x1 - c.right * size - across
  );
  const rowOf = (i: number): Row =>
    c.rows[a.places[i]?.row ?? 0] ?? { col: 0, h: 0, boxes: 0, gaps: 0 };
  const topOf = (i: number) => top + rowOf(i).boxes * size + rowOf(i).gaps * gap;
  /** Where the gap below a row begins, however tall this box in it is. */
  const lowOf = (i: number) => topOf(i) + rowOf(i).h * size;
  const boxes = c.items.map(({ id, sign: text, w, h, inner }, i): FlowBox => {
    const cx = left + half + ((a.places[i]?.x ?? 0) + rowOf(i).col) * pitch;
    const y0 = topOf(i);
    const line = inner ? BAND + EDGE / 4 : h;
    return {
      id,
      box: { x0: cx - (w * size) / 2, y0, x1: cx + (w * size) / 2, y1: y0 + h * size },
      sign: { text, x: cx - textWidth(text, size) / 2, y: y0 + ((line + CAP) / 2) * size },
    };
  });

  const boxOf = (i: number): Box => boxes[i]?.box ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
  const cx = (i: number) => (boxOf(i).x0 + boxOf(i).x1) / 2;
  const cy = (i: number) => (boxOf(i).y0 + boxOf(i).y1) / 2;
  const paths: Pt[][] = [];

  for (let r = 0; r + 1 < a.rows; r++) {
    const edges = a.near.filter((e) => a.places[e.from]?.row === r);
    const square = isSquare(edges, cx);
    for (const { from, to } of edges) {
      const [s, t] = [boxOf(from), boxOf(to)];
      if (rowOf(from).col !== rowOf(to).col) {
        // On to the next column: round by the space between them.
        const turn = cx(from) + pitch / 2;
        paths.push([
          { x: s.x1, y: cy(from) },
          { x: turn, y: cy(from) },
          { x: turn, y: cy(to) },
          { x: t.x0, y: cy(to) },
        ]);
        continue;
      }
      const [start, end] = [
        { x: cx(from), y: s.y1 },
        { x: cx(to), y: t.y0 },
      ];
      const low = lowOf(from);
      const y = low + gap * MID;
      if (Math.abs(start.x - end.x) <= 0.01) paths.push([start, end]);
      else if (square) paths.push([start, { x: start.x, y }, { x: end.x, y }, end]);
      // Straight across, but not before it is past a taller box beside it.
      else paths.push(low > s.y1 + 0.01 ? [start, { x: start.x, y: low }, end] : [start, end]);
    }
  }

  for (const { from, to, side, lane } of a.lanes) {
    const [s, t] = [boxOf(from), boxOf(to)];
    const x = (side > 0 ? left + across : left) + side * (lane + 1) * LANE * size;
    const outer = (i: number) => (side > 0 ? a.places[i]?.last : a.places[i]?.first);
    // Where one line comes in and another leaves on the same side, they keep apart.
    const both = (i: number) =>
      a.lanes.some((l) => l.side === side && l.from === i) &&
      a.lanes.some((l) => l.side === side && l.to === i);
    const off = (i: number, way: number) =>
      cy(i) + (both(i) ? way * side * BOX_H * size * 0.22 : 0);
    const edgeOf = (b: Box) => (side > 0 ? b.x1 : b.x0);
    const out = lowOf(from) + gap * OUT;
    const into = t.y0 - gap * (1 - IN);
    paths.push([
      ...(outer(from)
        ? [
            { x: edgeOf(s), y: off(from, 1) },
            { x, y: off(from, 1) },
          ]
        : [
            { x: cx(from), y: s.y1 },
            { x: cx(from), y: out },
            { x, y: out },
          ]),
      ...(outer(to)
        ? [
            { x, y: off(to, -1) },
            { x: edgeOf(t), y: off(to, -1) },
          ]
        : [
            { x, y: into },
            { x: cx(to), y: into },
            { x: cx(to), y: t.y0 },
          ]),
    ]);
  }

  const heads: [Pt, Pt, Pt][] = [];
  if (flow.arrows)
    for (const path of paths) {
      const [from, tip] = path.slice(-2) as [Pt, Pt];
      const head = arrowHead(from, tip, size, Infinity);
      heads.push(head);
      // The line ends inside the head, or it would show beside the point.
      path[path.length - 1] = {
        x: (head[1].x + head[2].x) / 2,
        y: (head[1].y + head[2].y) / 2,
      };
    }

  const big = size * CAPTION;
  const below = {
    text: c.name,
    size: big,
    x: midX - textWidth(c.name, big) / 2,
    y: Math.max(...c.items.map((_, i) => lowOf(i))) + CAPTION_GAP * size + big * CAP,
  };
  const all = { boxes, links: paths, heads, captions: c.name ? [below] : [] };
  return c.items.reduce((out, { inner }, i) => {
    const { x0, x1, y0 } = boxOf(i);
    if (!inner) return out;
    const room: Extent = [x0 + EDGE * size, x1 - EDGE * size];
    const between = (flow.linked ? SUB_GAP : LOOSE) * size;
    const its = draw(inner, flow, size, between, y0 + BAND * size, room);
    return {
      ...out,
      boxes: [...out.boxes, ...its.boxes],
      links: [...out.links, ...its.links],
      heads: [...out.heads, ...its.heads],
    };
  }, all);
}

/** Divide what is between `from` and `to` among charts that need so much each: what
 *  is left over goes to all alike. */
function share([from, to]: Extent, needs: number[], apart: number): Extent[] {
  const sum = needs.reduce((a, b) => a + b, 0) + (needs.length - 1) * apart;
  const spare = Math.max(0, to - from - sum) / needs.length;
  let at = from;
  return needs.map((need) => {
    const own: Extent = [at, at + need + spare];
    at = own[1] + apart;
    return own;
  });
}

/** One way to put the charts of a sheet: in so many columns each, below each other or
 *  side by side, with the largest type and the widest gaps that allows. */
interface Way {
  charts: Chart[];
  beside: boolean;
  size: number;
  /** In multiples of the size. */
  gap: number;
}

function fit(charts: Chart[], beside: boolean, w: number, h: number, size: number): Way {
  const between = (charts.length - 1) * APART;
  const add = (all: number[]) => all.reduce((a, b) => a + b, between);
  const spans = charts.map((c) => c.span);
  // What stands on top of each other shares the height; what stands side by side has
  // all of it each.
  const need = (gap: number) => {
    const each = charts.map((c) => tall(c, gap));
    return beside ? Math.max(...each) : add(each);
  };
  const own = Math.min(size, w / (beside ? add(spans) : Math.max(...spans)), h / need(MIN_GAP));
  let gap = GAP;
  if (need(GAP) * own > h) {
    // Which box is in the way depends on the gap, so it is closed in on.
    gap = MIN_GAP;
    for (let by = (GAP - MIN_GAP) / 2; by > 1e-9; by /= 2) if (need(gap + by) * own <= h) gap += by;
  }
  return { charts, beside, size: own, gap };
}

/** Whether `a` is the better way: larger type, then fewer columns, then wider gaps. */
function better(a: Way, b: Way): boolean {
  const cols = (x: Way) => x.charts.reduce((n, c) => n + (c.rows[c.rows.length - 1]?.col ?? 0), 0);
  const by = [a.size - b.size, cols(b) - cols(a), a.gap - b.gap];
  return (by.find((d) => Math.abs(d) > 1e-6) ?? 0) > 0;
}

/**
 * Lay the flowcharts of a sheet out at `size`. Two of them stand below each other or,
 * where that leaves more room, side by side. A plain sequence too long for the sheet
 * goes on in another column. Where nothing of that helps the type gets as small as it
 * must, which the size control then warns about.
 */
export function layoutFlow({ flow, figs, w, h }: FlowSheet, size: number): FlowLayout {
  const area = usable(w, h);
  const { length } = flow.charts;
  const names = chartFigs(figs, length);
  // Every way to choose the columns of each chart.
  const choices = flow.charts.reduce<Chart[][]>(
    (all, steps, i) => {
      const [items, a] = boxesOf(steps, flow.linked);
      const max = isPlain(a) ? Math.min(MAX_COLS, a.rows) : 1;
      const name = caption(names[i] ?? '');
      const own = Array.from({ length: max }, (_, n) => measure(items, a, name, n + 1));
      return all.flatMap((before) => own.map((c) => [...before, c]));
    },
    [[]]
  );
  const ways = choices.flatMap((charts) =>
    (length > 1 ? [false, true] : [false]).map((beside) =>
      fit(charts, beside, area.x1 - area.x0, area.y1 - area.y0, size)
    )
  );
  const way = ways.reduce((best, x) => (better(x, best) ? x : best));

  const { charts, beside, size: own } = way;
  const gap = way.gap * own;
  const needs = charts.map((c) => tall(c, way.gap) * own);
  const [wideX, tallY]: [Extent, Extent] = [
    [area.x0, area.x1],
    [area.y0, area.y1],
  ];
  const xs = beside
    ? share(
        wideX,
        charts.map((c) => c.span * own),
        APART * own
      )
    : charts.map(() => wideX);
  // Side by side they start at one height.
  const ys = beside ? charts.map(() => tallY) : share(tallY, needs, APART * own);
  const drawn = charts.map((c, i) => {
    const [y0, y1] = ys[i] ?? tallY;
    const need = beside ? Math.max(...needs) : (needs[i] ?? 0);
    return draw(c, flow, own, gap, y0 + (y1 - y0 - need) / 2, xs[i] ?? wideX);
  });
  return {
    size: own,
    boxes: drawn.flatMap((d) => d.boxes),
    links: drawn.flatMap((d) => d.links),
    heads: drawn.flatMap((d) => d.heads),
    captions: drawn.flatMap((d) => d.captions),
  };
}
