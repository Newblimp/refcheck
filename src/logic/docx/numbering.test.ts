// The numbers in "counting" and "numbering that comes from the style" were compared
// with what LibreOffice 24.2 prints for the same lists. It differs in two places,
// which are marked; there the documentation of the format decides.
import { describe, it, expect } from 'vitest';
import { numberParagraphs, parseNumbering } from './numbering.ts';
import { docxXmlToParagraphs } from './read.ts';
import { level, list, numberingXml, para } from './fixture.ts';

const num = (id: number, abstract: number, more = '') => ({
  abstract: '',
  num: `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstract}"/>${more}</w:num>`,
});
const restart = (ilvl: number, at: number) =>
  `<w:lvlOverride w:ilvl="${ilvl}"><w:startOverride w:val="${at}"/></w:lvlOverride>`;
const item = (numId: number, ilvl = 0, text = 'x') => para(text, { num: true, numId, ilvl });

/** The numbers of the paragraphs, null for one without. */
const numbers = (lists: Parameters<typeof numberingXml>[0], body: string, styles = '') => {
  const paras = docxXmlToParagraphs(body);
  numberParagraphs(paras, parseNumbering(numberingXml(lists), styles));
  return paras.map((p) => p.item?.n ?? null);
};
const labels = (...levels: string[]) => {
  const body = levels.map((_, i) => item(1, i)).join('');
  const paras = docxXmlToParagraphs(body);
  numberParagraphs(paras, parseNumbering(numberingXml([list(1, ...levels)]), ''));
  return paras.map((p) => p.item?.label);
};

const DECIMAL = [level(0, '%1.'), level(1, '%1.%2.')];

describe('counting', () => {
  it('counts a sublevel afresh under each item, and the items across it', () => {
    const body = [item(1), item(1, 1), item(1, 1), item(1), item(1, 1)].join('');
    expect(numbers([list(1, ...DECIMAL)], body)).toEqual([1, 1, 2, 2, 1]);
    // LibreOffice starts afresh here too, but 0 stands for never (w:lvlRestart).
    const runsOn = level(1, '%2)', 'decimal', '<w:lvlRestart w:val="0"/>');
    expect(numbers([list(1, level(0, '%1.'), runsOn)], body)).toEqual([1, 1, 2, 2, 3]);
  });
  it('counts two lists with one definition together, unless one of them restarts', () => {
    const lists = [
      list(1, ...DECIMAL),
      num(2, 1),
      num(3, 1, restart(0, 1)),
      num(4, 1, restart(0, 8)),
    ];
    const body = [item(1), item(2), item(1), item(3), item(3), item(1), item(4), item(4)].join('');
    expect(numbers(lists, body)).toEqual([1, 2, 3, 1, 2, 3, 8, 9]);
  });
  it('counts lists with definitions of their own separately', () => {
    const lists = [list(1, ...DECIMAL), list(2, ...DECIMAL)];
    expect(numbers(lists, item(1) + item(2) + item(1))).toEqual([1, 1, 2]);
  });
  it('starts where the level says', () => {
    const five = level(0, '%1.').replace('w:start w:val="1"', 'w:start w:val="5"');
    expect(numbers([list(1, five)], item(1) + item(1))).toEqual([5, 6]);
  });
  it('counts an empty item, but not one deleted as a tracked change', () => {
    const gone = item(1, 0, '').replace(
      '</w:numPr>',
      '</w:numPr><w:rPr><w:del w:id="1" w:author="A"/></w:rPr>'
    );
    expect(numbers([list(1, ...DECIMAL)], item(1) + item(1, 0, '') + gone + item(1))).toEqual([
      1,
      2,
      null,
      3,
    ]);
  });
  it('gives no number for list 0, nor for a list nobody defined', () => {
    expect(numbers([list(1, ...DECIMAL)], item(0) + item(99) + item(1, 5) + item(1))).toEqual([
      null,
      null,
      null,
      1,
    ]);
  });
});

describe('labels', () => {
  it('tells a number of its own from everything else', () => {
    const own = ['%1.', '%2)', '%3', 'Claim %4:', 'Anspruch %5.'];
    expect(labels(...own.map((t, i) => level(i, t)))).toEqual(own.map(() => 'number'));
    expect(
      labels(
        level(0, '%1.', 'upperRoman'),
        level(1, '%2)', 'lowerLetter'),
        level(2, '%1.%3.'),
        level(3, '[%4]'),
        level(4, '%1.')
      )
    ).toEqual(Array(5).fill('other'));
    expect(labels(level(0, '•', 'bullet'), level(1, '%2.', 'none'), level(2, ''))).toEqual(
      Array(3).fill('mark')
    );
  });
  it('goes by the level a num redefines for itself', () => {
    const own = `<w:lvlOverride w:ilvl="0">${level(0, '%1)', 'lowerLetter')}</w:lvlOverride>`;
    const paras = docxXmlToParagraphs(item(1) + item(2));
    numberParagraphs(
      paras,
      parseNumbering(numberingXml([list(1, ...DECIMAL), num(2, 1, own)]), '')
    );
    expect(paras.map((p) => p.item?.label)).toEqual(['number', 'other']);
  });
});

describe('numbering that comes from the style', () => {
  const style = (id: string, basedOn: string, numPr = '', more = '') =>
    `<w:style w:type="paragraph"${more} w:styleId="${id}"><w:name w:val="${id}"/><w:basedOn w:val="${basedOn}"/>` +
    `<w:pPr>${numPr && `<w:numPr>${numPr}</w:numPr>`}</w:pPr></w:style>`;
  const STYLES =
    style('Normal', '', '', ' w:default="1"') +
    style('Claim', 'Normal', '<w:numId w:val="1"/>') +
    style('Dependent', 'Claim') +
    style('Plain', 'Claim', '<w:numId w:val="0"/>');
  const styled = (s: string) => para('x', { style: s });

  it('is inherited, and switched off by list 0 in a style or a paragraph', () => {
    const off = para('x', { style: 'Claim', num: true, numId: 0 });
    const body = [
      styled('Claim'),
      styled('Dependent'),
      styled('Plain'),
      off,
      para('x'),
      styled('Claim'),
    ];
    expect(numbers([list(1, ...DECIMAL)], body.join(''), STYLES)).toEqual([
      1,
      2,
      null,
      null,
      null,
      3,
    ]);
  });
  it('is on the level that names the style, whatever the style says', () => {
    // Microsoft documents it so for w:pStyle in a level (ParagraphStyleIdInLevel).
    // LibreOffice 24.2 takes level 0 here.
    const levels = [
      level(0, '%1.', 'upperRoman'),
      level(1, '%2.', 'decimal', '<w:pStyle w:val="Claim"/>'),
    ];
    const paras = docxXmlToParagraphs(styled('Claim') + styled('Dependent'));
    numberParagraphs(paras, parseNumbering(numberingXml([list(1, ...levels)]), STYLES));
    expect(paras.map((p) => p.item)).toEqual([
      { list: '1/1', n: 1, label: 'number' },
      { list: '1/1', n: 2, label: 'number' },
    ]);
    expect(paras.every((p) => p.styleListed)).toBe(true);
  });
  it('is found through a list style as well', () => {
    const lists = [
      {
        abstract: `<w:abstractNum w:abstractNumId="7"><w:styleLink w:val="L"/>${DECIMAL.join('')}</w:abstractNum>`,
        num: '',
      },
      {
        abstract: '<w:abstractNum w:abstractNumId="8"><w:numStyleLink w:val="L"/></w:abstractNum>',
        num: '',
      },
      num(1, 7),
      num(2, 8),
    ];
    expect(numbers(lists, item(1) + item(2))).toEqual([1, 2]);
  });
  it('does not loop on styles based on each other', () => {
    const loop = style('A', 'B') + style('B', 'A');
    expect(numbers([list(1, ...DECIMAL)], styled('A'), loop)).toEqual([null]);
  });
});
