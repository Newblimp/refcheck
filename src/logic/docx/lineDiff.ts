// ── LINE DIFF ────────────────────────────────────────────────────────────────
// Aligns the lines a .docx imported as against the lines the user left in the
// buffer. Pure string work — it knows nothing about OOXML, paragraphs or claims,
// which is what makes it cheap to reason about and to test in isolation.
//
// The result is deliberately conservative: it says which old line became which
// new line, which old lines went away, and which new lines are brand new. What
// to DO about each of those (rewrite a paragraph, clone one, delete one) is the
// writer's job, not this module's.

import { bestChain, commonPairs } from './pairs.ts';
import type { Candidate } from './pairs.ts';

// Two lines sharing less than this many percent of their words are not the same
// line edited, but one put in the place of the other.
const MIN_SIMILAR = 50;
// How many pairs of lines are compared word by word, at most.
const MAX_COMPARED = 400_000;

/** The words of a line with the characters each accounts for. */
interface Bag {
  words: Map<string, number>;
  total: number;
}

function bag(line: string): Bag {
  const words = new Map<string, number>();
  let total = 0;
  for (const word of line.match(/[\p{L}\p{N}]+/gu) ?? []) {
    words.set(word, (words.get(word) ?? 0) + word.length);
    total += word.length;
  }
  return { words, total };
}

/** How much of two lines is the same words, in percent. */
function similarity(a: Bag, b: Bag): number {
  let common = 0;
  for (const [word, n] of b.words) common += Math.min(n, a.words.get(word) ?? 0);
  return Math.round((200 * common) / (a.total + b.total || 1));
}

/**
 * Which of these old lines became which new line, going by their words. Pairing by
 * position alone moves every line below an insertion one paragraph up, and with it
 * the footnotes and pictures the paragraphs hold.
 */
function similarPairs(a: string[], b: string[]): [number, number][] {
  const n = a.length,
    m = b.length;
  // In a long block, lines are only compared near where they would stand if as much
  // had been added in front of them as behind.
  const near = Math.floor(MAX_COMPARED / (2 * n || 1));
  const as = a.map(bag),
    bs = b.map(bag);
  const candidates: Candidate[] = [];
  as.forEach((x, i) => {
    if (!x.total) return;
    const middle = Math.round((i * m) / n);
    for (let j = Math.max(0, middle - near); j < Math.min(m, middle + near + 1); j++) {
      const y = bs[j];
      const weight = y?.total ? similarity(x, y) : 0;
      if (weight >= MIN_SIMILAR) candidates.push({ i, j, weight });
    }
  });
  return bestChain(candidates, m);
}

/** Which imported line became which edited line. */
export interface LineAlignment {
  /** Brand-new lines before the very first old line. */
  head: string[];
  /** map[i] = index in `b` that old line i became, or null if it was deleted. */
  map: (number | null)[];
  /** Brand-new lines that follow old line i. */
  insertAfter: Map<number, string[]>;
  /** Brand-new lines after the very last old line. */
  tail: string[];
}

/**
 * Align old lines to new lines.
 * @param a Lines as imported
 * @param b Lines as the user left them
 * @param key What makes two lines the same one; by default their text
 */
export function alignLines(
  a: string[],
  b: string[],
  key?: (line: string) => string
): LineAlignment {
  const ka = key ? a.map(key) : a;
  const kb = key ? b.map(key) : b;
  const map: (number | null)[] = new Array(a.length).fill(null);
  const insertAfter = new Map<number, string[]>();
  // Trim the common head and tail first; in practice this leaves a tiny middle.
  let lo = 0;
  while (lo < a.length && lo < b.length && ka[lo] === kb[lo]) {
    map[lo] = lo;
    lo++;
  }
  let hi = 0;
  while (
    hi < a.length - lo &&
    hi < b.length - lo &&
    ka[a.length - 1 - hi] === kb[b.length - 1 - hi]
  ) {
    map[a.length - 1 - hi] = b.length - 1 - hi;
    hi++;
  }
  const aMid = ka.slice(lo, a.length - hi);
  const bMid = kb.slice(lo, b.length - hi);
  if (!aMid.length && !bMid.length) return { map, head: [], insertAfter, tail: [] };

  // Walk anchor to anchor, leaving the blocks of lines in between: first those
  // that did not change, then those that are recognisably still the same.
  type Block = [a0: number, a1: number, b0: number, b1: number];
  const between = ([a0, a1, b0, b1]: Block, pairs: [number, number][]): Block[] => {
    const blocks: Block[] = [];
    let pi = a0,
      pj = b0;
    for (const [i, j] of pairs) {
      blocks.push([pi, a0 + i, pj, b0 + j]);
      map[a0 + i] = b0 + j;
      pi = a0 + i + 1;
      pj = b0 + j + 1;
    }
    blocks.push([pi, a1, pj, b1]);
    return blocks;
  };
  const blocks = between([lo, a.length - hi, lo, b.length - hi], commonPairs(aMid, bMid)).flatMap(
    (block) => {
      const [a0, a1, b0, b1] = block;
      return between(block, similarPairs(ka.slice(a0, a1), kb.slice(b0, b1)));
    }
  );

  const head: string[] = [];
  const tail: string[] = [];
  const isBlank = (s: string | undefined) => !s?.trim();
  // `at` is the first old line not yet consumed, so the new line belongs after
  // old line at-1. With none left after it anywhere it belongs to the tail, and
  // with none before it to the head — NOT the tail, which is where a new first
  // claim used to end up.
  const addInsert = (line: string | undefined, at: number) => {
    if (line === undefined) return;
    const anchor = at - 1;
    if (at >= a.length) tail.push(line);
    else if (anchor < 0) head.push(line);
    else insertAfter.set(anchor, [...(insertAfter.get(anchor) ?? []), line]);
  };

  for (const [a0, a1, b0, b1] of blocks) {
    let ai = a0,
      bj = b0;
    // The rest was replaced: pair it line for line, but never pair a blank line
    // with a real one. A spacer
    // paragraph between claims carries none of a claim's numbering or
    // indentation, so writing claim text into it strands that claim at a
    // different alignment from the rest — and deletes the paragraph that had
    // the right formatting.
    while (ai < a1 && bj < b1) {
      if (isBlank(a[ai]) === isBlank(b[bj])) {
        map[ai] = bj;
        ai++;
        bj++;
      } else if (isBlank(a[ai])) {
        ai++; // the edit removed a spacer
      } else {
        addInsert(b[bj++], ai); // the edit added a spacer
      }
    }
    // Surplus new lines are insertions; surplus old lines stay null (deleted).
    while (bj < b1) addInsert(b[bj++], ai);
  }
  return { map, head, insertAfter, tail };
}
