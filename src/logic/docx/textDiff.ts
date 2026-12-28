// ── TEXT DIFF ────────────────────────────────────────────────────────────────
// What changed inside one paragraph, as few and as small replacements as it takes.
// The writer applies them to the markup around the text, so whatever they leave
// out keeps its formatting: "12" → "14" should touch two characters.

import { commonPairs } from './pairs.ts';

/** Characters [from, to) of the old text give way to `text`. */
export interface TextEdit {
  from: number;
  to: number;
  text: string;
}

// A word with the punctuation and the space after it. Spaces are no tokens of
// their own: two unrelated sentences would match on every one of them.
const WORD_RE = /^\s+|\S+\s*/g;
const words = (text: string): string[] => text.match(WORD_RE) ?? [];

// Below this share of common text, a paragraph was not edited but written anew.
// The odd "the" in both is no reason to keep the italics it once stood in.
const MIN_COMMON = 0.4;

/** The replacement of was[from, to) by `text`, without what the two share at either end. */
function trimmed(was: string, from: number, to: number, text: string): TextEdit {
  let lo = 0;
  while (from + lo < to && lo < text.length && was[from + lo] === text[lo]) lo++;
  let hi = 0;
  while (from + lo < to - hi && lo < text.length - hi && was[to - 1 - hi] === text.at(-1 - hi))
    hi++;
  return { from: from + lo, to: to - hi, text: text.slice(lo, text.length - hi) };
}

/** The edits that turn `was` into `now`, in order and never touching each other. */
export function textEdits(was: string, now: string): TextEdit[] {
  if (was === now) return [];
  const a = words(was);
  const b = words(now);
  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo++;
  let hi = 0;
  while (hi < a.length - lo && hi < b.length - lo && a.at(-1 - hi) === b.at(-1 - hi)) hi++;

  const length = (tokens: string[]): number => tokens.reduce((sum, t) => sum + t.length, 0);
  const start = length(a.slice(0, lo));
  const tail = length(a.slice(a.length - hi));
  const midA = a.slice(lo, a.length - hi);
  const midB = b.slice(lo, b.length - hi);
  const pairs = commonPairs(midA, midB);

  const common = start + tail + length(pairs.map(([i]) => midA[i] ?? ''));
  if (common < MIN_COMMON * Math.min(was.length, now.length))
    return [trimmed(was, 0, was.length, now)];

  const edits: TextEdit[] = [];
  let i = 0,
    j = 0,
    at = start;
  for (const [pi, pj] of [...pairs, [midA.length, midB.length] as const]) {
    const to = at + length(midA.slice(i, pi));
    const text = midB.slice(j, pj).join('');
    if (to > at || text) edits.push(trimmed(was, at, to, text));
    at = to + (midA[pi]?.length ?? 0);
    i = pi + 1;
    j = pj + 1;
  }
  return edits;
}
