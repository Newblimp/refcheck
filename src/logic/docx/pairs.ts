// ── PAIRING ──────────────────────────────────────────────────────────────────
// What both diffs are built on: lines of a buffer (lineDiff.ts) and words of a
// paragraph (textDiff.ts). Everything here pairs items of two sequences in order,
// so no two pairs ever cross.

type Pair = [i: number, j: number];

// Beyond this no table is built: 2000x2000 is already 16 MB and 4M steps, not a
// reasonable thing to do in a browser tab for a better alignment.
const MAX_CELLS = 4_000_000;

/** A possible pair and what it is worth. */
export interface Candidate {
  i: number;
  j: number;
  weight: number;
}

/**
 * The pairs of greatest total weight among some candidates, which come in ascending
 * order of i. Takes as long as there are candidates, however long the sequences.
 */
export function bestChain(candidates: Candidate[], m: number): Pair[] {
  const total: number[] = [];
  const prev: number[] = [];
  // tree[k] is the best chain ending in some range of j (a Fenwick tree of maxima).
  const tree = new Int32Array(m + 1).fill(-1);
  const better = (a: number, b: number): number =>
    b < 0 || (a >= 0 && (total[a] ?? 0) >= (total[b] ?? 0)) ? a : b;
  /** The best chain so far that ends in front of j. */
  const upTo = (j: number): number => {
    let best = -1;
    for (let k = j; k > 0; k -= k & -k) best = better(best, tree[k] ?? -1);
    return best;
  };
  for (let from = 0, to = 0; from < candidates.length; from = to) {
    // Those of one i do not follow each other, so none counts for the next.
    while (candidates[to]?.i === candidates[from]?.i && to < candidates.length) to++;
    for (let c = from; c < to; c++) {
      const { j = 0, weight = 0 } = candidates[c] ?? {};
      const p = upTo(j);
      prev.push(p);
      total.push(weight + (total[p] ?? 0));
    }
    for (let c = from; c < to; c++)
      for (let k = (candidates[c]?.j ?? 0) + 1; k <= m; k += k & -k)
        tree[k] = better(tree[k] ?? -1, c);
  }
  const pairs: Pair[] = [];
  for (let c = upTo(m); c >= 0; c = prev[c] ?? -1) {
    const { i = 0, j = 0 } = candidates[c] ?? {};
    pairs.push([i, j]);
  }
  return pairs.reverse();
}

/** Longest common subsequence of two arrays, as index pairs. */
export function commonPairs(a: string[], b: string[]): Pair[] {
  const n = a.length,
    m = b.length;
  if (!n || !m) return [];
  if (n * m > MAX_CELLS) return byAnchors(a, b);
  const w = m + 1;
  const best = new Int32Array((n + 1) * w);
  const at = (i: number, j: number): number => best[i * w + j] ?? 0;
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      best[i * w + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const pairs: Pair[] = [];
  let i = 0,
    j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return pairs;
}

/**
 * The same for sequences too long for a table: items that occur once in each are
 * paired first, and what is left between two such pairs is short enough.
 */
function byAnchors(a: string[], b: string[]): Pair[] {
  const once = (items: string[]): Map<string, number> => {
    const at = new Map<string, number>();
    items.forEach((s, i) => at.set(s, at.has(s) ? -1 : i));
    return at;
  };
  const inA = once(a),
    inB = once(b);
  const candidates: Candidate[] = [];
  a.forEach((s, i) => {
    const j = inB.get(s) ?? -1;
    if (j >= 0 && inA.get(s) === i) candidates.push({ i, j, weight: 1 });
  });
  const anchors = bestChain(candidates, b.length);
  if (!anchors.length) return [];
  const pairs: Pair[] = [];
  let i0 = 0,
    j0 = 0;
  for (const [i, j] of [...anchors, [a.length, b.length] as Pair]) {
    for (const [x, y] of commonPairs(a.slice(i0, i), b.slice(j0, j))) pairs.push([i0 + x, j0 + y]);
    if (i < a.length) pairs.push([i, j]);
    i0 = i + 1;
    j0 = j + 1;
  }
  return pairs;
}
