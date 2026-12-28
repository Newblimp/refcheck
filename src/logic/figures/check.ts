import { compareSigns, isSignToken } from '../constants.ts';
import { buildRefList } from '../reflist.ts';
import { parseRefList } from '../refListParse.ts';
import { signsForSheet } from './figureRefs.ts';
import { stepSigns } from './flow.ts';
import { isLoose } from './model.ts';
import type { ExtractResult } from '../extract.ts';
import type { FigDoc, FigLabel, Sheet } from './model.ts';

// ── FIGURES AGAINST THE TEXT ─────────────────────────────────────────────────
// The two questions the figure editor answers all the time rather than at the
// end: is every sign of the text on some figure, and is every sign on the
// figures one the text knows.

export interface SignName {
  sign: string;
  term: string;
}

/** Where the signs to place come from, in order of preference. */
export type SignSource = 'description' | 'claims' | 'list' | 'none';

export interface TextSigns {
  source: SignSource;
  /** What there is to place, sorted. */
  signs: SignName[];
  /** Everything that counts as being in the text — also signs it only ever uses
   *  bare, which are not worth offering but are no mistake on a figure either. */
  known: Set<string>;
  /** Used in the claims, absent from the description. */
  claimsOnly: Set<string>;
}

/** The signs the figures are checked against. */
export function textSigns(
  desc: ExtractResult | null,
  claims: ExtractResult | null,
  listText: string
): TextSigns {
  const main = desc ?? claims;
  if (main) {
    const known = new Set([...Object.keys(main.signData), ...main.noTermSigns]);
    return {
      source: desc ? 'description' : 'claims',
      signs: buildRefList(main.signData, main.termData).map(({ sign, term }) => ({ sign, term })),
      known,
      claimsOnly: new Set(
        desc && claims ? Object.keys(claims.signData).filter((s) => !known.has(s)) : []
      ),
    };
  }
  // No text yet, but a list of signs is enough to label drawings with.
  const bySign = new Map<string, string>();
  const { entries } = parseRefList(listText);
  for (const e of entries) if (!e.implied && !bySign.has(e.sign)) bySign.set(e.sign, e.term);
  const signs = [...bySign].map(([sign, term]) => ({ sign, term }));
  signs.sort((a, b) => compareSigns(a.sign, b.sign));
  return {
    source: signs.length ? 'list' : 'none',
    signs,
    known: new Set(entries.map((e) => e.sign)),
    claimsOnly: new Set(),
  };
}

export interface Placement {
  sheet: number;
  /** The first label carrying it there, or step of a flowchart; null when only
   *  printed in the drawing. */
  label: number | null;
  count: number;
}

export interface FigRow extends SignName {
  on: Placement[];
}

export interface UnknownRow extends FigRow {
  claimsOnly: boolean;
  /** The sign its term carries in the text now — the drafter renumbered it. */
  now: SignName | null;
}

export interface FigureCheck {
  /** Known signs on at least one figure. */
  placed: FigRow[];
  /** Known signs on none — what "have I used them all" comes down to. */
  missing: SignName[];
  /** Signs the drafter set aside. */
  skipped: SignName[];
  /** On a figure, not in the text. Empty while there is no text to check with. */
  unknown: UnknownRow[];
  /** Labels still waiting for their leader line. */
  loose: number;
  /** How many of the text's signs have to be placed, the skipped ones aside. */
  total: number;
}

export function checkFigures(text: TextSigns, doc: FigDoc): FigureCheck {
  const on = new Map<string, Placement[]>();
  const terms = new Map<string, string>();
  const names = new Map(text.signs.map((s) => [s.sign, s.term]));
  let loose = 0;
  for (const sheet of doc.sheets) {
    const here = new Map<string, Placement>();
    loose += sheet.labels.filter(isLoose).length;
    // An arrow for a direction may have no sign, or a letter that is none.
    const isSign = (l: FigLabel) =>
      !l.axis || text.known.has(l.sign) || (/^\d/.test(l.sign) && isSignToken(l.sign));
    const marks = [
      ...sheet.labels.filter(isSign),
      ...(sheet.flow?.charts ?? []).flatMap((steps) => {
        const signs = stepSigns(steps);
        return steps.map((s, i) => ({ id: s.id, sign: signs[i] ?? '', term: '' }));
      }),
    ];
    for (const l of marks) {
      if (l.term && !terms.has(l.sign)) terms.set(l.sign, l.term);
      const p = here.get(l.sign);
      if (p) p.count++;
      else here.set(l.sign, { sheet: sheet.id, label: l.id, count: 1 });
    }
    // A numeral the drawing already carries counts, but only if it is a sign with
    // a term in the text: a drawing is full of numbers that are none, and so is
    // what the text only ever uses bare ("Fig. 3").
    for (const sign of sheet.printed)
      if (names.has(sign) && !here.has(sign))
        here.set(sign, { sheet: sheet.id, label: null, count: 1 });
    for (const [sign, p] of here) {
      const list = on.get(sign);
      if (list) list.push(p);
      else on.set(sign, [p]);
    }
  }

  const skip = new Set(doc.skipped);
  const placed: FigRow[] = [];
  const unknown: UnknownRow[] = [];
  for (const [sign, places] of on) {
    if (text.source === 'none' || text.known.has(sign)) {
      placed.push({ sign, term: names.get(sign) ?? terms.get(sign) ?? '', on: places });
      continue;
    }
    const term = terms.get(sign) ?? '';
    const sameTerm = text.signs.filter((s) => term && s.term.toLowerCase() === term.toLowerCase());
    unknown.push({
      sign,
      term,
      on: places,
      claimsOnly: text.claimsOnly.has(sign),
      now: (sameTerm.length === 1 && sameTerm[0]) || null,
    });
  }
  const bySign = (a: SignName, b: SignName) => compareSigns(a.sign, b.sign);
  const absent = text.signs.filter((s) => !on.has(s.sign));
  const missing = absent.filter((s) => !skip.has(s.sign));
  return {
    placed: placed.sort(bySign),
    missing,
    skipped: absent.filter((s) => skip.has(s.sign)),
    unknown: unknown.sort(bySign),
    loose,
    total: text.signs.length - (absent.length - missing.length),
  };
}

/** What to offer on one sheet, and why. */
export interface Queue {
  /** Signs still to place here, in order. */
  signs: SignName[];
  /** The text says which signs belong to this sheet (as opposed to the queue
   *  being simply everything not placed anywhere yet). */
  described: boolean;
}

/**
 * The signs to step through on a sheet: the ones the text describes with this
 * figure, or — when it does not say — all that are not on any figure yet.
 *
 * Once a described figure is complete its queue is EMPTY rather than falling
 * back to the rest: those belong to other figures, and offering them here is how
 * a number ends up on the wrong drawing.
 */
export function sheetQueue(
  text: TextSigns,
  check: FigureCheck,
  byFigure: Map<string, Set<string>>,
  sheet: Sheet,
  skipped: string[]
): Queue {
  // What a flowchart shows are its steps; nothing is placed on it.
  if (sheet.flow) return { signs: [], described: false };
  const described = signsForSheet(byFigure, sheet.figs);
  const relevant = text.signs.filter((s) => described.has(s.sign));
  if (!relevant.length) return { signs: check.missing, described: false };
  const here = new Set([...sheet.labels.map((l) => l.sign), ...sheet.printed, ...skipped]);
  return { signs: relevant.filter((s) => !here.has(s.sign)), described: true };
}

/** The queue entry after `last` in sign order, wrapping round — so picking 20
 *  out of turn carries on with 22 and comes back for 10 at the end. */
export function nextInQueue(queue: SignName[], last: string | null): SignName | null {
  return (last !== null && queue.find((s) => compareSigns(s.sign, last) > 0)) || (queue[0] ?? null);
}
