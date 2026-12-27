import { describe, it, expect } from 'vitest';
import { figFromName, figNumbers, figsInText, signsByFigure, signsForSheet } from './figureRefs.ts';
import { extractData } from '../extract.ts';
import type { Lang } from '../constants.ts';

const by = (text: string, lang: Lang = 'en') => {
  const map = signsByFigure(text, extractData(text, lang, {}, true, false).signData);
  return Object.fromEntries([...map].map(([f, s]) => [f, [...s].sort()]));
};

describe('figNumbers', () => {
  it('reads lists and expands ranges', () => {
    expect(figNumbers('1, 2a and 4 to 6')).toEqual(['1', '2a', '4', '5', '6']);
    expect(figNumbers('3a-3c')).toEqual(['3a', '3b', '3c']);
    expect(figNumbers('1 bis 3')).toEqual(['1', '2', '3']);
    expect(figNumbers('')).toEqual([]);
  });
});

describe('figsInText', () => {
  it('finds the figures a drawing sheet names, in either language', () => {
    expect(figsInText('1/4 FIG. 1A 10 12 Fig. 1B')).toEqual(['1a', '1b']);
    expect(figsInText('Abb. 3')).toEqual(['3']);
    expect(figsInText('Figur 2 zeigt')).toEqual(['2']);
  });
  it('does not read a measurement or a word as part of the figure number', () => {
    expect(figsInText('Fig. 1 shows a cover')).toEqual(['1']);
    expect(figsInText('configured 12 times')).toEqual([]);
  });
});

describe('signsByFigure', () => {
  it('gives each figure the signs described with it, until the next one', () => {
    expect(
      by(
        'Fig. 1 shows a device 10 with a housing 12. The housing 12 has a lid 14.\n' +
          'Fig. 2 shows a seal 16. The seal 16 touches the lid 14.'
      )
    ).toEqual({ '1': ['10', '12', '14'], '2': ['14', '16'] });
  });

  it('counts a sign written before the figure in the same sentence', () => {
    expect(by('Fig. 1 shows a device 10. The cover 14 is shown in Fig. 2.')).toEqual({
      '1': ['10'],
      '2': ['14'],
    });
  });

  it('gives a sentence on several figures to all of them', () => {
    expect(by('Figs. 1 and 2 show a device 10.')).toEqual({ '1': ['10'], '2': ['10'] });
    expect(by('Die Figuren 1 bis 3 zeigen eine Welle 10.', 'de')).toEqual({
      '1': ['10'],
      '2': ['10'],
      '3': ['10'],
    });
  });

  it('leaves signs before the first figure unassigned, and says nothing without figures', () => {
    expect(by('A device 10 is known. Fig. 1 shows a lid 12.')).toEqual({ '1': ['12'] });
    expect(by('A device 10 has a lid 12.')).toEqual({});
  });
});

describe('signsForSheet', () => {
  const map = new Map([
    ['1', new Set(['10'])],
    ['3', new Set(['30'])],
    ['4a', new Set(['40'])],
    ['4b', new Set(['41'])],
  ]);
  it('joins the figures on one sheet', () => {
    expect([...signsForSheet(map, '1, 3')]).toEqual(['10', '30']);
  });
  it('matches "Fig. 3" to sheets 3a and 3b, and a sheet "4" to 4a and 4b', () => {
    expect([...signsForSheet(map, '3a')]).toEqual(['30']);
    expect([...signsForSheet(map, '4')]).toEqual(['40', '41']);
    expect([...signsForSheet(map, '4a')]).toEqual(['40']);
  });
  it('has nothing to say about an unnamed sheet', () => {
    expect(signsForSheet(map, '').size).toBe(0);
  });
});

describe('figFromName', () => {
  it('reads the figure number out of a file name', () => {
    expect(figFromName('fig-3a.png')).toBe('3a');
    expect(figFromName('Figure 2.jpg')).toBe('2');
    expect(figFromName('Abb_4.webp')).toBe('4');
    expect(figFromName('scan0012.png')).toBe('');
  });
});
