// Test helper: build real .docx bytes in memory, so no binary fixture has to be
// committed. Shared by read/write/import tests.
import { zipSync, strToU8 } from 'fflate';
import { escapeMarkup } from '../escape.ts';

/** How a fixture paragraph should be built. */
export interface ParaOpts {
  style?: string;
  /** Give the paragraph Word list numbering. */
  num?: boolean;
  ilvl?: number;
  numId?: number;
  bold?: boolean;
  italic?: boolean;
  /** Bypass the builder entirely and emit this markup verbatim. */
  raw?: string;
}

/** One `<w:p>`. */
export function para(text: string, opts: ParaOpts = {}): string {
  if (opts.raw) return opts.raw;
  const props: string[] = [];
  if (opts.style) props.push(`<w:pStyle w:val="${opts.style}"/>`);
  if (opts.num) {
    props.push(
      `<w:numPr><w:ilvl w:val="${opts.ilvl ?? 0}"/><w:numId w:val="${opts.numId ?? 1}"/></w:numPr>`
    );
  }
  const pPr = props.length ? `<w:pPr>${props.join('')}</w:pPr>` : '';
  const rPr =
    opts.bold || opts.italic
      ? `<w:rPr>${opts.bold ? '<w:b/>' : ''}${opts.italic ? '<w:i/>' : ''}</w:rPr>`
      : '';
  const esc = escapeMarkup(text);
  return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc}</w:t></w:r></w:p>`;
}

/** One level of a list in word/numbering.xml. */
export const level = (ilvl: number, text: string, format = 'decimal', more = ''): string =>
  `<w:lvl w:ilvl="${ilvl}"><w:start w:val="1"/><w:numFmt w:val="${format}"/>${more}` +
  `<w:lvlText w:val="${text}"/></w:lvl>`;

/** An `<w:abstractNum>` and the `<w:num>` with the same id that uses it. */
export const list = (id: number, ...levels: string[]): { abstract: string; num: string } => ({
  abstract: `<w:abstractNum w:abstractNumId="${id}">${levels.join('')}</w:abstractNum>`,
  num: `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`,
});

/** word/numbering.xml. Word wants every abstractNum before the first num. */
export const numberingXml = (lists: { abstract: string; num: string }[]): string =>
  `<w:numbering>${lists.map((l) => l.abstract).join('')}${lists.map((l) => l.num).join('')}</w:numbering>`;

/** The lists every fixture document has: 1 to 8 are "1." / "a)", 9 has bullets. */
const LISTS = [
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((id) =>
    list(id, level(0, '%1.'), level(1, '%2)', 'lowerLetter'))
  ),
  list(9, level(0, '•', 'bullet')),
];

export function documentXml(body: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:body>${body}</w:body></w:document>`
  );
}

/**
 * Assert that a string is well-formed XML, the way Word will judge it.
 *
 * `docxXmlToParagraphs` is a tag scanner and will happily read a document whose
 * tags do not nest — which is exactly what a bad splice produces, and exactly
 * what Word rejects with "unreadable content". So the round-trip tests cannot
 * check this by re-importing; they have to look at the markup.
 *
 * Deliberately a small hand-rolled check rather than DOMParser: the logic tests
 * run in the `node` environment, which has no DOM.
 *
 * @returns '' when well-formed, otherwise a description of the fault
 */
export function xmlFault(xml: string): string {
  const body = String(xml).replace(/^\s*<\?xml[^>]*\?>/, '');
  const stack: string[] = [];
  const tag = /<(\/?)([A-Za-z0-9:_.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = tag.exec(body)) !== null) {
    // Text between tags may not contain a stray '<' or '>'; a mis-cut splice
    // leaves fragments like "/w:t><w:br/>" lying in the character data.
    const between = body.slice(last, m.index);
    if (/[<>]/.test(between))
      return `stray markup in text: ${JSON.stringify(between.slice(0, 40))}`;
    last = m.index + m[0].length;
    // Every group is part of the match, so none can be absent here.
    const name = m[2] ?? '';
    if (name.startsWith('?') || name.startsWith('!')) continue;
    if (m[4] === '/') continue;
    if (m[1] === '/') {
      const open = stack.pop();
      if (open !== name) return `</${name}> closes <${open || 'nothing'}>`;
    } else stack.push(name);
  }
  if (/[<>]/.test(body.slice(last))) return 'stray markup after the last tag';
  if (stack.length) return `unclosed <${stack[stack.length - 1]}>`;
  return '';
}

/** A complete .docx (plus a header part, to prove headers are excluded). */
export function makeDocx(body: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    '_rels/.rels': strToU8('<Relationships/>'),
    'word/document.xml': strToU8(documentXml(body)),
    'word/numbering.xml': strToU8(numberingXml(LISTS)),
    'word/header1.xml': strToU8(documentXml(para('PATENT ATTORNEYS LLP — CONFIDENTIAL'))),
    'word/footer1.xml': strToU8(documentXml(para('Page 1 of 9'))),
    'word/comments.xml': strToU8(documentXml(para('Reviewer: check sign 12 here'))),
    ...extra,
  });
}

/** A small but realistic German application. */
export const DE_BODY = [
  para('Zusammenfassung', { style: 'Heading1' }),
  para('Die Erfindung betrifft eine Vorrichtung 10.'),
  para('Kurzbeschreibung der Zeichnungen', { style: 'Heading1' }),
  para('Fig. 1 zeigt eine Vorrichtung 10.'),
  para('Detaillierte Beschreibung', { style: 'Heading1' }),
  para('Die Vorrichtung 10 umfasst ein Gehäuse 12.'),
  para('Das Gehäuse 12 besteht aus Aluminium.'),
  para('Patentansprüche', { style: 'Heading1' }),
  para('Vorrichtung (10) mit einem Gehäuse (12).', { num: true }),
  para('Vorrichtung (10) nach Anspruch 1.', { num: true }),
  para('Bezugszeichenliste', { style: 'Heading1' }),
  para('10 Vorrichtung'),
  para('12 Gehäuse'),
].join('');

/** The same shape in English, with claim numbers typed rather than auto. */
export const EN_BODY = [
  para('ABSTRACT', { style: 'Heading1' }),
  para('A device 10 is disclosed.'),
  para('BRIEF DESCRIPTION OF THE DRAWINGS', { style: 'Heading1' }),
  para('Fig. 1 shows a device 10.'),
  para('DETAILED DESCRIPTION', { style: 'Heading1' }),
  para('The device 10 comprises a housing 12.'),
  para('The housing 12 is made of aluminium.'),
  para('CLAIMS', { style: 'Heading1' }),
  para('1. A device (10) comprising a housing (12).'),
  para('2. A device (10) according to claim 1.'),
].join('');
