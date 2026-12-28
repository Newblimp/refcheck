// ── .docx WRITER (round-trip export) ─────────────────────────────────────────
// Writes edited buffer text back into the ORIGINAL file. Only paragraphs the
// user actually changed are rewritten; every other paragraph, and every other
// part of the ZIP, is preserved byte-for-byte.
//
// The shape of the job: a buffer edit is turned into a list of SPLICES into
// word/document.xml — {xmlStart, xmlEnd, xml} — which are then applied
// together. Three neighbours do the thinking:
//
//   lineDiff.ts        which old line became which new line
//   claimNumbering.ts  where a claim's number belongs in the exported file
//   paraXml.ts         how a paragraph takes new text without losing what else it
//                      holds

import { unzipSync, zipSync, strToU8 } from 'fflate';
import { blankEdges, bufferLines } from '../blankEdges.ts';
import { DocxError, readDocx } from './read.ts';
import type { Para, PatentDoc } from './read.ts';
import { alignLines } from './lineDiff.ts';
import {
  applyCuts,
  editParagraph,
  endBreaks,
  endsPage,
  fileText,
  mustStay,
  newParagraph,
  runFor,
} from './paraXml.ts';
import type { EndBreaks } from './paraXml.ts';
import {
  claimKey,
  isClaimLine,
  stripAutoNumber,
  claimListTemplate,
  conformClaim,
  unlisted,
} from './claimNumbering.ts';

export { alignLines };

/** One replacement or insertion into document.xml. */
export interface Splice {
  xmlStart: number;
  /** Equal to xmlStart for an insertion. */
  xmlEnd: number;
  xml: string;
  /** True for an insertion — it must be ordered after a replacement at the same offset. */
  append?: boolean;
}

/** One buffer to write back, with the paragraphs it came from. */
export interface WriteBuffer {
  paras: Para[];
  text: string;
  /** Set on the claims buffer so its claim lines keep the section's numbering style. */
  claims?: boolean;
}

/** One section of a freshly generated (never-imported) document. */
export interface NewSection {
  heading?: string;
  text?: string;
}

// ── planning the splices ─────────────────────────────────────────────────────

/**
 * The paragraph a newly inserted one should copy its formatting from.
 *
 * Not simply the neighbour: a blank spacer paragraph carries neither the claim
 * indentation nor the `<w:numPr>`, so cloning it drops the new claim to a
 * different alignment from every other claim — and, on an auto-numbered list,
 * leaves it unnumbered. Nor a table cell, for a paragraph outside the table.
 */
function templateNear(paras: Para[], i: number, inTable: boolean): Para | undefined {
  const nearest = (fits: (p: Para) => unknown): Para | undefined =>
    paras
      .slice(0, i + 1)
      .reverse()
      .find(fits) ?? paras.slice(i + 1).find(fits);
  return (
    nearest((p) => p.text.trim() && p.inTable === inTable) ??
    nearest((p) => p.text.trim()) ??
    paras[Math.max(0, Math.min(i, paras.length - 1))]
  );
}

/** A brand-new `<w:p>` carrying the surrounding paragraphs' formatting. */
function clonedParagraph(
  paras: Para[],
  i: number,
  line: string,
  listTpl: Para | null,
  opts: { claims?: boolean; inTable: boolean; end?: EndBreaks | null }
): string {
  // A claim always copies the list, wherever in the section it is being added.
  const tpl = listTpl && isClaimLine(line) ? listTpl : templateNear(paras, i, opts.inTable);
  // Only reachable with a non-empty `paras`, which planEdits guarantees.
  if (!tpl) return '';
  // An empty line is a spacer, and an empty list item would still consume a
  // claim number, so it inherits the formatting but never the numbering.
  if (!line.trim()) return newParagraph(unlisted(tpl), line, undefined, opts.end);
  const { para, text } = opts.claims
    ? conformClaim(tpl, line, listTpl)
    : { para: tpl, text: stripAutoNumber(line, tpl) };
  // Splitting a paragraph in two gives the text of one half to a new paragraph.
  const from = [paras[i], paras[i + 1]].find((p) => p && fileText(p).includes(text));
  return newParagraph(para, text, from, opts.end);
}

// A textarea hands back \n, but text pasted from another tool can carry CRLF or
// bare CR. Left alone those would make every line differ from its imported
// counterpart and rewrite the entire document; and a literal CR written into
// <w:t> is normalized back to a line break by any XML parser, so it would not
// survive the trip anyway.
const normalizeNewlines = (s: string): string => String(s).replace(/\r\n?/g, '\n');

/** What became of the lines of one paragraph. */
interface Fate {
  /** As they were. */
  was: string[];
  /** As they are; none are left of a deleted paragraph. */
  lines: string[];
  /** To add as new paragraphs after it. */
  added: string[];
  /** How many of those stand in front of the breaks it ends with, 0 for none. */
  breakAfter: number;
}

/** A line to add, and the breaks it takes over. */
interface NewLine {
  line: string;
  end?: EndBreaks | null;
}

/**
 * Work out which paragraphs changed, for one buffer.
 * @param paras      Paragraphs as imported
 * @param editedText Current buffer contents
 * @param opts       `claims` makes every claim line follow the section's own
 *   numbering style (see conformClaim). It is opt-in because only the claims
 *   buffer holds claims: a description line that happens to start with "1." is
 *   prose, not a list item.
 */
export function planEdits(
  paras: Para[],
  editedText: string,
  opts: { claims?: boolean } = {}
): Splice[] {
  if (!paras || !paras.length) return [];
  // The line array exactly as the importer assembled the buffer, so the diff
  // lines up with what the user actually saw.
  const { lines: visOld, owner: visOwner, before } = bufferLines(paras);

  const newLines = normalizeNewlines(editedText).split('\n');
  if (visOld.join('\n') === newLines.join('\n')) return [];

  const { map, head, insertAfter, tail } = alignLines(
    visOld,
    newLines,
    opts.claims ? claimKey : undefined
  );

  // What became of each paragraph's lines.
  const byPara = new Map<number, Fate>();
  /** The last line of each paragraph that has text. */
  const lastText = new Map<number, number>();
  visOwner.forEach((pi, li) => visOld[li]?.trim() && lastText.set(pi, li));
  visOwner.forEach((pi, li) => {
    const fate = byPara.get(pi) ?? { was: [], lines: [], added: [], breakAfter: 0 };
    byPara.set(pi, fate);
    fate.was.push(visOld[li] ?? '');
    const to = map[li];
    if (to != null) {
      if (!fate.added.length) fate.lines.push(newLines[to] ?? '');
      else fate.breakAfter ||= fate.added.length;
    }
    // A line added after this paragraph is a new paragraph. Folding it in as a
    // <w:br/> instead is what made an inserted claim show up indented and
    // unnumbered: a soft break inside a hanging-indent paragraph renders at the
    // indent, and Word's list numbering only counts paragraphs. But a line added
    // between two lines of ONE paragraph (a paragraph holding <w:br/>s of its own)
    // really does belong inside it.
    (li < (lastText.get(pi) ?? 0) ? fate.lines : fate.added).push(...(insertAfter.get(li) ?? []));
  });
  // Lines added past the end follow the last paragraph the user could SEE. Not the
  // last one in the section: toText() trims trailing blank ones, so appending after
  // those puts a blank line between the last claim and the new one that the buffer
  // never showed.
  const firstPi = visOwner[0] ?? 0;
  const lastPi = visOwner[visOwner.length - 1] ?? paras.length - 1;
  const lastFate = byPara.get(lastPi);
  if (lastFate && tail.length) {
    lastFate.added.push(...tail);
    // The buffer does not show either what ends the page there.
    if (tail.some((l) => l.trim())) lastFate.breakAfter = lastFate.added.length;
  }

  // How this section numbers its claims — Word's list, or numbers typed into
  // the text. Every claim line written below is made to match it.
  const listTpl = opts.claims ? claimListTemplate(paras) : null;
  // Never write our synthesized claim numbers back — the paragraph already
  // carries <w:numPr> and Word would render "1. 1. A device…".
  const finalise = (para: Para, line: string): { para: Para; text: string } =>
    opts.claims ? conformClaim(para, line, listTpl) : { para, text: stripAutoNumber(line, para) };

  const splices: Splice[] = [];
  /** Add lines as new paragraphs at `at`, formatted like those around paragraph `pi`. */
  const insert = (at: number, lines: NewLine[], pi: number, inTable: boolean): void => {
    if (!lines.length) return;
    const xml = lines
      .map(({ line, end }) => clonedParagraph(paras, pi, line, listTpl, { ...opts, inTable, end }))
      .join('');
    splices.push({ xmlStart: at, xmlEnd: at, xml, append: true });
  };
  // Beside the first or last cell of a table a line stands outside the table,
  // unless it was part of the text of the cell.
  const isPart = (p: Para, line: string): boolean =>
    !!line.trim() && fileText(p).includes(line.trim());

  for (const [pi, { was, lines, added, breakAfter }] of byPara) {
    const file = paras[pi];
    if (!file) continue;
    // What ends the page behind the paragraph moves behind the lines added there.
    let end = breakAfter ? endBreaks(file) : null;
    if (pi === lastPi && end && !end.sectPr && !endsPage(end.runs)) end = null;
    const para = end ? end.para : file;

    // Breaks at the edge of the section never showed in the buffer, so their
    // absence from it is no edit.
    const lead = pi === firstPi ? before.map((l) => `${l}\n`).join('') : '';
    const shown = (end ? was.slice(0, was.length - blankEdges(was).tail) : was).join('\n');
    const edge = (text: string): string =>
      lead + text + para.text.slice(lead.length + shown.length);
    const now = lines.join('\n');
    let xml = para.src.xml;
    if (!now.trim() && (shown.trim() || !lines.length)) {
      // Its text is gone. If it has to stay it no longer takes up a number, and a
      // page break stays where the buffer still shows a line for it or never did.
      const breaks = endsPage(xml) ? edge('\n'.repeat(lines.length)) : now;
      const stays = lines.length || breaks || mustStay(para);
      xml = stays ? editParagraph(para, breaks, unlisted(para).src.pPrXml) : '';
    } else if (now !== shown) {
      // Whatever the user left alone stays as it is, numbering included.
      const { para: as, text } = finalise(para, now);
      // The numbering can change without the text: the claim text can be identical
      // and still be sitting in the wrong kind of paragraph.
      xml = editParagraph(para, edge(text), as.src.pPrXml);
    }
    const { xmlStart, xmlEnd, before: above, after: below } = file.src;
    if (xml !== file.src.xml) splices.push({ xmlStart, xmlEnd, xml });

    const behind = added.map((line, i) => ({ line, end: i + 1 === breakAfter ? end : null }));
    let n = behind.findIndex(({ line }) => below !== xmlEnd && !isPart(file, line));
    if (n < 0) n = behind.length;
    insert(xmlEnd, behind.slice(0, n), pi, file.inTable);
    insert(below, behind.slice(n), pi, false);
    if (pi !== firstPi) continue;
    n = head.length;
    while (n > 0 && above !== xmlStart && isPart(file, head[n - 1] ?? '')) n--;
    if (above === xmlStart) n = 0;
    const front = head.map((line) => ({ line }));
    insert(above, front.slice(0, n), pi, false);
    insert(xmlStart, front.slice(n), pi, file.inTable);
  }
  return splices;
}

// ── applying the splices ─────────────────────────────────────────────────────

/**
 * Order splices for back-to-front application, and refuse to apply a set that
 * would corrupt the document.
 *
 * Two rules, and the second one was a real defect. At the SAME offset an
 * insertion and a replacement can meet: a line inserted after paragraph P lands
 * at P's xmlEnd, which is exactly the xmlStart of paragraph P+1, and P+1 may
 * have been edited too. Applying the insertion first leaves the replacement's
 * range pointing at the text just inserted, so it eats the new paragraph and
 * cuts the next one in half — what comes out is not well-formed XML at all and
 * Word refuses to open it. The replacement has to go first; the insertion then
 * lands cleanly in front of it.
 *
 * Anything still overlapping after that is a bug upstream (most likely two
 * buffers claiming the same paragraphs — see the section clipping in
 * docSplit.ts), and a silently mangled patent application is far worse than a
 * failed export, so it throws.
 *
 * @param xmlLength Length of the document the offsets refer to
 * @throws {DocxError} code 'spliceOverlap'
 */
export function orderSplices(splices: Splice[], xmlLength: number): Splice[] {
  const ordered = [...splices].sort(
    // Descending by offset, and at equal offsets replacements before insertions.
    // Written as a subtraction so the comparator is a total order — a
    // `? -1 : 1` form is not, and sort may then do anything it likes with it.
    (x, y) => y.xmlStart - x.xmlStart || (x.append ? 1 : 0) - (y.append ? 1 : 0)
  );
  let lowestTouched = xmlLength;
  for (const s of ordered) {
    if (s.xmlStart < 0 || s.xmlEnd < s.xmlStart || s.xmlEnd > xmlLength)
      throw new DocxError('spliceOverlap');
    // Ranges are visited in descending order, so each must end at or before the
    // lowest offset any splice later in the document reached. An insertion
    // (start === end) sitting exactly on that boundary is fine — it is a point,
    // not a range, and the ordering above already puts it after the replacement
    // it shares the offset with.
    if (s.xmlEnd > lowestTouched) throw new DocxError('spliceOverlap');
    lowestTouched = Math.min(lowestTouched, s.xmlStart);
  }
  return ordered;
}

/** Apply splices to document.xml. */
const applySplices = (xml: string, splices: Splice[]): string =>
  applyCuts(
    xml,
    orderSplices(splices, xml.length)
      .reverse()
      .map((s) => ({ from: s.xmlStart, to: s.xmlEnd, text: s.xml }))
  );

/** What an export changes in document.xml, over all buffers. */
export const planDocx = (buffers: WriteBuffer[]): Splice[] =>
  buffers.flatMap((b) => planEdits(b.paras, b.text, { claims: b.claims }));

/** Where something at `at` that no splice touches stands once they are applied. */
export const offsetAfter = (splices: Splice[], at: number): number =>
  splices.reduce(
    (to, s) => (s.xmlStart <= at ? to + s.xml.length - (s.xmlEnd - s.xmlStart) : to),
    at
  );

/** Produce an edited .docx: planDocx and spliceDocx in one. */
export const writeDocx = (doc: PatentDoc, buffers: WriteBuffer[]): Uint8Array =>
  spliceDocx(doc, planDocx(buffers));

/**
 * The file with these changes made to it.
 * @throws {DocxError} code 'spliceOverlap' rather than emitting a broken file
 */
export function spliceDocx(doc: PatentDoc, splices: Splice[]): Uint8Array {
  const xml = applySplices(doc.documentXml, splices);
  const entries = unzipSync(doc.bytes);
  entries[doc.part] = strToU8(xml);
  return zipSync(entries, { level: 6 });
}

/** Build a minimal .docx from plain text, for buffers that were never imported. */
export function createDocx(sections: NewSection[]): Uint8Array {
  const body = sections
    .map((sec) => {
      const head = sec.heading
        ? `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${runFor(sec.heading)}</w:p>`
        : '';
      const paras = normalizeNewlines(sec.text || '')
        .split('\n')
        .map((l) => `<w:p>${runFor(l)}</w:p>`)
        .join('');
      return head + paras;
    })
    .join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(rels),
      'word/document.xml': strToU8(documentXml),
    },
    { level: 6 }
  );
}

/** Read back document.xml from a produced file — used by the tests. */
export const documentXmlOf = (bytes: Uint8Array): string => readDocx(bytes).documentXml;
