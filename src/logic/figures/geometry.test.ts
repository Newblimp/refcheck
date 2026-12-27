import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  MIN_DIGIT_MM,
  arrowHead,
  digitMm,
  dist,
  glyphWidth,
  flatten,
  inBox,
  labelBox,
  leaderLine,
  leaderStart,
  pathHitsBox,
  pathOf,
  pathsCross,
  segmentHitsBox,
  segmentsCross,
  sheetScale,
  textWidth,
} from './geometry.ts';
import { DEFAULT_SIZE } from './model.ts';
import { must } from '../../test/helpers.ts';

describe('figure geometry', () => {
  it('ships a default size whose digits clear the 0.32 cm the offices require', () => {
    expect(digitMm(DEFAULT_SIZE)).toBeGreaterThanOrEqual(MIN_DIGIT_MM);
    expect(digitMm(DEFAULT_SIZE)).toBeLessThan(4);
  });

  it('knows the advance widths of the font it embeds', () => {
    // A width that disagrees with the file shifts every exported number off the
    // place it was given on screen, so read them out of the font itself.
    const f = readFileSync(new URL('../../assets/refsign-sans.ttf', import.meta.url));
    const table = (tag: string) => {
      for (let i = 0; i < f.readUInt16BE(4); i++) {
        const at = 12 + i * 16;
        if (f.toString('latin1', at, at + 4) === tag) return f.readUInt32BE(at + 8);
      }
      throw new Error(`no ${tag} table`);
    };
    const upm = f.readUInt16BE(table('head') + 18);
    const metrics = f.readUInt16BE(table('hhea') + 34);
    const cmap = table('cmap');
    let sub = 0;
    for (let i = 0; i < f.readUInt16BE(cmap + 2); i++) {
      const at = cmap + 4 + i * 8;
      if (f.readUInt16BE(at) === 3 && f.readUInt16BE(at + 2) === 1)
        sub = cmap + f.readUInt32BE(at + 4);
    }
    expect(f.readUInt16BE(sub)).toBe(4);
    const segs = f.readUInt16BE(sub + 6) / 2;
    const gid = (code: number) => {
      for (let i = 0; i < segs; i++) {
        const end = f.readUInt16BE(sub + 14 + i * 2);
        if (code > end) continue;
        const start = f.readUInt16BE(sub + 16 + segs * 2 + i * 2);
        const delta = f.readInt16BE(sub + 16 + segs * 4 + i * 2);
        const roAt = sub + 16 + segs * 6 + i * 2;
        const ro = f.readUInt16BE(roAt);
        if (code < start) return 0;
        return ro
          ? (f.readUInt16BE(roAt + ro + (code - start) * 2) + delta) & 0xffff
          : (code + delta) & 0xffff;
      }
      return 0;
    };
    const hmtx = table('hmtx');
    for (const c of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,'-/() ′") {
      const g = gid(c.codePointAt(0) ?? 0);
      expect(g, `glyph for ${c}`).toBeGreaterThan(0);
      const w = f.readUInt16BE(hmtx + Math.min(g, metrics - 1) * 4);
      expect(glyphWidth(c), c).toBe(Math.round((w * 1000) / upm));
    }
  });

  it('starts the leader at the edge of the sign, on the line to its tip', () => {
    const at = { x: 100, y: 100 };
    const tip = { x: 200, y: 100 };
    const from = must(leaderStart('10', at, 14, tip));
    expect(from.y).toBe(100);
    expect(from.x).toBeGreaterThan(100 + textWidth('10', 14) / 2);
    expect(from.x).toBeLessThan(115);
  });

  it('draws no leader to a tip under the sign itself', () => {
    expect(leaderStart('10', { x: 100, y: 100 }, 14, { x: 102, y: 101 })).toBeNull();
  });

  it('swings the leader into an S: to one side of the straight way, then the other', () => {
    for (let deg = 0; deg < 360; deg += 10) {
      const at = { x: 100, y: 100 };
      const tip = {
        x: 100 + 90 * Math.cos((deg * Math.PI) / 180),
        y: 100 + 90 * Math.sin((deg * Math.PI) / 180),
      };
      const line = must(leaderLine('10', at, 14, tip));
      const { curve } = line;
      const [from, , , end] = curve;
      expect(end).toEqual(tip);
      const off = flatten(curve).map(
        (p) =>
          ((tip.x - from.x) * (p.y - from.y) - (tip.y - from.y) * (p.x - from.x)) / dist(from, tip)
      );
      expect(Math.abs(off[2]), `${deg}°`).toBeGreaterThan(3);
      expect(off[2] + off[6]).toBeCloseTo(0);
      // It must not run back over the number it has just left.
      expect(pathHitsBox(pathOf(line), labelBox('10', at, 14)), `${deg}°`).toBe(false);
    }
  });

  it('mirrors the leaders left and right of a figure', () => {
    const at = { x: 100, y: 100 };
    const right = must(leaderLine('10', at, 14, { x: 160, y: 130 })).curve;
    const left = must(leaderLine('10', at, 14, { x: 40, y: 130 })).curve;
    right.forEach((p, i) => {
      expect(left[i].x).toBeCloseTo(200 - p.x);
      expect(left[i].y).toBeCloseTo(p.y);
    });
  });

  it('points the arrow the way the curve arrives', () => {
    const { curve, head } = must(leaderLine('10', { x: 0, y: 0 }, 14, { x: 80, y: 60 }, true));
    const [tip, a, b] = must(head);
    const base = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(tip).toEqual({ x: 80, y: 60 });
    expect(curve[3]).toEqual(base);
    const along = (p: { x: number; y: number }, q: typeof p) => Math.atan2(q.y - p.y, q.x - p.x);
    expect(along(curve[2], curve[3])).toBeCloseTo(along(base, tip));
  });

  it('finds where two leaders cross', () => {
    const path = (at: { x: number; y: number }, tip: typeof at) =>
      pathOf(must(leaderLine('10', at, 14, tip)));
    const down = path({ x: 0, y: 0 }, { x: 100, y: 100 });
    expect(pathsCross(down, path({ x: 0, y: 100 }, { x: 100, y: 0 }))).toBe(true);
    expect(pathsCross(down, path({ x: 40, y: 0 }, { x: 140, y: 100 }))).toBe(false);
    expect(pathsCross(down, path({ x: 300, y: 0 }, { x: 400, y: 100 }))).toBe(false);
  });

  it('keeps an arrowhead inside a leader shorter than the head', () => {
    const [tip, a, b] = arrowHead({ x: 0, y: 0 }, { x: 4, y: 0 }, 14, 4);
    expect(tip).toEqual({ x: 4, y: 0 });
    expect(a.x).toBeCloseTo(0);
    expect(dist(a, b)).toBeLessThan(4);
  });

  it('tells crossing lines from lines that share an end', () => {
    const o = { x: 0, y: 0 };
    const p = { x: 10, y: 10 };
    expect(segmentsCross(o, p, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(segmentsCross(o, p, p, { x: 20, y: 0 })).toBe(false);
  });

  it('sees a line through a box, and one that ends in it', () => {
    const box = labelBox('10', { x: 50, y: 50 }, 14);
    expect(segmentHitsBox({ x: 0, y: 50 }, { x: 100, y: 50 }, box)).toBe(true);
    expect(segmentHitsBox({ x: 0, y: 0 }, { x: 50, y: 50 }, box)).toBe(true);
    expect(segmentHitsBox({ x: 0, y: 0 }, { x: 100, y: 0 }, box)).toBe(false);
    expect(inBox({ x: 50, y: 50 }, box)).toBe(true);
  });

  it('scales signs up on oversize sheets only', () => {
    expect(sheetScale(595, 842)).toBe(1);
    expect(sheetScale(612, 792)).toBe(1); // US Letter
    expect(sheetScale(842, 595)).toBe(1); // landscape
    expect(sheetScale(420, 595)).toBe(1); // A5: never below the legal height
    expect(sheetScale(1684, 2384)).toBeCloseTo(2.83, 1); // A1
  });
});
