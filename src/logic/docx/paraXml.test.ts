import { describe, it, expect } from 'vitest';
import { editParagraph, mustStay, newParagraph } from './paraXml.ts';
import { docxXmlToParagraphs } from './read.ts';
import { must } from '../../test/helpers.ts';
import { xmlFault } from './fixture.ts';

const t = (text: string) => `<w:t xml:space="preserve">${text}</w:t>`;
const r = (text: string, rPr = '') =>
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}${text.startsWith('<') ? text : t(text)}</w:r>`;
const p = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
const read = (xml: string) => must(docxXmlToParagraphs(xml)[0]);
const edit = (xml: string, text: string) => {
  const out = editParagraph(read(xml), text);
  // Whatever else is asserted: it is sound markup and says what was asked for.
  expect(xmlFault(out)).toBe('');
  expect(read(out).text).toBe(text);
  return out;
};

const ITALIC = '<w:i/>';
const SUB = '<w:vertAlign w:val="subscript"/>';

describe('editParagraph', () => {
  it('changes the characters that changed and leaves every run as it is', () => {
    const xml = p(r('The '), r('housing', ITALIC), r(' 12 holds H'), r('2', SUB), r('O.'));
    expect(edit(xml, 'The housing 14 holds H2O.')).toBe(xml.replace('12', '14'));
    expect(edit(xml, 'The housings 12 hold H2O.')).toBe(
      xml.replace('housing', 'housings').replace('holds', 'hold')
    );
  });

  it('tells a word in italics from the number after it, when both change', () => {
    const xml = p(r('The '), r('housing', ITALIC), r(' 12 turns.'));
    expect(edit(xml, 'The casing 22 turns.')).toBe(
      p(r('The '), r('casing', ITALIC), r(' 22 turns.'))
    );
  });

  it.each([
    ['a picture', r('<w:drawing><wp:inline/></w:drawing>')],
    ['an equation', '<m:oMath><m:r><m:t>x=1</m:t></m:r></m:oMath>'],
    ['a symbol', r('<w:sym w:font="Symbol" w:char="F0B0"/>')],
    ['a footnote', r('<w:footnoteReference w:id="2"/>', '<w:rStyle w:val="FootnoteReference"/>')],
    ['a comment', r('<w:commentReference w:id="1"/>')],
    ['a bookmark', '<w:bookmarkStart w:id="0" w:name="_Ref1"/><w:bookmarkEnd w:id="0"/>'],
    ['deleted text', '<w:del w:id="3"><w:r><w:delText>old</w:delText></w:r></w:del>'],
  ])('keeps %s, even where the text around it goes', (_, thing) => {
    const xml = p(r('The housing'), thing, r(' 12.'));
    expect(edit(xml, 'The housing 14.')).toBe(xml.replace('12', '14'));
    expect(edit(xml, 'The house.')).toContain(thing);
    expect(edit(xml, 'Entirely different')).toContain(thing);
    expect(edit(xml, '')).toContain(thing);
  });

  it('keeps a field a field', () => {
    const field = (type: string) => r(`<w:fldChar w:fldCharType="${type}"/>`);
    const code = r('<w:instrText> REF _Ref1 \\r </w:instrText>');
    const xml = p(r('of claim '), field('begin'), code, field('separate'), r('1'), field('end'));
    expect(edit(xml, 'of claim 2')).toBe(xml.replace(t('1'), t('2')));
  });

  it('keeps a page break one, with text added on either side', () => {
    const br = '<w:br w:type="page"/>';
    const xml = p(r('One.'), r(br), r('Two.'));
    expect(edit(xml, 'One.\nNew. Two.')).toContain(br);
    expect(edit(xml, 'One. New.\nTwo.')).toContain(br);
    expect(edit(xml, 'One. Two.')).not.toContain('<w:br');
  });

  it('writes breaks, tabs and hyphens typed into a run as elements', () => {
    expect(edit(p(r('ab', ITALIC)), 'a\n\t\u2011\u00ADb')).toBe(
      p(r(`${t('a')}<w:br/><w:tab/><w:noBreakHyphen/><w:softHyphen/>${t('b')}`, ITALIC))
    );
  });

  it('gives new text the formatting of what it replaces, or of what it follows', () => {
    const xml = p(r('The '), r('housing', ITALIC), r(' 12.'));
    expect(edit(xml, 'The casing 12.')).toContain(r('casing', ITALIC));
    expect(edit(xml, 'The housing part 12.')).toContain(r('housing', ITALIC) + r(' part 12.'));
    expect(edit(xml, 'In The housing 12.')).toContain(r('In The '));
    // Replaced as a whole, by the formatting of most of it.
    const lead = p(r('Note: ', '<w:b/>'), r('the housing 12 is made of steel.'));
    expect(edit(lead, 'Something else entirely')).toContain(r('Something else entirely'));
  });

  it('fills an empty paragraph, however it is written', () => {
    expect(edit('<w:p/>', 'New')).toBe(p(r('New')));
    expect(edit('<w:p w:rsidR="1"/>', 'New')).toBe(`<w:p w:rsidR="1">${r('New')}</w:p>`);
    const pPr = '<w:pPr><w:jc w:val="both"/></w:pPr>';
    expect(edit(`<w:p>${pPr}</w:p>`, 'New')).toBe(p(pPr, r('New')));
    const picture = r('<w:drawing/>');
    expect(edit(p(picture), 'New')).toBe(p(picture, r('New')));
  });

  it('replaces the paragraph properties, or adds them', () => {
    const pPr = '<w:pPr><w:jc w:val="both"/></w:pPr>';
    expect(editParagraph(read(p(r('a'))), 'a', pPr)).toBe(p(pPr, r('a')));
    expect(editParagraph(read(p(pPr, r('a'))), 'b', '')).toBe(p(r('b')));
    expect(editParagraph(read(p('<w:pPr/>', r('a'))), 'a', pPr)).toBe(p(pPr, r('a')));
  });
});

describe('newParagraph', () => {
  it('takes the formatting most of the model has, not that of its first run', () => {
    const model = read(p(r('Note: ', '<w:b/>'), r('the housing 12 is made of steel.', ITALIC)));
    expect(newParagraph(model, 'New text')).toBe(p(r('New text', ITALIC)));
  });

  it('gives the second half of a split paragraph its runs back', () => {
    const was = read(p(r('One. Two H'), r('2', SUB), r('O '), r('three', ITALIC), r('.')));
    expect(newParagraph(was, 'Two H2O thr', was)).toBe(
      p(r('Two H'), r('2', SUB), r('O '), r('thr', ITALIC))
    );
  });

  it('leaves behind what may be in the file only once', () => {
    const pPr =
      '<w:pPr><w:jc w:val="both"/><w:rPr><w:del w:id="1" w:author="A"/><w:i/></w:rPr>' +
      '<w:sectPr w:rsidR="1"><w:pgSz w:w="1"/></w:sectPr>' +
      '<w:pPrChange w:id="2"><w:pPr/></w:pPrChange></w:pPr>';
    const rPr = '<w:b/><w:rPrChange w:id="3"><w:rPr><w:u/></w:rPr></w:rPrChange>';
    const model = read(`<w:p w:rsidR="1" w14:paraId="0A">${pPr}${r('a', rPr)}</w:p>`);
    expect(newParagraph(model, 'b')).toBe(
      `<w:p w:rsidR="1"><w:pPr><w:jc w:val="both"/><w:rPr><w:i/></w:rPr></w:pPr>${r('b', '<w:b/>')}</w:p>`
    );
  });
});

describe('mustStay', () => {
  const field = (type: string) => r(`<w:fldChar w:fldCharType="${type}"/>`);
  it.each([
    ['plain text', p(r('a')), false],
    ['a footnote', p(r('a'), r('<w:footnoteReference w:id="2"/>')), false],
    ['a whole field', p(field('begin'), r('a'), field('end')), false],
    ['half a field', p(field('begin'), r('a')), true],
    ['a picture', p(r('<w:drawing/>')), true],
    ['an equation', p('<m:oMath/>'), true],
    ['a section break', p('<w:pPr><w:sectPr/></w:pPr>', r('a')), true],
  ])('%s', (_, xml, stays) => {
    expect(mustStay(read(xml))).toBe(stays);
  });
});
