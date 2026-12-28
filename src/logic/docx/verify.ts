// ── EXPORT VERIFICATION ──────────────────────────────────────────────────────
// After writing the file, read it back and check it says what the buffers say.
//
// Why this exists: every other guard in the export path is a guard against a
// failure mode somebody already found. This one does not need to know the
// failure mode. It re-runs the whole import pipeline over the bytes the user is
// about to download and compares the result with the text they were looking at,
// so a splice that lands one character off, a paragraph written into the wrong
// range, or a construct nobody anticipated shows up as a reported difference
// instead of as a quietly wrong patent application.
//
// The sections are looked for where the edits put them, not found by their headings
// again: an edit may change what looks like a heading ("Claims" on a line of its
// own in the description), and the file is no worse for it.
//
// It checks two things:
//
//   1. The text. Every section reads as its buffer does, except for
//        • blank lines at the edges of a section, which the importer trims
//        • a blank line the buffer need not show: a table cell that was emptied and
//          cannot be removed, a paragraph that stays for the picture in it, or a
//          page break inside a paragraph, trimmed off the edge of the section until
//          something was added in front of it
//        • WHICH number a claim has, when the claims are a Word list. Word owns
//          the numbering there, so the file does not hold the numbers the buffer
//          shows. That a line IS a claim, or is not, must still agree: ignoring
//          numbers altogether hid a feature line that had become a claim, and a
//          "2.5 mm" that had become "5 mm". A number that comes out different
//          is no fault of the export, but claims refer to each other by number,
//          so it is reported apart (`renumbered`)
//   2. Everything else. Given the source document, a paragraph whose text the
//      user left alone, and all that surrounds the sections, must come back byte
//      for byte. The text cannot show this: bold turned plain reads the same. No
//      picture, equation or section break may be missing anywhere. Footnotes and
//      comments go with a paragraph that is deleted, and how many did is reported
//      (`notesLost`), as the buffer never showed that there were any
//
// Anything else is a real difference and is reported.

import { DocxError, readDocx } from './read.ts';
import { readSections, splitPatentDoc } from '../docSplit.ts';
import { blankEdges, bufferLines } from '../blankEdges.ts';
import { alignLines } from './lineDiff.ts';
import { claimKey, claimListTemplate, isClaimLine } from './claimNumbering.ts';
import { endBreaks, endsPage, heldIn, mustStay, notesIn } from './paraXml.ts';
import { stripInvalidXmlChars } from './xmlText.ts';
import { stripClaimNumber } from '../constants.ts';
import type { Para, PatentDoc } from './read.ts';
import { offsetAfter } from './write.ts';
import type { Splice } from './write.ts';
import type { SectionTexts, Sections, Span, SplitResult } from '../docSplit.ts';

/** Which section a difference was found in. */
export type DiffSection = 'description' | 'claims' | 'signList';

/** One reported difference between the exported file and the buffer. */
export interface SectionDiff {
  section: DiffSection;
  /** 1-based line number of the first difference. */
  line: number;
  /** What the buffer says on that line ('' past its end). */
  expected: string;
  /** What the exported file says there. */
  actual: string;
}

/** The first claim that Word will show under another number than the buffer does. */
export interface Renumbered {
  typed: number;
  word: number;
}

export interface VerifyResult {
  ok: boolean;
  diffs: SectionDiff[];
  /**
   * Set when the comparison is not the problem: 'touched' when the file differs
   * where nothing was edited, otherwise why it could not be read back at all — a
   * corrupt export, the most serious outcome.
   */
  error?: string;
  renumbered?: Renumbered;
  /** Footnotes, endnotes and comments that went with deleted paragraphs. */
  notesLost?: number;
}

/** What the user sees. A missing `refList` was not written, so it is not checked. */
export interface VerifyBuffers {
  description: string;
  claims: string;
  refList?: string;
}

/** A document and its sections. */
interface Sectioned {
  doc: PatentDoc;
  split: SectionTexts;
}

/** The source of an export. */
export interface SplitDoc extends Sectioned {
  split: SplitResult;
}

const toLines = (text: string): string[] => text.replace(/\r\n?/g, '\n').split('\n');
const isBlank = (line: string | undefined): boolean => !line?.trim();

/**
 * Walk two texts side by side. A run of blank lines may be longer in the file by
 * those that are `optional` there; everything else has to match.
 *
 * @returns `at[i]`, the line of `got` that line i of `want` is (blank lines left
 *   out), and `diff`, the index of the first difference in each, or null.
 */
function walk(
  want: string[],
  got: string[],
  optional: (j: number) => boolean,
  same: (w: string, g: string) => boolean
): { at: number[]; diff: [i: number, j: number] | null } {
  const at: number[] = [];
  let i = 0,
    j = 0;
  for (;;) {
    const i0 = i,
      j0 = j;
    let spare = 0;
    while (i < want.length && isBlank(want[i])) i++;
    while (j < got.length && isBlank(got[j])) if (optional(j++)) spare++;
    const blanks = i - i0;
    const found = j - j0;
    if (blanks > found || blanks < found - spare) {
      const n = Math.min(blanks, found);
      return { at, diff: [i0 + n, j0 + n] };
    }
    const w = want[i],
      g = got[j];
    if (w === undefined && g === undefined) return { at, diff: null };
    if (w === undefined || g === undefined || !same(w, g)) return { at, diff: [i, j] };
    at[i++] = j++;
  }
}

/**
 * Where the sections of the source are in the file that was written. What stands
 * around a section is in none, so no edit has touched it.
 */
function moved({ doc, split }: SplitDoc, now: Para[], splices: Splice[]): Sections {
  const was = doc.paragraphs;
  const index = new Map(now.map((p, i) => [p.src.xmlStart, i]));
  /** Where a paragraph is now. The end of the document for one that is missing. */
  const find = (p: Para | undefined): number =>
    (p && index.get(offsetAfter(splices, p.src.xmlStart))) ?? now.length;
  const spans = (list: Span[]): Span[] =>
    list.map(([from, to]) => [from ? find(was[from - 1]) + 1 : 0, find(was[to])]);
  const { description, claims, signList } = split.sections;
  return {
    description: spans(description),
    claims: spans(claims),
    signList: spans(signList),
  };
}

/** document.xml without the paragraphs of the sections: all that no edit may change. */
function shell({ doc }: Sectioned, sections: Para[][]): string {
  const starts = new Set(sections.flat().map((p) => p.src.xmlStart));
  let out = '',
    from = 0;
  for (const { src } of doc.paragraphs) {
    if (!starts.has(src.xmlStart)) continue;
    out += doc.documentXml.slice(from, src.xmlStart);
    from = src.xmlEnd;
  }
  return out + doc.documentXml.slice(from);
}

/**
 * The paragraphs an edit left alone, each with an index into `now` of a line that
 * shows its text. The writer pairs old lines with new ones the same way, so it
 * had no reason to rewrite any of these.
 */
function leftAlone(was: Para[], now: string[], claims: boolean): [Para, number][] {
  const { lines, owner } = bufferLines(was);
  const { map } = alignLines(lines, now, claims ? claimKey : undefined);
  const inList = claims && !!claimListTemplate(was);
  const out: [Para, number][] = [];
  for (let li = 0, end = 0; li < lines.length; li = end) {
    while (end < lines.length && owner[end] === owner[li]) end++;
    const para = was[owner[li] ?? -1];
    const first = map[li];
    if (!para || first == null) continue;
    const old = lines.slice(li, end);
    const shown = old.findIndex((line) => !isBlank(line));
    const kept = old.every((line, k) => {
      const to = now[first + k] ?? '';
      if (map[li + k] !== first + k) return false;
      // A claim in Word's list keeps its paragraph under any number.
      return k === shown && inList && para.src.synthesizedPrefix && isClaimLine(to)
        ? stripClaimNumber(to) === stripClaimNumber(line)
        : to === line;
    });
    if (kept && shown >= 0) out.push([para, first + shown]);
  }
  return out;
}

const rawOf = ({ doc }: Sectioned, p: Para | undefined): string =>
  p ? doc.documentXml.slice(p.src.xmlStart, p.src.xmlEnd) : '';

/**
 * Re-read an exported .docx and compare it with the buffers it was written from.
 *
 * @param bytes   Output of writeDocx
 * @param buffers What the user sees
 * @param source  The document it was written into, to check the rest against
 * @param splices What was written into it. Without them the sections are found by
 *   their headings
 */
export function verifyExport(
  bytes: Uint8Array,
  buffers: VerifyBuffers,
  source?: SplitDoc,
  splices?: Splice[]
): VerifyResult {
  let file: Sectioned;
  try {
    const doc = readDocx(bytes);
    const sections =
      source && splices ? moved(source, doc.paragraphs, splices) : splitPatentDoc(doc).sections;
    file = { doc, split: readSections(doc.paragraphs, sections, source?.split.claimLists) };
  } catch (e) {
    const code = e instanceof DocxError ? e.code : undefined;
    return { ok: false, diffs: [], error: code ?? 'unreadable' };
  }

  const listNumbered = file.split.synthesizedClaimNumbers > 0;
  let renumbered: Renumbered | undefined;
  const sameLine = (w: string, g: string): boolean => w === g;
  const sameClaim = (w: string, g: string): boolean => {
    if (w === g) return true;
    if (!isClaimLine(w) || !isClaimLine(g) || stripClaimNumber(w) !== stripClaimNumber(g))
      return false;
    renumbered ??= { typed: parseInt(w, 10), word: parseInt(g, 10) };
    return true;
  };

  const diffs: SectionDiff[] = [];
  let touched = false;

  const check = (
    section: DiffSection,
    text: string,
    paras: 'descParas' | 'claimsParas' | 'signListParas',
    equal = sameLine
  ): void => {
    // The writer drops characters XML cannot represent, so compare against what
    // it set out to write rather than against the raw buffer.
    const raw = toLines(text);
    const clean = raw.map(stripInvalidXmlChars);
    const { head, tail } = blankEdges(clean);
    const want = clean.slice(head, clean.length - tail);
    const outParas = file.split[paras];
    const { lines: got, owner } = bufferLines(outParas);
    const paraAt = (j: number | undefined): Para | undefined => outParas[owner[j ?? -1] ?? -1];

    const optional = (j: number): boolean => {
      const para = paraAt(j);
      return (
        !!para && (para.inTable || mustStay(para) || endsPage(para.src.xml) || !isBlank(para.text))
      );
    };

    const { at, diff } = walk(want, got, optional, equal);
    if (diff) {
      const [i, j] = diff;
      diffs.push({ section, line: i + 1, expected: want[i] ?? '', actual: got[j] ?? '' });
    } else if (source) {
      const same = (para: Para, now: Para | undefined): boolean => {
        const xml = rawOf(file, now);
        if (xml === rawOf(source, para)) return true;
        // A break behind the last line moves behind what is added there.
        const end = endBreaks(para);
        return (
          end?.para.src.xml === xml &&
          outParas
            .slice(outParas.findIndex((p) => p === now) + 1)
            .some(({ src }) => src.xml.includes(end.runs) && src.xml.includes(end.sectPr))
        );
      };
      touched ||= leftAlone(source.split[paras], raw, section === 'claims').some(
        ([para, line]) => !same(para, paraAt(at[line - head]))
      );
    }
  };

  check('description', buffers.description, 'descParas');
  check('claims', buffers.claims, 'claimsParas', listNumbered ? sameClaim : sameLine);
  if (buffers.refList !== undefined) check('signList', buffers.refList, 'signListParas');

  if (source && !diffs.length) {
    const sections = ({ split: s }: Sectioned): Para[][] => [
      s.descParas,
      s.claimsParas,
      buffers.refList === undefined ? [] : s.signListParas,
    ];
    touched ||=
      shell(source, sections(source)) !== shell(file, sections(file)) ||
      heldIn(source.doc.documentXml) !== heldIn(file.doc.documentXml);
  }
  const notesLost = source ? notesIn(source.doc.documentXml) - notesIn(file.doc.documentXml) : 0;

  return {
    ok: !diffs.length && !touched,
    diffs,
    ...(touched && { error: 'touched' }),
    ...(renumbered && { renumbered }),
    ...(notesLost && { notesLost }),
  };
}
