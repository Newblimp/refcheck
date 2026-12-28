import { describe, it, expect } from 'vitest';
import { bestChain, commonPairs } from './pairs.ts';
import type { Candidate } from './pairs.ts';

let seed = 7;
const below = (n: number): number => {
  seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff;
  return seed % n;
};

describe('bestChain', () => {
  it('finds the greatest weight there is, by comparison with every chain', () => {
    const best = (cs: Candidate[], i = -1, j = -1): number =>
      Math.max(0, ...cs.map((c) => (c.i > i && c.j > j ? c.weight + best(cs, c.i, c.j) : 0)));
    for (let run = 0; run < 200; run++) {
      const all = Array.from({ length: 25 }, (_, k) => ({ i: Math.floor(k / 5), j: k % 5 }));
      const cs = all.filter(() => below(3)).map((c) => ({ ...c, weight: 1 + below(9) }));
      const pairs = bestChain(cs, 5);
      const total = pairs.reduce(
        (n, [i, j]) => n + (cs.find((c) => c.i === i && c.j === j)?.weight ?? NaN),
        0
      );
      expect(total).toBe(best(cs));
      pairs.slice(1).forEach(([i, j], k) => {
        expect(i).toBeGreaterThan(pairs[k][0]);
        expect(j).toBeGreaterThan(pairs[k][1]);
      });
    }
  });
});

describe('commonPairs', () => {
  it('pairs equal items in order, in sequences too long for a table too', () => {
    const a = Array.from({ length: 2500 }, (_, i) => (i % 3 ? `item ${i}` : ''));
    const b = ['new', ...a.filter((_, i) => i % 50 !== 1), 'end'];
    const pairs = commonPairs(a, b);
    expect(pairs).toHaveLength(2450);
    for (const [i, j] of pairs) expect(a[i]).toBe(b[j]);
    pairs.slice(1).forEach(([i, j], k) => {
      expect(i > pairs[k][0] && j > pairs[k][1]).toBe(true);
    });
  });

  it('pairs nothing when nothing occurs once, rather than building the table', () => {
    const a = Array.from({ length: 2500 }, (_, i) => `x${i % 2}`);
    expect(commonPairs(a, a)).toEqual([]);
  });
});
