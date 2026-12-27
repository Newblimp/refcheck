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

/** Advance widths of the embedded face (assets/refsign-sans.ttf), in 1/1000 em.
 *  Metric-compatible with Arial/Helvetica, which is what the screen draws with. */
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

/** Height of a digit or capital, as a fraction of the font size. */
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

/** The filled triangle of an arrow leader, tip first. */
export function arrowHead(from: Pt, tip: Pt, size: number): [Pt, Pt, Pt] {
  const d = dist(from, tip) || 1;
  const len = Math.min(size * 0.75, d);
  const half = len * 0.32;
  const ux = (tip.x - from.x) / d;
  const uy = (tip.y - from.y) / d;
  const bx = tip.x - ux * len;
  const by = tip.y - uy * len;
  return [tip, { x: bx - uy * half, y: by + ux * half }, { x: bx + uy * half, y: by - ux * half }];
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
