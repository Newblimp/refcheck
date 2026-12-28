import { bestSpot, onPaper } from './autoPlace.ts';
import { dist, labelBox } from './geometry.ts';
import type { Surroundings } from './autoPlace.ts';
import type { Axis, Pt } from './geometry.ts';
import type { FigLabel, Leader, NewLabel, Sheet } from './model.ts';

// ── ARROWS THAT SHOW A DIRECTION ─────────────────────────────────────────────
// Axial and radial, x and y, the way something moves: an arrow that points at
// nothing and is there itself. It is kept as a sign that brings its own element
// (`FigLabel.axis`), so whatever can be done with a sign can be done with it, and the
// sign may be missing. A letter stands at the tip, as in a system of coordinates; a
// number is a reference sign like any other and gets a leader line. The drafter can
// have it the other way round.
//
// Arrows that start at one point are one system: they move together, and what is
// drawn close to their origin, or nearly at right angles to them, is taken to mean it.

type Paper = Pick<Sheet, 'w' | 'h'>;

const along = ([a, b]: Axis, t: number): Pt => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** The direction of an arrow; null for one without length. */
function heading([a, b]: Axis): Pt | null {
  const d = dist(a, b);
  return d ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : null;
}

/** Where the sign stands without a leader line: past the tip, or beside it where the
 *  sheet ends there. */
function atTip(sign: string, axis: Axis, size: number, sheet: Paper): Pt {
  const u = heading(axis) ?? { x: 1, y: 0 };
  const half = labelBox(sign, { x: 0, y: 0 }, size, size * 0.3);
  const [past, ...beside] = [u, { x: -u.y, y: u.x }, { x: u.y, y: -u.x }].map((d): Pt => {
    // As far out as the tip then touches its box.
    const k = Math.min(
      d.x ? half.x1 / Math.abs(d.x) : Infinity,
      d.y ? half.y1 / Math.abs(d.y) : Infinity
    );
    return { x: axis[1].x + d.x * k, y: axis[1].y + d.y * k };
  }) as [Pt, Pt, Pt];
  if (onPaper(labelBox(sign, past, size), sheet, size * 0.3)) return past;
  const within = (v: number, half: number, end: number) => Math.min(end - half, Math.max(half, v));
  const [a, b] = beside.map((p) => {
    const at = { x: within(p.x, half.x1, sheet.w), y: within(p.y, half.y1, sheet.h) };
    return { at, off: dist(at, p) };
  });
  return a && b ? (b.off < a.off ? b : a).at : past;
}

/** What leading to an arrow, or naming it, changes about it. */
type Named = Pick<FigLabel, 'sign' | 'term' | 'leader' | 'tips' | 'x' | 'y' | 'auto'>;

/** Give the sign of an arrow a leader line, or none. Its place follows from that until
 *  the drafter has moved it. `s.labels` are the others on the sheet. */
export function leadTo(s: Surroundings, l: FigLabel, leader: Leader): Named {
  const { sign, term, auto, axis } = l;
  const tips = leader === 'none' || l.tips.length || !axis ? l.tips : [along(axis, 0.5)];
  let at: Pt = { x: l.x, y: l.y };
  if (auto && axis) {
    // It has to keep clear of its own arrow as well, except where the line meets it.
    const half = (axis: Axis): FigLabel => ({ ...l, axis, sign: '', tips: [] });
    const labels = [
      ...s.labels,
      half([axis[0], along(axis, 0.48)]),
      half([along(axis, 0.52), axis[1]]),
    ];
    at =
      leader === 'none' || !tips[0]
        ? atTip(sign, axis, s.size, s.sheet)
        : bestSpot({ ...s, labels, arrow: leader === 'arrow' }, sign, tips[0]);
  }
  return { sign, term, auto, tips, leader, ...at };
}

const isNumber = (sign: string) => /^\d/.test(sign);

/** Write a sign on an arrow, or none. */
export function nameArrow(s: Surroundings, l: FigLabel, sign: string, term: string): Named {
  // 50 for 52 keeps what it has; 50 for A is another kind of thing.
  const same = !!l.sign && !!sign && isNumber(l.sign) === isNumber(sign);
  const now = { ...l, sign, term, ...(sign ? {} : { auto: true, tips: [] }) };
  return leadTo(s, now, same ? l.leader : isNumber(sign) ? 'line' : 'none');
}

/** New arrows, with nothing on them yet. */
export const newArrows = (sheet: Paper, size: number, axes: Axis[]): NewLabel[] =>
  axes.map((axis) => ({
    sign: '',
    term: '',
    tips: [],
    leader: 'none',
    auto: true,
    axis,
    ...atTip('', axis, size, sheet),
  }));

/** Two arrows from `at`, to the right and up. */
export function axesAt(at: Pt, size: number): [Axis, Axis] {
  const reach = size * 5;
  return [
    [at, { x: at.x + reach, y: at.y }],
    [at, { x: at.x, y: at.y - reach }],
  ];
}

// ── Drawing and moving them ──────────────────────────────────────────────────

/** An arrow this close to a direction is meant to have it: 4°. */
const NEARLY = Math.tan((4 * Math.PI) / 180);
const LEVEL: Axis = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
];

/** The end of an arrow from `from`, put straight where it is nearly level, upright, or
 *  along or at right angles to one of the others. */
function straighten(from: Pt, p: Pt, others: Axis[]): Pt {
  const v = { x: p.x - from.x, y: p.y - from.y };
  let best = p;
  let off = NEARLY;
  for (const axis of [LEVEL, ...others]) {
    const u = heading(axis);
    if (!u) continue;
    for (const w of [u, { x: -u.y, y: u.x }]) {
      const on = v.x * w.x + v.y * w.y;
      const by = Math.abs((v.x * w.y - v.y * w.x) / (on || 1e-9));
      if (by >= off) continue;
      off = by;
      best = { x: from.x + w.x * on, y: from.y + w.y * on };
    }
  }
  return best;
}

/** The origin of an arrow within `reach` of `p`. */
const originNear = (p: Pt, others: Axis[], reach: number): Pt | undefined =>
  others.map(([tail]) => tail).find((tail) => dist(tail, p) < reach);

const axesOf = (labels: FigLabel[]): Axis[] => labels.flatMap((l) => (l.axis ? [l.axis] : []));

/** The arrow a drag from `from` to `to` draws. */
export function drawArrow(labels: FigLabel[], from: Pt, to: Pt, reach: number): Axis {
  const others = axesOf(labels);
  const tail = originNear(from, others, reach) ?? from;
  return [tail, straighten(tail, to, others)];
}

/** An arrow at another place, with what belongs to it: a leader line that ended on it
 *  still does, at the same part of its length, and the sign comes along. */
function moved(l: FigLabel, axis: Axis, size: number, sheet: Paper): FigLabel {
  const old = l.axis;
  if (!old) return l;
  const [a, b] = old;
  const square = dist(a, b) ** 2 || 1;
  let shift: Pt = { x: axis[1].x - b.x, y: axis[1].y - b.y };
  const tips = l.tips.map((p) => {
    const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / square;
    if (t < -0.01 || t > 1.01 || dist(p, along(old, t)) > size * 0.2) return p;
    const now = along(axis, t);
    shift = { x: now.x - p.x, y: now.y - p.y };
    return now;
  });
  const at =
    l.auto && l.leader === 'none'
      ? atTip(l.sign, axis, size, sheet)
      : { x: l.x + shift.x, y: l.y + shift.y };
  return { ...l, axis, tips, ...at };
}

/** What a drag on an arrow makes of the arrows on a sheet: of its tail (0), its tip (1),
 *  or, taken in between, of all that start where it does. */
export function dragArrow(
  sheet: Paper & { labels: FigLabel[] },
  size: number,
  id: number,
  part: 0 | 1 | null,
  [from, to]: Axis,
  reach: number
): FigLabel[] {
  const it = sheet.labels.find((l) => l.id === id);
  if (!it?.axis) return [];
  const [tail, tip] = it.axis;
  const by = (p: Pt): Pt => ({ x: p.x + to.x - from.x, y: p.y + to.y - from.y });
  if (part !== null) {
    const others = axesOf(sheet.labels.filter((l) => l !== it));
    const axis: Axis = part
      ? [tail, straighten(tail, by(tip), others)]
      : [originNear(by(tail), others, reach) ?? straighten(tip, by(tail), others), tip];
    return [moved(it, axis, size, sheet)];
  }
  const group = sheet.labels.filter((l) => l.axis && dist(l.axis[0], tail) < 0.01);
  const rest = axesOf(sheet.labels.filter((l) => !group.includes(l)));
  const start = originNear(by(tail), rest, reach) ?? by(tail);
  const go = (p: Pt): Pt => ({ x: p.x + start.x - tail.x, y: p.y + start.y - tail.y });
  return group.flatMap((l) =>
    l.axis ? [moved(l, [go(l.axis[0]), go(l.axis[1])], size, sheet)] : []
  );
}
