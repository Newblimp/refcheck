import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { docxXmlToParagraphs, decodeXml, readDocx, DocxError } from './read.ts';
import { para, documentXml, makeDocx, numberingXml, list, level, DE_BODY } from './fixture.ts';

const texts = (xml: string) => docxXmlToParagraphs(xml).map((p) => p.text);

describe('decodeXml', () => {
  it('decodes named and numeric entities', () => {
    expect(decodeXml('a &amp; b')).toBe('a & b');
    expect(decodeXml('&lt;tag&gt; &quot;q&quot; &apos;a&apos;')).toBe('<tag> "q" \'a\'');
    expect(decodeXml('&#65;&#x42;')).toBe('AB');
  });
  it('leaves text without entities untouched', () => {
    expect(decodeXml('plain text 12')).toBe('plain text 12');
  });
});

describe('docxXmlToParagraphs', () => {
  it('joins runs inside a paragraph with NO separator', () => {
    // Word splits words across runs constantly; a separator would give "hous ing".
    const xml =
      '<w:p><w:r><w:t>hous</w:t></w:r><w:r><w:t>ing</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> 12</w:t></w:r></w:p>';
    expect(texts(xml)).toEqual(['housing 12']);
  });
  it('honours xml:space="preserve" for leading and trailing spaces', () => {
    const xml =
      '<w:p><w:r><w:t xml:space="preserve">a </w:t></w:r><w:r><w:t xml:space="preserve"> b</w:t></w:r></w:p>';
    expect(texts(xml)).toEqual(['a  b']);
  });
  it('maps <w:tab/> to a tab and <w:br/> to a newline', () => {
    const xml = '<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r></w:p>';
    expect(texts(xml)).toEqual(['a\tb\nc']);
  });
  it('reads the two hyphens Word stores as elements', () => {
    // Dropped, these glue a hyphenated term back together ("cross-section"
    // arriving as "crosssection") and vanish from the file the moment that
    // paragraph is edited. docx/write.js maps the characters back to elements.
    const xml =
      '<w:p><w:r><w:t>cross</w:t><w:noBreakHyphen/><w:t>section 10</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Ver</w:t><w:softHyphen/><w:t>fahren 12</w:t></w:r></w:p>';
    expect(texts(xml)).toEqual(['cross\u2011section 10', 'Ver\u00ADfahren 12']);
  });
  it('keeps an empty paragraph as its own (blank) line', () => {
    expect(texts(para('a') + '<w:p/>' + para('b'))).toEqual(['a', '', 'b']);
  });
  it('reads the style and the list a paragraph names', () => {
    const ps = docxXmlToParagraphs(
      para('Claims', { style: 'Heading1' }) + para('A device', { num: true, numId: 3 })
    );
    expect(ps[0]).toMatchObject({ style: 'Heading1', numId: null, ilvl: null });
    expect(ps[1]).toMatchObject({ style: '', numId: 3, ilvl: 0 });
  });
  it('excludes text-box content (it is inline in document.xml)', () => {
    const xml =
      '<w:p><w:r><w:t>real text</w:t></w:r>' +
      '<w:r><w:txbxContent><w:p><w:r><w:t>floating caption 99</w:t></w:r></w:p></w:txbxContent></w:r></w:p>';
    expect(texts(xml)).toEqual(['real text']);
  });
  it('keeps tracked insertions and drops tracked deletions', () => {
    const xml =
      '<w:p><w:ins><w:r><w:t>new </w:t></w:r></w:ins>' +
      '<w:del><w:r><w:delText>old </w:delText></w:r></w:del>' +
      '<w:r><w:t>tail</w:t></w:r></w:p>';
    expect(texts(xml)).toEqual(['new tail']);
  });
  it('decodes entities in paragraph text', () => {
    expect(texts('<w:p><w:r><w:t>a &amp; b &lt; c</w:t></w:r></w:p>')).toEqual(['a & b < c']);
  });
  it('records the xml span of each paragraph for round-trip export', () => {
    const xml = documentXml(para('one') + para('two'));
    const ps = docxXmlToParagraphs(xml);
    expect(xml.slice(ps[0].src.xmlStart, ps[0].src.xmlEnd)).toBe(para('one'));
    expect(xml.slice(ps[1].src.xmlStart, ps[1].src.xmlEnd)).toBe(para('two'));
  });
  it('reads moved text once, where it was moved to', () => {
    const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`;
    const xml =
      `<w:p><w:moveFrom w:id="1">${run('moved ')}</w:moveFrom>${run('here')}</w:p>` +
      `<w:p>${run('there ')}<w:moveTo w:id="2">${run('moved')}</w:moveTo></w:p>`;
    expect(texts(xml)).toEqual(['here', 'there moved']);
  });
  it('goes by the properties a paragraph has now, not by those before a tracked change', () => {
    const num = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="4"/></w:numPr>';
    const pPr = `<w:pPr><w:jc w:val="both"/><w:pPrChange w:id="1"><w:pPr>${num}</w:pPr></w:pPrChange></w:pPr>`;
    const rPr = '<w:rPr><w:b/><w:rPrChange w:id="2"><w:rPr><w:i/></w:rPr></w:rPrChange></w:rPr>';
    const [p] = docxXmlToParagraphs(`<w:p>${pPr}<w:r>${rPr}<w:t>x</w:t></w:r></w:p>`);
    expect(p.numId).toBeNull();
    expect(p.src.pPrXml).toBe(pPr);
    expect(p.src.pieces[0].rPrXml).toBe(rPr);
  });
  it('records which markup holds which piece of the text', () => {
    const [p] = docxXmlToParagraphs(
      '<w:body><w:p w:rsidR="1"><w:pPr><w:jc w:val="both"/></w:pPr>' +
        '<w:r><w:rPr><w:i/></w:rPr><w:t>a &amp; b</w:t><w:br w:type="page"></w:br></w:r><w:r><w:tab/><w:t>c</w:t></w:r></w:p></w:body>'
    );
    expect(p.text).toBe('a & b\n\tc');
    const { xml, pieces, pPrXml } = p.src;
    expect(pPrXml).toBe('<w:pPr><w:jc w:val="both"/></w:pPr>');
    expect(pieces.map((q) => [q.text, xml.slice(q.start, q.end), q.rPrXml])).toEqual([
      ['a & b', '<w:t>a &amp; b</w:t>', '<w:rPr><w:i/></w:rPr>'],
      ['\n', '<w:br w:type="page"></w:br>', '<w:rPr><w:i/></w:rPr>'],
      ['\t', '<w:tab/>', ''],
      ['c', '<w:t>c</w:t>', ''],
    ]);
  });
  it('marks the paragraph that closes a table cell, which cannot be removed', () => {
    const cell = (...t: string[]) => `<w:tc>${t.map((x) => para(x)).join('')}</w:tc>`;
    const xml = documentXml(
      `${para('before')}<w:tbl><w:tr>${cell('a', 'b')}${cell('c')}</w:tr></w:tbl>${para('after')}`
    );
    const closing = docxXmlToParagraphs(xml).filter((p) => p.endsCell);
    expect(closing.map((p) => p.text)).toEqual(['b', 'c']);
  });
  it('is safe to run repeatedly (module-level regex lastIndex reset)', () => {
    const xml = para('a') + para('b');
    expect(texts(xml)).toEqual(texts(xml));
  });
});

describe('readDocx', () => {
  it('reads a real zip and excludes headers, footers and comments', () => {
    const doc = readDocx(makeDocx(DE_BODY));
    const all = doc.paragraphs.map((p) => p.text).join('\n');
    expect(all).toContain('Die Vorrichtung 10 umfasst ein Gehäuse 12.');
    expect(all).not.toContain('CONFIDENTIAL'); // word/header1.xml
    expect(all).not.toContain('Page 1 of 9'); // word/footer1.xml
    expect(all).not.toContain('Reviewer'); // word/comments.xml
  });
  it('keeps the original bytes and xml for export', () => {
    const bytes = makeDocx(DE_BODY);
    const doc = readDocx(bytes);
    expect(doc.bytes).toBe(bytes);
    expect(doc.documentXml).toContain('<w:body>');
  });
  it('finds the parts by their relationships, not by their usual names', () => {
    const rel = (type: string, target: string) =>
      strToU8(
        `<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/></Relationships>`
      );
    const bytes = zipSync({
      '_rels/.rels': rel('officeDocument', '/word/document2.xml'),
      'word/_rels/document2.xml.rels': rel('numbering', 'numbering7.xml'),
      'word/document2.xml': strToU8(documentXml(para('A device.', { num: true }))),
      'word/numbering7.xml': strToU8(numberingXml([list(1, level(0, '%1.'))])),
    });
    const doc = readDocx(bytes);
    expect(doc.part).toBe('word/document2.xml');
    expect(doc.paragraphs[0].item).toEqual({ list: '1/0', n: 1, label: 'number' });
  });
  it('rejects a non-zip (a legacy binary .doc) with code notZip', () => {
    const notAZip = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(() => readDocx(notAZip)).toThrow(DocxError);
    try {
      readDocx(notAZip);
    } catch (e) {
      expect(e instanceof DocxError && e.code).toBe('notZip');
    }
  });
  it('rejects a zip without word/document.xml with code noDocument', () => {
    // A valid zip that simply is not a Word document (e.g. an .odt).
    const bad = zipSync({ mimetype: strToU8('application/vnd.oasis.opendocument.text') });
    expect(() => readDocx(bad)).toThrow(DocxError);
    try {
      readDocx(bad);
    } catch (e) {
      expect(e instanceof DocxError && e.code).toBe('noDocument');
    }
  });
});
