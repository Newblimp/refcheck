import { ROMAN_RE, compareSigns, isSignToken, romanToInt, signVal } from '../constants.ts';
import { SEP, figNumbers } from './figureRefs.ts';
import { CAP, arrowHead, textWidth } from './geometry.ts';
import { usable } from './imageSheet.ts';
import type { SignName } from './check.ts';
import type { Box, Pt } from './geometry.ts';

// ── THE FLOWCHART OF A METHOD ────────────────────────────────────────────────
// A sheet nobody uploaded: the steps of a method as boxes, each holding its Roman
// numeral and nothing else, joined by arrows or plain lines and captioned like any
// other figure. The drafter says which step follows which; the drawing follows from
// that. So there is nothing to place, and nothing here that can be out of line.

export interface Step {
  id: number;
  /** The numeral, where the drafter set it. Otherwise it is the one after the step
   *  before, so a step can be put in or taken out without renumbering by hand. */
  sign?: string;
  /** The steps it follows, by id, where that is not simply the one before it. */
  after?: number[];
}

export interface Flow {
  /** The flowcharts on the sheet, each the steps of one method and a figure of its own. */
  charts: Step[][];
  /** Arrows between the boxes, or plain lines. */
  arrows: boolean;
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

/** The numeral of every step. */
export function stepSigns(steps: Step[]): string[] {
  let last = '';
  return steps.map((s) => (last = s.sign ?? (last ? nextSign(last) : 'I')));
}

/** The steps with these numerals, set by hand only where counting would not arrive
 *  at them. */
export function withSigns(steps: Step[], signs: string[]): Step[] {
  let last = '';
  return steps.map(({ sign: _, ...s }, i) => {
    const counted = last ? nextSign(last) : 'I';
    last = signs[i] ?? counted;
    return last === counted ? s : { ...s, sign: last };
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

/** For every step the ids of those it follows. */
export const follows = (steps: Step[]): number[][] =>
  steps.map((s, i) => {
    const before = steps[i - 1];
    return s.after ?? (before ? [before.id] : []);
  });

/** Set what a step follows; null for the one before it, whichever that is. */
export function setAfter(steps: Step[], id: number, after: number[] | null): Step[] {
  const at = steps.findIndex((s) => s.id === id);
  const usual = at > 0 ? [steps[at - 1]?.id] : [];
  const own = after && after.join() !== usual.join() ? after : null;
  return steps.map(({ after: old, ...s }) => {
    const now = s.id === id ? own : old;
    return now ? { ...s, after: now } : s;
  });
}

/** "I, IV", "i und iv" → the steps meant, "–" → none, "" → null: the one before.
 *  Undefined when it names a step there is not, or the step itself. */
export function parseAfter(steps: Step[], id: number, raw: string): number[] | null | undefined {
  const text = raw.trim();
  if (!text) return null;
  if (/^[-–—0]$/.test(text)) return [];
  const signs = stepSigns(steps);
  const out = new Set<number>();
  for (const word of text.split(/[\s,;+&]+|\b(?:and|und|or|oder)\b/i)) {
    if (!word) continue;
    const step = steps[signs.indexOf(word.toUpperCase())] ?? steps[signs.indexOf(word)];
    if (!step || step.id === id) return undefined;
    out.add(step.id);
  }
  return out.size ? steps.map((s) => s.id).filter((x) => out.has(x)) : undefined;
}

// ── Editing ──────────────────────────────────────────────────────────────────

/** Set a step's numeral, or with null let it be counted again. */
export function setSign(steps: Step[], id: number, sign: string | null): Step[] {
  const set = steps.map(({ sign: old, ...s }) => {
    const now = s.id === id ? sign : old;
    return now ? { ...s, sign: now } : s;
  });
  return withSigns(set, stepSigns(set));
}

export const insertAfter = (steps: Step[], id: number | null, more: Step[]): Step[] => {
  const at = id === null ? steps.length : steps.findIndex((s) => s.id === id) + 1;
  return [...steps.slice(0, at), ...more, ...steps.slice(at)];
};

/**
 * Take a step out. What followed it now follows what it followed. A numeral set by
 * hand stays behind for the next step, as it belongs to the place in the order: V,
 * VI, VII without its first is V, VI.
 */
export function removeStep(steps: Step[], id: number): Step[] {
  const at = steps.findIndex((s) => s.id === id);
  const all = follows(steps);
  const mine = all[at] ?? [];
  const sign = steps[at]?.sign;
  const rest = steps
    .map((s, i) => (sign && i === at + 1 && !s.sign ? { ...s, sign } : s))
    .filter((s) => s.id !== id);
  return steps.reduce((out, s, i) => {
    if (s.id === id) return out;
    const after = new Set((all[i] ?? []).flatMap((x) => (x === id ? mine : [x])));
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
// left. So no line ever runs through a box.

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
  boxes: FlowBox[];
  /** What joins the boxes, as corner points, and the heads of the arrows. */
  links: Pt[][];
  heads: [Pt, Pt, Pt][];
  /** "Fig. 3" below each chart, larger than the numerals — 37 CFR 1.84(u)(2). */
  captions: (Word & { size: number })[];
}

/** What is written below a chart: only what the embedded font has (ttf.ts). */
export function caption(figs: string): string {
  const text = figs
    .replace(/[–—]/g, '-')
    .replace(/[^\w.,'′/() -]/g, '')
    .trim();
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

/** A chart in so many columns, measured in multiples of the font size. */
interface Chart {
  steps: Step[];
  signs: string[];
  a: Arrangement;
  name: string;
  cols: number;
  perCol: number;
  boxW: number;
  /** From one column to the next. */
  pitch: number;
  /** Half of a column's boxes, and how far the lines beside them reach. */
  half: number;
  left: number;
  right: number;
  /** All of it, and with a caption wider than that. */
  wide: number;
  span: number;
  /** Room above the first row, where a line comes in from above. */
  head: number;
  /** Its height without the gaps between its rows, and how many of those there are. */
  fixed: number;
  gaps: number;
}

function measure(steps: Step[], a: Arrangement, figs: string, wanted: number): Chart {
  const signs = stepSigns(steps);
  const name = caption(figs);
  const perCol = Math.ceil(a.rows / wanted);
  const cols = Math.ceil(a.rows / perCol);
  const boxW = Math.max(BOX_W, ...signs.map((s) => textWidth(s, 1) + 2 * PAD));
  const pitch = boxW + ASIDE;
  const half = (a.widest * pitch - ASIDE) / 2;
  const reach = (side: 1 | -1) =>
    half + LANE * Math.max(0, ...a.lanes.map((l) => (l.side === side ? l.lane + 1 : 0)));
  const [left, right] = [reach(-1), reach(1)];
  const wide = left + right + (cols - 1) * pitch;
  const fromAbove = a.lanes.some(({ to, side }) => {
    const p = a.places[to];
    return p?.row === 0 && !(side > 0 ? p.last : p.first);
  });
  const head = fromAbove ? GAP * (1 - IN) : 0;
  return {
    ...{ steps, signs, a, name, cols, perCol, boxW, pitch, half, left, right, wide, head },
    span: Math.max(wide, textWidth(name, CAPTION)),
    fixed: head + perCol * BOX_H + (name ? CAPTION_GAP + CAPTION * CAP : 0),
    gaps: perCol - 1,
  };
}

type Extent = [number, number];

/** Draw a chart from `y` down, in the middle between `x0` and `x1`. */
function draw(
  c: Chart,
  arrows: boolean,
  size: number,
  gap: number,
  y: number,
  [x0, x1]: Extent
): Omit<FlowLayout, 'size'> {
  const { a, perCol } = c;
  const boxW = c.boxW * size;
  const boxH = BOX_H * size;
  const pitch = c.pitch * size;
  const half = c.half * size;
  const top = y + c.head * size;
  const midX = (x0 + x1) / 2;
  // Room for a line on one side only must not push the boxes off the middle, unless
  // there is no other way.
  const left = Math.min(
    Math.max(midX - half - ((c.cols - 1) * pitch) / 2, x0 + c.left * size - half),
    x1 - (c.wide - c.left) * size - half
  );
  const boxes = c.steps.map((s, i): FlowBox => {
    const p = a.places[i] ?? { row: 0, x: 0 };
    const col = Math.floor(p.row / perCol);
    const cx = left + half + (p.x + col) * pitch;
    const y0 = top + (p.row % perCol) * (boxH + gap);
    const text = c.signs[i] ?? '';
    return {
      id: s.id,
      box: { x0: cx - boxW / 2, y0, x1: cx + boxW / 2, y1: y0 + boxH },
      sign: { text, x: cx - textWidth(text, size) / 2, y: y0 + (boxH + CAP * size) / 2 },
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
      if (t.y0 < s.y1) {
        // On to the next column: round by the space between them.
        const turn = (s.x1 + t.x0) / 2;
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
      const y = s.y1 + gap * MID;
      const bend = square && Math.abs(start.x - end.x) > 0.01;
      paths.push(bend ? [start, { x: start.x, y }, { x: end.x, y }, end] : [start, end]);
    }
  }

  for (const { from, to, side, lane } of a.lanes) {
    const [s, t] = [boxOf(from), boxOf(to)];
    const x = left + half + side * (half + (lane + 1) * LANE * size);
    const outer = (i: number) => (side > 0 ? a.places[i]?.last : a.places[i]?.first);
    // Where one line comes in and another leaves on the same side, they keep apart.
    const both = (i: number) =>
      a.lanes.some((l) => l.side === side && l.from === i) &&
      a.lanes.some((l) => l.side === side && l.to === i);
    const off = (i: number, way: number) => cy(i) + (both(i) ? way * side * boxH * 0.22 : 0);
    const edgeOf = (b: Box) => (side > 0 ? b.x1 : b.x0);
    const out = s.y1 + gap * OUT;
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
  if (arrows)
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
  const bottom = top + perCol * boxH + (perCol - 1) * gap;
  const below = {
    text: c.name,
    size: big,
    x: midX - textWidth(c.name, big) / 2,
    y: bottom + CAPTION_GAP * size + big * CAP,
  };
  return { boxes, links: paths, heads, captions: c.name ? [below] : [] };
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
  const sum = (of: (c: Chart) => number) => charts.reduce((n, c) => n + of(c), 0);
  const between = (charts.length - 1) * APART;
  const wide = beside ? sum((c) => c.span) + between : Math.max(...charts.map((c) => c.span));
  // What stands on top of each other shares the height; what stands side by side has
  // all of it each.
  const piles = beside
    ? charts.map((c) => ({ fixed: c.fixed, gaps: c.gaps }))
    : [{ fixed: sum((c) => c.fixed) + between, gaps: sum((c) => c.gaps) }];
  const own = Math.min(size, w / wide, ...piles.map((p) => h / (p.fixed + p.gaps * MIN_GAP)));
  const gap = Math.min(GAP, ...piles.map((p) => (p.gaps ? (h / own - p.fixed) / p.gaps : GAP)));
  return { charts, beside, size: own, gap };
}

/** Whether `a` is the better way: larger type, then fewer columns, then wider gaps. */
function better(a: Way, b: Way): boolean {
  const cols = (x: Way) => x.charts.reduce((n, c) => n + c.cols, 0);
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
      const a = arrange(steps);
      const max = a.widest > 1 || a.lanes.length ? 1 : Math.min(MAX_COLS, a.rows);
      const own = Array.from({ length: max }, (_, n) => measure(steps, a, names[i] ?? '', n + 1));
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
  const tall = charts.map((c) => c.fixed * own + c.gaps * gap);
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
  const ys = beside ? charts.map(() => tallY) : share(tallY, tall, APART * own);
  const drawn = charts.map((c, i) => {
    const [y0, y1] = ys[i] ?? tallY;
    const need = beside ? Math.max(...tall) : (tall[i] ?? 0);
    return draw(c, flow.arrows, own, gap, y0 + (y1 - y0 - need) / 2, xs[i] ?? wideX);
  });
  return {
    size: own,
    boxes: drawn.flatMap((d) => d.boxes),
    links: drawn.flatMap((d) => d.links),
    heads: drawn.flatMap((d) => d.heads),
    captions: drawn.flatMap((d) => d.captions),
  };
}
