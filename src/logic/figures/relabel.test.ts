import { describe, it, expect } from 'vitest';
import { CAP, textWidth } from './geometry.ts';
import {
  captionsIn,
  labelWord,
  layoutPatch,
  overInk,
  patchAt,
  patchText,
  retype,
} from './relabel.ts';
import type { Patch, Run } from './relabel.ts';

const run = (str: string, x = 200, y = 700, over: Partial<Run> = {}): Run => ({
  str,
  x,
  y,
  turn: 0,
  size: 20,
  width: textWidth(str, 20),
  ...over,
});
const patch = (over: Partial<Patch> = {}): Patch => ({
  id: 1,
  box: { x0: 100, y0: 100, x1: 200, y1: 125 },
  turn: 0,
  text: 'Fig. #',
  ...over,
});

describe('captionsIn', () => {
  it('finds the label with its wording and which of the figures it names', () => {
    const [c, ...more] = captionsIn([run('10', 50, 50), run('FIG. 2B (PRIOR ART)')], ['2a', '2b']);
    expect(more).toEqual([]);
    expect(c).toMatchObject({ text: 'FIG. # (PRIOR ART)', of: [1], turn: 0 });
    // Covers the capitals and what reaches below the line.
    expect(c.box.y0).toBeLessThan(700 - 20 * CAP);
    expect(c.box.y1).toBeGreaterThan(700 + 20 * 0.2);
    expect(c.box.x0).toBeLessThan(200);
    expect(c.box.x1).toBeGreaterThan(200 + textWidth('FIG. 2B (PRIOR ART)', 20));
  });

  it('joins the pieces a file sets it in, and not what stands elsewhere', () => {
    const w = textWidth('Fig.', 20);
    expect(captionsIn([run('Fig.'), run('3', 200 + w + 6)], ['3'])[0]).toMatchObject({
      text: 'Fig. #',
      of: [0],
    });
    expect(captionsIn([run('Fig.'), run(' ', 200 + w), run('3', 206 + w)], ['3'])).toHaveLength(1);
    expect(captionsIn([run('Fig.'), run('3', 400)], ['3'])).toEqual([]);
    expect(captionsIn([run('Fig.'), run('3', 200 + w, 740)], ['3'])).toEqual([]);
  });

  it('reads along whichever way the writing runs', () => {
    // Bottom to top, as on a sheet that is to be read from the right.
    const [c] = captionsIn(
      [run('Fig.', 500, 400, { turn: 270 }), run('3', 500, 355, { turn: 270 })],
      ['3']
    );
    expect(c.turn).toBe(270);
    expect(c.box.x0).toBeLessThan(500 - 20 * CAP);
    expect(c.box.x1).toBeGreaterThan(504);
    expect(c.box.y1).toBeGreaterThan(400);
    expect(c.box.y0).toBeLessThan(355 - 11);
  });

  it('takes no sentence and no other word for one', () => {
    expect(captionsIn([run('Fig. 1 shows a device 10 with a housing 12')], ['1'])).toEqual([]);
    expect(captionsIn([run('Figs'), run('See Fig. 1', 200, 90), run('12', 1, 1)], ['1'])).toEqual(
      []
    );
  });
});

describe('patchText', () => {
  it('writes letters the way the label is written', () => {
    expect(patchText('2a', { text: 'FIG. #' })).toBe('FIG. 2A');
    expect(patchText('2a', { text: 'Fig. #' })).toBe('Fig. 2a');
    expect(patchText('2a, 2b', { text: 'Figs. #' })).toBe('Figs. 2a, 2b');
    expect(patchText('2a, 2b', { text: 'Fig. #', of: [1] })).toBe('Fig. 2b');
  });

  it('shows what there is when the sheet has fewer numbers than before, and keeps to the font', () => {
    expect(patchText('7', { text: 'Fig. #', of: [1] })).toBe('Fig. 7');
    expect(patchText('', { text: 'Fig. #' })).toBe('Fig.');
    expect(patchText('1–3', { text: 'Fig. # ✂' })).toBe('Fig. 1-3');
  });
});

describe('retype', () => {
  it('takes a figure label for the number of the figure, and the rest as it is', () => {
    expect(retype('1', {}, 'FIG. 4a')).toEqual({ figs: '4a', text: 'FIG. #' });
    expect(retype('1', {}, 'Abb. 2, 3 (Stand der Technik)')).toEqual({
      figs: '2, 3',
      text: 'Abb. # (Stand der Technik)',
    });
    expect(retype('1, 2', { of: [1] }, 'Fig. 5')).toEqual({ figs: '1, 5', text: 'Fig. #' });
  });

  it('leaves the numbers alone for anything else', () => {
    for (const s of ['Prior Art', '2/7', '', 'Figur', '12'])
      expect(retype('1', {}, s)).toEqual({ figs: '1', text: s });
    expect(retype('1, 2', { of: [1] }, 'Figs. 5, 6')).toEqual({ figs: '1, 2', text: 'Figs. 5, 6' });
  });
});

describe('layoutPatch', () => {
  it('sizes the writing by the height of the box, across which it runs', () => {
    expect(layoutPatch('1', patch())).toMatchObject({ size: 20, at: { x: 150, y: 112.5 } });
    const upright = patch({ turn: 90, box: { x0: 100, y0: 100, x1: 125, y1: 200 } });
    expect(layoutPatch('1', upright).size).toBe(20);
  });

  it('grows to both sides where the text needs it, and never shrinks', () => {
    const tight = patch({ box: { x0: 140, y0: 100, x1: 160, y1: 125 } });
    const { box } = layoutPatch('12', tight);
    expect(box.x1 - box.x0).toBeGreaterThan(textWidth('Fig. 12', 20));
    expect((box.x0 + box.x1) / 2).toBe(150);
    expect(layoutPatch('12', patch({ text: '' })).box).toEqual(patch().box);
  });
});

describe('patchAt', () => {
  it('makes a label larger than the signs where the sheet was clicked', () => {
    const p = patchAt({ x: 300, y: 700 }, 14, 'Fig. #');
    expect(layoutPatch('1', { ...p, id: 1 }).size).toBeGreaterThan(14);
  });

  it('writes upwards in a box drawn upright', () => {
    expect(patchAt({ x0: 0, y0: 0, x1: 20, y1: 90 }, 14, '').turn).toBe(270);
    expect(patchAt({ x0: 0, y0: 0, x1: 90, y1: 20 }, 14, '').turn).toBe(0);
  });
});

describe('labels read off a scan', () => {
  it('keep their word, however it was read', () => {
    expect(['FIG.3', 'Fic.1', 'Figure 2', 'FIGUR 2', 'Abb 4', 'fig 1'].map(labelWord)).toEqual([
      'FIG.',
      'Fig.',
      'Figure',
      'FIGUR',
      'Abb.',
      'Fig.',
    ]);
  });

  it('are covered whole, and come out as large as they were', () => {
    const ink = { x0: 100, y0: 100, x1: 160, y1: 120 };
    for (const text of ['FIG. #', 'Fig. #']) {
      const b = overInk(ink, text);
      expect(b.x0).toBeLessThan(100);
      expect(b.y0).toBeLessThan(100);
      expect(b.x1).toBeGreaterThan(160);
      expect(b.y1).toBeGreaterThan(120);
    }
    const { size } = layoutPatch('1', patch({ box: overInk(ink, 'FIG. #'), text: 'FIG. #' }));
    expect(size * CAP).toBeCloseTo(20, 0);
  });
});
