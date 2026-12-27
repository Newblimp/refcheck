import { isSignToken } from '../constants.ts';
import { parseRefList } from '../refListParse.ts';

// ── TYPING A SIGN WITHOUT A FIELD ────────────────────────────────────────────
// Over a figure the hand is on the mouse and the other one on the keyboard, so a
// sign is picked by simply typing it: no box to click into, no Enter. The keys
// arrive one at a time and nothing marks where one sign ends and the next
// begins, so a pause does.

export interface Typed {
  text: string;
  /** When the last key arrived (ms). */
  at: number;
}

/** Digits further apart than this start a new sign. */
export const TYPE_GAP_MS = 1200;

const ROMAN = /^[IVXLCDM]$/;

/**
 * The buffer after one more key, or null when the key is not part of a sign (and
 * is therefore free to mean something else).
 *
 * A letter or a prime only ever EXTENDS a number, however long the pause — "12",
 * a moment's thought, "a" is 12a, and there is no other sensible reading. A
 * lone letter is nobody's sign, which is what leaves the letters free as
 * shortcuts.
 */
export function typeKey(prev: Typed | null, key: string, now: number): Typed | null {
  const recent = prev !== null && now - prev.at < TYPE_GAP_MS;
  const before = prev?.text ?? '';
  if (/^\d$/.test(key)) {
    const joined = before + key;
    const extends_ = recent && (/^\d{1,5}$/.test(joined) || /^[IVXLCDM]+\.\d{1,3}$/.test(joined));
    return { text: extends_ ? joined : key, at: now };
  }
  if (/^[a-z]$/.test(key)) return /^\d{1,5}$/.test(before) ? { text: before + key, at: now } : null;
  if (key === "'" || key === '′')
    return /^\d{1,5}[a-z]?$/.test(before) ? { text: before + key, at: now } : null;
  if (key === '.') return /^[IVXLCDM]+$/.test(before) ? { text: before + key, at: now } : null;
  if (ROMAN.test(key))
    return { text: recent && /^[IVXLCDM]+$/.test(before) ? before + key : key, at: now };
  return null;
}

/** What a typed or edited string amounts to, or null when it is not a sign. */
export function asSign(raw: string): string | null {
  const s = raw.trim();
  return isSignToken(s) ? s : null;
}

/** A sign with, perhaps, its term: "24", "24 spring", "24: spring". For one that
 *  is not in the text yet, the term is what makes it recognisable in the list. */
export function asEntry(raw: string): { sign: string; term?: string } | null {
  const sign = asSign(raw);
  if (sign) return { sign };
  const [entry, more] = parseRefList(raw).entries;
  return entry && !more ? { sign: entry.sign, term: entry.term } : null;
}
