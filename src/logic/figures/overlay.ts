import { CAP, axisLine, leaderLine, lineWidth, textWidth } from './geometry.ts';
import { along, across } from './relabel.ts';
import type { FlowLayout, Word } from './flow.ts';
import type { Pt } from './geometry.ts';
import type { FigLabel } from './model.ts';
import type { PatchLayout } from './relabel.ts';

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
  const triangle = ([p, a, b]: [Pt, Pt, Pt]) => `${at(p)} m ${at(a)} l ${at(b)} l h f`;
  for (const l of labels) {
    if (l.axis) {
      const { line, head } = axisLine(l.axis, size);
      out.push(`${at(line[0])} m ${at(line[1])} l S`, triangle(head));
    }
    if (l.leader === 'none') continue;
    for (const tip of l.tips) {
      const line = leaderLine(l.sign, l, size, tip, l.leader === 'arrow');
      if (!line) continue;
      const [from, c1, c2, end] = line.curve;
      out.push(`${at(from)} m ${at(c1)} ${at(c2)} ${at(end)} c S`);
      if (line.head) out.push(triangle(line.head));
    }
  }
  out.push(`BT /${font} ${n(size)} Tf`);
  for (const l of labels) {
    if (!l.sign) continue;
    const x = l.x - textWidth(l.sign, size) / 2;
    const y = l.y + (size * CAP) / 2;
    out.push(`1 0 0 -1 ${n(x)} ${n(y)} Tm ${pdfString(l.sign)} Tj`);
  }
  out.push('ET', 'Q');
  return out.join('\n');
}

/** White boxes with their writing, to go over the page and under everything else. */
export function patchOps(patches: PatchLayout[], matrix: number[], font: string): string {
  const out = ['q', `${invert(matrix).map(n).join(' ')} cm`];
  for (const { box: b, at: c, size, turn, text } of patches) {
    const [d, down] = [along(turn), across(turn)];
    const [back, low] = [textWidth(text, size) / 2, (size * CAP) / 2];
    const start = { x: c.x - d.x * back + down.x * low, y: c.y - d.y * back + down.y * low };
    out.push(
      `1 g ${n(b.x0)} ${n(b.y0)} ${n(b.x1 - b.x0)} ${n(b.y1 - b.y0)} re f`,
      `0 g BT /${font} ${n(size)} Tf`,
      `${n(d.x)} ${n(d.y)} ${n(-down.x)} ${n(-down.y)} ${at(start)} Tm ${pdfString(text)} Tj ET`
    );
  }
  out.push('Q');
  return out.join('\n');
}

/** The boxes, joins, numerals and captions of the flowcharts on a sheet. */
export function flowOps(l: FlowLayout, matrix: number[], font: string): string {
  const out = [
    'q',
    `${invert(matrix).map(n).join(' ')} cm`,
    '0 g 0 G',
    `${n(lineWidth(l.size))} w`,
  ];
  for (const { box: b } of l.boxes)
    out.push(`${n(b.x0)} ${n(b.y0)} ${n(b.x1 - b.x0)} ${n(b.y1 - b.y0)} re S`);
  // Stroked in one go, so that a stretch two of them share is not drawn twice as dark.
  for (const path of l.links) out.push(path.map((p, i) => `${at(p)} ${i ? 'l' : 'm'}`).join(' '));
  if (l.links.length) out.push('S');
  for (const [p, a, b] of l.heads) out.push(`${at(p)} m ${at(a)} l ${at(b)} l h f`);
  const word = (w: Word) => `1 0 0 -1 ${at(w)} Tm ${pdfString(w.text)} Tj`;
  out.push('BT', `/${font} ${n(l.size)} Tf`, ...l.boxes.map((b) => word(b.sign)));
  for (const c of l.captions) out.push(`/${font} ${n(c.size)} Tf`, word(c));
  out.push('ET', 'Q');
  return out.join('\n');
}
