// ── PARAGRAPH MARKUP ─────────────────────────────────────────────────────────
// Everything that turns text into a `<w:p>`. An edited paragraph is not rebuilt:
// only the characters that changed are, in the run they stand in. The buffer shows
// nothing of a paragraph but its text, so anything rebuilt from the buffer alone
// loses the rest — italics, footnotes, equations, pictures — without a word.

import { xmlText } from './xmlText.ts';
import { textEdits } from './textDiff.ts';
import { docxXmlToParagraphs } from './read.ts';
import type { Para, TextPiece } from './read.ts';

/** One replacement in a string, by offsets into the original. */
export interface Cut {
  from: number;
  to: number;
  text: string;
}

/** Apply replacements given in ascending order, joining the pieces once. */
export function applyCuts(source: string, cuts: Cut[]): string {
  const out: string[] = [];
  let at = 0;
  for (const { from, to, text } of cuts) {
    out.push(source.slice(at, from), text);
    at = to;
  }
  out.push(source.slice(at));
  return out.join('');
}

// Word expresses a line break, a tab and the two special hyphens structurally
// rather than as characters, so those characters in the buffer have to become
// elements again. This is the exact inverse of CHAR_ELEMENTS in read.ts — the two
// sides must stay in step, or a paragraph changes shape merely by being edited.
const SPLIT_RE = /([\n\t\u2011\u00AD])/;
const AS_ELEMENT: Record<string, string> = {
  '\n': '<w:br/>',
  '\t': '<w:tab/>',
  '\u2011': '<w:noBreakHyphen/>',
  '\u00AD': '<w:softHyphen/>',
};

/** Text as it stands inside a run, without the run. */
const runContent = (text: string): string =>
  text
    .split(SPLIT_RE)
    .map((part) => AS_ELEMENT[part] ?? (part && `<w:t xml:space="preserve">${xmlText(part)}</w:t>`))
    .join('');

/** Text as a run of its own. */
export const runFor = (text: string, rPrXml = ''): string =>
  `<w:r>${rPrXml}${runContent(text) || '<w:t xml:space="preserve"></w:t>'}</w:r>`;

/** The paragraph's text as the file has it, without a number the import put in front. */
export const fileText = (para: Para): string => para.src.pieces.map((p) => p.text).join('');

/** The formatting most of the paragraph's text has. */
function bodyFormat({ src }: Para): string {
  const share = new Map<string, number>();
  for (const { rPrXml, text } of src.pieces)
    share.set(rPrXml, (share.get(rPrXml) ?? 0) + text.trim().length);
  let best = '';
  for (const [rPrXml, n] of share) if (n > (share.get(best) ?? 0)) best = rPrXml;
  return best;
}

/** What a piece holds after the edit: its text, or for an element also the element. */
function pieceXml(piece: TextPiece, xml: string, text: string): string {
  const own = piece.element ? text.indexOf(piece.text) : -1;
  if (own < 0) return runContent(text);
  // Not any <w:br/>: a page break has to stay one.
  return (
    runContent(text.slice(0, own)) +
    xml.slice(piece.start, piece.end) +
    runContent(text.slice(own + 1))
  );
}

/**
 * The paragraph with new text, and new paragraph properties if any are given.
 *
 * What goes is the text that went, and nothing else. New text takes the formatting
 * of the text it replaces — of most of it, where that was mixed — or continues what
 * stands in front of it, as it does when typed in Word.
 */
export function editParagraph(para: Para, text: string, pPrXml = para.src.pPrXml): string {
  const { xml, pieces, pAttrs } = para.src;
  const now = pieces.map((p) => p.text);
  const starts: number[] = [];
  let length = 0;
  for (const p of pieces) {
    starts.push(length);
    length += p.text.length;
  }

  // From the back, so that the offsets of an edit are still good when it is reached.
  for (const edit of textEdits(now.join(''), text).reverse()) {
    let target = -1,
      most = -1;
    const hit: [i: number, from: number, to: number][] = [];
    for (let i = 0; i < pieces.length; i++) {
      const len = pieces[i]?.text.length ?? 0;
      const from = Math.max(0, edit.from - (starts[i] ?? 0));
      const to = Math.min(len, edit.to - (starts[i] ?? 0));
      const inside = edit.from === edit.to ? from === to && (from > 0 || !edit.from) : from < to;
      if (!inside) continue;
      hit.push([i, from, to]);
      if (to - from > most) {
        most = to - from;
        target = i;
      }
    }
    for (const [i, from, to] of hit) {
      const old = now[i] ?? '';
      now[i] = old.slice(0, from) + (i === target ? edit.text : '') + old.slice(to);
    }
  }

  const open = `<w:p${pAttrs}>`;
  if (xml.endsWith('/>')) return `${open}${pPrXml}${text ? runFor(text) : ''}</w:p>`; // <w:p/>

  const cuts: Cut[] = [];
  if (pPrXml !== para.src.pPrXml) {
    const from = para.src.pPrXml ? xml.indexOf(para.src.pPrXml) : open.length;
    cuts.push({ from, to: from + para.src.pPrXml.length, text: pPrXml });
  }
  pieces.forEach((p, i) => {
    const is = now[i] ?? '';
    if (is !== p.text) cuts.push({ from: p.start, to: p.end, text: pieceXml(p, xml, is) });
  });
  if (text && !pieces.length) {
    const end = xml.lastIndexOf('</w:p>');
    cuts.push({ from: end, to: end, text: runFor(text) });
  }
  return applyCuts(xml, cuts);
}

// A section break. A tracked change to one holds another, hence the greedy match.
const SECT_RE = /<w:sectPr\b(?:[^>]*\/>|[\s\S]*<\/w:sectPr>)/;
const PAGE_RE = /<w:br\b[^>]*\bw:type="(?:page|column)"/;

/** Does some markup hold a page or column break? */
export const endsPage = (xml: string): boolean => PAGE_RE.test(xml);

/** A paragraph and the breaks it ends with, taken apart. */
export interface EndBreaks {
  /** The paragraph without them. */
  para: Para;
  /** The breaks behind its text, each in a run of its own. */
  runs: string;
  /** The section break in its properties. */
  sectPr: string;
}

/**
 * Take the breaks off the end of a paragraph, so that what is added in front of them
 * can take them over; null when there are none.
 */
export function endBreaks(para: Para): EndBreaks | null {
  const { xml, pieces, pPrXml } = para.src;
  let end = pieces.length;
  while (end > 0 && !pieces[end - 1]?.text.trim()) end--;
  const breaks = pieces.slice(end);
  const sectPr = sectionBreakIn(pPrXml);
  if (!sectPr && !breaks.some((p) => p.text === '\n')) return null;

  const cuts = breaks.map((p) => ({ from: p.start, to: p.end, text: '' }));
  const at = xml.indexOf(sectPr);
  if (sectPr) cuts.unshift({ from: at, to: at + sectPr.length, text: '' });
  const [without] = docxXmlToParagraphs(applyCuts(xml, cuts));
  if (!without) return null;
  const length = breaks.reduce((n, p) => n + p.text.length, 0);
  const { xmlStart, xmlEnd, before, after, synthesizedPrefix } = para.src;
  return {
    para: {
      ...para,
      text: para.text.slice(0, para.text.length - length),
      src: { ...without.src, xmlStart, xmlEnd, before, after, synthesizedPrefix },
    },
    runs: breaks.map((p) => `<w:r>${p.rPrXml}${xml.slice(p.start, p.end)}</w:r>`).join(''),
    sectPr,
  };
}

// What must not be in the file twice: ids Word anchors comments and revisions to
// (`w14:paraId`), a section break, and the marks of a tracked change, which would
// have the new paragraph deleted along with the old one.
const ONCE_ATTR_RE = /\s+w14:(?:paraId|textId)="[^"]*"/g;
const ONCE_RE =
  /<w:(pPrChange|rPrChange)\b[^>]*?(?:\/>|>[\s\S]*?<\/w:\1>)|<w:(?:ins|del|moveFrom|moveTo)\b[^>]*\/>/g;

/** The section break in some paragraph properties, or ''. */
export const sectionBreakIn = (pPrXml: string): string => SECT_RE.exec(pPrXml)?.[0] ?? '';

/**
 * The properties of one paragraph for the use of another, which may have a section
 * break of its own.
 */
export function copiedProps(pPrXml: string, sectPr = ''): string {
  const props = pPrXml.replace(SECT_RE, '').replace(ONCE_RE, '');
  if (!sectPr) return props;
  // It is the last of the properties, now that no tracked change follows.
  const open = props.endsWith('</w:pPr>') ? props.slice(0, -'</w:pPr>'.length) : '<w:pPr>';
  return `${open}${sectPr}</w:pPr>`;
}

/**
 * A new paragraph formatted like `para`.
 * @param from Where its text was before, if it was part of a paragraph: the second
 *   half of a split one keeps its italics
 * @param end Breaks it takes over from the paragraph in front of it
 */
export function newParagraph(
  para: Para,
  text: string,
  from?: Para,
  end?: Pick<EndBreaks, 'runs' | 'sectPr'> | null
): string {
  const { pAttrs, pPrXml } = para.src;
  let runs = '';
  let at = from && text.trim() ? fileText(from).indexOf(text) : -1;
  if (from && at >= 0) {
    let left = text;
    for (const piece of from.src.pieces) {
      const part = left.slice(0, Math.max(0, piece.text.length - at));
      if (part) runs += runFor(part, piece.rPrXml);
      left = left.slice(part.length);
      at = Math.max(0, at - piece.text.length);
    }
  } else runs = runFor(text, bodyFormat(para));
  const props = copiedProps(pPrXml, end?.sectPr);
  const open = `<w:p${pAttrs.replace(ONCE_ATTR_RE, '')}>`;
  return `${open}${props}${runs.replace(ONCE_RE, '')}${end?.runs ?? ''}</w:p>`;
}

// Deleting text must not delete these: the buffer shows no trace of them.
const HELD_RE = /<(?:w:(?:drawing|pict|object|sectPr)|m:oMath)\b/g;
const FIELD_RE = /<w:fldChar\b[^>]*?w:fldCharType="(begin|end)"/g;

/** How many pictures, objects, equations and section breaks some markup holds. */
export const heldIn = (xml: string): number => xml.match(HELD_RE)?.length ?? 0;

// These do go with the paragraph they stand in, as in Word, where one sees them go.
const NOTE_RE = /<w:(?:footnote|endnote|comment)Reference\b/g;

/** How many footnotes, endnotes and comments some markup refers to. */
export const notesIn = (xml: string): number => xml.match(NOTE_RE)?.length ?? 0;

/** Must the paragraph stay when all its text goes? */
export function mustStay({ endsCell, src }: Para): boolean {
  // A table cell without a paragraph is a corrupt file, and so is a field that
  // begins in one paragraph (a table of contents) and never ends.
  let open = 0;
  for (const [, type] of src.xml.matchAll(FIELD_RE)) open += type === 'begin' ? 1 : -1;
  return endsCell || open !== 0 || heldIn(src.xml) > 0;
}
