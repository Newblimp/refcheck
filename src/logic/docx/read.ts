// ── .docx READER ─────────────────────────────────────────────────────────────
// The ONLY module that knows OOXML exists. It turns a .docx into the shared
// document model (see typedefs below); everything downstream — the splitter, the
// language detector, the UI — is format-agnostic, so a future .odt/.rtf importer
// is one new adapter here and nothing else.
//
// What is deliberately NOT read:
//   • headers/footers/comments/footnotes — separate ZIP parts, so reading only
//     word/document.xml excludes them for free
//   • text boxes (<w:txbxContent>) — these ARE inline in document.xml, so they
//     are skipped explicitly
//   • tracked changes as they were: deleted text, the place text was moved away
//     from, and the formatting a paragraph or run had before. Insertions live in
//     ordinary <w:t> and are kept, giving an "all changes accepted" view
//
// Parsing is a hand-rolled tag scanner rather than DOMParser: the logic tests run
// under the fast `node` environment (vite.config.ts), which has no DOM, and the
// subset of OOXML we care about is tiny.

import { unzipSync, strFromU8 } from 'fflate';
import { numberParagraphs, parseNumbering } from './numbering.ts';
import type { ListItem } from './numbering.ts';

/**
 * One piece of a paragraph's text and the markup that holds it: a `<w:t>`, or an
 * element standing for a character (`<w:br/>`, `<w:tab/>`, the two hyphens).
 */
export interface TextPiece {
  text: string;
  /** Span of the element, counted from the start of the paragraph. */
  start: number;
  end: number;
  /** The `<w:rPr>…</w:rPr>` of its run, or ''. */
  rPrXml: string;
  /** True for an element standing for a character. */
  element: boolean;
}

/**
 * Provenance handle. Written here, read only by the writer's side of this
 * folder — the splitter and the UI never look inside it.
 */
export interface ParaSrc {
  /** Offset of `<w:p …>` in document.xml. */
  xmlStart: number;
  /** Offset just past `</w:p>`. */
  xmlEnd: number;
  /** Where a new paragraph in front of it goes: before the table it opens, if it does. */
  before: number;
  /** Where one behind it goes: after the table it closes. */
  after: number;
  /** The paragraph as it stands in the file. */
  xml: string;
  /** Its text, piece by piece. Everything between them the buffer cannot show. */
  pieces: TextPiece[];
  /** The paragraph's `<w:pPr>…</w:pPr>`, or ''. */
  pPrXml: string;
  /** Attributes on the `<w:p>` tag. */
  pAttrs: string;
  /** Claim number we injected, or ''. */
  synthesizedPrefix: string;
}

/** One paragraph of the format-agnostic document model. */
export interface Para {
  /** Flattened paragraph text (no trailing newline). */
  text: string;
  /** `w:pStyle`, '' for the default style. */
  style: string;
  /** The list and level the paragraph itself names, null where it names none. */
  numId: number | null;
  ilvl: number | null;
  /** What Word numbers it with, if it does. See numbering.ts. */
  item: ListItem | null;
  /** Its style alone puts it into a list. */
  styleListed: boolean;
  /** Sits inside a `<w:tbl>` (one paragraph per cell). */
  inTable: boolean;
  /** The last paragraph of a table cell, which the file cannot do without. */
  endsCell: boolean;
  src: ParaSrc;
}

export interface PatentDoc {
  paragraphs: Para[];
  /** The raw main part (export splices into it)… */
  documentXml: string;
  /** …and its name in the file: word/document.xml, as a rule. */
  part: string;
  /** The original file, for round-trip export. */
  bytes: Uint8Array;
}

/** Why a file could not be read as a Word document. */
export type DocxErrorCode = 'notZip' | 'noDocument' | 'spliceOverlap';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Decode the XML entities Word actually emits. */
export function decodeXml(s: string): string {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (m: string, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENTITIES[e] !== undefined ? ENTITIES[e] : m;
  });
}

// Attribute lookup, called from the inner tag loop for a handful of fixed names
// (w:val, w:numId, w:ilvl, …) — thousands of times per import. Compiling the
// regex per call was the bulk of that; only a few distinct names ever occur, so
// cache them.
const ATTR_RE_CACHE = new Map<string, RegExp>();
const attr = (attrs: string, name: string): string | null => {
  let re = ATTR_RE_CACHE.get(name);
  if (re === undefined) {
    re = new RegExp(`${name}="([^"]*)"`);
    ATTR_RE_CACHE.set(name, re);
  }
  const m = re.exec(attrs);
  return m ? (m[1] ?? null) : null;
};

// Matches one XML tag: name, attributes, self-closing flag.
const TAG_RE = /<(\/?)([A-Za-z0-9:_.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;

// Subtrees that hold no text of the document as it reads now. Tracked changes
// keep what was there before in ordinary markup: moved text stands in a <w:t> in
// both places, and the old formatting is a complete <w:pPr>/<w:rPr> inside the new.
const SKIPPED = new Set(['w:txbxContent', 'w:del', 'w:moveFrom', 'w:pPrChange', 'w:rPrChange']);

// Word writes these as elements rather than characters. docx/paraXml.ts maps the
// characters back to the elements, so the pair round-trips. Dropping the hyphens
// used to glue the halves of a hyphenated term together in the buffer
// ("cross‑section" arrived as "crosssection").
const CHAR_ELEMENTS: Record<string, string> = {
  'w:tab': '\t',
  'w:br': '\n',
  'w:cr': '\n',
  'w:noBreakHyphen': '\u2011',
  'w:softHyphen': '\u00AD',
};

/**
 * Parse word/document.xml into the paragraph model. Pure — no DOM, no zip.
 */
export function docxXmlToParagraphs(xml: string): Para[] {
  const paras: Para[] = [];
  let p: Para | null = null; // paragraph under construction
  let skipDepth = 0; // inside one of SKIPPED → ignore content
  let skipTag: string | null = null; // which tag opened the skip
  let tFrom = -1; // where the current <w:t> began, -1 outside one
  let tBody = 0; // where its text began
  let inPPr = 0; // inside <w:pPr> (paragraph-level props)
  let pPrStart = -1;
  let runDepth = 0; // inside <w:r>
  let rPrStart = -1;
  let rPrXml = ''; // formatting of the current run
  // Table nesting depth. A reference-sign list is often laid out as a two-column
  // table, and each CELL is its own <w:p> — so the list flattens to alternating
  // "10" / "device" lines. Rewriting those from edited text would move sign and
  // term between cells, so the writer has to be able to recognise and refuse
  // them. Tables nest, hence a depth rather than a flag.
  let tblDepth = 0;
  let tblStart = 0; // the outermost table…
  let tblFirst = 0; // …and the index of its first paragraph

  TAG_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TAG_RE.exec(xml)) !== null) {
    // Every group is part of the match, so none can be absent here.
    const [full = '', close, name = '', attrs = '', selfClose] = m;
    const isClose = close === '/';
    const isSelf = selfClose === '/';
    const start = m.index;
    const end = start + full.length;

    // ── skipped subtrees ────────────────────────────────────────────────────
    if (skipDepth > 0) {
      if (name === skipTag) {
        if (isClose) skipDepth--;
        else if (!isSelf) skipDepth++;
        if (skipDepth === 0) skipTag = null;
      }
      continue;
    }
    if (!isClose && !isSelf && SKIPPED.has(name)) {
      skipDepth = 1;
      skipTag = name;
      continue;
    }

    switch (name) {
      case 'w:tbl': {
        if (isSelf) break;
        if (!isClose) {
          if (tblDepth++ === 0) {
            tblStart = start;
            tblFirst = paras.length;
          }
          break;
        }
        tblDepth = Math.max(0, tblDepth - 1);
        const first = paras[tblFirst];
        const last = paras[paras.length - 1];
        if (tblDepth === 0 && first && last) {
          first.src.before = tblStart;
          last.src.after = end;
        }
        break;
      }
      case 'w:tc': {
        const last = paras[paras.length - 1];
        if (isClose && last) last.endsCell = true;
        break;
      }
      case 'w:p':
        if (!isClose) {
          p = emptyPara(start, attrs, tblDepth > 0);
          pPrStart = -1;
        }
        // <w:p/> — an empty paragraph still occupies a line
        if (p && (isClose || isSelf)) {
          p.text = p.src.pieces.map((piece) => piece.text).join('');
          p.src.xmlEnd = p.src.after = end;
          p.src.xml = xml.slice(p.src.xmlStart, end);
          paras.push(p);
          p = null;
        }
        break;
      case 'w:pPr':
        if (isClose) inPPr--;
        else if (!isSelf) inPPr++;
        if (!isClose && pPrStart < 0) pPrStart = start;
        if (p && !p.src.pPrXml && (isClose || isSelf)) p.src.pPrXml = xml.slice(pPrStart, end);
        break;
      case 'w:pStyle':
        if (p && inPPr > 0) p.style = attr(attrs, 'w:val') ?? '';
        break;
      case 'w:numId':
        if (p && inPPr > 0) {
          const v = attr(attrs, 'w:val');
          if (v != null) p.numId = Number(v);
        }
        break;
      case 'w:ilvl':
        if (p && inPPr > 0) {
          const v = attr(attrs, 'w:val');
          if (v != null) p.ilvl = Number(v);
        }
        break;
      case 'w:r':
        if (isClose) runDepth--;
        else if (!isSelf) {
          runDepth++;
          rPrXml = '';
        }
        break;
      case 'w:rPr':
        // The paragraph mark has an <w:rPr> too, inside <w:pPr> and no run.
        if (runDepth <= 0) break;
        if (isClose) rPrXml = xml.slice(rPrStart, end);
        else if (!isSelf) rPrStart = start;
        break;
      case 'w:t':
        if (!isClose) {
          tFrom = isSelf ? -1 : start;
          tBody = end;
        } else if (p && tFrom >= 0) {
          p.src.pieces.push({
            text: decodeXml(xml.slice(tBody, start)),
            start: tFrom - p.src.xmlStart,
            end: end - p.src.xmlStart,
            rPrXml,
            element: false,
          });
          tFrom = -1;
        }
        break;
      default: {
        // Outside a run <w:tab/> is a tab STOP, a paragraph property.
        const char = CHAR_ELEMENTS[name];
        if (char === undefined || !p || runDepth <= 0) break;
        const { pieces, xmlStart } = p.src;
        const last = pieces[pieces.length - 1];
        if (!isClose)
          pieces.push({
            text: char,
            start: start - xmlStart,
            end: end - xmlStart,
            rPrXml,
            element: true,
          });
        else if (last?.element) last.end = end - xmlStart; // <w:br></w:br>
      }
    }
  }
  return paras;
}

function emptyPara(xmlStart: number, pAttrs: string, inTable: boolean): Para {
  return {
    text: '',
    style: '',
    numId: null,
    ilvl: null,
    item: null,
    styleListed: false,
    inTable,
    endsCell: false,
    src: {
      xmlStart,
      xmlEnd: -1,
      before: xmlStart,
      after: -1,
      xml: '',
      pieces: [],
      pPrXml: '',
      pAttrs,
      synthesizedPrefix: '',
    },
  };
}

/** True for the Office Open XML magic bytes (a ZIP local file header). */
const isZip = (b: Uint8Array): boolean =>
  b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5 || b[2] === 7);

export class DocxError extends Error {
  readonly code: DocxErrorCode;
  constructor(code: DocxErrorCode) {
    super(code);
    this.code = code;
  }
}

/**
 * The part a relationship of `type` points to, as a name in the ZIP.
 * @param source The part the relationship belongs to, '' for the package itself
 */
function related(
  entries: Record<string, Uint8Array>,
  source: string,
  type: string,
  usual: string
): string {
  const cut = source.lastIndexOf('/') + 1;
  const folder = source.slice(0, cut);
  const rels = entries[`${folder}_rels/${source.slice(cut)}.rels`];
  for (const [tag] of (rels ? strFromU8(rels) : '').matchAll(/<Relationship\b[^>]*>/g)) {
    const target = attr(tag, 'Target');
    if (attr(tag, 'Type')?.endsWith(`/${type}`) && target)
      return target.startsWith('/') ? target.slice(1) : folder + target;
  }
  return usual;
}

/**
 * Read a .docx/.docm into the document model.
 * @throws {DocxError} code 'notZip' (legacy .doc / not a Word file) or
 *   'noDocument' (a zip, but not a Word document)
 */
export function readDocx(buf: ArrayBuffer | Uint8Array): PatentDoc {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!isZip(bytes)) throw new DocxError('notZip');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: (f) => /\.(?:xml|rels)$/i.test(f.name) });
  } catch {
    throw new DocxError('notZip');
  }
  const text = (name: string): string => strFromU8(entries[name] ?? new Uint8Array());
  const part = related(entries, '', 'officeDocument', 'word/document.xml');
  if (!entries[part]) throw new DocxError('noDocument');
  const documentXml = text(part);
  const paragraphs = docxXmlToParagraphs(documentXml);
  numberParagraphs(
    paragraphs,
    parseNumbering(
      text(related(entries, part, 'numbering', 'word/numbering.xml')),
      text(related(entries, part, 'styles', 'word/styles.xml'))
    )
  );
  return { paragraphs, documentXml, part, bytes };
}
