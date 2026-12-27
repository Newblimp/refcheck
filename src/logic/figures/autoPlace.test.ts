import { describe, it, expect } from 'vitest';
import { bestSpot, connectParked, distribute, inkCells, inkIn, sizeOn } from './autoPlace.ts';
import { boxesOverlap, dist, labelBox, leaderLine, pathOf, pathsCross } from './geometry.ts';
import { inkOf, labelOf } from './fixture.ts';
import { must } from '../../test/helpers.ts';
import type { Surroundings } from './autoPlace.ts';

const sheet = { w: 595, h: 842 };
const housing = { x0: 200, y0: 300, x1: 400, y1: 500 };
const base: Surroundings = { sheet, ink: inkOf([housing]), size: 14, labels: [] };

describe('bestSpot', () => {
  it('puts the number in clear paper, close to its element', () => {
    const target = { x: 400, y: 320 };
    const at = bestSpot(base, '10', target);
    expect(inkIn(base.ink, labelBox('10', at, 14))).toBe(0);
    expect(dist(at, target)).toBeLessThan(60);
  });

  it('prefers open paper to the hollow inside of a part', () => {
    const at = bestSpot(base, '10', { x: 380, y: 400 });
    expect(at.x).toBeGreaterThan(400);
  });

  it('uses the inside when getting out would take a leader right across it', () => {
    const big = { ...base, ink: inkOf([{ x0: 40, y0: 40, x1: 555, y1: 800 }]) };
    const at = bestSpot(big, '10', { x: 300, y: 420 });
    expect(dist(at, { x: 300, y: 420 })).toBeLessThan(60);
  });

  it('neither covers another number nor crosses its leader', () => {
    const target = { x: 400, y: 330 };
    const first = bestSpot(base, '10', target);
    const labels = [labelOf({ ...first, tips: [target] })];
    const next = { x: 400, y: 345 };
    const second = bestSpot({ ...base, labels }, '12', next);
    expect(boxesOverlap(labelBox('10', first, 14), labelBox('12', second, 14))).toBe(false);
    const path = (sign: string, at: typeof first, tip: typeof target) =>
      pathOf(must(leaderLine(sign, at, 14, tip)));
    expect(pathsCross(path('10', first, target), path('12', second, next))).toBe(false);
  });

  it('stays on the sheet, even for an element in its corner', () => {
    for (const target of [
      { x: 2, y: 2 },
      { x: 593, y: 840 },
    ]) {
      const b = labelBox('10', bestSpot(base, '10', target), 14);
      expect(b.x0).toBeGreaterThanOrEqual(0);
      expect(b.y1).toBeLessThanOrEqual(842);
    }
  });

  it('still answers when no paper is clear, and before the ink is known', () => {
    const full = Array.from({ length: 105 }, (_, i) => ({
      x0: 0,
      x1: 594,
      y0: i * 8,
      y1: i * 8 + 4,
    }));
    expect(bestSpot({ ...base, ink: inkOf(full) }, '10', { x: 300, y: 300 }).x).toBeGreaterThan(
      300
    );
    expect(bestSpot({ ...base, ink: null }, '10', { x: 300, y: 300 })).toBeTruthy();
  });

  it('is fast enough to preview on every pointer move', () => {
    const labels = Array.from({ length: 40 }, (_, i) =>
      labelOf({ id: i, x: 40 + (i % 8) * 60, y: 60 + i * 5, tips: [{ x: 300, y: 400 }] })
    );
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) bestSpot({ ...base, labels }, '10', { x: 210 + i, y: 400 });
    expect((performance.now() - t0) / 100).toBeLessThan(8);
  });
});

describe('distribute', () => {
  const signs = Array.from({ length: 24 }, (_, i) => String(10 + i * 2));

  it('parks the signs around the drawing without touching it or each other', () => {
    const at = distribute(base, signs);
    const boxes = at.map((p, i) => labelBox(signs[i], p, 14));
    expect(at).toHaveLength(24);
    boxes.forEach((b, i) => {
      expect(inkIn(base.ink, b)).toBe(0);
      for (const c of boxes.slice(i + 1)) expect(boxesOverlap(b, c)).toBe(false);
    });
  });

  it('gathers round the drawing, not round its caption and the page number', () => {
    const ink = inkOf([
      housing,
      { x0: 290, y0: 25, x1: 305, y1: 33 },
      { x0: 280, y0: 640, x1: 320, y1: 652 },
    ]);
    for (const p of distribute({ ...base, ink }, signs.slice(0, 8))) {
      expect(p.y).toBeGreaterThan(housing.y0 - 70);
      expect(p.y).toBeLessThan(housing.y1 + 70);
    }
  });

  it('surrounds every figure of a sheet that has several', () => {
    const ink = inkOf([
      { x0: 200, y0: 100, x1: 400, y1: 250 },
      { x0: 200, y0: 500, x1: 400, y1: 650 },
    ]);
    const ys = distribute({ ...base, ink }, signs.slice(0, 8)).map((p) => p.y);
    expect(Math.min(...ys)).toBeLessThan(100);
    expect(Math.max(...ys)).toBeGreaterThan(650);
  });

  it('keeps clear of the numbers already there', () => {
    const [first] = distribute(base, ['10']);
    const labels = [labelOf({ ...first })];
    const [again] = distribute({ ...base, labels }, ['12']);
    expect(boxesOverlap(labelBox('10', first, 14), labelBox('12', again, 14))).toBe(false);
  });

  it('gives every sign a place on the sheet when there is no room left', () => {
    const many = Array.from({ length: 700 }, (_, i) => String(i + 1));
    const at = distribute(base, many);
    expect(at).toHaveLength(700);
    for (const p of at) {
      expect(p.x > 0 && p.x < 595 && p.y > 0 && p.y < 842).toBe(true);
    }
  });
});

describe('connectParked', () => {
  const signs = Array.from({ length: 12 }, (_, i) => String(10 + i));
  const parked = distribute(base, signs).map((p, i) =>
    labelOf({ id: i + 1, sign: signs[i], ...p, auto: true })
  );

  it('moves the number to the side of the drawing its element is on', () => {
    // '10' is parked top left; its element turns out to be bottom right.
    const target = { x: 390, y: 490 };
    const { at } = connectParked({ ...base, labels: parked.slice(1) }, parked[0], target);
    expect(dist(at, target)).toBeLessThan(dist(parked[0], target) / 2);
  });

  it('stays near the element when the drawing leaves no margin to park in', () => {
    const ink = inkOf([{ x0: 10, y0: 10, x1: 585, y1: 832 }]);
    const target = { x: 300, y: 700 };
    const label = labelOf({ sign: '10', x: 40, y: 40, auto: true });
    expect(dist(connectParked({ ...base, ink }, label, target).at, target)).toBeLessThan(140);
  });

  it('trades places with the parked label it displaces', () => {
    for (const target of [
      { x: 390, y: 490 },
      { x: 210, y: 490 },
      { x: 390, y: 310 },
    ]) {
      const { at, swap } = connectParked({ ...base, labels: parked.slice(1) }, parked[0], target);
      const under = parked.slice(1).find((l) => l.x === at.x && l.y === at.y);
      expect(swap?.id).toBe(under?.id);
      if (swap) expect(swap.at).toEqual({ x: parked[0].x, y: parked[0].y });
    }
  });

  it('never moves a label that is connected or was placed by hand', () => {
    const labels = parked
      .slice(1)
      .map((l, i) => (i % 2 ? { ...l, auto: false } : { ...l, tips: [{ x: 300, y: 400 }] }));
    const { at, swap } = connectParked({ ...base, labels }, parked[0], { x: 390, y: 490 });
    expect(swap).toBeNull();
    for (const l of labels)
      expect(boxesOverlap(labelBox('10', at, 14), labelBox(l.sign, l, 14))).toBe(false);
  });
});

describe('sizeOn', () => {
  it('enlarges the signs on an oversize sheet so they print at the chosen size', () => {
    expect(sizeOn({ w: 595, h: 842 }, 14)).toBe(14);
    expect(sizeOn({ w: 1190, h: 1684 }, 14)).toBeCloseTo(28, 0);
  });
});

describe('inkCells', () => {
  const page = (paper: number, dark: [number, number][]) => {
    const rgba = new Uint8ClampedArray(8 * 4 * 4).fill(paper);
    for (const [x, y] of dark) rgba.fill(paper - 60, (y * 8 + x) * 4, (y * 8 + x) * 4 + 3);
    return inkCells(rgba, 8, 4, 2);
  };
  it('marks a cell for a single dark pixel, so a hairline survives the reduction', () => {
    expect([...page(255, [[5, 2]])]).toEqual([0, 0, 0, 0, 0, 0, 1, 0]);
  });
  it('measures against the paper, so a grey scan is not ink all over', () => {
    expect([...page(190, [[0, 0]])]).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  });
});
