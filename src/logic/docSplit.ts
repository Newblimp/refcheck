// ── PATENT DOCUMENT SPLITTER ─────────────────────────────────────────────────
// Turns the format-agnostic paragraph model into the tool's two buffers.
//
// Boundaries come from dedicated heading lines (see headings.ts) — never from
// guessing at surrounding prose. That makes the split deterministic and gives it
// a clean failure mode: if no heading matches we do not invent a boundary, we
// hand back the whole document and say so, which is far better than a
// plausible-looking wrong slice.
//
//   Description = after a detailedDesc heading → next claims/signList heading
//   Claims      = after a claims heading       → next signList/abstract heading
//
// The words of a line do not always settle whether it is a heading, or which of
// several is meant: a table of contents names them all, "Description of the
// Drawings" may head a list of figures. `locate` goes by what stands around them.

import { SECTION_KINDS, matchHeading } from './headings.ts';
import { bufferLines } from './blankEdges.ts';
import { startsWithClaimNumber } from './constants.ts';
import { parseRefList } from './refListParse.ts';
import type { HeadingMatch, SectionKind } from './headings.ts';
import type { Lang } from './constants.ts';
import type { Para, PatentDoc } from './docx/read.ts';

/** A heading, plus where in the paragraph list it sits. */
interface LocatedHeading extends HeadingMatch {
  index: number;
}

/** One heading as reported to the UI banner. */
export interface DetectedHeading {
  kind: SectionKind;
  lang: Lang;
  text: string;
}

/** What the split found, for the import banner. */
export interface SplitDetected {
  description: boolean;
  claims: boolean;
  signList: boolean;
  descHeading: string | null;
  claimsHeading: string | null;
  /** No detailed-description heading: the description is a best guess. */
  fellBack: boolean;
  headings: DetectedHeading[];
}

/** A run of paragraphs, by index: [first, past the last]. */
export type Span = readonly [from: number, to: number];

/** Where the three sections are. No paragraph is in two of them. */
export interface Sections {
  description: Span[];
  claims: Span[];
  signList: Span[];
}

/** The sections' text and the paragraphs behind it. */
export interface SectionTexts {
  /** Text for the Description buffer. */
  description: string;
  /** Text for the Claims buffer. */
  claims: string;
  /**
   * The Bezugszeichenliste, excluded from both buffers but handed back so the
   * reference-list check can use it.
   */
  signList: string;
  /** Paragraphs backing `description`. */
  descParas: Para[];
  /** Paragraphs backing `claims`. */
  claimsParas: Para[];
  /** Paragraphs backing `signList` — what refListWritable inspects. */
  signListParas: Para[];
  /** Whether the items of a list in the claims section are claims, by list. */
  claimLists: ReadonlyMap<string, boolean>;
  /** How many claims have their number from Word's list numbering. */
  synthesizedClaimNumbers: number;
  /** Claims are numbered in a way that is no claim number ("1.2.", "IV."). */
  unusualNumbering: boolean;
}

export interface SplitResult extends SectionTexts {
  /** Language implied by the matched headings. */
  lang: Lang | null;
  sections: Sections;
  detected: SplitDetected;
}

// Word's styles for the entries of a table of contents, by their id: "TOC1", and
// "Verzeichnis1" in a file made by a German Word.
const TOC_STYLE_RE = /^(?:toc|verzeichnis|inhaltsverzeichnis) ?\d*$/i;
// "Fig. 2 is a section along line II-II of Fig. 1": what a list of the figures says,
// where a description names the parts by their signs.
const FIGURE_RE = /\b(?:Fig(?:ur(?:en)?|ures?|s)?|Abb(?:ildung(?:en)?)?)\b[.\s]*\d+\p{L}?/giu;
const isListed = (text: string): boolean =>
  text.trimStart().search(FIGURE_RE) === 0 && !/\d/.test(text.replace(FIGURE_RE, ''));
// An abstract has 150 words at most (PCT Rule 8.1(b), 37 CFR 1.72(b)), and this is
// generous. "Summary" may as well head a part of the description.
const MAX_ABSTRACT = 2500;
const SUMMARY_RE = /^\W*(?:summary|zusammenfassung)/i;

/** Does a paragraph open with a claim, or a sign from a list of them? */
const opensClaim = (p: Para | undefined): boolean =>
  !!p && (startsWithClaimNumber(p.text) || p.item?.label === 'number');
const opensRow = (p: Para | undefined): boolean =>
  !!p && (p.inTable || parseRefList(p.text).entries.length > 0);

/**
 * Find the headings and choose those the sections start at.
 */
function locate(paras: Para[]): {
  headings: LocatedHeading[];
  descH: LocatedHeading | null;
  claimsH: LocatedHeading | null;
  signListH: LocatedHeading | null;
} {
  const found: LocatedHeading[] = [];
  paras.forEach((p, index) => {
    const hit = TOC_STYLE_RE.test(p.style) ? null : matchHeading(p.text);
    if (!hit) return;
    // What announces the claims has one after it, and is none ("9. The process of
    // claim 1, comprising:").
    if (hit.depends && hit.kind === SECTION_KINDS.CLAIMS) {
      const next = paras.slice(index + 1).find((o) => o.text.trim());
      if (opensClaim(p) || !opensClaim(next)) return;
    }
    found.push({ ...hit, index });
  });
  /** The paragraphs with text between a heading and the next one. */
  const under = (h: LocatedHeading): Para[] => {
    const next = found.find((o) => o.index > h.index);
    return paras.slice(h.index + 1, next?.index).filter((p) => p.text.trim());
  };
  // "Claims" in a table of contents has no claim after it.
  const beforeClaim = (h: LocatedHeading): boolean => opensClaim(under(h)[0]);
  const all = (kind: SectionKind) => found.filter((h) => h.kind === kind);
  const claims = all(SECTION_KINDS.CLAIMS);
  const claimsH =
    claims.find((h) => !h.depends && beforeClaim(h)) ??
    claims.find(beforeClaim) ??
    claims.find((h) => under(h).length) ??
    claims[0] ??
    null;

  const lists = all(SECTION_KINDS.SIGN_LIST);
  const signListH =
    lists.find((h) => opensRow(under(h)[0])) ??
    lists.find((h) => under(h).length) ??
    lists[0] ??
    null;

  // "Description of the Drawings" over a list of the figures, with the detailed
  // description still to come.
  const descs = all(SECTION_KINDS.DETAILED_DESC);
  const strong = descs.filter((h) => !h.depends);
  for (const h of strong.slice(0, -1)) {
    const lines = under(h).map((p) => p.text);
    if (lines.filter(isListed).length * 2 > lines.length) h.kind = SECTION_KINDS.FIGURE_LISTING;
  }
  const figures = all(SECTION_KINDS.FIGURE_LISTING)[0];
  const candidates = strong.filter((h) => h.kind === SECTION_KINDS.DETAILED_DESC);
  const descH =
    // In a table of contents there is nothing between this one and the claims.
    candidates.find((h) => {
      const next = found.find((o) => o.index > h.index && o.kind !== SECTION_KINDS.DETAILED_DESC);
      return candidates.some(
        (c) =>
          (c === h || c.index > h.index) && c.index < (next?.index ?? Infinity) && under(c).length
      );
    }) ??
    candidates[0] ??
    // "Description" says little, but after the list of figures it can only be one.
    descs.find((h) => h.depends && figures && h.index > figures.index) ??
    null;

  const headings = found.filter((h) => {
    if (h.depends) return h === claimsH || h === descH;
    if (h.kind !== SECTION_KINDS.ABSTRACT || !SUMMARY_RE.test(paras[h.index]?.text ?? ''))
      return true;
    return under(h).reduce((n, p) => n + p.text.length, 0) <= MAX_ABSTRACT;
  });
  return { headings, descH, claimsH, signListH };
}

// The end of a claim: each is one sentence, so a list that starts before the
// sentence has ended is a list inside the claim.
const SENTENCE_END_RE = /[.!?]["'“”»›)\]]*$/;

/**
 * Word numbers list items itself, so an auto-numbered claim arrives as "A device
 * comprising…" with no "1.". isClaimNumber() (constants.ts) needs a literal
 * line-leading digit, so without this every claims-mode check silently goes dead.
 *
 * The number Word shows is put in front of the text and recorded on the provenance
 * handle, so that export can strip it again (otherwise Word would double-number).
 * Only claims get one: the steps inside a claim may be a numbered list as well, and
 * would each read as a claim of their own. A claim numbered in a way that is no
 * claim number ("1.2.", "IV.") is reported via `unusualNumbering`.
 */
function applyClaimNumbering(
  paras: Para[],
  known: ReadonlyMap<string, boolean>
): {
  paras: Para[];
  areClaims: Map<string, boolean>;
  synthesized: number;
  unusual: boolean;
} {
  let synthesized = 0,
    unusual = false,
    last = 0, // the number of the claim before
    inside = false; // a claim has begun and its sentence has not ended
  const areClaims = new Map(known);
  const out = paras.map((p) => {
    const line = p.text.trim();
    if (!line) return p;
    const typed = startsWithClaimNumber(p.text);
    let prefix = '';
    if (p.item && p.item.label !== 'mark' && !typed) {
      const { list, label, n } = p.item;
      if (label === 'other') unusual ||= !inside;
      else {
        // Steps are counted from 1; what carries on from the claim before is one.
        if (!areClaims.has(list)) areClaims.set(list, !inside || n === last + 1);
        if (areClaims.get(list)) prefix = `${n}. `;
      }
    }
    if (typed || prefix) last = parseInt(prefix || line, 10);
    inside = last > 0 && !SENTENCE_END_RE.test(line);
    if (!prefix) return p;
    synthesized++;
    // In front of the text, not of a page break the claim opens with, where the
    // number would stand on a line of its own.
    const text = p.text.replace(/^(?:\s*\n)?/, (breaks) => breaks + prefix);
    return { ...p, text, src: { ...p.src, synthesizedPrefix: prefix } };
  });
  return { paras: out, areClaims, synthesized, unusual };
}

/** Join paragraphs into buffer text, trimming leading/trailing blank lines. */
const toText = (paras: Para[]): string => bufferLines(paras).lines.join('\n');

/** Why the reference list could not be written back. */
export type RefListRefusal = 'noSection' | 'table';

export type RefListWritable = { ok: true } | { ok: false; reason: RefListRefusal };

/**
 * Can an edited reference-sign list be written back into the source document?
 *
 * Export rewrites the paragraphs a buffer came from, which is only meaningful
 * when those paragraphs are the list and nothing else. Two ways that fails:
 *
 *  - `noSection`: no sign-list heading, so there is no region to write into.
 *  - `table`: the list is a table, so every cell is its own paragraph and the
 *    buffer reads "10 / device / 12 / housing" down the lines. Diffing edited
 *    text against that moves values between cells.
 *
 * The caller exports the other buffers regardless and reports the reason; the
 * list is never guessed at.
 */
export function refListWritable(split: SplitResult | null | undefined): RefListWritable {
  const paras = split?.signListParas || [];
  if (!split?.detected?.signList || !paras.length) return { ok: false, reason: 'noSection' };
  if (paras.some((p) => p.inTable)) return { ok: false, reason: 'table' };
  return { ok: true };
}

/**
 * The text of sections already located.
 * @param claimLists From an earlier split of the same document. Which lists hold
 *   claims is read off the text around them, which may have been edited since
 */
export function readSections(
  paragraphs: Para[],
  sections: Sections,
  claimLists: ReadonlyMap<string, boolean> = new Map()
): SectionTexts {
  const parasOf = (spans: Span[]): Para[] =>
    spans.flatMap(([from, to]) => paragraphs.slice(from, to));
  const descParas = parasOf(sections.description);
  const signListParas = parasOf(sections.signList);
  const numbering = applyClaimNumbering(parasOf(sections.claims), claimLists);
  const claimsParas = numbering.paras;
  return {
    description: toText(descParas),
    claims: toText(claimsParas),
    signList: toText(signListParas),
    descParas,
    claimsParas,
    signListParas,
    claimLists: numbering.areClaims,
    synthesizedClaimNumbers: numbering.synthesized,
    unusualNumbering: numbering.unusual,
  };
}

/** Split a parsed document into the Description and Claims buffers. */
export function splitPatentDoc(doc: Pick<PatentDoc, 'paragraphs'> | null | undefined): SplitResult {
  const paragraphs = doc?.paragraphs || [];
  const { headings, descH, claimsH, signListH } = locate(paragraphs);

  // ── section ranges ──────────────────────────────────────────────────────────
  // Each section runs from just after its own heading to the first heading of a
  // kind that normally follows it. That is right for a document laid out in the
  // usual order, and NOT enough on its own:
  //
  // A draft whose claims heading precedes the detailed-description heading (an
  // amendment sheet, a response to an office action) gave the claims a stop list
  // that does not mention the description, so the claims section ran to the end
  // of the document and swallowed the description whole. Both buffers then owned
  // the same paragraphs, and exporting wrote two different texts over one range
  // — the description section simply vanished from the exported file. The
  // buffers MUST be disjoint; export splices into the paragraphs they name.
  //
  // So every section is additionally clipped at every OTHER located section's
  // heading, which makes the ranges disjoint whatever order the document is in.
  // Deliberately only the sections actually located, not every heading of a
  // section kind: clipping at those would truncate a German description at its
  // own "Ausführungsbeispiel 2" subheading.
  const located = [descH, claimsH, signListH]
    .filter((h): h is LocatedHeading => h !== null)
    .map((h) => h.index);
  const spanAfter = (heading: LocatedHeading | null, ...stopKinds: SectionKind[]): Span[] => {
    if (!heading) return [];
    const stop = headings.find((h) => h.index > heading.index && stopKinds.includes(h.kind));
    const to = Math.min(
      stop?.index ?? paragraphs.length,
      ...located.filter((i) => i > heading.index)
    );
    return [[heading.index + 1, to]];
  };

  const { CLAIMS, SIGN_LIST, ABSTRACT } = SECTION_KINDS;
  // The reference-sign list: excluded from the description and claims buffers,
  // but returned so it can be reconciled against them rather than discarded.
  // The list is commonly placed BEFORE the claims (Description →
  // Bezugszeichenliste/reference signs → Claims), not just after them, so both
  // stop kinds are needed or a list preceding the claims would run straight
  // through the claims heading and swallow the claims section too.
  let signList = spanAfter(signListH, CLAIMS, ABSTRACT);
  let description = spanAfter(descH, CLAIMS, SIGN_LIST, ABSTRACT);

  // No detailed-description heading → do not guess. Hand back everything before
  // the claims (or the whole document) and let the banner say so — everything but
  // the list of signs. Its rows read as text give every sign the term of the one
  // above it, and all of them are inconsistent.
  if (!descH) {
    const end = claimsH?.index ?? paragraphs.length;
    description = [[0, end]];
    if (signListH && signListH.index < end) {
      // With no heading to end it, the list ends where prose begins.
      const from = signListH.index + 1;
      const prose = paragraphs.findIndex(
        (p, i) => i >= from && !opensRow(p) && /\.\s*$/.test(p.text)
      );
      const to = Math.min(signList[0]?.[1] ?? end, prose < 0 ? end : prose);
      signList = [[from, to]];
      description = [
        [0, signListH.index],
        [to, end],
      ];
    }
  }

  const sections = { description, claims: spanAfter(claimsH, SIGN_LIST, ABSTRACT), signList };
  const texts = readSections(paragraphs, sections);
  const textOf = (h: LocatedHeading | null): string | null =>
    h && (paragraphs[h.index]?.text.trim() ?? null);

  return {
    ...texts,
    sections,
    // Whichever dictionary matched. The claims heading is the most standardised, so
    // it wins when the two disagree.
    lang: claimsH?.lang || descH?.lang || null,
    detected: {
      description: !!descH,
      claims: !!claimsH,
      signList: !!signListH,
      descHeading: textOf(descH),
      claimsHeading: textOf(claimsH),
      fellBack: !descH,
      headings: headings.map((h) => ({ kind: h.kind, lang: h.lang, text: textOf(h) ?? '' })),
    },
  };
}
