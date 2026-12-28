import { isSignToken } from '../constants.ts';
import { isCaption, readCaption } from './captions.ts';
import { labelWord, overInk } from './relabel.ts';
import { rowInput, searchInput, spell, textBoxes, turned } from './textBoxes.ts';
import type { Box } from './geometry.ts';
import type { Caption, Turn } from './relabel.ts';
import type { Grey, Reading, Tensor } from './textBoxes.ts';

// ── READING A SCANNED SHEET ──────────────────────────────────────────────────
// Which figure is on it, and which signs it already carries, printed or written
// by hand. The two networks are passed in (components/figures/ocr.worker.ts), so
// what is made of their answers stays testable.

export interface Networks {
  /** How likely each pixel is part of some writing. */
  search: (sheet: Tensor) => Promise<ArrayLike<number>>;
  /** One row of `LETTERS.length + 1` likelihoods per step along the writing. */
  read: (row: Tensor) => Promise<ArrayLike<number>>;
}

export interface SheetReading {
  /** Figure numbers, sorted. */
  figs: string[];
  /** Signs already in the drawing. */
  signs: string[];
  /** Where the figure numbers stand; in parts of the sheet, 0–1 across and down. */
  captions: Caption[];
  /** A page of text rather than a drawing. Nothing was read off it. */
  prose: boolean;
}

/** Longer side of the sheet, in pixels, when looking for captions: large script
 *  is only seen when it is small. */
const CAPTION_SIDES = [360, 420, 480];
/** … and when looking for signs and for captions in small print. */
const SIGN_SIDE = 800;
/** Running text from which a page is no drawing: its long lines put end to end,
 *  in line heights. */
const PROSE = 1200;
/** The same for a page without a caption: the last lines of the claims. */
const SHORT_PROSE = 120;
/** How sure a reading must be to count as a sign: a wrong one would hide that the
 *  sign is missing, one not seen only leaves it on the list. */
const SURE = 0.9;

/** A caption opens its line within this many line heights ("Figure 12A"); a sign
 *  is over within the second. */
const CAPTION_WIDE = 6.5;
const SIGN_WIDE = 4;

interface Found {
  /** As cut out for this reading. */
  box: Box;
  /** The writing as the detector saw it, whatever follows the number included. */
  line: Box;
  /** The part of it that is the caption. */
  its: Box;
  text: string;
  figs: string[];
  sure: number;
}

const wide = (b: Box) => (b.x1 - b.x0) / (b.y1 - b.y0);
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
/** How much of the smaller of two boxes lies in the other. */
const shared = (a: Box, b: Box) =>
  area({
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  }) / Math.min(area(a), area(b));
const same = (a: Box, b: Box) =>
  shared(a, b) > 0.8 && area(a) < 2 * area(b) && area(b) < 2 * area(a);
const clashes = (b: Box, others: { box: Box }[]) => others.some((o) => shared(b, o.box) > 0.3);

/** One reading for every spot, in reading order. A caption is read several times
 *  over, each time cut out a little differently, and those readings vote. */
function elect(found: Found[]): Found[] {
  const kept: Found[] = [];
  const spots = [...found].sort((a, b) => b.sure - a.sure);
  while (spots.length) {
    const [top] = spots;
    if (!top) break;
    const votes = new Map<string, { sum: number; best: Found }>();
    for (let i = spots.length - 1; i >= 0; i--) {
      const c = spots[i];
      if (!c || (c !== top && !clashes(c.box, [top]))) continue;
      spots.splice(i, 1);
      const v = votes.get(c.figs.join());
      votes.set(c.figs.join(), { sum: (v?.sum ?? 0) + c.sure ** 3, best: c });
    }
    const [winner] = [...votes.values()].sort((a, b) => b.sum - a.sum);
    if (winner) kept.push(winner.best);
  }
  return kept.sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
}

/** The ink of the writing in `b`: strokes that go on past its edge are followed a
 *  little way, blank edges cut off. */
function inkIn(g: Grey, b: Box): Box {
  const dark = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) if ((g.data[y * g.w + x] ?? 255) < 160) return true;
    return false;
  };
  const far = Math.round((b.y1 - b.y0) * 0.3);
  let [x0, y0, x1, y1] = [b.x0, b.y0, b.x1, b.y1].map(Math.round) as [
    number,
    number,
    number,
    number,
  ];
  for (let i = 0; i < far && y0 > 0 && dark(x0, y0, x1, y0 + 1); i++) y0--;
  for (let i = 0; i < far && y1 < g.h && dark(x0, y1 - 1, x1, y1); i++) y1++;
  for (let i = 0; i < far && x0 > 0 && dark(x0, y0, x0 + 1, y1); i++) x0--;
  for (let i = 0; i < far && x1 < g.w && dark(x1 - 1, y0, x1, y1); i++) x1++;
  while (y1 - y0 > 1 && !dark(x0, y0, x1, y0 + 1)) y0++;
  while (y1 - y0 > 1 && !dark(x0, y1 - 1, x1, y1)) y1--;
  while (x1 - x0 > 1 && !dark(x0, y0, x0 + 1, y1)) x0++;
  while (x1 - x0 > 1 && !dark(x1 - 1, y0, x1, y1)) x1--;
  return { x0, y0, x1, y1 };
}

/** A box on a sheet that was `quarters` times turned, in parts of the sheet as it was. */
function unturned(b: Box, g: Grey, quarters: number): Box {
  let [w, h] = [g.w, g.h];
  for (let i = 0; i < quarters; i++) {
    b = { x0: b.y0, x1: b.y1, y0: w - b.x1, y1: w - b.x0 };
    [w, h] = [h, w];
  }
  return { x0: b.x0 / w, y0: b.y0 / h, x1: b.x1 / w, y1: b.y1 / h };
}

/** What follows a figure number and belongs to it: "(PRIOR ART)". */
const NOTE = /\d[a-h]?\W{0,2}(\([^()]+\))\W*$/i;

export async function readSheet(sheet: Grey, net: Networks): Promise<SheetReading> {
  const search = async (g: Grey, side: number) => {
    const s = searchInput(g, side);
    return textBoxes(await net.search(s), s.w, s.h, g);
  };
  /** Read one place, the opening `b` of a line: a caption, or what else it says. */
  const read = async (
    g: Grey,
    b: Box,
    line: Box
  ): Promise<{ caption: Found | null; said: Reading }> => {
    const said = spell(await net.read(rowInput(g, b)));
    if (!isCaption(said.text)) return { caption: null, said };
    const figs = readCaption(said.text, said.digits);
    // The number may stand further on, or go on: look at more of the row, and
    // prefer what that says unless it is less sure or less complete.
    const h = b.y1 - b.y0;
    const box = { ...b, x0: b.x0 - h * 0.4, x1: b.x1 + h * (figs.length ? 0.8 : 2.5) };
    const more = spell(await net.read(rowInput(g, box)));
    const its = readCaption(more.text, more.digits);
    if (its.length && (its.join().length > figs.join().length || more.sure > said.sure))
      return {
        caption: { box, line, its: box, text: more.text, figs: its, sure: more.sure },
        said,
      };
    const caption = { box: b, line, its: b, text: said.text, figs, sure: said.sure };
    return { caption: figs.length ? caption : null, said };
  };

  /** Where a caption stands, and how it is worded. */
  const place = async (g: Grey, c: Found): Promise<Omit<Caption, 'of'>> => {
    let text = `${labelWord(c.text)} #`;
    let box = c.its;
    const cut = wide(c.line) > CAPTION_WIDE;
    const all = cut ? spell(await net.read(rowInput(g, c.line))) : c;
    const note = all.sure > SURE && NOTE.exec(all.text)?.[1];
    if (note) [text, box] = [`${text} ${note}`, cut ? c.line : c.its];
    const quarters = [0, 1, 3][turns.indexOf(g)] ?? 0;
    const turn = ((360 - quarters * 90) % 360) as Turn;
    return { box: unturned(overInk(inkIn(g, box), text), g, quarters), turn, text };
  };

  const upright = sheet;
  const small = await search(upright, SIGN_SIDE);
  const lines = (r: (b: Box) => number) => small.reduce((n, b) => n + (r(b) > 8 ? r(b) : 0), 0);
  const running = Math.max(
    lines(wide),
    lines((b) => 1 / wide(b))
  );
  const none = { figs: [], signs: [], captions: [] };
  const prose = { ...none, prose: true };
  if (running > PROSE) return prose;

  // As it lies first; without a caption, on its side, both ways round — if any
  // writing stands on its side at all.
  const turns = [upright];
  if (small.some((b) => wide(b) < 0.8)) {
    const once = turned(upright);
    turns.push(once, turned(turned(once)));
  }
  let best: { g: Grey; captions: Found[]; sure: number } | null = null;
  for (const g of turns) {
    const found: Found[] = [];
    const done: Box[] = [];
    for (const side of CAPTION_SIDES)
      for (const b of await search(g, side)) {
        if (wide(b) < 0.8 || done.some((d) => same(b, d))) continue;
        const opens = Math.min(b.x1, b.x0 + (b.y1 - b.y0) * CAPTION_WIDE);
        const { caption, said } = await read(g, { ...b, x1: opens }, b);
        if (caption) found.push(caption);
        if ((caption ?? said).sure > SURE) done.push(b);
      }
    // Upside down, "FIG. 2A" passes for a "Fig. 4" somebody scrawled, but for no sure one:
    // 0.84 at the most, where the right way up gives 0.95 and more.
    const sure = Math.max(0, ...found.map((c) => c.sure));
    if (sure > (best?.sure ?? 0)) best = { g, captions: elect(found), sure };
    if (sure > SURE || (best && g === upright)) break;
  }

  const signs = new Set<string>();
  for (const g of best ? [best.g] : turns) {
    const found = best?.captions ?? [];
    for (const b of g === upright ? small : await search(g, SIGN_SIDE)) {
      if (wide(b) < 0.4 || wide(b) > SIGN_WIDE + 2 || clashes(b, found)) continue;
      const { caption, said } = await read(g, b, b);
      if (caption) found.push(caption);
      // The end of a leader line comes along as a dash.
      const sign = said.text.replace(/^[^a-z0-9]+|[^a-z0-9']+$/gi, '');
      if (!caption && wide(b) < SIGN_WIDE && said.sure >= SURE && isSignToken(sign))
        signs.add(sign);
    }
    if (!best && !found.length) continue;
    const elected = elect(found);
    const byNumber = (a: string, b: string) =>
      parseInt(a, 10) - parseInt(b, 10) || (a < b ? -1 : 1);
    const figs = [...new Set(elected.flatMap((c) => c.figs))].sort(byNumber);
    const captions: Caption[] = [];
    for (const c of elected)
      captions.push({ ...(await place(g, c)), of: c.figs.map((f) => figs.indexOf(f)) });
    return { figs, signs: [...signs], captions, prose: false };
  }
  return running > SHORT_PROSE ? prose : { ...none, signs: [...signs], prose: false };
}
