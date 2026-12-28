// ── CLAIM NUMBERING ON EXPORT ────────────────────────────────────────────────
// A claim's number can live in one of two places, and the exported file has to
// put it back where the source had it:
//
//   Word list   the paragraph carries <w:numPr>, Word renders the number, and
//               the text itself starts straight at "A device comprising…"
//   typed       the number is literal text at the start of the paragraph and no
//               <w:numPr> exists
//
// The import papers over the difference — it synthesizes "N. " for Word-numbered
// claims so the rest of the tool can find them (see docSplit.applyClaimNumbering)
// — so the writer has to undo that paper-over, and it has to do it per section
// rather than per paragraph. Which paragraph a claim line lands in is an
// artefact of the diff; how the section numbers its claims is not.
//
// Everything here is a pure function of a paragraph plus a line of text; nothing
// touches the zip or the buffer.

import { startsWithClaimNumber, stripClaimNumber } from '../constants.ts';
import { copiedProps, sectionBreakIn } from './paraXml.ts';
import type { Para } from './read.ts';

/** `<w:numPr>…</w:numPr>`, self-closing or not. */
const NUMPR_RE = /<w:numPr\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:numPr>)/;
/** Takes a paragraph out of the list its style puts it into. */
const NO_LIST = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr>';
// The children of <w:pPr> have a fixed order; these come before <w:numPr>.
const BEFORE_NUMPR_RE =
  /^<w:pPr\b[^>]*>(?:\s*<w:(?:pStyle|keepNext|keepLines|pageBreakBefore|framePr|widowControl)\b[^>]*\/>)*/;

/** Is this line a claim (i.e. does it open with a number)? */
export const isClaimLine = startsWithClaimNumber;

/**
 * What identifies a claims line when old and new are paired up: its text without
 * WHICH number it has. An inserted claim renumbers all below it, and pairing
 * those by position moved every claim into its neighbour's paragraph.
 */
export const claimKey = (line: string): string =>
  isClaimLine(line) ? `1. ${stripClaimNumber(line)}` : line;

/**
 * Text to write into a paragraph whose number comes from Word's list numbering.
 *
 * The import synthesizes "N. " for auto-numbered claims (they carry no number
 * in the text at all), and writing that back would make Word render "1. 1. A
 * device…". Stripping the *recorded* prefix is not enough: an edit that inserts
 * a claim renumbers the ones below it, so the paragraph whose prefix was "2. "
 * now reads "3. …" and the literal number survives. A synthesized prefix is
 * proof that the numbering is Word's, so any leading claim number goes.
 */
export function stripAutoNumber(text: string, para: Para): string {
  return para.src.synthesizedPrefix ? stripClaimNumber(text) : text;
}

/**
 * The claim paragraph that shows how this section numbers its claims, or null
 * when the numbers are typed into the text.
 *
 * The FIRST claim decides. A synthesized prefix is the marker of a Word list: the
 * import injects one exactly when the number of a claim is Word's.
 *
 * @param paras The claims section's paragraphs
 */
export function claimListTemplate(paras: Para[]): Para | null {
  const first = paras.find((p) => p.src.synthesizedPrefix || isClaimLine(p.text));
  return first?.src.synthesizedPrefix ? first : null;
}

/** The paragraph taken out of Word's list, for text that carries its own number or none. */
export function unlisted(para: Para): Para {
  if (!para.item) return para;
  // What the paragraph was before a tracked change stays on record as it was.
  const [now = '', ...before] = para.src.pPrXml.split(/(?=<w:pPrChange\b)/);
  let pPrXml = now.replace(NUMPR_RE, para.styleListed ? NO_LIST : '');
  if (para.styleListed && !pPrXml.includes(NO_LIST))
    pPrXml =
      BEFORE_NUMPR_RE.test(now) && !now.endsWith('/>')
        ? now.replace(BEFORE_NUMPR_RE, (head) => head + NO_LIST)
        : `<w:pPr>${NO_LIST}</w:pPr>`;
  const src = { ...para.src, pPrXml: pPrXml + before.join(''), synthesizedPrefix: '' };
  return { ...para, src, item: null };
}

/**
 * Put a line of the claims buffer in a paragraph that shows what the buffer
 * shows: a number where the line opens with one, supplied the way the rest of
 * the section does it, and none where it does not.
 *
 * Paragraph identity is positional, so any line can land in any paragraph. A
 * claim can land in a paragraph that was never one (the plain paragraph after
 * the last list item), and the text of a claim can land in a list item (one
 * claim split over two lines), where Word would number it as a claim of its own
 * and shift every claim below.
 *
 * A paragraph that already is what the line needs is returned as it is, with
 * its own indentation: only its text is anyone's business here.
 *
 * @param para    The paragraph the line landed in
 * @param listTpl From claimListTemplate
 */
export function conformClaim(
  para: Para,
  line: string,
  listTpl: Para | null
): { para: Para; text: string } {
  const own = para.src.synthesizedPrefix;
  if (!isClaimLine(line)) return { para: own ? unlisted(para) : para, text: line };
  // Word numbers this claim already. Where the others are typed, only for as long
  // as it is to show the number Word gives it.
  if (own && (listTpl || line.trimStart().startsWith(own)))
    return { para, text: stripClaimNumber(line) };
  // The number is part of the text, so nothing may carry list numbering that
  // would add a second one in front of it.
  if (!listTpl) return { para: unlisted(para), text: line };
  // Word supplies the number, so the paragraph must become a list item and the
  // typed number must go.
  const src = {
    ...para.src,
    pPrXml: copiedProps(listTpl.src.pPrXml, sectionBreakIn(para.src.pPrXml)),
    synthesizedPrefix: listTpl.src.synthesizedPrefix,
  };
  return { para: { ...para, src, item: listTpl.item }, text: stripClaimNumber(line) };
}
