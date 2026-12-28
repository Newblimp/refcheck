import { describe, it, expect } from 'vitest';
import {
  addSigns,
  arrange,
  caption,
  chartFigs,
  follows,
  insertAfter,
  layoutFlow,
  nextSign,
  parseAfter,
  removeStep,
  renumberStep,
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
/** With its sub-steps joined as well. */
const linked = (steps: Step[]) =>
  layoutFlow({ flow: { charts: [steps], arrows: true, linked: true }, figs: '3', ...A4 }, 14);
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

describe('sub-steps', () => {
  /** Ids 1, 2, … of steps and sub-steps, in words: "s" and "-". */
  const steps = (kinds: string): Step[] =>
    [...kinds].map((k, i) => (k === '-' ? { id: i + 1, sub: true } : { id: i + 1 }));
  const kinds = (all: Step[]) => all.map((s) => (s.sub ? '-' : 's')).join('');

  it('are counted inside their step, and the steps past them', () => {
    expect(stepSigns(steps('s--s-s'))).toEqual(['I', 'I.1', 'I.2', 'II', 'II.1', 'III']);
    const [first, ...rest] = steps('s--');
    expect(stepSigns([{ ...first, sign: '10' }, ...rest])).toEqual(['10', '10a', '10b']);
  });

  it('follow the one before in the same box, the first one none', () => {
    expect(follows(steps('s--s-s'))).toEqual([[], [], [2], [1], [], [4]]);
  });

  it('follow only what stands in the same box, and a step only steps', () => {
    const all = steps('s--s-');
    expect(parseAfter(all, 3, 'I.1')).toEqual([2]);
    expect(parseAfter(all, 2, 'I.2')).toEqual([3]);
    for (const [id, raw] of [
      [3, 'I'],
      [5, 'I.2'],
      [4, 'I.2'],
      [4, 'I, I.1'],
    ] as const)
      expect(parseAfter(all, id, raw), `${id} ${raw}`).toBeUndefined();
  });

  it('take the numeral of their step with them, the ones set by hand too', () => {
    const all = setSign(steps('s---s'), 3, 'I.5');
    expect(stepSigns(all)).toEqual(['I', 'I.1', 'I.5', 'I.6', 'II']);
    expect(stepSigns(setSign(all, 1, 'V'))).toEqual(['V', 'V.1', 'V.5', 'V.6', 'VI']);
    const later = insertAfter([{ id: 9 }, ...all], 9, []);
    expect(stepSigns(later).slice(1, 5)).toEqual(['II', 'II.1', 'II.5', 'II.6']);
    expect(setSign(all, 3, null)).toEqual(steps('s---s'));
  });

  it('go into a box and come out of it by their numeral', () => {
    const inside = setSign(steps('sss'), 2, 'I.1');
    expect([kinds(inside), stepSigns(inside)]).toEqual(['s-s', ['I', 'I.1', 'II']]);
    expect(follows(inside)).toEqual([[], [], [1]]);
    const out = setSign(inside, 2, 'II');
    expect(out).toEqual(steps('sss'));
    // What came below it stays below it.
    expect(stepSigns(setSign(steps('s---'), 3, 'II'))).toEqual(['I', 'I.1', 'II', 'II.1']);
  });

  it('are not made of a numeral that belongs to another step, or to none', () => {
    expect(kinds(setSign(steps('sss'), 3, 'I.1'))).toBe('sss');
    expect(kinds(setSign(steps('sss'), 1, 'I.1'))).toBe('sss');
    const arabic = setSign(setSign(steps('ss'), 1, '10'), 2, '10a');
    expect([kinds(arabic), stepSigns(arabic)]).toEqual(['ss', ['10', '10a']]);
  });

  it('leave no line behind that would lead into another box', () => {
    // I.3 follows I.1; then I.2 comes out, and I.3 is its only sub-step.
    let all = setAfter(steps('s---'), 4, [2]);
    all = setSign(all, 3, 'II');
    expect(follows(all)).toEqual([[], [], [1], []]);
    expect(all[3].after).toBeUndefined();
  });

  it('go in behind another, or last in the box', () => {
    const put = (id: number | null, sub: boolean) =>
      insertAfter(steps('s--s'), id, [sub ? { id: 9, sub } : { id: 9 }]).map((s) => s.id);
    expect(put(2, true)).toEqual([1, 2, 9, 3, 4]);
    expect(put(1, true)).toEqual([1, 2, 3, 9, 4]);
    // A step goes behind the whole box.
    expect(put(1, false)).toEqual([1, 2, 3, 9, 4]);
    expect(put(null, true)).toEqual([1, 2, 3, 4, 9]);
  });

  it('go with their step, whose followers follow what it followed', () => {
    const all = steps('ss--s-');
    const rest = removeStep(all, 2);
    expect(rest.map((s) => s.id)).toEqual([1, 5, 6]);
    expect(follows(rest)).toEqual([[], [1], []]);
    expect(removeStep(all, 3).map((s) => s.id)).toEqual([1, 2, 4, 5, 6]);
    expect(stepSigns(removeStep(setSign(all, 2, 'V'), 2))).toEqual(['I', 'V', 'V.1']);
  });

  it('come from the text into the box of their step', () => {
    let seq = 0;
    const id = () => ++seq;
    const all = addSigns([], ['I', 'I.1', 'I.3', 'II', 'IV.1'], id);
    // There is no IV around IV.1, so it stands by itself.
    expect([kinds(all), stepSigns(all)]).toEqual(['s--ss', ['I', 'I.1', 'I.3', 'II', 'IV.1']]);
    const more = addSigns(all, ['I.2', 'II.1', 'III'], id);
    expect(stepSigns(more)).toEqual(['I', 'I.1', 'I.2', 'I.3', 'II', 'II.1', 'IV.1', 'III']);
    expect(new Set(more.map((s) => s.id)).size).toBe(8);
  });

  it('are renumbered with their step', () => {
    expect(stepSigns(renumberStep(steps('s-s-'), 'I', 'V'))).toEqual(['V', 'V.1', 'II', 'II.1']);
    expect(stepSigns(renumberStep(steps('s--s'), 'I.1', 'I.4'))).toEqual(['I', 'I.4', 'I.2', 'II']);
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
/** Whether a box lies within another. */
const holds = (a: Box, b: Box) => a.x0 < b.x0 && b.x1 < a.x1 && a.y0 < b.y0 && b.y1 < a.y1;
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

  it('stacks sub-steps in the box of their step as mere boxes, if not told otherwise', () => {
    const steps = [{ id: 1 }, { id: 2, sub: true }, { id: 3, sub: true, after: [] }, { id: 4 }];
    const l = chart(steps);
    const box = (id: number) => l.boxes.find((b) => b.id === id)!.box;
    expect(holds(box(1), box(2)) && holds(box(1), box(3))).toBe(true);
    // One below the other, whatever they would follow if they were joined.
    expect(box(3).x0).toBeCloseTo(box(2).x0);
    expect(box(3).y0).toBeGreaterThan(box(2).y1);
    // Only the steps are joined, and the box is smaller for it.
    expect(l.links).toHaveLength(1);
    expect(l.heads).toHaveLength(1);
    const joined = linked(steps.map(({ after: _, ...x }) => x)).boxes[0].box;
    expect(box(1).y1 - box(1).y0).toBeLessThan(joined.y1 - joined.y0);
  });

  it('puts many of them side by side in columns', () => {
    const l = chart([
      { id: 1 },
      ...Array.from({ length: 24 }, (_, i) => ({ id: i + 2, sub: true })),
    ]);
    const [around, ...inner] = l.boxes;
    expect(l.links).toEqual([]);
    expect(new Set(inner.map((b) => Math.round(b.box.x0))).size).toBe(3);
    expect(inner.every((b) => holds(around.box, b.box))).toBe(true);
    expect(overlaps({ ...l, boxes: inner })).toBe(false);
    expect(l.size).toBe(14);
  });

  it('draws sub-steps in the box of their step, below its numeral', () => {
    const l = linked([{ id: 1 }, { id: 2, sub: true }, { id: 3, sub: true }, { id: 4 }]);
    const box = (id: number) => l.boxes.find((b) => b.id === id)!;
    expect(box(1).sign.text).toBe('I');
    for (const id of [2, 3]) {
      expect(holds(box(1).box, box(id).box)).toBe(true);
      expect(box(id).box.y0).toBeGreaterThan(box(1).sign.y);
    }
    expect(holds(box(1).box, box(4).box)).toBe(false);
    // I.1 to I.2, and the box of I as a whole to II.
    expect(l.links).toHaveLength(2);
    expect(l.links[0][0].y).toBeCloseTo(box(1).box.y1);
    expect(l.heads[0][0].y).toBeCloseTo(box(4).box.y0);
    expect(l.links[1][0].y).toBeCloseTo(box(2).box.y1);
    expect(l.size).toBe(14);
  });

  it('breaks columns by height where some boxes are taller', () => {
    const l = chart(
      Array.from({ length: 24 }, (_, i) => (i % 4 ? { id: i + 1, sub: true } : { id: i + 1 }))
    );
    expect(l.size).toBe(14);
    const outer = l.boxes.filter((b) => !l.boxes.some((o) => holds(o.box, b.box)));
    expect(outer).toHaveLength(6);
    expect(new Set(outer.map((b) => Math.round(b.box.x0))).size).toBe(2);
  });

  it('leads a slanted line past a taller box beside it first', () => {
    // Two start, the second with sub-steps; one follows both, another the first only.
    const l = chart([
      { id: 1 },
      { id: 2, after: [] },
      ...[21, 22, 23].map((id) => ({ id, sub: true })),
      { id: 3, after: [1, 2] },
      { id: 4, after: [1] },
    ]);
    const outer = l.boxes.filter((b) => b.id < 20);
    const lines = l.links.slice(0, 3);
    expect(lines.some((path) => path.length === 3)).toBe(true);
    expect(crossings({ ...l, links: lines, boxes: outer })).toEqual([]);
  });

  it('keeps every line of a box in it, and clear of all others, whatever follows what', () => {
    let seed = 23;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const { x0, x1, y0, y1 } = usable(A4.w, A4.h);
    const some = (own: number, ids: number[]) =>
      random(3) ? {} : { after: ids.filter((x) => x !== own && !random(3)) };
    for (let round = 0; round < 400; round++) {
      const tops = Array.from({ length: 1 + random(5) }, (_, i) => 100 * (i + 1));
      const steps = tops.flatMap((id): Step[] => {
        const subs = Array.from({ length: random(3) ? random(6) : 0 }, (_, i) => id + i + 1);
        return [
          { id, ...some(id, tops) },
          ...subs.map((x) => ({ id: x, sub: true, ...some(x, subs) })),
        ];
      });
      const l = (round % 4 ? linked : chart)(steps);
      const what = JSON.stringify(steps);
      const inBox = (p: Pt, b: Box) =>
        p.x > b.x0 - 0.1 && p.x < b.x1 + 0.1 && p.y > b.y0 - 0.1 && p.y < b.y1 + 0.1;
      const outer = l.boxes.filter((b) => b.id % 100 === 0);
      const inner = l.boxes.filter((b) => b.id % 100);
      expect(l.boxes).toHaveLength(steps.length);
      expect(overlaps({ ...l, boxes: outer }), what).toBe(false);
      expect(overlaps({ ...l, boxes: inner }), what).toBe(false);
      for (const b of inner) {
        const around = outer.find((o) => o.id === b.id - (b.id % 100))!;
        expect(holds(around.box, b.box), what).toBe(true);
        expect(b.box.y0, what).toBeGreaterThan(around.sign.y);
      }
      expect(crossings({ ...l, boxes: inner }), what).toEqual([]);
      for (const path of l.links) {
        // In one box from end to end — or in none, which crossings of `outer` shows.
        const around = outer.find((o) => through(path[0], path[1], o.box));
        if (around)
          for (const p of path) {
            expect(inBox(p, around.box), what).toBe(true);
            // Nor through its numeral.
            const { sign } = around;
            const word = { x0: sign.x, x1: sign.x + 8, y0: sign.y - 0.7 * l.size, y1: sign.y };
            path.slice(1).forEach((q, i) => expect(through(path[i], q, word), what).toBe(false));
          }
        else expect(crossings({ ...l, links: [path], boxes: outer }), what).toEqual([]);
      }
      const all = [
        ...l.links.flat(),
        ...l.boxes.flatMap((b) => [
          { x: b.box.x0, y: b.box.y0 },
          { x: b.box.x1, y: b.box.y1 },
        ]),
        ...l.captions,
      ];
      expect(Math.min(...all.map((p) => p.x)), what).toBeGreaterThanOrEqual(x0 - 0.1);
      expect(Math.max(...all.map((p) => p.x)), what).toBeLessThanOrEqual(x1 + 0.1);
      expect(Math.min(...all.map((p) => p.y)), what).toBeGreaterThanOrEqual(y0 - 0.1);
      expect(Math.max(...all.map((p) => p.y)), what).toBeLessThanOrEqual(y1 + 0.1);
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
