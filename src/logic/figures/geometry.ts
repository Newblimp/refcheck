// ── FIGURE GEOMETRY ──────────────────────────────────────────────────────────
// The measurements the figure editor and the PDF writer share. Both draw a label
// from the same numbers — where its text sits, where its leader line starts, how
// big its arrowhead is — so what is on screen is what lands in the file.
//
// Everything is in SHEET UNITS: PostScript points, origin top-left, y down. That
// is the space of the page as the reader sees it (after /Rotate and the crop
// box); the writer maps it back to PDF user space in one matrix.

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Advance widths of Arial in 1/1000 em — and of assets/refsign-sans.ttf, which
 *  has the same and stands in where Arial cannot be had. */
const WIDTHS: Record<string, number> = {};
for (const [w, chars] of [
  [556, '0123456789Labdeghnopqu'],
  [667, 'ABEKPSVXY'],
  [722, 'CDHNRUw'],
  [611, 'FTZ'],
  [778, 'GOQ'],
  [278, 'Ift.,/ '],
  [500, 'Jcksvxyz'],
  [833, 'Mm'],
  [944, 'W'],
  [222, 'ijl'],
  [333, 'r-()'],
  [191, "'"],
  [188, '′'],
] as [number, string][])
  for (const c of chars) WIDTHS[c] = w;

export const glyphWidth = (c: string): number => WIDTHS[c] ?? 556;

/** Height of a digit or capital, as a fraction of the font size. That of the
 *  stand-in; Arial's are a little taller (0.716), so the legal minimum holds for
 *  both. */
export const CAP = 0.688;

const MM = 72 / 25.4;
/** Height of a digit at a given font size, in millimetres. */
export const digitMm = (size: number): number => (size * CAP) / MM;
/** The smallest numeral the offices accept: 0.32 cm — PCT Rule 11.13(h),
 *  37 CFR 1.84(p)(3). */
export const MIN_DIGIT_MM = 3.2;

export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const c of s) w += glyphWidth(c);
  return (w * size) / 1000;
}

/** Only what the embedded font has (ttf.ts). */
export const printable = (s: string): string =>
  s
    .replace(/[–—]/g, '-')
    .replace(/[^\w.,'′/() -]/g, '')
    .trim();

/** The box a sign occupies, centred on `at`, grown by `pad`. */
export function labelBox(sign: string, at: Pt, size: number, pad = 0): Box {
  const hw = textWidth(sign, size) / 2 + pad;
  const hh = (size * CAP) / 2 + pad;
  return { x0: at.x - hw, y0: at.y - hh, x1: at.x + hw, y1: at.y + hh };
}

export const inBox = (p: Pt, b: Box): boolean =>
  p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

export const boxesOverlap = (a: Box, b: Box): boolean =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Clear space between a sign and the start of its leader line. */
export const leaderGap = (size: number): number => size * 0.22;
export const lineWidth = (size: number): number => size * 0.06;

/**
 * Where the leader line leaves the sign: the point at which the ray to the tip
 * exits the sign's padded box. Null when the tip lies inside it — there is no
 * line to draw then.
 */
export function leaderStart(sign: string, at: Pt, size: number, tip: Pt): Pt | null {
  const b = labelBox(sign, at, size, leaderGap(size));
  if (inBox(tip, b)) return null;
  const dx = tip.x - at.x;
  const dy = tip.y - at.y;
  const k = Math.min(
    dx ? (b.x1 - b.x0) / 2 / Math.abs(dx) : Infinity,
    dy ? (b.y1 - b.y0) / 2 / Math.abs(dy) : Infinity
  );
  return { x: at.x + dx * k, y: at.y + dy * k };
}

/** A leader line as it is drawn: a cubic curve, and the head of an arrow. */
export interface LeaderLine {
  curve: [Pt, Pt, Pt, Pt];
  head: [Pt, Pt, Pt] | null;
}

/** How far the handles of the curve reach along the leader and out to its side,
 *  as fractions of its length. */
const REACH = 0.38;
const SWING = 0.24;

/**
 * The leader from a sign to `tip`: a gentle S, as patent drawings have it, which
 * tells it from the mostly straight edges it passes over. It leaves the number
 * towards the side — the way a pen would — so leaders left and right of a figure
 * mirror each other. Null when the tip lies under the sign itself.
 */
export function leaderLine(
  sign: string,
  at: Pt,
  size: number,
  tip: Pt,
  arrow = false
): LeaderLine | null {
  const from = leaderStart(sign, at, size, tip);
  if (!from) return null;
  const len = dist(from, tip) || 1;
  const ux = (tip.x - from.x) / len;
  const uy = (tip.y - from.y) / len;
  // Capped, or a leader across half the sheet would wander off its way.
  const swing = Math.min(len * SWING, size * 2) * (ux * uy < 0 ? -1 : 1);
  const handle = (side: number): Pt => ({
    x: ux * len * REACH + uy * side,
    y: uy * len * REACH - ux * side,
  });
  const v = handle(swing);
  // The far end of an S mirrors the near one. An arrow comes in straighter: its
  // head has to point at the thing, not past it.
  const w = arrow ? handle(swing * 0.4) : v;
  const head = arrow ? arrowHead({ x: tip.x - w.x, y: tip.y - w.y }, tip, size, len) : null;
  // The line stops at the base of the head, or its end would show past the point.
  const end = head ? headBase(head) : { ...tip };
  const q = dist(from, end) / len;
  return {
    curve: [
      from,
      { x: from.x + v.x * q, y: from.y + v.y * q },
      { x: end.x - w.x * q, y: end.y - w.y * q },
      end,
    ],
    head,
  };
}

/** The curve as a line of `n` straight pieces, for finding what it runs into. */
export function flatten([a, b, c, d]: LeaderLine['curve'], n = 8): Pt[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const s = 1 - t;
    const [w, x, y, z] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    return {
      x: w * a.x + x * b.x + y * c.x + z * d.x,
      y: w * a.y + x * b.y + y * c.y + z * d.y,
    };
  });
}

/** The filled triangle of an arrow leader, tip first, pointing away from `from`.
 *  Never longer than `room`, the length of the leader. */
export function arrowHead(from: Pt, tip: Pt, size: number, room: number): [Pt, Pt, Pt] {
  const d = dist(from, tip) || 1;
  const len = Math.min(size * 0.75, room);
  const half = len * 0.28;
  const ux = (tip.x - from.x) / d;
  const uy = (tip.y - from.y) / d;
  const bx = tip.x - ux * len;
  const by = tip.y - uy * len;
  return [tip, { x: bx - uy * half, y: by + ux * half }, { x: bx + uy * half, y: by - ux * half }];
}

/** Where the line of an arrow ends: inside its head, or it would show beside the point. */
export const headBase = ([, a, b]: [Pt, Pt, Pt]): Pt => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

/** An arrow that shows a direction (axis.ts), from its tail to its tip … */
export type Axis = [tail: Pt, tip: Pt];

/** … and as it is drawn. */
export function axisLine([tail, tip]: Axis, size: number): { line: Axis; head: [Pt, Pt, Pt] } {
  const head = arrowHead(tail, tip, size, dist(tail, tip));
  return { line: [tail, headBase(head)], head };
}

const side = (a: Pt, b: Pt, c: Pt) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Do the open segments ab and cd cross? Touching ends do not count: two
 *  leaders to one point meet there without being tangled. */
export const segmentsCross = (a: Pt, b: Pt, c: Pt, d: Pt): boolean =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

export const segmentHitsBox = (a: Pt, b: Pt, box: Box): boolean =>
  inBox(a, box) ||
  inBox(b, box) ||
  segmentsCross(a, b, { x: box.x0, y: box.y0 }, { x: box.x1, y: box.y1 }) ||
  segmentsCross(a, b, { x: box.x0, y: box.y1 }, { x: box.x1, y: box.y0 });

function eachPiece(path: Pt[], hit: (a: Pt, b: Pt) => boolean): boolean {
  let a = path[0];
  for (const b of path) {
    if (a && a !== b && hit(a, b)) return true;
    a = b;
  }
  return false;
}

/** A flattened leader with its extent. Nearly every pair of leaders on a sheet is
 *  nowhere near one another, and comparing extents settles those at once. */
export interface Path {
  pts: Pt[];
  box: Box;
}
export const pathOf = (line: LeaderLine): Path => pathThrough(flatten(line.curve));
export function pathThrough(pts: Pt[]): Path {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of pts) {
    if (p.x < box.x0) box.x0 = p.x;
    if (p.x > box.x1) box.x1 = p.x;
    if (p.y < box.y0) box.y0 = p.y;
    if (p.y > box.y1) box.y1 = p.y;
  }
  return { pts, box };
}

/** Not `boxesOverlap`: a level or upright leader has an extent of no area. */
const near = (a: Box, b: Box): boolean =>
  a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

export const pathHitsBox = (path: Path, box: Box): boolean =>
  near(path.box, box) && eachPiece(path.pts, (a, b) => segmentHitsBox(a, b, box));

/** Whether ab passes `box` at all, by extent. */
const pieceNear = (a: Pt, b: Pt, box: Box): boolean =>
  Math.min(a.x, b.x) <= box.x1 &&
  Math.max(a.x, b.x) >= box.x0 &&
  Math.min(a.y, b.y) <= box.y1 &&
  Math.max(a.y, b.y) >= box.y0;

export const pathsCross = (p: Path, q: Path): boolean =>
  near(p.box, q.box) &&
  eachPiece(
    p.pts,
    (a, b) => pieceNear(a, b, q.box) && eachPiece(q.pts, (c, d) => segmentsCross(a, b, c, d))
  );

/**
 * How much larger than A4 a sheet is. Sizes are chosen as they will print, and
 * an oversize CAD sheet is reduced to A4 when filed — so a numeral on it has to
 * be drawn larger to come out legible. A4 and US Letter count as the same, and
 * a smaller sheet is never a reason to go below the size chosen: it is filed as
 * it is, and the minimum height applies to it all the same.
 */
export function sheetScale(w: number, h: number): number {
  const k = Math.max(Math.max(w, h) / 842, Math.min(w, h) / 595);
  return k < 1.1 ? 1 : k;
}
