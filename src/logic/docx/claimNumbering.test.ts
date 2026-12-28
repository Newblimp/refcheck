// Unit tests for the claim-numbering decisions. write.test.js exercises these
// end to end through exported files; this file pins the rules themselves, which
// is where the reasoning actually lives.
import { describe, it, expect } from 'vitest';
import {
  isClaimLine,
  claimKey,
  stripAutoNumber,
  claimListTemplate,
  conformClaim,
  unlisted,
} from './claimNumbering.ts';
import type { Para, ParaSrc } from './read.ts';

const NUMPR = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';

/** A paragraph as the reader would hand it over. */
/** A partial paragraph override — `src` may be given partially too. */
type ParaOver = Partial<Omit<Para, 'src'>> & { src?: Partial<ParaSrc> };
type ParaBase = Omit<ParaOver, 'src'>;

const p = (over: ParaOver = {}): Para => ({
  text: '',
  numbered: false,
  numId: null,
  ilvl: 0,
  inTable: false,
  endsCell: false,
  ...(over as ParaBase),
  src: {
    xmlStart: 0,
    xmlEnd: 0,
    pPrXml: '',
    xml: '',
    pieces: [],
    pAttrs: '',
    synthesizedPrefix: '',
    ...(over.src ?? {}),
  },
});

const listItem = (over: ParaOver = {}): Para =>
  p({
    numbered: true,
    numId: 1,
    ...over,
    src: { pPrXml: `<w:pPr>${NUMPR}</w:pPr>`, synthesizedPrefix: '1. ', ...(over.src ?? {}) },
  });

describe('isClaimLine', () => {
  it.each([
    ['1. A device.', true],
    ['12) A device.', true],
    ['  3.  A device.', true],
    ['A device comprising…', false],
    ['What is claimed is:', false],
    ['I. A method step.', false], // a Roman step is not a claim number
    ['12345. too many digits', false],
    ['2.5 mm or more.', false], // a quantity
  ])('%s → %s', (line, want) => {
    expect(isClaimLine(line)).toBe(want);
  });
});

describe('stripAutoNumber', () => {
  it('removes any leading claim number when the number is Word’s', () => {
    // Not just the recorded prefix: inserting a claim renumbers the ones below,
    // so the paragraph whose prefix was "2. " now reads "3. ".
    expect(stripAutoNumber('3. A device.', listItem())).toBe('A device.');
  });
  it('leaves a typed number alone', () => {
    expect(stripAutoNumber('3. A device.', p())).toBe('3. A device.');
  });
});

describe('claimListTemplate', () => {
  it('finds the paragraph that proves the section is a Word list', () => {
    const tpl = listItem();
    expect(claimListTemplate([p({ text: 'What is claimed is:' }), tpl])).toBe(tpl);
  });
  it('returns null when the numbers are typed into the text', () => {
    expect(claimListTemplate([p({ text: '1. A device.' })])).toBeNull();
  });
  it('goes by the first claim: a list inside a typed claim is not the claims’', () => {
    expect(claimListTemplate([p({ text: '1. A device having:' }), listItem()])).toBeNull();
  });
  it('ignores multi-level numbering, which docSplit refuses to guess at', () => {
    const deep = listItem({ ilvl: 1, src: { synthesizedPrefix: '' } });
    expect(claimListTemplate([deep])).toBeNull();
  });
});

describe('conformClaim', () => {
  const tpl = listItem();

  it('puts a claim into the list and drops its typed number', () => {
    const plain = p({ text: 'Dated: 2026.' });
    const { para, text } = conformClaim(plain, '2. A device (10).', tpl);
    expect(text).toBe('A device (10).');
    expect(para.numbered).toBe(true);
    expect(para.src.pPrXml).toContain('<w:numPr>');
  });

  it('leaves a lead-in line out of the list — it is not a claim', () => {
    const plain = p({ text: 'What is claimed is:' });
    const { para, text } = conformClaim(plain, 'What is claimed is:', tpl);
    expect(text).toBe('What is claimed is:');
    expect(para.src.pPrXml).not.toContain('<w:numPr>');
  });

  it('un-lists a paragraph when the section types its numbers', () => {
    const { para, text } = conformClaim(listItem(), '2. A device (10).', null);
    expect(text).toBe('2. A device (10).'); // the typed number IS the number
    expect(para.numbered).toBe(false);
    expect(para.src.pPrXml).not.toContain('<w:numPr>');
    expect(para.src.synthesizedPrefix).toBe('');
  });

  it('un-lists a paragraph whose line shows no number', () => {
    // Half of a claim split over two lines. Left in the list, Word would count
    // it as a claim and shift all the ones below.
    const { para, text } = conformClaim(listItem(), 'a housing (12).', tpl);
    expect(text).toBe('a housing (12).');
    expect(para.src.pPrXml).not.toContain('<w:numPr>');
  });

  it('leaves a claim that is in the list already with its own properties', () => {
    const own = listItem({ src: { pPrXml: `<w:pPr>${NUMPR}<w:jc w:val="both"/></w:pPr>` } });
    const { para, text } = conformClaim(own, '4. A device (10).', tpl);
    expect(para).toBe(own);
    expect(text).toBe('A device (10).');
  });

  it('keeps a numbered step inside a typed claim a step', () => {
    const step = listItem();
    expect(conformClaim(step, '1. mixing (10);', null)).toEqual({
      para: step,
      text: 'mixing (10);',
    });
  });

  it('leaves multi-level numbering exactly as it found it', () => {
    const deep = p({ numbered: true, ilvl: 1, src: { pPrXml: `<w:pPr>${NUMPR}</w:pPr>` } });
    const { para, text } = conformClaim(deep, '1.1. A device.', tpl);
    expect(para).toBe(deep);
    expect(text).toBe('1.1. A device.');
  });
});

describe('claimKey', () => {
  it('is the same for a claim under any number, and tells claims from other lines', () => {
    expect(claimKey('2. A device.')).toBe(claimKey('3. A device.'));
    expect(claimKey('A device.')).not.toBe(claimKey('3. A device.'));
  });
});

describe('unlisted', () => {
  it('removes both the long and the self-closing form', () => {
    const without = (pPrXml: string) => unlisted(p({ numbered: true, src: { pPrXml } })).src.pPrXml;
    expect(without(`<w:pPr>${NUMPR}<w:ind w:left="720"/></w:pPr>`)).toBe(
      '<w:pPr><w:ind w:left="720"/></w:pPr>'
    );
    expect(without('<w:pPr><w:numPr/></w:pPr>')).toBe('<w:pPr></w:pPr>');
  });
});
