import { RANGE_DASHES } from './constants.ts';

// ── QUANTITIES ───────────────────────────────────────────────────────────────
// "a thickness 2.5 mm" reads like "a housing 12": a noun and a number. What tells
// them apart is what follows the number. A unit does; a decimal point alone does
// not, as there are drafts with signs like "10.1", and "the sheets 10,12" is a list.

// Left out because they are words as well: "in" (inch), "min", "second", and "A",
// which opens a sentence.
const UNITS =
  'mm|cm|dm|km|nm|[µμ]m|kg|mg|[µμ]g|ms|[µμ]s|ns|k?Hz|MHz|GHz|[km]V|mA|[kM]?W|kN|Nm|[kMh]?Pa|m?bar|' +
  'k?J|eV|k?Ω|dB|ml|mL|ppm|rpm|mol|inch|inches|Zoll|wt|vol|Gew|Vol|percent|Prozent|degrees|Grad|' +
  'seconds|minutes|hours|Sekunden|Minuten|Stunden';
// One letter, so not in "V-shaped" or "N-doped".
const LETTER_UNITS = '[mgshlLVNKJ]';
const UNIT = `(?:[%‰°]|(?:${UNITS})(?![\\p{L}\\d])|${LETTER_UNITS}(?![\\p{L}\\d-]))`;
const NUMBER = '\\d+(?:[.,]\\d+)?';
// "2 to 5 mm", "10 x 20 mm": the unit is said once, at the end.
const RANGE = `(?:to|bis|[x×]|${RANGE_DASHES})`;

// What follows a number, or the whole part of one, that is a quantity. "and" only
// joins decimals: in "the wall 10 and 5 mm of foam" the 10 is a sign.
const AFTER_RE = new RegExp(
  `(?:[.,]\\d+(?:\\s*(?:and|or|und|oder|,)\\s*${NUMBER})*|)(?:\\s*${RANGE}\\s*${NUMBER})*[^\\S\\n]*-?${UNIT}`,
  'uy'
);

/**
 * Is the number at [start, end) a quantity, or part of one, rather than a sign?
 */
export function isQuantity(text: string, start: number, end: number): boolean {
  // The digits after a decimal point are never a sign of their own.
  if (text[start - 1] === '.' && /\d/.test(text[start - 2] ?? '')) return true;
  // "0.5", "0,5": no sign is 0.
  if (/^0[.,]\d/.test(text.slice(start, start + 3))) return true;
  // The digits after a decimal comma are what the number in front of it is.
  const decimals = text[start - 1] === ',' && /\d/.test(text[start - 2] ?? '');
  AFTER_RE.lastIndex = decimals ? start - 1 : end;
  return AFTER_RE.test(text);
}
