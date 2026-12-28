import { figNumbers, NUM, SEP } from './figureRefs.ts';
import { CAP, printable, textWidth } from './geometry.ts';
import type { Box, Pt } from './geometry.ts';

// ── A NEW LABEL OVER THE PRINTED ONE ─────────────────────────────────────────
// Drawings put together from several files, or into another order, still say
// "FIG. 3" where Fig. 1 is wanted. The drawing itself is not touched: a white box
// with the new label is glued over the old one, as it is done on paper.
//
// Its text is kept with a # where the figure number goes, so the label follows the
// number of its sheet instead of being a second place to change it.

/** Which way the writing runs, in degrees clockwise: drawings lie on their side. */
export type Turn = 0 | 90 | 180 | 270;

/** A figure label printed on a sheet. */
export interface Caption {
  /** What has to be covered to hide it, with room for its successor. */
  box: Box;
  turn: Turn;
  /** "FIG. #", "Fig. # (Prior Art)". */
  text: string;
  /** Which of the sheet's figure numbers it gives, counted from 0. */
  of: number[];
}

/** A white box with writing on it. */
export interface Patch extends Omit<Caption, 'of'> {
  id: number;
  /** Absent: all the numbers of its sheet. */
  of?: number[];
}
export type NewPatch = Omit<Patch, 'id'>;

/** Height of a box in font sizes: its height is what sets the size of its text. */
const LINE = 1.25;
/** Blank left and right of the writing, together. */
const SIDE = 0.4;
/** How far a "g" or a bracket reaches below the line. */
const DROP = 0.21;

/** Right and down, as writing turned that way sees them. */
export const along = (turn: Turn): Pt =>
  turn % 180 ? { x: 0, y: turn === 90 ? 1 : -1 } : { x: turn ? -1 : 1, y: 0 };
export const across = (turn: Turn): Pt => along(((turn + 90) % 360) as Turn);

const boxAt = (c: Pt, turn: Turn, long: number, high: number): Box => {
  const [w, h] = turn % 180 ? [high, long] : [long, high];
  return { x0: c.x - w / 2, y0: c.y - h / 2, x1: c.x + w / 2, y1: c.y + h / 2 };
};
const whole = (of: number[] | undefined, all: string[]) => !of || of.length >= all.length;

/** What a label says on a sheet with the figure numbers `figs`. */
export function patchText(figs: string, p: Pick<Patch, 'text' | 'of'>): string {
  const all = figNumbers(figs);
  const its = whole(p.of, all) ? figs : (p.of ?? []).flatMap((i) => all[i] ?? []).join(', ');
  // "FIG. 2A", but "Fig. 2a".
  const capitals = /^[^a-z]*[A-Z][^a-z]*#/.test(p.text);
  return printable(p.text.replace('#', () => (capitals ? its.toUpperCase() : its)));
}

export interface PatchLayout {
  box: Box;
  /** Middle of the capitals, which is that of the box. */
  at: Pt;
  size: number;
  turn: Turn;
  text: string;
}

/** The one layout of a label, for the screen and for the PDF. Where the writing
 *  needs more room than the box has, the box grows to both sides. */
export function layoutPatch(figs: string, p: Patch): PatchLayout {
  const { box: b, turn } = p;
  const at = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  const [long, high] = turn % 180 ? [b.y1 - b.y0, b.x1 - b.x0] : [b.x1 - b.x0, b.y1 - b.y0];
  const size = high / LINE;
  const text = patchText(figs, p);
  const wants = text ? textWidth(text, size) + size * SIDE : 0;
  return { box: boxAt(at, turn, Math.max(long, wants), high), at, size, turn, text };
}

/** A label written by hand: what looks like one sets the figure number as well, and
 *  anything else is just written there ("Prior Art", or nothing at all). */
const LABEL = new RegExp(
  `^(\\s*(?:fig|abb)[a-z]*\\.?\\s*)(${NUM}(?:${SEP}${NUM})*)(?![\\p{L}\\d])(.*)$`,
  'iu'
);
export function retype(
  figs: string,
  p: Pick<Patch, 'of'>,
  typed: string
): { figs: string; text: string } {
  const plain = typed.replace(/#/g, '');
  const [, word, numbers, rest] = LABEL.exec(plain) ?? [];
  if (word === undefined || !numbers) return { figs, text: plain };
  const text = `${word}#${rest}`;
  const all = figNumbers(figs);
  if (whole(p.of, all)) return { figs: numbers, text };
  const its = figNumbers(numbers);
  if (its.length !== p.of?.length) return { figs, text: plain };
  p.of.forEach((i, n) => (all[i] = its[n] ?? ''));
  return { figs: all.join(', '), text };
}

/** A label where none is printed, or none was found: over the box that was drawn,
 *  or around the point that was clicked, larger than the signs as 37 CFR
 *  1.84(u)(2) wants it. */
export function patchAt(where: Box | Pt, signs: number, text: string, of?: number[]): NewPatch {
  if ('x' in where) {
    const high = signs * 1.4 * LINE;
    return { box: boxAt(where, 0, high, high), turn: 0, text, of };
  }
  const upright = where.y1 - where.y0 > 1.5 * (where.x1 - where.x0);
  return { box: where, turn: upright ? 270 : 0, text, of };
}

// ── Finding the printed ones ─────────────────────────────────────────────────

/** A piece of a page's own text, set on a line from `x`, `y`. */
export interface Run {
  str: string;
  x: number;
  y: number;
  turn: Turn;
  size: number;
  width: number;
}

/** Longer than this it is a sentence that happens to open with "Fig. 1". */
const LONGEST = 40;

/** The figure labels in the text of a page showing the figures `figs`. */
export function captionsIn(runs: Run[], figs: string[]): Caption[] {
  // "FIG." and "3" may well be two pieces.
  const lines: Run[] = [];
  for (const r of runs) {
    const last = lines[lines.length - 1];
    if (last && last.turn === r.turn && Math.abs(last.size - r.size) < r.size * 0.2) {
      const [d, u] = [along(r.turn), across(r.turn)];
      const [dx, dy] = [r.x - last.x, r.y - last.y];
      const gap = dx * d.x + dy * d.y - last.width;
      if (Math.abs(gap) < r.size && Math.abs(dx * u.x + dy * u.y) < r.size * 0.3) {
        last.str += (gap > r.size * 0.15 && !/^\s|\s$/.test(last.str + r.str) ? ' ' : '') + r.str;
        last.width += gap + r.width;
        continue;
      }
    }
    if (r.str.trim()) lines.push({ ...r });
  }
  return lines.flatMap((r) => {
    const m = r.str.length <= LONGEST ? LABEL.exec(r.str.trim()) : null;
    if (!m) return [];
    const [d, down] = [along(r.turn), across(r.turn)];
    const [long, up] = [r.width / 2, (r.size * CAP) / 2];
    const middle = { x: r.x + d.x * long - down.x * up, y: r.y + d.y * long - down.y * up };
    const of = figNumbers(m[2] ?? '').map((f) => figs.indexOf(f));
    return {
      box: boxAt(middle, r.turn, r.width + r.size * SIDE, r.size * LINE),
      turn: r.turn,
      text: `${m[1]}#${m[3]}`,
      of: of.filter((i) => i >= 0),
    };
  });
}

/** The word a caption opens with, however a pen or a reader left it. */
export function labelWord(read: string): string {
  const word = /^\W*(fig(?:ure|ur)?|abb(?:ildung)?)/i.exec(read)?.[1] ?? 'Fig';
  const rest = word.slice(1);
  const cased = /[A-Z]/.test(rest) ? rest.toUpperCase() : rest;
  return `${word.charAt(0).toUpperCase()}${cased}${word.length > 3 ? '' : '.'}`;
}

/** The box for a label whose ink fills `ink`, the writing running level. */
export function overInk(ink: Box, text: string): Box {
  const high = ink.y1 - ink.y0;
  const size = high / (/[gjpqy()]/.test(text) ? CAP + DROP : CAP);
  const middle = ink.y0 + (size * CAP) / 2;
  const half = Math.max((size * LINE) / 2, ink.y1 - middle + high * 0.05);
  const side = (size * SIDE) / 2;
  return { x0: ink.x0 - side, x1: ink.x1 + side, y0: middle - half, y1: middle + half };
}
