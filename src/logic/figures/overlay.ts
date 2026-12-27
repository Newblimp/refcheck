import { CAP, arrowHead, leaderStart, lineWidth, textWidth } from './geometry.ts';
import type { Pt } from './geometry.ts';
import type { FigLabel } from './model.ts';

// ── THE LABELS AS PDF OPERATORS ──────────────────────────────────────────────
// One content stream per sheet: vector lines and real text, written in sheet
// units under a single matrix. Kept apart from exportPdf.ts so it can be read
// and tested as the text it is, without a PDF library in the room.

const n = (v: number): string => String(Math.round(v * 1000) / 1000);
const at = (p: Pt): string => `${n(p.x)} ${n(p.y)}`;

/** Code the prime ′ is given in the font's encoding (exportPdf.ts), because
 *  WinAnsi has no place for it. */
export const PRIME_CODE = 1;

/** A PDF string literal. Every sign is ASCII but for the prime. */
export const pdfString = (s: string): string =>
  `(${s.replace(/[\\()]/g, '\\$&').replace(/′/g, `\\00${PRIME_CODE}`)})`;

/** The inverse of an affine matrix [a b c d e f]. */
export function invert(m: number[]): number[] {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = m;
  const det = a * d - b * c;
  return [d, -b, -c, a, c * f - d * e, b * e - a * f].map((v) => v / det);
}

/**
 * Draw `labels` at `size`. `matrix` maps PDF user space to sheet units, so its
 * inverse puts the drawing back where the page wants it, whatever its rotation
 * and crop box. The sheet's y runs down, hence the mirrored text matrix.
 */
export function overlayOps(
  labels: FigLabel[],
  size: number,
  matrix: number[],
  font: string
): string {
  const out = ['q', `${invert(matrix).map(n).join(' ')} cm`, '0 g 0 G 1 J 1 j'];
  out.push(`${n(lineWidth(size))} w`);
  for (const l of labels) {
    if (l.leader === 'none') continue;
    for (const tip of l.tips) {
      const from = leaderStart(l.sign, l, size, tip);
      if (!from) continue;
      if (l.leader === 'arrow') {
        const [p, a, b] = arrowHead(from, tip, size);
        // The line stops at the base of the head, or its square end would show
        // past the point.
        const foot = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        out.push(`${at(from)} m ${at(foot)} l S`);
        out.push(`${at(p)} m ${at(a)} l ${at(b)} l h f`);
      } else out.push(`${at(from)} m ${at(tip)} l S`);
    }
  }
  out.push(`BT /${font} ${n(size)} Tf`);
  for (const l of labels) {
    const x = l.x - textWidth(l.sign, size) / 2;
    const y = l.y + (size * CAP) / 2;
    out.push(`1 0 0 -1 ${n(x)} ${n(y)} Tm ${pdfString(l.sign)} Tj`);
  }
  out.push('ET', 'Q');
  return out.join('\n');
}
