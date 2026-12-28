import { CONNECTOR_ALT, RANGE_DASHES } from '../constants.ts';
import type { SignEntry } from '../extract.ts';

// ── WHICH SIGN BELONGS TO WHICH FIGURE ───────────────────────────────────────
// A description walks through its figures: "Fig. 2 shows the cover 14 with its
// seal 16. The seal 16 …". Reading that back tells the figure editor which signs
// to offer on which sheet, which is the difference between stepping through
// forty signs per figure and through the eight that belong there.
//
// It only ever ORDERS and SUGGESTS. Every sign stays available on every sheet,
// so a wrong guess costs a keystroke and never hides anything.

export const NUM = '\\d{1,3}[a-z]?';
export const SEP = `\\s*(?:,|;|&|${RANGE_DASHES}|\\b(?:${CONNECTOR_ALT})\\b)\\s*`;
const mention = () =>
  new RegExp(
    `\\b(?:figures?|figuren|figur|figs?|abbildungen|abbildung|abb)\\b\\.?\\s*(${NUM}(?:${SEP}${NUM})*)(?![\\p{L}\\d])`,
    'giu'
  );
const RANGE = new RegExp(`^\\s*(?:${RANGE_DASHES}|to|bis|through)\\s*$`, 'i');

/** Every figure number in a list such as "1, 2a and 4 to 6". */
export function figNumbers(list: string): string[] {
  const out = new Set<string>();
  let prev: string | null = null;
  let end = 0;
  for (const m of list.toLowerCase().matchAll(new RegExp(NUM, 'g'))) {
    const n = m[0];
    if (prev && RANGE.test(list.slice(end, m.index))) {
      const [a, b] = [parseInt(prev, 10), parseInt(n, 10)];
      const [la, lb] = [prev.replace(/\d/g, ''), n.replace(/\d/g, '')];
      if (la && lb && a === b)
        for (let c = la.charCodeAt(0) + 1; c < lb.charCodeAt(0); c++)
          out.add(a + String.fromCharCode(c));
      else if (b - a < 100) for (let k = a + 1; k < b; k++) out.add(String(k));
    }
    out.add(n);
    prev = n;
    end = m.index + n.length;
  }
  return [...out];
}

/** The figure numbers a text mentions, in order of first mention. */
export function figsInText(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(mention())) for (const f of figNumbers(m[1] ?? '')) out.add(f);
  return [...out];
}

/**
 * Figure number → the signs used while that figure is being described.
 *
 * A sentence that names a figure decides for itself (the sign may come before
 * the name: "The cover 14 is shown in Fig. 2"); one that names none carries on
 * with the last. Signs before the first figure belong to none.
 */
export function signsByFigure(
  text: string,
  signData: Record<string, SignEntry>
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const mentions = [...text.matchAll(mention())];
  if (!mentions.length) return out;
  const signs = Object.entries(signData)
    .flatMap(([sign, e]) => e.positions.map((p) => ({ sign, at: p.signStart })))
    .sort((a, b) => a.at - b.at);

  let current: string[] = [];
  let start = 0;
  let mi = 0;
  let si = 0;
  const sentence = (end: number) => {
    const named = new Set<string>();
    for (let m = mentions[mi]; m && m.index < end; m = mentions[++mi])
      for (const f of figNumbers(m[1] ?? '')) named.add(f);
    if (named.size) current = [...named];
    for (let s = signs[si]; s && s.at < end; s = signs[++si])
      for (const f of current) {
        const set = out.get(f);
        if (set) set.add(s.sign);
        else out.set(f, new Set([s.sign]));
      }
    start = end;
  };
  // "Fig. 2" never ends a sentence here: what follows the stop is a digit.
  for (const m of text.matchAll(/[.!?;](?=\s+\p{Lu})|\n/gu))
    if (m.index >= start) sentence(m.index + 1);
  sentence(text.length);
  return out;
}

const base = (fig: string) => fig.replace(/\D+$/, '');

/** The signs described for a sheet showing `figs`. "Fig. 3" in the text covers a
 *  sheet with 3a and 3b on it, and the other way round. */
export function signsForSheet(byFigure: Map<string, Set<string>>, figs: string): Set<string> {
  const out = new Set<string>();
  const wanted = figNumbers(figs);
  for (const [fig, signs] of byFigure)
    if (wanted.some((f) => f === fig || f === base(fig) || base(f) === fig))
      for (const s of signs) out.add(s);
  return out;
}

/** "fig-3a.png", "Figure 2.jpg", "Abb_4.png" → the figure number in a file name. */
export function figFromName(name: string): string {
  const m = /(?:fig(?:ure|ur)?|abb(?:ildung)?)[\s._-]*(\d{1,3}[a-z]?)(?![a-z\d])/i.exec(name);
  return m?.[1]?.toLowerCase() ?? '';
}
