// Random edits to random documents, exported and read back. The other export
// tests each pin one case somebody thought of; this one is here for the rest. It
// judges the result on its own terms rather than by asking verify.ts, and then
// checks that verify.ts comes to the same conclusion.
import { describe, it, expect } from 'vitest';
import { strToU8 } from 'fflate';
import { importPatentDoc, exportPatentDoc } from '../importDoc.ts';
import { documentXmlOf } from './write.ts';
import { readDocx } from './read.ts';
import { readSections, splitPatentDoc } from '../docSplit.ts';
import { makeDocx, para, xmlFault } from './fixture.ts';

/** A seeded generator, so a failure is the same failure on the next run. */
const random = (seed: number) => () =>
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

const H = (text: string) => para(text, { style: 'Heading1' });
const PAGE_BREAK = '<w:r><w:br w:type="page"/></w:r>';
const SECTION_BREAK = '<w:sectPr><w:type w:val="nextPage"/></w:sectPr>';
/** What a paragraph can hold that the buffer does not show, each with a name of its own. */
const unseen = (i: number) => [
  `<w:r><w:drawing><wp:docPr id="${i}"/></w:drawing></w:r>`,
  `<m:oMath><m:r><m:t>x=${i}</m:t></m:r></m:oMath>`,
  `<w:r><w:footnoteReference w:id="${i}"/></w:r>`,
  `<w:bookmarkStart w:id="${i}" w:name="_Ref${i}"/><w:bookmarkEnd w:id="${i}"/>`,
  `<w:r><w:sym w:font="Symbol" w:char="F0${10 + i}"/></w:r>`,
];
const table = (cells: string[]) =>
  `<w:tbl><w:tr>${cells.map((c) => `<w:tc>${c}</w:tc>`).join('')}</w:tr></w:tbl>`;

// Claims numbered by hand, by a list, by their style, and by a list with the steps of
// a method in a second one.
type Kind = 'prose' | 'typed' | 'list' | 'style' | 'steps';

const STYLES = strToU8(
  '<w:styles><w:style w:type="paragraph" w:styleId="Claim">' +
    '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>'
);
const inList = (id: number) => `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`;

/** The lines as the user sees them, claim numbers left out of the comparison. */
const shown = (text: string, kind: Kind): string[] =>
  text
    .split('\n')
    .map((l) => (kind === 'typed' ? l : l.replace(/^\d+\. /, '# ')))
    .filter((l) => l.trim());

function run(kind: Kind, seed: number) {
  const rnd = random(seed);
  const below = (n: number) => Math.floor(rnd() * n);

  const source: string[] = [];
  /** line → the thing its paragraph holds */
  const holds = new Map<string, string>();
  const n = 2 + below(6);
  for (let i = 0; i < n; i++) {
    const text = `Paragraph ${i} with sign ${below(50)} of part${i} and piece${i}${kind === 'steps' && i % 3 < 2 ? ':' : '.'}`;
    // Each has formatting of its own, which only a paragraph left alone keeps.
    const step = kind === 'steps' && i % 3 > 0;
    const listed = kind === 'style' ? '<w:pStyle w:val="Claim"/>' : inList(step ? 2 : 1);
    const own = `<w:pPr>${kind === 'prose' || kind === 'typed' ? '' : listed}<w:ind w:left="${i}"/></w:pPr>`;
    const run = `<w:r><w:t>${kind === 'typed' ? `${i + 1}. ` : ''}Para</w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>${text.slice(4)}</w:t></w:r>`;
    const thing = rnd() < 0.5 ? (unseen(i)[below(5)] ?? '') : '';
    holds.set(text, thing);
    const at = rnd();
    if (kind === 'prose' && at < 0.2)
      source.push(table([para(`Cell ${i}a`), para(`Cell ${i}b`) + para(`Cell ${i}c`)]));
    else if (at < 0.3) source.push('<w:p/>');
    // A page break at either end of the section, where the buffer does not show it.
    source.push(
      `<w:p>${own}${i === 0 && at > 0.7 ? PAGE_BREAK : ''}${run}${thing}${i === n - 1 ? PAGE_BREAK : ''}</w:p>`
    );
  }
  // What a section can end with: a table, or a section break in its last paragraph.
  const ending = rnd();
  if (ending < 0.2) source.push(table([para('Cell Xa'), para('Cell Xb')]));
  else if (ending < 0.4)
    source.push(source.pop()?.replace('</w:pPr><w:r>', `${SECTION_BREAK}</w:pPr><w:r>`) ?? '');
  const claims = kind !== 'prose';
  const body =
    H('Detailed Description') +
    (claims ? para('The device 10.') + H('Claims') : '') +
    source.join('') +
    H('Abstract') +
    para('A device.');

  const imported = importPatentDoc(makeDocx(body, { 'word/styles.xml': STYLES }));
  const { description, claims: claimsText } = imported.split;
  const lines = (claims ? claimsText : description).split('\n');
  const edited = new Set<string>();
  for (let e = below(4); e > 0; e--) {
    const at = below(lines.length);
    const op = below(claims ? 4 : 3);
    if (op === 0) lines.splice(at, 0, `New text ${e} (3).`);
    else if (op === 1 && lines.length > 1) edited.add(lines.splice(at, 1)[0] ?? '');
    else if (op === 2 && lines[at]?.trim()) {
      const was = lines[at];
      edited.add(was);
      const now = [
        `${was} Edited.`,
        was.replace(' with', ', new,\nwith'),
        was.replace(/n \d+/, 'n 99'),
      ];
      lines.splice(at, 1, ...(now[below(3)] ?? '').split('\n'));
    } else if (op === 3) lines.splice(at, 0, `9. A new claim ${e} (4).`);
  }
  // Renumbering is what a drafter does next, and changes every line below.
  let no = 0;
  const text = claims
    ? lines.map((l) => (/^\d+\. /.test(l) ? l.replace(/^\d+/, String(++no)) : l)).join('\n')
    : lines.join('\n');

  const out = exportPatentDoc(imported, {
    description: claims ? description : text,
    claims: claims ? text : '',
    refList: '',
  });
  // Which list holds the steps shows in the text of the claims, before it is edited.
  const { paragraphs } = readDocx(out.bytes);
  const { sections } = splitPatentDoc({ paragraphs });
  const again = readSections(paragraphs, sections, imported.split.claimLists);
  return {
    imported,
    out,
    text,
    again: claims ? again.claims : again.description,
    edited,
    holds,
  };
}

describe('random edits survive the round trip', () => {
  it.each(['prose', 'typed', 'list', 'style', 'steps'] as const)('%s', (kind) => {
    for (let seed = 1; seed <= 150; seed++) {
      const { imported, out, text, again, edited, holds } = run(kind, seed);
      const xml = documentXmlOf(out.bytes);
      const where = `${kind}, seed ${seed}`;
      expect(shown(again, kind), where).toEqual(shown(text, kind));
      expect(xmlFault(xml), where).toBe('');
      expect(xml, where).not.toContain('<w:tc></w:tc>');
      // What nobody edited is still there to the byte. A typed number is text,
      // so renumbering a typed claim is an edit.
      const source = imported.split[kind === 'prose' ? 'descParas' : 'claimsParas'];
      const now = text.split('\n');
      const was = imported.doc.documentXml;
      // A break at the end of a paragraph moves behind what is added there. None is
      // lost, unless the blank line that stands for it is deleted.
      const breaks = new RegExp(`${PAGE_BREAK}|${SECTION_BREAK}|<w:r></w:r>`, 'g');
      const count = (s: string, what: string) => s.split(what).length;
      if (!edited.has(''))
        expect(count(xml, 'w:type="page"'), where).toBe(count(was, 'w:type="page"'));
      expect(count(xml, SECTION_BREAK), where).toBe(count(was, SECTION_BREAK));
      for (const p of source) {
        const line = p.text.trim();
        if (!line || edited.has(line) || (kind === 'typed' && !now.includes(line))) continue;
        if (p.src.xml.search(breaks) < 0) expect(xml, where).toContain(p.src.xml);
        else expect(xml.replace(breaks, '')).toContain(p.src.xml.replace(breaks, ''));
      }
      // What the buffer does not show is still where it was, for as long as its
      // paragraph has text: in either half of one that was split, and for a picture
      // or an equation even when all the text is gone.
      const paras = readDocx(out.bytes).paragraphs;
      for (const [line, thing] of holds) {
        const id = /^Paragraph \d+/.exec(line)?.[0] ?? '';
        const host = paras.find((p) => p.text.includes(id));
        if (host?.text.includes('sign')) expect(host.src.xml, where).toContain(thing);
        else if (host || /drawing|oMath/.test(thing)) expect(xml, where).toContain(thing);
      }
      // ...and the check that runs in the app agrees, without crying wolf.
      expect(out, where).toMatchObject({ verified: true, diffs: [] });
      expect(out.renumbered, where).toBeUndefined();
    }
  });
});
