import { CONNECTOR_ALT, RANGE_DASHES, ROMAN_RE, SIGN_RE, compareSigns } from './constants.ts';
import { isQuantity } from './quantity.ts';

// ── REFERENCE-LIST PARSING ───────────────────────────────────────────────────
// Reads a drafter's "List of Reference Signs" / "Bezugszeichenliste" into
// { sign, term } rows so it can be reconciled against the signs actually used in
// the text. That list is the artefact most prone to drifting out of step with a
// draft, and checking it by hand is exactly the tedium this tool exists to
// remove.
//
// Real lists are written every which way, so the parser is deliberately liberal
// about the separator between sign and term:
//
//   10 housing            12  -  cover           14:  shaft
//   10\thousing           12 – Gehäuse           16 . seal
//   10) housing           12. cover
//
// One row may name several signs of the same term: "8, 9 wheel", "8/9 wheel",
// "8 and 9 wheel", "18-22 rivets".
//
// It is strict about one thing only: the line must START with a reference sign
// (as isSignToken defines one), so prose lines and section headings inside the
// list are skipped rather than guessed at.

// Separator between the sign and its term: optional closing punctuation on the
// sign (10) / 10. / 10:) then whitespace and/or a dash.
const SEP_RE = /^[).:]?[\s\t]*[-–—:.]?[\s\t]*/;
// What joins the signs of one row. Not a mere space: "10 12 V battery" is sign 10.
const CONN = `(?:${CONNECTOR_ALT})`;
const JOIN = `\\s*(?:[,;]\\s*${CONN}?|${CONN}(?:/${CONN})?|${RANGE_DASHES}|[/&+])\\s*`;
const several = (sign: string) => `${sign}(?:${JOIN}${sign})*`;
// All Arabic or all Roman: in "10 - V belt" the V is no second sign.
const ARABIC = `(?:${SIGN_RE})`;
const LEADING_SIGNS_RE = new RegExp(
  `^(?:${several(ARABIC)}|${several(`(?:${ROMAN_RE})`)})(?=[).:\\s]|$)`
);
const ONE_SIGN_RE = new RegExp(`${ARABIC}|${ROMAN_RE}`, 'g');
const RANGE_RE = new RegExp(`^\\s*(?:${RANGE_DASHES}|to|through|bis)\\s*$`);
// These may belong to a number, or stand between the sign and its term.
const UNSURE_RE = /^(?:\s*[-–—/]\s*|,)$/;
// "10-9999" is a slip, and not nine thousand signs.
const MAX_RANGE = 200;

/** The signs between two ends: "18-21" → 19, 20; "10a-10c" → 10b. */
function between(from: string, to: string): string[] {
  const steps = (a: number, b: number, make: (n: number) => string) =>
    b - a > MAX_RANGE
      ? []
      : Array.from({ length: Math.max(0, b - a - 1) }, (_, i) => make(a + 1 + i));
  if (/^\d+$/.test(from) && /^\d+$/.test(to)) return steps(+from, +to, String);
  const [a, b] = [from, to].map((s) => /^(\d+)([a-z])$/.exec(s));
  if (!a || !b || a[1] !== b[1]) return [];
  const code = (m: RegExpExecArray) => (m[2] ?? '').charCodeAt(0);
  return steps(code(a), code(b), (n) => a[1] + String.fromCharCode(n));
}

interface Row {
  signs: string[];
  /** In between the ends of a range, so not written out. */
  implied: string[];
  /** Where they end in the line. */
  end: number;
}

/** The signs a row opens with; null when it is prose, a heading, a note. */
function leadingSigns(line: string): Row | null {
  const run = LEADING_SIGNS_RE.exec(line)?.[0];
  if (!run) return null;
  const row: Row = { signs: [], implied: [], end: 0 };
  for (const m of run.matchAll(ONE_SIGN_RE)) {
    const [sign] = m;
    const last = row.signs.at(-1);
    const joint = run.slice(row.end, m.index);
    const end = m.index + sign.length;
    if (last !== undefined && UNSURE_RE.test(joint)) {
      const amount = isQuantity(line, m.index, end);
      // A dash may as well stand between the sign and its term: "10 - 12 V supply",
      // "10 - 2 wheels".
      if (/[-–—]/.test(joint) && (amount || compareSigns(last, sign) >= 0)) break;
      if (amount) return null; // "2,5 mm bore"
    }
    if (last !== undefined && RANGE_RE.test(joint)) row.implied.push(...between(last, sign));
    row.signs.push(sign);
    row.end = end;
  }
  return row;
}

/** One row of a drafter's reference-sign list. */
export interface RefListEntry {
  sign: string;
  /** Raw term as written, trimmed. */
  term: string;
  /** 0-based source line, for reporting. */
  line: number;
  /** The row names other signs as well, so its term cannot tell them apart. */
  shared?: true;
  /** Not written out: "18-22 rivets" covers a 20, but does not say there is one. */
  implied?: true;
}

/** A sign the list gives more than one name. */
export interface RefListDuplicate {
  sign: string;
  terms: string[];
}

export interface ParsedRefList {
  entries: RefListEntry[];
  duplicates: RefListDuplicate[];
}

/** Parse reference-list text into entries. */
export function parseRefList(text: string | null | undefined): ParsedRefList {
  const entries: RefListEntry[] = [];
  const lines = String(text || '').split('\n');
  lines.forEach((raw, line) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const row = leadingSigns(trimmed);
    if (!row) return;
    const term = trimmed.slice(row.end).replace(SEP_RE, '').trim();
    if (!term) return; // a bare sign with no term tells us nothing
    const shared = row.signs.length > 1 && { shared: true as const };
    for (const sign of row.signs) entries.push({ sign, term, line, ...shared });
    for (const sign of row.implied) entries.push({ sign, term, line, ...shared, implied: true });
  });

  // The same sign listed twice with different terms is itself a defect worth
  // reporting, so it is surfaced rather than silently deduplicated.
  const bySign = new Map<string, string[]>();
  for (const e of entries) {
    if (e.implied) continue; // "10-20 frame" and "12 bolt" are no contradiction
    const list = bySign.get(e.sign);
    if (list) list.push(e.term);
    else bySign.set(e.sign, [e.term]);
  }
  const duplicates: RefListDuplicate[] = [];
  for (const [sign, terms] of bySign) {
    const distinct = [...new Set(terms.map((t) => t.toLowerCase()))];
    if (distinct.length > 1) duplicates.push({ sign, terms: [...new Set(terms)] });
  }
  duplicates.sort((a, b) => compareSigns(a.sign, b.sign));

  return { entries, duplicates };
}
