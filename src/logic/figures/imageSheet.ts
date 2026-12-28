import type { Box } from './geometry.ts';

// An uploaded picture becomes a sheet of A4. The usable area is the one the
// offices prescribe for drawings (PCT Rule 11.6(c): 2.5 cm top and left, 1.5 cm
// right, 1 cm bottom), which also leaves paper around the drawing for the signs.

export const A4 = { w: 595.28, h: 841.89 };
const CM = 72 / 2.54;
const MARGIN = { top: 2.5 * CM, left: 2.5 * CM, right: 1.5 * CM, bottom: 1 * CM };

export interface ImageSheet {
  w: number;
  h: number;
  image: Box;
  matrix: number[];
}

/** The part of a sheet a drawing may take up. */
export const usable = (w: number, h: number): Box => ({
  x0: MARGIN.left,
  y0: MARGIN.top,
  x1: w - MARGIN.right,
  y1: h - MARGIN.bottom,
});

/** Lay a picture of `pw`×`ph` pixels out on its sheet. */
export function layOutImage(pw: number, ph: number): ImageSheet {
  const landscape = pw > ph * 1.05;
  const w = landscape ? A4.h : A4.w;
  const h = landscape ? A4.w : A4.h;
  // A scan of a whole sheet already has its margins; shrinking it into ours
  // would misplace everything by a centimetre.
  const isSheet = Math.abs(pw / ph / (w / h) - 1) < 0.02 && Math.max(pw, ph) > 1000;
  const m = isSheet ? { top: 0, left: 0, right: 0, bottom: 0 } : MARGIN;
  const k = Math.min((w - m.left - m.right) / pw, (h - m.top - m.bottom) / ph);
  const x0 = m.left + (w - m.left - m.right - pw * k) / 2;
  const y0 = m.top + (h - m.top - m.bottom - ph * k) / 2;
  return {
    w,
    h,
    image: { x0, y0, x1: x0 + pw * k, y1: y0 + ph * k },
    matrix: [1, 0, 0, -1, 0, h],
  };
}
