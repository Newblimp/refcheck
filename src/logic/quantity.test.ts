import { describe, it, expect } from 'vitest';
import { isQuantity } from './quantity.ts';
import { extractData } from './extract.ts';
import type { Lang } from './constants.ts';

/** The numbers in a text that are taken for quantities. */
const quantities = (text: string) =>
  [...text.matchAll(/\d+/g)]
    .filter((m) => isQuantity(text, m.index, m.index + m[0].length))
    .map((m) => m[0]);

describe('isQuantity', () => {
  it.each([
    ['a thickness 2.5 mm', ['2', '5']],
    ['eine Dicke 2,5 mm', ['2', '5']],
    ['a width 25 mm', ['25']],
    ['a width 25\u00A0mm', ['25']],
    ['an area 5 mm² or 3 m²', ['5', '3']],
    ['a content 5 %, 3% or 0.5 wt.%', ['5', '3', '0', '5']],
    ['an angle 90° at 25 °C', ['90', '25']],
    ['a 10-mm hole', ['10']],
    ['a force 20 N, a voltage 5 V', ['20', '5']],
    ['a pressure 1,000 bar', ['1', '000']],
    ['ein Winkel 90 Grad', ['90']],
    ['a width 2 to 5 mm', ['2', '5']],
    ['a width 2.5-3.5 mm', ['2', '5', '3', '5']],
    ['zwischen 2,5 und 3,5 mm', ['2', '5', '3', '5']],
    ['a plate 10 x 20 mm', ['10', '20']],
    ['a ratio 0.5', ['0', '5']],
  ])('%s', (text, want) => {
    expect(quantities(text)).toEqual(want);
  });

  it.each([
    'the housing 12 and the cover 14',
    'the housing 12. The cover 14.',
    'the sheets 10,12 and 14',
    'the housing 12 in the frame 14',
    'the groove 12 V-shaped, the layer 14 N-doped',
    'the housing 12 made of steel, the cover 14 moves',
    'the housing 12 A cover 14',
    'the housing 12 min. one cover 14',
    'the gear 12 second to the gear 14',
    'the housing 12\nmm',
  ])('leaves the signs in "%s"', (text) => {
    expect(quantities(text)).toEqual([]);
  });

  it('keeps the sign in front of a quantity, and the one a decimal point follows', () => {
    expect(quantities('the wall 10 and 5 mm of foam')).toEqual(['5']);
    expect(quantities('the wall 10, 5 mm thick')).toEqual(['5']);
    expect(quantities('the housing 10.1')).toEqual(['1']);
  });
});

describe('extraction', () => {
  const signs = (text: string, lang: Lang = 'en', claims = false) =>
    Object.keys(extractData(text, lang, {}, true, claims).signData);

  it('takes no quantity for a sign', () => {
    expect(signs('The sheet 10 has a thickness 2.5 mm and a width 25 mm.')).toEqual(['10']);
    expect(signs('Das Blech 10 hat eine Dicke 2,5 mm und eine Breite 20 bis 30 mm.', 'de')).toEqual(
      ['10']
    );
    expect(signs('1. A sheet (10) with a thickness (2.5 mm).', 'en', true)).toEqual(['10']);
  });
  it('has no opinion on where the digits of one stand without a term', () => {
    expect([...extractData('A sheet 10 of 2.5 mm.', 'en').noTermSigns]).toEqual([]);
  });
  it('still reads lists and ranges of signs', () => {
    expect(signs('The sheets 10,12 and 14 are 5 mm thick.')).toEqual(['10', '12', '14']);
    expect(signs('The sheets 10 to 14 are flat.')).toEqual(['10', '14']);
  });
  it('misses the sign of a term that has only a quantity behind it', () => {
    const res = extractData('A wall 10 is flat. The wall 5 mm thick is not.', 'en');
    expect(res.bareTerms.map((b) => b.term)).toEqual(['wall']);
  });
});
