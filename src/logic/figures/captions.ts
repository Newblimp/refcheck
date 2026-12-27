import { figNumbers } from './figureRefs.ts';

// ── READING A CAPTION OFF A SCAN ─────────────────────────────────────────────
// A handwritten "Fig. 1" comes back as "Fic.1", "Eig. I" or "ig.l" often enough.
// Next to that word there can only be a number, so what looks like the word is
// taken for it, and a letter where the number should be is read as the digit the
// reader held likeliest there.

/** The digits a capital letter is mistaken for: "FIG. 1A" for "FIG. 14". */
const LETTER: Record<string, string> = { '4': 'a', '8': 'b', '0': 'd', '6': 'g' };

/** "Fig.", "Figs.", "Figure", "Figur", "Abb.", and whatever follows. */
const WORD =
  /^([^a-z0-9]*(?:fig(?:ur(?:e[ns]?)?|s)?|abb(?:ildung(?:en)?)?)(?![a-z]{2})[^a-z0-9/]*)(.*)$/i;
/** As a pen may have left it. That much is found in many a word, so here nothing
 *  but the number may follow. */
const SCRAWL =
  /^([^a-z0-9]*(?:[fepjtzklrsh]{0,2}[il1j][gqyacse69]|f[il1jy][a-z69]|[fe][a-z]g)(?:[^a-z0-9/]+|(?=\d)))((?:\d{1,2}|[ilj/zso])[a-h]?[^a-z0-9]*|)$/i;
const split = (text: string) => {
  const m = WORD.exec(text) ?? SCRAWL.exec(text);
  // "168" is a sign, not an "ig" with an 8.
  return m && /[a-z]/i.test(m[1] ?? '') ? m : null;
};

/** Whether a piece of writing is, or opens with, the word for a figure. */
export const isCaption = (text: string): boolean => !!split(text);

/**
 * The figure numbers a piece of writing names if it is a caption, else none.
 * `digits` holds the likeliest digit for each character of `text`.
 */
export function readCaption(text: string, digits = text): string[] {
  const [, word = '', rest = ''] = split(text) ?? [];
  // "2", "12", "4a" — or what stands in their place, unless it is a word.
  const m = /^([a-z0-9/]{1,3})(?![a-z0-9])/i.exec(rest)?.[1];
  if (!m) return [];
  const as = digits.slice(word.length, word.length + m.length);
  let n = /^\d*/.exec(m)?.[0] ?? '';
  // A lone stroke is a one, however much it leans, and two of them make an "n".
  if (!n) n = /^[/ijl]$/i.test(m) ? '1' : /^n$/i.test(m) ? '11' : (as[0] ?? '');
  let tail = m.slice(n.length);
  // "1I" is an eleven; "1c" is a figure of its own.
  if (tail && !/^[a-h]$/i.test(tail)) {
    n += as[n.length] ?? '';
    tail = m.slice(n.length) && '??';
  }
  // No application has a Fig. 138; it has a Fig. 13B.
  if (n.length === 3) [n, tail] = [n.slice(0, 2), LETTER[n.slice(2)] ?? '??'];
  if (!/^[1-9]\d?$/.test(n) || tail.length > 1) return [];
  // "Figs. 2 and 3", "Fig. 4a, 4b": properly read, so taken as written.
  const more = /^\d+[a-z]?\s*(?:,|&|and|und|u\.)\s*(\d.*)$/i.exec(rest)?.[1];
  return [...new Set([n + tail.toLowerCase(), ...(more ? figNumbers(more) : [])])];
}

/**
 * Settle readings by the company they keep, sheet by sheet: beside a Fig. 1b
 * stands Fig. 1a rather than Fig. 14, without a Fig. 1f there is no Fig. 1g but a
 * 16, and a 44 all by itself where the 4 is missing has a stroke too many.
 */
export function settle(sheets: string[][]): string[][] {
  const all = new Set(sheets.flat());
  const beside = (n: string, by: number) => {
    const c = String.fromCharCode(n.charCodeAt(n.length - 1) + by);
    return c >= 'a' && all.has(n.slice(0, -1) + c);
  };
  const numbers = new Set([...all].map((f) => parseInt(f, 10)));
  const right = (f: string): string => {
    if (/^\dg$/.test(f) && !beside(f, -1)) return f[0] + '6';
    const as = /^\d\d+$/.test(f) && LETTER[f.slice(-1)];
    const n = as && f.slice(0, -1) + as;
    if (n && !all.has(n) && (beside(n, 1) || beside(n, -1))) return n;
    const [is, may] = [Number(f), Number(f[0])];
    const fits = (k: number) => !numbers.has(k) && numbers.has(k - 1) && numbers.has(k + 1);
    return is > 9 && !numbers.has(is - 1) && !numbers.has(is + 1) && fits(may) ? String(may) : f;
  };
  return sheets.map((figs) => [...new Set(figs.map(right))]);
}
