// ── PAIRING ──────────────────────────────────────────────────────────────────
// The one table behind both diffs: lines of a buffer (lineDiff.ts) and words of a
// paragraph (textDiff.ts).

// Beyond this the table is not built and nothing is paired: 2000x2000 is already
// 16 MB and 4M steps, not a reasonable thing to do in a browser tab for a better
// alignment. Both callers have a coarser answer to fall back on.
const MAX_CELLS = 4_000_000;

/**
 * Pair items of two sequences, in order, for the greatest total weight.
 * @param weight A whole number: what pairing i with j is worth, 0 for never
 */
export function bestPairs(
  n: number,
  m: number,
  weight: (i: number, j: number) => number
): [number, number][] {
  const pairs: [number, number][] = [];
  if (!n || !m || n * m > MAX_CELLS) return pairs;
  const w = m + 1;
  const best = new Int32Array((n + 1) * w);
  const at = (i: number, j: number): number => best[i * w + j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const v = weight(i, j);
      const skip = Math.max(at(i + 1, j), at(i, j + 1));
      best[i * w + j] = v ? Math.max(skip, at(i + 1, j + 1) + v) : skip;
    }
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    const v = weight(i, j);
    if (v && at(i, j) === at(i + 1, j + 1) + v) pairs.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return pairs;
}

/** Longest common subsequence of two arrays, as index pairs. */
export const commonPairs = (a: string[], b: string[]): [number, number][] =>
  bestPairs(a.length, b.length, (i, j) => (a[i] === b[j] ? 1 : 0));
