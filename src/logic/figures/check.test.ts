import { describe, it, expect } from 'vitest';
import { checkFigures, nextInQueue, sheetQueue, textSigns } from './check.ts';
import { signsByFigure } from './figureRefs.ts';
import { addChart, addFlow, addLabels, toggleSkip } from './model.ts';
import { docOf, labelOf } from './fixture.ts';
import { extractData } from '../extract.ts';

const DESC =
  'Fig. 1 shows a device 10 with a housing 12. Fig. 2 shows a lid 14 and the housing 12.';
const desc = (t: string) => extractData(t, 'en', {}, true, false);
const claims = (t: string) => extractData(t, 'en', {}, true, true);
const text = textSigns(desc(DESC), null, '');
const signs = (rows: { sign: string }[]) => rows.map((r) => r.sign);

describe('textSigns', () => {
  it('prefers the description, then the claims, then the reference list', () => {
    expect(text.source).toBe('description');
    const c = claims('1. A device (10) with a lid (14).');
    expect(textSigns(null, c, '20 cover')).toMatchObject({ source: 'claims' });
    expect(textSigns(null, null, '20 cover\n10 device')).toMatchObject({
      source: 'list',
      signs: [
        { sign: '10', term: 'device' },
        { sign: '20', term: 'cover' },
      ],
    });
    expect(textSigns(null, null, '').source).toBe('none');
  });

  it('takes a sign within a range of the list as known, but asks for none', () => {
    const t = textSigns(null, null, '18-22 rivets');
    expect(signs(t.signs)).toEqual(['18', '22']);
    expect(t.known.has('20')).toBe(true);
  });
});

describe('checkFigures', () => {
  it('lists every sign on no figure as missing, and the placed ones with where', () => {
    const doc = addLabels(docOf({}, {}), 2, [labelOf({ sign: '12' }), labelOf({ sign: '12' })]);
    const c = checkFigures(text, doc);
    expect(signs(c.missing)).toEqual(['10', '14']);
    expect(c.placed).toMatchObject([{ sign: '12', on: [{ sheet: 2, count: 2 }] }]);
    expect(c.total).toBe(3);
  });

  it('takes the sign of an arrow for one only when it is one', () => {
    const axis = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
    ] as [{ x: number; y: number }, { x: number; y: number }];
    const on = ['', 'A', 'X', '12', '99'].map((sign) => labelOf({ sign, axis, leader: 'line' }));
    const c = checkFigures(text, addLabels(docOf({}), 1, on));
    expect(signs(c.placed)).toEqual(['12']);
    expect(signs(c.unknown)).toEqual(['99']);
    expect(c.loose).toBe(0);
  });

  it('does not ask for a sign the drafter set aside, but still counts it once placed', () => {
    let doc = toggleSkip(docOf({}), '14');
    let c = checkFigures(text, doc);
    expect(signs(c.missing)).toEqual(['10', '12']);
    expect(signs(c.skipped)).toEqual(['14']);
    expect(c.total).toBe(2);
    doc = addLabels(doc, 1, [labelOf({ sign: '14' })]);
    c = checkFigures(text, doc);
    expect(c.skipped).toEqual([]);
    expect(c.total).toBe(3);
  });

  it('warns about a sign the description does not know, naming the claims if they do', () => {
    const t = textSigns(desc(DESC), claims('1. A device (10) with a bolt (18).'), '');
    const doc = addLabels(docOf({}), 1, [
      labelOf({ sign: '18', term: '' }),
      labelOf({ sign: '99', term: '' }),
    ]);
    expect(checkFigures(t, doc).unknown).toMatchObject([
      { sign: '18', claimsOnly: true },
      { sign: '99', claimsOnly: false },
    ]);
  });

  it('does not warn about a sign the text only ever uses bare', () => {
    const t = textSigns(desc('A device 10 is shown. See 20.'), null, '');
    const doc = addLabels(docOf({}), 1, [labelOf({ sign: '20', term: '' })]);
    expect(checkFigures(t, doc).unknown).toEqual([]);
  });

  it('warns about nothing while there is no text to check against', () => {
    const doc = addLabels(docOf({}), 1, [labelOf({ sign: '99' })]);
    const c = checkFigures(textSigns(null, null, ''), doc);
    expect(c.unknown).toEqual([]);
    expect(signs(c.placed)).toEqual(['99']);
  });

  it('follows a sign the drafter renumbered in the text', () => {
    const doc = addLabels(docOf({}), 1, [labelOf({ sign: '12', term: 'housing' })]);
    const renumbered = textSigns(desc('A device 10 with a housing 112.'), null, '');
    expect(checkFigures(renumbered, doc).unknown[0].now).toEqual({ sign: '112', term: 'housing' });
  });

  it('offers no renumbering when two signs carry the term', () => {
    const doc = addLabels(docOf({}), 1, [labelOf({ sign: '12', term: 'housing' })]);
    const two = textSigns(desc('A housing 112 and a housing 113.'), null, '');
    expect(checkFigures(two, doc).unknown[0].now).toBeNull();
  });

  it('accepts a numeral already printed in the drawing, if the text knows it', () => {
    const c = checkFigures(text, docOf({ printed: ['10', '77'] }));
    expect(signs(c.missing)).toEqual(['12', '14']);
    expect(c.placed[0].on[0].label).toBeNull();
    expect(c.unknown).toEqual([]);
  });

  it('counts the signs still waiting for a leader line', () => {
    const doc = addLabels(docOf({}), 1, [
      labelOf(),
      labelOf({ leader: 'none' }),
      labelOf({ tips: [{ x: 0, y: 0 }] }),
    ]);
    expect(checkFigures(text, doc).loose).toBe(1);
  });
});

describe('a flowchart', () => {
  const METHOD = 'Fig. 1 shows a method comprising heating I a wire 10 and cooling II the wire 10.';
  const t = textSigns(desc(METHOD), null, '');

  it('counts for the signs in its boxes, known and unknown', () => {
    const doc = addFlow(docOf({}), ['I', 'II', 'III']);
    const c = checkFigures(t, doc);
    expect(signs(c.missing)).toEqual(['10']);
    expect(signs(c.placed)).toEqual(['I', 'II']);
    expect(signs(c.unknown)).toEqual(['III']);
    expect(c.loose).toBe(0);
  });

  it('counts with the other one on its sheet', () => {
    const doc = addFlow(docOf({}), ['I']);
    const both = addChart(doc, doc.sheets[1].id, ['I', 'II']);
    const c = checkFigures(t, both);
    expect(c.placed).toMatchObject([
      { sign: 'I', on: [{ sheet: 2, count: 2 }] },
      { sign: 'II', on: [{ sheet: 2, count: 1 }] },
    ]);
  });

  it('asks for nothing to be placed on it', () => {
    const doc = addFlow(docOf(), ['I']);
    const byFig = signsByFigure(METHOD, desc(METHOD).signData);
    expect(sheetQueue(t, checkFigures(t, doc), byFig, doc.sheets[0], []).signs).toEqual([]);
  });
});

describe('sheetQueue', () => {
  const byFig = signsByFigure(DESC, desc(DESC).signData);
  const queue = (doc: ReturnType<typeof docOf>, i: number) =>
    sheetQueue(text, checkFigures(text, doc), byFig, doc.sheets[i], doc.skipped);

  it('offers the signs described with the figure, even when placed elsewhere', () => {
    const doc = addLabels(docOf({ figs: '1' }, { figs: '2' }), 1, [labelOf({ sign: '12' })]);
    expect(signs(queue(doc, 0).signs)).toEqual(['10']);
    expect(signs(queue(doc, 1).signs)).toEqual(['12', '14']);
  });

  it('is empty, not a fallback, once a described figure is complete', () => {
    const doc = addLabels(docOf({ figs: '1' }), 1, [
      labelOf({ sign: '10' }),
      labelOf({ sign: '12' }),
    ]);
    expect(queue(doc, 0)).toEqual({ signs: [], described: true });
  });

  it('offers everything unplaced when the text says nothing about the figure', () => {
    const q = queue(docOf({ figs: '9' }), 0);
    expect(q.described).toBe(false);
    expect(signs(q.signs)).toEqual(['10', '12', '14']);
  });
});

describe('nextInQueue', () => {
  const q = ['10', '12', '20'].map((sign) => ({ sign, term: '' }));
  it('carries on after the last sign placed and wraps round', () => {
    expect(nextInQueue(q, '12')?.sign).toBe('20');
    expect(nextInQueue(q, '15')?.sign).toBe('20');
    expect(nextInQueue(q, '20')?.sign).toBe('10');
    expect(nextInQueue(q, null)?.sign).toBe('10');
    expect(nextInQueue([], '10')).toBeNull();
  });
});
