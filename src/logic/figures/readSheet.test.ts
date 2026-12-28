import { describe, it, expect } from 'vitest';
import { readSheet } from './readSheet.ts';
import { LETTERS, rowInput, searchInput, spell, textBoxes, turned } from './textBoxes.ts';
import type { Networks } from './readSheet.ts';
import type { Grey, Tensor } from './textBoxes.ts';

// The networks themselves are measured on real patents, not here. What is tested
// is everything around them, with two stand-ins: writing is a grey block, and its
// shade is what it says.

interface Writing {
  x: number;
  y: number;
  /** Height; the width follows from the text unless given. */
  h: number;
  w?: number;
  says: string;
  sure?: number;
}

const answer = (says: string, sure: number) => {
  const kinds = LETTERS.length + 1;
  const steps = [...says].flatMap((c) => [LETTERS.indexOf(c) + 1, 0]);
  const out = new Float32Array(steps.length * kinds);
  steps.forEach((c, i) => (out[i * kinds + c] = sure));
  return out;
};

const SIDE = 960;
function scene(writing: Writing[]): { sheet: Grey; net: Networks; reads: () => number } {
  const sheet: Grey = { data: new Uint8Array(SIDE * SIDE).fill(255), w: SIDE, h: SIDE };
  writing.forEach((t, i) => {
    const w = t.w ?? t.says.length * t.h * 0.6;
    for (let y = t.y; y < t.y + t.h; y++)
      sheet.data.fill(i * 10, y * SIDE + t.x, y * SIDE + t.x + Math.round(w));
  });
  const LIGHT = 0.7;
  let reads = 0;
  return {
    sheet,
    reads: () => reads,
    net: {
      search: async ({ data, w, h }) =>
        Float32Array.from({ length: w * h }, (_, i) =>
          (data[i] ?? 0) * 0.229 + 0.485 < LIGHT ? 0.9 : 0
        ),
      read: async ({ data, w, h }) => {
        reads++;
        const shade = (((data[(h / 2) * w + 24] ?? 1) + 1) * 127.5) / 10;
        const t = writing[Math.round(shade)];
        return answer(t?.says ?? '', t?.sure ?? 0.99);
      },
    },
  };
}
const readScene = (writing: Writing[]) => {
  const { sheet, net } = scene(writing);
  return readSheet(sheet, net);
};

describe('readSheet', () => {
  it('reads the caption and the signs already in the drawing', async () => {
    const r = await readScene([
      { x: 100, y: 100, h: 24, says: '10' },
      { x: 500, y: 300, h: 24, says: '12a' },
      { x: 400, y: 850, h: 48, says: 'FIG. 3' },
    ]);
    expect(r).toMatchObject({ figs: ['3'], signs: ['10', '12a'], prose: false });
  });

  it('takes several figures on one sheet, in order', async () => {
    const r = await readScene([
      { x: 100, y: 800, h: 48, says: 'Fig. 2B' },
      { x: 100, y: 300, h: 48, says: 'Fig. 2A' },
    ]);
    expect(r.figs).toEqual(['2a', '2b']);
  });

  it('turns a sheet whose caption stands on its side', async () => {
    const { sheet, net } = scene([{ x: 400, y: 850, h: 48, says: 'FIG. 7' }]);
    const onSide = turned(sheet);
    // Upright, a caption on its side says nothing.
    const r = await readSheet(onSide, net);
    expect(r.figs).toEqual(['7']);
  });

  it('says where the caption stands, on a sheet lying on its side too', async () => {
    const at = { x: 400, y: 840, h: 48, w: 180 };
    const { sheet, net } = scene([{ ...at, says: 'FIG. 7' }]);
    const {
      captions: [c],
    } = await readSheet(sheet, net);
    expect(c).toMatchObject({ turn: 0, text: 'FIG. #', of: [0] });
    const px = (v: number) => v * SIDE;
    expect(px(c.box.x0)).toBeLessThan(400);
    expect(px(c.box.x1)).toBeGreaterThan(580);
    expect(px(c.box.y0)).toBeLessThan(840);
    expect(px(c.box.y1)).toBeGreaterThan(888);
    expect(px(c.box.y1 - c.box.y0)).toBeLessThan(48 * 2);
    // Turned clockwise, it stands along the left edge. Which way up is for the real
    // reader to say: this one reads its block of grey either way.
    const {
      captions: [d],
    } = await readSheet(turned(sheet), net);
    expect(d.turn % 180).toBe(90);
    expect(d.box.x0).toBeCloseTo(1 - c.box.y1, 1);
    expect(d.box.y0).toBeCloseTo(c.box.x0, 1);
  });

  it('reads a sheet on its side the right way up, though upside down it says something too', async () => {
    // Read from its other end, the same writing is another figure's.
    const { sheet, net } = scene([
      { x: 400, y: 850, h: 48, w: 120, says: 'FIG. 2A' },
      { x: 520, y: 850, h: 48, w: 120, says: 'FIGA', sure: 0.8 },
    ]);
    const once = turned(sheet);
    for (const [g, turn] of [
      [once, 90],
      [turned(turned(once)), 270],
    ] as const) {
      const { figs, captions } = await readSheet(g, net);
      expect(figs).toEqual(['2a']);
      expect(captions[0].turn).toBe(turn);
    }
  });

  it('keeps a note that belongs to the caption, and which figure each one names', async () => {
    const { captions } = await readScene([
      { x: 100, y: 800, h: 48, w: 260, says: 'Fig. 2B (Prior Art)' },
      { x: 100, y: 300, h: 48, says: 'Fig. 2A' },
    ]);
    expect(captions.map((c) => [c.text, c.of])).toEqual([
      ['Fig. #', [0]],
      ['Fig. # (Prior Art)', [1]],
    ]);
  });

  it('keeps a sign it is not sure of off the list of what is there', async () => {
    const r = await readScene([
      { x: 100, y: 100, h: 24, says: '10', sure: 0.7 },
      { x: 400, y: 850, h: 48, says: 'FIG. 3' },
    ]);
    expect(r.signs).toEqual([]);
  });

  it('knows a page of text by its long lines, and reads none of it', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => ({
      x: 40,
      y: 20 + i * 23,
      h: 8,
      w: 880,
      says: 'FIG. 1 shows',
    }));
    const { sheet, net, reads } = scene(lines);
    expect(await readSheet(sheet, net)).toEqual({
      figs: [],
      signs: [],
      captions: [],
      prose: true,
    });
    expect(reads()).toBe(0);
  });

  it('takes the few last lines of a text for text, unless there is a caption', async () => {
    const lines = Array.from({ length: 12 }, (_, i) => ({
      x: 40,
      y: 40 + i * 40,
      h: 14,
      w: 880,
      says: 'as claimed',
    }));
    expect((await readScene(lines)).prose).toBe(true);
    const r = await readScene([...lines, { x: 400, y: 850, h: 48, says: 'FIG. 3' }]);
    expect(r).toMatchObject({ prose: false, figs: ['3'] });
  });

  it('reads past the end of a leader line', async () => {
    const r = await readScene([
      { x: 100, y: 100, h: 24, says: '-16' },
      { x: 400, y: 850, h: 48, says: 'FIG. 3' },
    ]);
    expect(r.signs).toEqual(['16']);
  });

  it('finds nothing on a blank sheet', async () => {
    expect(await readScene([])).toEqual({ figs: [], signs: [], captions: [], prose: false });
  });
});

describe('textBoxes and what goes in and out of the networks', () => {
  const sheet: Grey = { data: new Uint8Array(200 * 100).fill(255), w: 200, h: 100 };

  it('sizes the search picture in steps the detector takes, and never enlarges', () => {
    const s = searchInput({ data: new Uint8Array(1000 * 500), w: 1000, h: 500 }, 360);
    expect([s.w, s.h]).toEqual([352, 192]);
    expect(s.data).toHaveLength(352 * 192 * 3);
    expect(searchInput(sheet, 800).w).toBe(192);
  });

  it('gives one box per patch, grown and in the pixels of the sheet', () => {
    const map = new Float32Array(100 * 50);
    for (let y = 20; y < 26; y++) map.fill(0.9, y * 100 + 30, y * 100 + 50);
    map[0] = 0.9; // a speck
    const [box, ...rest] = textBoxes(map, 100, 50, sheet);
    expect(rest).toEqual([]);
    expect(box.x0).toBeLessThan(60);
    expect(box.x0).toBeGreaterThan(40);
    expect(box.y1).toBeGreaterThan(52);
    expect(box.y1).toBeLessThan(66);
  });

  it('cuts a row out at the height the reader takes, padded to a square', () => {
    const r: Tensor = rowInput(sheet, { x0: 10, y0: 10, x1: 20, y1: 40 });
    expect([r.w, r.h]).toEqual([48, 48]);
    expect(rowInput(sheet, { x0: 0, y0: 0, x1: 200, y1: 10 }).w).toBe(640);
  });

  it('turns clockwise: the top left goes to the top right', () => {
    expect([...turned({ data: Uint8Array.of(1, 2, 3, 4, 5, 6), w: 3, h: 2 }).data]).toEqual([
      4, 1, 5, 2, 6, 3,
    ]);
  });

  it('spells an answer, with the likeliest digit for every letter', () => {
    const kinds = LETTERS.length + 1;
    const a = answer('I', 0.8);
    a[LETTERS.indexOf('1') + 1] = 0.1;
    // The same letter twice in a row is one letter, held for two steps.
    const twice = Float32Array.of(...a.slice(0, kinds), ...a);
    expect(spell(twice)).toMatchObject({ text: 'I', digits: '1' });
    expect(spell(twice).sure).toBeCloseTo(0.8);
    expect(spell(new Float32Array(0))).toEqual({ text: '', digits: '', sure: 0 });
  });
});
