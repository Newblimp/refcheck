import { describe, it, expect } from 'vitest';
import { axesAt, dragArrow, drawArrow, leadTo, nameArrow, newArrows } from './axis.ts';
import { bestSpot, connectParked } from './autoPlace.ts';
import { boxesOverlap, dist, labelBox, leaderLine, pathHitsBox, pathThrough } from './geometry.ts';
import { pathOf, pathsCross } from './geometry.ts';
import { inkOf, labelOf } from './fixture.ts';
import { must } from '../../test/helpers.ts';
import type { Surroundings } from './autoPlace.ts';
import type { Axis, Pt } from './geometry.ts';
import type { FigLabel } from './model.ts';

const sheet = { w: 595, h: 842 };
const size = 14;
const around: Surroundings = { sheet, ink: null, size, labels: [] };
const axis = (x0: number, y0: number, x1: number, y1: number): Axis => [
  { x: x0, y: y0 },
  { x: x1, y: y1 },
];
const arrow = (a: Axis, sign = '', patch: Partial<FigLabel> = {}): FigLabel => {
  const bare = labelOf({ ...must(newArrows(sheet, size, [a])[0]), ...patch });
  return { ...bare, ...nameArrow(around, bare, sign, '') };
};
const level = axis(100, 700, 170, 700);
const upright = axis(100, 700, 100, 630);
const near = (a: Pt, b: Pt) => dist(a, b) < 0.01;

describe('the sign of an arrow', () => {
  it('stands past the tip when it is a letter, whichever way the arrow points', () => {
    expect(arrow(level, 'A')).toMatchObject({ y: 700, leader: 'none', tips: [] });
    expect(arrow(level, 'A').x).toBeGreaterThan(170);
    expect(arrow(upright, 'R')).toMatchObject({ x: 100, leader: 'none' });
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const it = axis(300, 400, 300 + 70 * Math.cos(a), 400 + 70 * Math.sin(a));
      const l = arrow(it, 'z');
      expect(pathHitsBox(pathThrough(it), labelBox('z', l, size))).toBe(false);
      expect(dist(l, it[1])).toBeLessThan(size * 1.2);
    }
  });

  it('stands beside the tip where the sheet ends', () => {
    const l = arrow(axis(500, 400, 590, 400), 'A');
    expect(labelBox('A', l, size).x1).toBeLessThan(sheet.w);
    expect(Math.abs(l.y - 400)).toBeGreaterThan(size * 0.4);
  });

  it('gets a leader line when it is a number, clear of the arrow', () => {
    for (const a of [level, upright, axis(300, 300, 360, 350)]) {
      const l = arrow(a, '50');
      expect(l.leader).toBe('line');
      expect(near(must(l.tips[0]), { x: (a[0].x + a[1].x) / 2, y: (a[0].y + a[1].y) / 2 })).toBe(
        true
      );
      expect(pathHitsBox(pathThrough(a), labelBox('50', l, size))).toBe(false);
    }
  });

  it('can be led to or not, as the drafter likes, and keeps that for another one', () => {
    const l = arrow(level, 'A');
    const led = { ...l, ...leadTo(around, l, 'arrow') };
    expect(led.leader).toBe('arrow');
    expect(led.tips).toHaveLength(1);
    expect(nameArrow(around, led, 'B', '').leader).toBe('arrow');
    const plain = { ...led, ...leadTo(around, led, 'none') };
    expect(plain).toMatchObject({ x: l.x, y: l.y, leader: 'none' });
    expect(nameArrow(around, arrow(level, '50'), '52', '').leader).toBe('line');
    expect(nameArrow(around, plain, '50', '').leader).toBe('line');
  });

  it('is left where the drafter put it, and taken off without a trace', () => {
    const l = { ...arrow(level, 'A'), x: 300, y: 500, auto: false };
    expect(leadTo(around, l, 'line')).toMatchObject({ x: 300, y: 500 });
    expect(nameArrow(around, l, '', '')).toMatchObject({ leader: 'none', tips: [], auto: true });
  });
});

describe('drawing arrows', () => {
  it('puts two at right angles for a click', () => {
    const [a, b] = axesAt({ x: 100, y: 700 }, size);
    expect(a[0]).toEqual(b[0]);
    expect(a[1].y).toBe(700);
    expect(b[1].x).toBe(100);
    expect(b[1].y).toBeLessThan(700); // up
  });

  it('straightens what is nearly level or upright, and nothing else', () => {
    expect(drawArrow([], { x: 100, y: 100 }, { x: 200, y: 103 }, 5)[1].y).toBeCloseTo(100);
    expect(drawArrow([], { x: 100, y: 100 }, { x: 97, y: 10 }, 5)[1].x).toBeCloseTo(100);
    expect(drawArrow([], { x: 100, y: 100 }, { x: 200, y: 120 }, 5)[1]).toEqual({ x: 200, y: 120 });
  });

  it('starts at the origin of another, and goes at right angles to it', () => {
    const slanted = arrow(axis(100, 100, 160, 140));
    const [tail, tip] = drawArrow([slanted], { x: 103, y: 98 }, { x: 142, y: 41 }, 6);
    expect(tail).toEqual({ x: 100, y: 100 });
    expect((tip.x - 100) * 60 + (tip.y - 100) * 40).toBeCloseTo(0);
    expect(drawArrow([slanted], { x: 120, y: 98 }, { x: 142, y: 41 }, 6)[0].x).toBe(120);
  });
});

describe('moving arrows', () => {
  const a = arrow(level, 'A', { id: 1 });
  const r = arrow(upright, '50', { id: 2 });
  const other = arrow(axis(400, 100, 470, 100), 'x', { id: 3 });
  const on = { ...sheet, labels: [a, r, other, labelOf({ id: 4 })] };

  it('takes all that start at one point, with their signs and lines', () => {
    const from = { x: 130, y: 700 };
    const all = dragArrow(on, size, 1, null, [from, { x: 160, y: 660 }], 5);
    expect(all.map((l) => l.id)).toEqual([1, 2]);
    all.forEach((l, i) => {
      const was = must([a, r][i]);
      expect(l.x - was.x).toBeCloseTo(30);
      expect(l.y - was.y).toBeCloseTo(-40);
      l.tips.forEach((p, k) => expect(p.x - must(was.tips[k]).x).toBeCloseTo(30));
      expect(near(must(l.axis)[0], { x: 130, y: 660 })).toBe(true);
    });
  });

  it('turns one by its tip, the line staying on it', () => {
    const [l, more] = dragArrow(
      on,
      size,
      2,
      1,
      [
        { x: 100, y: 630 },
        { x: 150, y: 640 },
      ],
      5
    );
    expect(more).toBeUndefined();
    expect(must(must(l).axis)).toEqual([
      { x: 100, y: 700 },
      { x: 150, y: 640 },
    ]);
    expect(near(must(must(l).tips[0]), { x: 125, y: 670 })).toBe(true);
  });

  it('leaves a line alone that was led somewhere else', () => {
    const led = { ...r, tips: [{ x: 300, y: 300 }] };
    const [l] = dragArrow({ ...on, labels: [led] }, size, 2, 1, axis(100, 630, 150, 640), 5);
    expect(must(l).tips).toEqual([{ x: 300, y: 300 }]);
  });

  it('joins the origin of another when it comes close', () => {
    const [l] = dragArrow(on, size, 3, 0, axis(400, 100, 102, 697), 5);
    expect(must(must(l).axis)[0]).toEqual({ x: 100, y: 700 });
    expect(dragArrow(on, size, 4, null, level, 5)).toEqual([]);
  });
});

describe('placing signs around arrows', () => {
  const long = arrow(axis(100, 330, 500, 330), '');

  it('neither covers an arrow nor leads across it', () => {
    const target = { x: 300, y: 340 };
    const labels = [long];
    const at = bestSpot({ ...around, labels }, '10', target);
    const box = labelBox('10', at, size);
    const it = pathThrough(must(long.axis));
    expect(pathHitsBox(it, box)).toBe(false);
    expect(pathsCross(pathOf(must(leaderLine('10', at, size, target))), it)).toBe(false);
    expect(boxesOverlap(box, labelBox('', long, size))).toBe(false);
  });

  it('does not take the place of an arrow for one that is parked', () => {
    const parked = labelOf({ id: 9, x: 40, y: 40, auto: true });
    const s = { ...around, ink: inkOf([{ x0: 200, y0: 300, x1: 400, y1: 500 }]), labels: [long] };
    expect(connectParked(s, parked, { x: 400, y: 330 }).swap).toBeNull();
  });
});
