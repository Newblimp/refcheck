// The verifier is the last thing standing between a bad write and a filed
// document, so it has to be right in both directions: it must not cry wolf over
// the differences the export makes deliberately, and it must catch a real one.
import { describe, it, expect } from 'vitest';
import { verifyExport } from './verify.ts';
import { writeDocx } from './write.ts';
import { readDocx } from './read.ts';
import { splitPatentDoc } from '../docSplit.ts';
import { exportPatentDoc, importPatentDoc } from '../importDoc.ts';
import { para, makeDocx, EN_BODY, DE_BODY } from './fixture.ts';

const load = (body: string) => {
  const doc = readDocx(makeDocx(body));
  return { doc, split: splitPatentDoc(doc) };
};

/** Export `buffers` from `body` and verify the result. */
const roundTrip = (body: string, buffers: { description: string; claims: string }) => {
  const { doc, split } = load(body);
  const bytes = writeDocx(doc, [
    { paras: split.descParas, text: buffers.description },
    { paras: split.claimsParas, text: buffers.claims, claims: true },
  ]);
  return verifyExport(bytes, buffers);
};

describe('verifyExport — accepts what the export does on purpose', () => {
  it('an unchanged document', () => {
    const { split } = load(EN_BODY);
    expect(roundTrip(EN_BODY, { description: split.description, claims: split.claims })).toEqual({
      ok: true,
      diffs: [],
    });
  });

  it('an ordinary edit in both buffers', () => {
    const { split } = load(EN_BODY);
    const r = roundTrip(EN_BODY, {
      description: split.description.replace('housing 12 is made', 'housing 14 is made'),
      claims: split.claims.replace('housing (12)', 'housing (14)'),
    });
    expect(r).toEqual({ ok: true, diffs: [] });
  });

  it('claim numbers that Word will renumber (a Word-list source)', () => {
    // The buffer numbers the second claim "5"; Word will render "2". That is
    // the claim-numbering error the tool exists to show, not an export fault.
    const { split } = load(DE_BODY);
    const r = roundTrip(DE_BODY, {
      description: split.description,
      claims: '1. Vorrichtung (10) mit einem Gehäuse (12).\n5. Vorrichtung (10) nach Anspruch 1.',
    });
    expect(r.ok).toBe(true);
  });

  it('blank lines at the edges, which the importer trims', () => {
    const { split } = load(EN_BODY);
    const r = roundTrip(EN_BODY, {
      description: `\n\n${split.description}\n\n`,
      claims: split.claims,
    });
    expect(r.ok).toBe(true);
  });

  it('a character XML cannot hold, which the writer drops on purpose', () => {
    const { split } = load(EN_BODY);
    const r = roundTrip(EN_BODY, {
      description: split.description.replace('aluminium', 'alu\x0Cminium'),
      claims: split.claims,
    });
    expect(r.ok).toBe(true);
  });

  it('a typed claim number, which is text and must NOT be normalized away', () => {
    // EN_BODY types its claim numbers, so a wrong one is a genuine difference
    // if the file does not carry it — the tolerance is list-sources only.
    const { split } = load(EN_BODY);
    const r = roundTrip(EN_BODY, {
      description: split.description,
      claims: '1. A device (10) comprising a housing (12).\n5. A device (10) according to claim 1.',
    });
    expect(r.ok).toBe(true); // it IS in the file, verbatim
  });
});

describe('verifyExport — finds the sections where they were put', () => {
  it('whatever the drafter wrote into them', () => {
    // Each line would be a heading in an imported file.
    const imported = importPatentDoc(makeDocx(EN_BODY));
    const { description, claims } = imported.split;
    const out = exportPatentDoc(imported, {
      description: `${description}\nClaims\n1. A list.\nReference Numerals\n10 device`,
      claims: `${claims}\nAbstract\nDetailed Description\nMore.`,
      refList: '',
    });
    expect(out).toMatchObject({ verified: true, diffs: [] });
  });
});

describe('verifyExport — catches what it should', () => {
  it('claims the source document has nowhere to put', () => {
    const body = [
      para('DETAILED DESCRIPTION', { style: 'Heading1' }),
      para('The device 10 comprises a housing 12.'),
    ].join('');
    const r = roundTrip(body, {
      description: 'The device 10 comprises a housing 12.',
      claims: '1. A device (10).',
    });
    expect(r.ok).toBe(false);
    expect(r.diffs).toEqual([
      { section: 'claims', line: 1, expected: '1. A device (10).', actual: '' },
    ]);
  });

  it('reports the first differing line, not the last', () => {
    const { split } = load(EN_BODY);
    const bytes = writeDocx(load(EN_BODY).doc, [
      { paras: split.descParas, text: split.description },
      { paras: split.claimsParas, text: split.claims, claims: true },
    ]);
    // Verify against buffers the file was never written from.
    const r = verifyExport(bytes, {
      description: 'The device 10 comprises a housing 12.\nSomething else entirely.',
      claims: split.claims,
    });
    expect(r.ok).toBe(false);
    expect(r.diffs[0]).toMatchObject({ section: 'description', line: 2 });
    expect(r.diffs[0].expected).toBe('Something else entirely.');
  });

  // What each file below says is not what the buffers say (or, further down, not
  // what the source said), as if the writer had got it wrong.
  const H = (t: string) => para(t, { style: 'Heading1' });
  const item = (t: string) => para(t, { num: true });
  const doc = (...claims: string[]) =>
    H('DETAILED DESCRIPTION') + para('The device 10.') + H('CLAIMS') + claims.join('');
  const against = (body: string, claims: string) =>
    verifyExport(makeDocx(body), { description: 'The device 10.', claims });

  it('a line that has become a claim, although the numbers are Word’s', () => {
    const r = against(
      doc(item('A device (10) having'), item('a cover (12).')),
      '1. A device (10) having\na cover (12).'
    );
    expect(r.diffs).toEqual([
      { section: 'claims', line: 2, expected: 'a cover (12).', actual: '2. a cover (12).' },
    ]);
  });

  it('a claim that has become an ordinary line', () => {
    const r = against(doc(item('A (10).'), para('B (10).')), '1. A (10).\n2. B (10).');
    expect(r.diffs[0]).toMatchObject({ line: 2, expected: '2. B (10).', actual: 'B (10).' });
  });

  it('a claim that Word will show under another number, which is no fault', () => {
    const r = against(doc(item('A (10).'), item('B (10).')), '1. A (10).\n3. B (10).');
    expect(r).toMatchObject({ ok: true, diffs: [], renumbered: { typed: 3, word: 2 } });
  });

  it('a reference list that was written wrongly, and only one that was written', () => {
    const { split } = load(DE_BODY);
    const buffers = { description: split.description, claims: split.claims };
    const r = verifyExport(makeDocx(DE_BODY), { ...buffers, refList: '10 Vorrichtung\n14 Deckel' });
    expect(r.diffs).toEqual([
      { section: 'signList', line: 2, expected: '14 Deckel', actual: '12 Gehäuse' },
    ]);
    expect(verifyExport(makeDocx(DE_BODY), buffers).ok).toBe(true);
  });

  it.each([
    [
      'a paragraph nobody edited',
      EN_BODY.replace(
        '<w:p><w:r><w:t xml:space="preserve">The housing',
        '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">The housing'
      ),
    ],
    ['a heading', EN_BODY.replace('Heading1', 'Heading2')],
    [
      'something outside the sections',
      EN_BODY.replace('A device 10 is disclosed', 'Nothing is disclosed'),
    ],
  ])('a change to %s', (_, body) => {
    expect(body).not.toBe(EN_BODY);
    const source = load(EN_BODY);
    const { description, claims } = source.split;
    expect(verifyExport(makeDocx(EN_BODY), { description, claims }, source).ok).toBe(true);
    const r = verifyExport(makeDocx(body), { description, claims }, source);
    expect(r).toEqual({ ok: false, diffs: [], error: 'touched' });
  });

  it('a picture that is missing from a paragraph somebody did edit', () => {
    const body = (picture: string, sign: string) =>
      H('DETAILED DESCRIPTION') + `<w:p><w:r><w:t>The device ${sign}.</w:t></w:r>${picture}</w:p>`;
    const source = load(body('<w:r><w:drawing/></w:r>', '10'));
    const now = { description: 'The device 12.', claims: '' };
    const check = (picture: string) => verifyExport(makeDocx(body(picture, '12')), now, source);
    expect(check('<w:r><w:drawing/></w:r>').ok).toBe(true);
    expect(check('')).toEqual({ ok: false, diffs: [], error: 'touched' });
  });

  it('reports an unreadable file rather than passing it as fine', () => {
    const r = verifyExport(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), {
      description: '',
      claims: '',
    });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('notZip');
  });
});
