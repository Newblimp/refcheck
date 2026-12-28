import { describe, it, expect } from 'vitest';
import {
  arrange,
  caption,
  chartFigs,
  follows,
  insertAfter,
  layoutFlow,
  nextSign,
  parseAfter,
  removeStep,
  setAfter,
  setSign,
  signAfter,
  stepSigns,
  stepsInText,
  toRoman,
  withSigns,
} from './flow.ts';
import { textSigns } from './check.ts';
import { A4, usable } from './imageSheet.ts';
import { extractData } from '../extract.ts';
import { romanToInt } from '../constants.ts';
import type { FlowLayout, Step } from './flow.ts';
import type { Lang } from '../constants.ts';
import type { Box, Pt } from './geometry.ts';

/** Steps with ids 1, 2, …; an entry is what the step follows, null for the usual. */
const flow = (...after: (number[] | null)[]): Step[] =>
  after.map((a, i) => (a ? { id: i + 1, after: a } : { id: i + 1 }));
const plain = (n: number) => flow(...Array<null>(n).fill(null));
const sheet = (charts: Step[][], { arrows = true, figs = '3', size = 14 } = {}) =>
  layoutFlow({ flow: { charts, arrows }, figs, ...A4 }, size);
const chart = (steps: Step[], how = {}) => sheet([steps], how);
/** The same steps with other ids, as the second flowchart of a sheet has them. */
const second = (steps: Step[]): Step[] =>
  steps.map((s) => ({
    ...s,
    id: s.id + 100,
    ...(s.after ? { after: s.after.map((x) => x + 100) } : {}),
  }));

describe('numerals', () => {
  it('writes Roman numerals as they are read', () => {
    for (const n of [1, 4, 9, 14, 40, 49, 90, 400, 999, 1994])
      expect(romanToInt(toRoman(n))).toBe(n);
  });

  it('counts on from whatever a step is called', () => {
    expect(['III', 'VIII', 'II.1', 'II.9', '10'].map(nextSign)).toEqual([
      'IV',
      'IX',
      'II.2',
      'II.10',
      '11',
    ]);
    expect(stepSigns(plain(4))).toEqual(['I', 'II', 'III', 'IV']);
  });

  it('remembers a numeral only where counting would not arrive at it', () => {
    const steps = withSigns(plain(4), ['I', 'II', 'II.1', 'II.2']);
    expect(steps.map((s) => s.sign)).toEqual([undefined, undefined, 'II.1', undefined]);
    expect(stepSigns(steps)).toEqual(['I', 'II', 'II.1', 'II.2']);
  });

  it('counts on from a numeral set by hand, and forgets it when emptied', () => {
    const set = setSign(plain(3), 2, 'V');
    expect(stepSigns(set)).toEqual(['I', 'V', 'VI']);
    expect(setSign(set, 2, null)).toEqual(plain(3));
  });

  it('carries on in a further flowchart, so that no numeral stands for two steps', () => {
    expect(signAfter([])).toBe('I');
    const other = withSigns(plain(2), ['V', 'V.1']);
    expect(signAfter([other, plain(3)])).toBe('VI');
  });
});

describe('stepsInText', () => {
  const steps = (text: string, lang: Lang) =>
    stepsInText(text, textSigns(extractData(text, lang, {}, true, false), null, '').signs);

  it('finds the numerals behind a term and those behind "step"', () => {
    expect(
      steps('The method comprises providing I a substrate 10, heating (II) it, and step IV.', 'en')
    ).toEqual(['I', 'II', 'IV']);
    expect(steps('Die Schritte I, II und III folgen auf Schritt IV.1.', 'de')).toEqual([
      'I',
      'II',
      'III',
      'IV.1',
    ]);
  });

  it('takes no word and no Arabic sign for one', () => {
    expect(steps('In step In a housing 12 is mixed. Step 3 is next.', 'en')).toEqual([]);
  });
});

describe('which step follows which', () => {
  it('is the one before, unless the drafter says otherwise', () => {
    expect(follows(flow(null, null, [1], [2, 3]))).toEqual([[], [1], [1], [2, 3]]);
  });

  it('reads numerals, a dash for none and nothing for the usual', () => {
    const steps = plain(4);
    expect(parseAfter(steps, 4, 'III, I')).toEqual([1, 3]);
    expect(parseAfter(steps, 4, 'i und iii')).toEqual([1, 3]);
    expect(parseAfter(steps, 2, 'IV')).toEqual([4]); // a repetition
    expect(parseAfter(steps, 2, '–')).toEqual([]);
    expect(parseAfter(steps, 2, ' ')).toBeNull();
  });

  it('takes neither a step there is not nor the step itself', () => {
    expect(parseAfter(plain(3), 2, 'IX')).toBeUndefined();
    expect(parseAfter(plain(3), 2, 'II')).toBeUndefined();
    expect(parseAfter(plain(3), 2, ',')).toBeUndefined();
  });

  it('keeps nothing that is so anyway', () => {
    expect(setAfter(plain(3), 2, [1])).toEqual(plain(3));
    expect(setAfter(plain(3), 1, [])).toEqual(plain(3));
    expect(setAfter(flow(null, null, [1]), 3, null)).toEqual(plain(3));
  });

  it('puts a step in between', () => {
    const steps = insertAfter(plain(3), 1, [{ id: 9 }]);
    expect(follows(steps)).toEqual([[], [1], [9], [2]]);
  });

  it('closes the gap a removed step leaves', () => {
    // 4 followed the branches 2 and 3, and 2 repeats after 4.
    const steps = flow(null, [1, 4], [1], [2, 3]);
    const rest = removeStep(steps, 3);
    expect(rest.map((s) => s.id)).toEqual([1, 2, 4]);
    expect(follows(rest)).toEqual([[], [1, 4], [1, 2]]);
    // Never a step that follows itself.
    expect(follows(removeStep(steps, 2))[2]).toEqual([1, 3]);
  });

  it('leaves the numeral a chart starts with to the next step', () => {
    expect(stepSigns(removeStep(withSigns(plain(3), ['V', 'VI', 'VII']), 1))).toEqual(['V', 'VI']);
  });
});

describe('chartFigs', () => {
  it('gives each flowchart its own of the numbers on the sheet', () => {
    expect(chartFigs('3, 4', 2)).toEqual(['3', '4']);
    expect(chartFigs('3a und 3b', 2)).toEqual(['3a', '3b']);
    // One flowchart keeps whatever the drafter wrote.
    expect(chartFigs('3a–3c', 1)).toEqual(['3a–3c']);
    expect(chartFigs('3, 4, 5', 2)).toEqual(['3', '4, 5']);
  });

  it('counts on where a number is missing, past those that are taken', () => {
    expect(chartFigs('3', 2)).toEqual(['3', '4']);
    expect(chartFigs('3a', 2)).toEqual(['3a', '3b']);
    expect(chartFigs('3', 2, new Set(['4', '5']))).toEqual(['3', '6']);
    expect(chartFigs('', 2)).toEqual(['', '']);
  });
});

describe('arrange', () => {
  it('puts a step below all it follows, and branches side by side', () => {
    const a = arrange(flow(null, null, [1], [2, 3]));
    expect(a.places.map((p) => p.row)).toEqual([0, 1, 1, 2]);
    expect(a.places.map((p) => p.x)).toEqual([0, -0.5, 0.5, 0]);
    expect(a.lanes).toEqual([]);
  });

  it('passes a skipped step on the right and leads back on the left', () => {
    const a = arrange(flow(null, [1, 3], null, [1, 3]));
    expect(a.lanes).toMatchObject([
      { from: 2, to: 1, side: -1, lane: 0 },
      { from: 0, to: 3, side: 1, lane: 0 },
    ]);
  });

  it('gives lines that pass each other a lane each', () => {
    const a = arrange(flow(null, null, [1, 2], [1, 2, 3], [1, 4]));
    const right = a.lanes.filter((l) => l.side === 1);
    expect(new Set(right.map((l) => l.lane)).size).toBe(right.length);
  });
});

// ── What is drawn ────────────────────────────────────────────────────────────

/** Whether the piece from `p` to `q` runs through the inside of a box. */
function through(p: Pt, q: Pt, b: Box): boolean {
  for (let i = 0; i <= 40; i++) {
    const [x, y] = [p.x + ((q.x - p.x) * i) / 40, p.y + ((q.y - p.y) * i) / 40];
    if (x > b.x0 + 0.1 && x < b.x1 - 0.1 && y > b.y0 + 0.1 && y < b.y1 - 0.1) return true;
  }
  return false;
}
const crossings = (l: FlowLayout) =>
  l.links.flatMap((path) =>
    path
      .slice(1)
      .flatMap((q, i) => l.boxes.filter(({ box }) => through(path[i], q, box)).map((b) => b.id))
  );
const overlaps = (l: FlowLayout) =>
  l.boxes.some(({ box: a }, i) =>
    l.boxes
      .slice(i + 1)
      .some(({ box: b }) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1)
  );

describe('layoutFlow', () => {
  it('draws a box per step with its numeral in the middle, and nothing else in it', () => {
    const l = chart(plain(3));
    expect(l.boxes.map((b) => b.sign.text)).toEqual(['I', 'II', 'III']);
    for (const { box, sign } of l.boxes) {
      expect(sign.x).toBeGreaterThan(box.x0);
      expect(sign.y).toBeGreaterThan(box.y0);
      expect(sign.y).toBeLessThan(box.y1);
    }
    expect(l.links).toHaveLength(2);
  });

  it('joins them with arrows or with plain lines that reach the box', () => {
    const steps = plain(2);
    const [with_, without] = [chart(steps), chart(steps, { arrows: false })];
    expect(with_.heads).toHaveLength(1);
    expect(with_.heads[0][0].y).toBeCloseTo(with_.boxes[1].box.y0);
    expect(without.heads).toEqual([]);
    expect(without.links[0][1].y).toBeCloseTo(without.boxes[1].box.y0);
    expect(without.boxes).toEqual(with_.boxes);
  });

  it('writes the figure number below, larger than the numerals', () => {
    const l = chart(plain(3), { figs: '7' });
    expect(l.captions.map((c) => c.text)).toEqual(['Fig. 7']);
    expect(l.captions[0].size).toBeGreaterThan(l.size);
    expect(l.captions[0].y).toBeGreaterThan(l.boxes[2].box.y1);
    expect(chart(plain(3), { figs: '' }).captions).toEqual([]);
  });

  it('captions only with characters the embedded font has', () => {
    expect(caption('3a–3c')).toBe('Fig. 3a-3c');
    expect(caption(' 4 → ')).toBe('Fig. 4');
    expect(caption('→')).toBe('');
  });

  it('carries a long sequence on in another column before the type gets smaller', () => {
    const l = chart(plain(30));
    expect(l.size).toBe(14);
    expect(new Set(l.boxes.map((b) => Math.round(b.box.x0))).size).toBe(3);
    expect(crossings(l)).toEqual([]);
    expect(chart(plain(150)).size).toBeLessThan(14);
  });

  it('draws straight across where square lines would not say who goes where', () => {
    // 1 and 2 start; 3 follows both, 4 only the first.
    const l = chart(flow(null, [], [1, 2], [1]), { arrows: false });
    expect(l.links.every((path) => path.length === 2)).toBe(true);
  });

  it('never runs a line through a box, whatever follows what', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const { x0, x1, y0, y1 } = usable(A4.w, A4.h);
    for (let round = 0; round < 300; round++) {
      const n = 2 + random(9);
      const steps = flow(
        ...Array.from({ length: n }, (_, i) =>
          random(3)
            ? null
            : Array.from({ length: random(4) }, () => 1 + random(n)).filter((x) => x !== i + 1)
        )
      );
      const l = chart(steps);
      const what = JSON.stringify(steps);
      expect(crossings(l), what).toEqual([]);
      expect(overlaps(l), what).toBe(false);
      for (const { box } of l.boxes) {
        expect(box.x0, what).toBeGreaterThanOrEqual(x0 - 0.1);
        expect(box.x1, what).toBeLessThanOrEqual(x1 + 0.1);
        expect(box.y0, what).toBeGreaterThanOrEqual(y0 - 0.1);
        expect(box.y1, what).toBeLessThanOrEqual(y1 + 0.1);
      }
      for (const p of l.links.flat()) {
        expect(p.x, what).toBeGreaterThanOrEqual(x0 - 0.1);
        expect(p.x, what).toBeLessThanOrEqual(x1 + 0.1);
        expect(p.y, what).toBeGreaterThanOrEqual(y0 - 0.1);
        expect(p.y, what).toBeLessThanOrEqual(y1 + 0.1);
      }
    }
  });

  it('puts two short methods below each other, each with its caption', () => {
    const l = sheet([plain(3), second(plain(4))], { figs: '3, 4' });
    expect(l.size).toBe(14);
    expect(l.captions.map((c) => c.text)).toEqual(['Fig. 3', 'Fig. 4']);
    const [upper, lower] = [l.boxes.slice(0, 3), l.boxes.slice(3)];
    expect(l.captions[0].y).toBeGreaterThan(upper[2].box.y1);
    // Clearly nearer to its own chart than to the next.
    expect(lower[0].box.y0 - l.captions[0].y).toBeGreaterThan(
      2 * (l.captions[0].y - upper[2].box.y1)
    );
    expect(l.captions[1].y).toBeGreaterThan(lower[3].box.y1);
  });

  it('puts two long ones side by side rather than make the type smaller', () => {
    const l = sheet([plain(9), second(plain(7))], { figs: '3, 4' });
    expect(l.size).toBe(14);
    const [a, b] = [l.boxes.slice(0, 9), l.boxes.slice(9)];
    expect(Math.max(...a.map((x) => x.box.x1))).toBeLessThan(b[0].box.x0);
    expect(b[0].box.y0).toBeCloseTo(a[0].box.y0);
    expect(l.captions[1].x).toBeGreaterThan(l.captions[0].x);
  });

  it('never runs a line of one through the other', () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const { x0, x1, y0, y1 } = usable(A4.w, A4.h);
    const any = () => {
      const n = 1 + random(9);
      return flow(
        ...Array.from({ length: n }, (_, i) =>
          random(3)
            ? null
            : Array.from({ length: random(4) }, () => 1 + random(n)).filter((x) => x !== i + 1)
        )
      );
    };
    for (let round = 0; round < 300; round++) {
      const charts = [any(), second(any())];
      const l = sheet(charts, { figs: '3, 4' });
      const what = JSON.stringify(charts);
      expect(crossings(l), what).toEqual([]);
      expect(overlaps(l), what).toBe(false);
      const drawn = [
        ...l.links.flat(),
        ...l.boxes.flatMap(({ box: b }) =>
          [b, b].map((_, i) => (i ? { x: b.x1, y: b.y1 } : { x: b.x0, y: b.y0 }))
        ),
        ...l.captions,
      ];
      expect(Math.min(...drawn.map((p) => p.x)), what).toBeGreaterThanOrEqual(x0 - 0.1);
      expect(Math.max(...drawn.map((p) => p.x)), what).toBeLessThanOrEqual(x1 + 0.1);
      expect(Math.min(...drawn.map((p) => p.y)), what).toBeGreaterThanOrEqual(y0 - 0.1);
      expect(Math.max(...drawn.map((p) => p.y)), what).toBeLessThanOrEqual(y1 + 0.1);
    }
  });
});
