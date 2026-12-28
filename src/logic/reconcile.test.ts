import { describe, it, expect } from 'vitest';
import { must } from '../test/helpers.ts';
import { parseRefList } from './refListParse.ts';
import { reconcileRefList } from './reconcile.ts';
import { extractData } from './extract.ts';

describe('parseRefList', () => {
  it('parses the plain "10 housing" form', () => {
    const { entries } = parseRefList('10 housing\n12 cover');
    expect(entries).toEqual([
      { sign: '10', term: 'housing', line: 0 },
      { sign: '12', term: 'cover', line: 1 },
    ]);
  });

  it('accepts the separators real lists actually use', () => {
    const { entries } = parseRefList(
      ['10 housing', '12\tcover', '14 - shaft', '16 – seal', '18: flange', '20) bearing'].join('\n')
    );
    expect(entries.map((e) => e.term)).toEqual([
      'housing',
      'cover',
      'shaft',
      'seal',
      'flange',
      'bearing',
    ]);
  });

  it('keeps multi-word terms intact', () => {
    const { entries } = parseRefList('10 first bearing surface');
    expect(entries[0].term).toBe('first bearing surface');
  });

  it('handles letter-suffixed and primed signs', () => {
    const { entries } = parseRefList("12a cover\n10' housing");
    expect(entries.map((e) => e.sign)).toEqual(['12a', "10'"]);
  });

  it('skips lines that do not start with a sign', () => {
    const { entries } = parseRefList('List of reference signs\n\n10 housing\nsee also below');
    expect(entries).toHaveLength(1);
    expect(entries[0].sign).toBe('10');
  });

  it('skips a bare sign with no term', () => {
    expect(parseRefList('10\n12 cover').entries).toHaveLength(1);
  });

  describe('rows that name several signs', () => {
    const rows = (text: string) =>
      parseRefList(text)
        .entries.filter((e) => !e.implied)
        .map((e) => `${e.sign}=${e.term}`);

    it('reads every sign, however they are joined', () => {
      for (const row of [
        '8, 9 wheel',
        '8,9 wheel',
        '8 , 9\twheel',
        '8; 9: wheel',
        '8/9 wheel',
        '8 & 9 wheel',
        '8 and 9 wheel',
        '8, and 9 wheel',
        '8 and/or 9 - wheel',
        '8, 9 – wheel',
        '8-9 wheel',
        '8 – 9 wheel',
        '8 to 9 wheel',
      ])
        expect(rows(row), row).toEqual(['8=wheel', '9=wheel']);
      expect(rows('8 und 9 Rad')).toEqual(['8=Rad', '9=Rad']);
      expect(rows('8 bis 9 Rad')).toEqual(['8=Rad', '9=Rad']);
      expect(rows("10a, 10b, 10' and 12) cover plate")).toEqual([
        '10a=cover plate',
        '10b=cover plate',
        "10'=cover plate",
        '12=cover plate',
      ]);
      expect(rows('I, II.1 heating')).toEqual(['I=heating', 'II.1=heating']);
    });

    it('leaves a number that belongs to the term with it', () => {
      expect(rows('10 12 V battery')).toEqual(['10=12 V battery']);
      expect(rows('10 - 12 V supply')).toEqual(['10=12 V supply']);
      expect(rows('10 - 2 wheels')).toEqual(['10=2 wheels']);
      expect(rows('1 - 5/2-way valve')).toEqual(['1=5/2-way valve']);
      expect(rows('10 - V belt')).toEqual(['10=V belt']);
      expect(rows('2,5 mm bore')).toEqual([]);
      expect(rows('8, 9')).toEqual([]);
    });

    it('covers what lies within a range, without claiming that it exists', () => {
      const all = (text: string) => parseRefList(text).entries;
      expect(all('18-21 rivets').map((e) => [e.sign, !!e.implied])).toEqual([
        ['18', false],
        ['21', false],
        ['19', true],
        ['20', true],
      ]);
      expect(all('10a to 10c seal').map((e) => e.sign)).toEqual(['10a', '10c', '10b']);
      expect(all('10-9999 housing')).toHaveLength(2);
      expect(parseRefList('10-20 frame\n12 bolt').duplicates).toEqual([]);
    });
  });

  it('reports a sign listed twice with different terms', () => {
    const { duplicates } = parseRefList('10 housing\n12 cover\n10 casing');
    expect(duplicates).toEqual([{ sign: '10', terms: ['housing', 'casing'] }]);
  });

  it('does not report a harmless exact duplicate', () => {
    expect(parseRefList('10 housing\n10 housing').duplicates).toEqual([]);
  });

  it('returns nothing for empty input', () => {
    expect(parseRefList('').entries).toEqual([]);
    expect(parseRefList(null).entries).toEqual([]);
  });
});

describe('reconcileRefList', () => {
  const TEXT =
    'A housing 10 is provided. The housing 10 holds a cover 12. ' +
    'The cover 12 seals a shaft 14. The shaft 14 rotates.';
  const res = () => extractData(TEXT, 'en');

  it('returns null when there is nothing to compare', () => {
    expect(reconcileRefList('', res(), 'en')).toBe(null);
    expect(reconcileRefList('10 housing', null, 'en')).toBe(null);
    expect(reconcileRefList('no signs here', res(), 'en')).toBe(null);
  });

  it('reports a clean list as fully matched', () => {
    const r = must(reconcileRefList('10 housing\n12 cover\n14 shaft', res(), 'en'));
    expect(r.hasAny).toBe(false);
    expect(r.matched).toBe(3);
    expect(r.listed).toBe(3);
  });

  it('flags a sign listed but never used — a leftover from a deleted passage', () => {
    const r = must(reconcileRefList('10 housing\n12 cover\n14 shaft\n99 flywheel', res(), 'en'));
    expect(r.listedNotUsed).toEqual([{ sign: '99', term: 'flywheel' }]);
  });

  describe('with several signs in one row', () => {
    const check = (list: string, text: string, lang: 'en' | 'de' = 'en') =>
      must(reconcileRefList(list, extractData(text, lang), lang));

    it('compares each of them with the text', () => {
      const text = 'A wheel 8 and a wheel 9 turn. The wheels 8, 9 stop.';
      expect(check('8, 9 wheel', text)).toMatchObject({ hasAny: false, matched: 2, listed: 2 });
      expect(check('8, 9, 11 wheel', text).listedNotUsed).toEqual([{ sign: '11', term: 'wheel' }]);
      expect(check('8, 9 gear', text).termMismatch.map((m) => m.sign)).toEqual(['8', '9']);
    });

    it('accepts what the text tells them apart by, which one row cannot say', () => {
      const text = 'A front wheel 8 and a rear wheel 9 turn. The front wheel 8 stops.';
      expect(check('8, 9 wheel', text).termMismatch).toEqual([]);
      expect(check('8, 9 front and rear wheel', text).termMismatch).toEqual([]);
      expect(check('8 wheel\n9 rear wheel', text).termMismatch).toHaveLength(1);
      const de = 'Ein erstes Rad 8 und ein zweites Rad 9 drehen sich. Das erste Rad 8 steht.';
      expect(check('8, 9 Räder', de, 'de').termMismatch).toEqual([]);
    });

    it('takes a sign within a range as listed, and misses none of them', () => {
      const text = 'A rivet 18, a rivet 20 and a rivet 22 hold.';
      expect(check('18-22 rivets', text)).toMatchObject({ hasAny: false, matched: 3, listed: 3 });
      expect(check('18-22 rivets\n20 bolt', text).termMismatch).toEqual([
        { sign: '20', listTerm: 'bolt', textTerm: 'rivet' },
      ]);
    });
  });

  it('flags a sign used but missing from the list', () => {
    const r = must(reconcileRefList('10 housing\n12 cover', res(), 'en'));
    expect(r.usedNotListed.map((u) => u.sign)).toEqual(['14']);
    expect(r.usedNotListed[0].term).toBe('shaft');
  });

  it('flags a term mismatch — the case that actually costs money', () => {
    const r = must(reconcileRefList('10 casing\n12 cover\n14 shaft', res(), 'en'));
    expect(r.termMismatch).toEqual([{ sign: '10', listTerm: 'casing', textTerm: 'housing' }]);
  });

  it('does not flag a plural/singular difference as a mismatch', () => {
    // The list says "housings", the text says "housing" — same term.
    const r = must(reconcileRefList('10 housings\n12 cover\n14 shaft', res(), 'en'));
    expect(r.termMismatch).toEqual([]);
    expect(r.matched).toBe(3);
  });

  it('does not flag a term the text also refers to without its numbering', () => {
    // The drafter lists "erste Welle" and writes "die Wellen 10, 20 und 30"
    // more often than the numbered form. The list is right, and reporting it as
    // a mismatch would push the drafter into changing a correct entry.
    const de = extractData(
      'Eine erste Welle 10 und eine zweite Welle 20 sind vorgesehen.\n' +
        'Die Wellen 10, 20 sind koaxial.\nDie Wellen 10, 20 rotieren.',
      'de'
    );
    const r = must(reconcileRefList('10 erste Welle\n20 zweite Welle', de, 'de'));
    expect(r.termMismatch).toEqual([]);
    expect(r.matched).toBe(2);
    expect(r.hasAny).toBe(false);
  });

  it('ignores case differences', () => {
    const r = must(reconcileRefList('10 Housing\n12 COVER\n14 shaft', res(), 'en'));
    expect(r.termMismatch).toEqual([]);
  });

  it('sorts findings numerically by sign', () => {
    const r = must(reconcileRefList('100 a\n20 b\n3 c', res(), 'en'));
    expect(r.listedNotUsed.map((x) => x.sign)).toEqual(['3', '20', '100']);
  });

  it('uses the first listing when a sign is duplicated, and reports the duplicate', () => {
    const r = must(reconcileRefList('10 housing\n10 casing\n12 cover\n14 shaft', res(), 'en'));
    expect(r.duplicates).toHaveLength(1);
    expect(r.termMismatch).toEqual([]); // first listing matches the text
    expect(r.hasAny).toBe(true);
  });

  it('works in German', () => {
    const de = extractData(
      'Ein Gehäuse 10 ist vorgesehen. Das Gehäuse 10 hält einen Deckel 12.',
      'de'
    );
    const r = must(reconcileRefList('10 Gehäuse\n12 Deckel', de, 'de'));
    expect(r.termMismatch).toEqual([]);
    expect(r.hasAny).toBe(false);
  });

  it('tolerates a heading line above the list', () => {
    const r = must(
      reconcileRefList('Bezugszeichenliste\n\n10 housing\n12 cover\n14 shaft', res(), 'en')
    );
    expect(r.listed).toBe(3);
    expect(r.hasAny).toBe(false);
  });
});
