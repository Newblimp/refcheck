import { describe, it, expect } from 'vitest';
import type { SplitResult } from './docSplit.ts';
import type { Para } from './docx/read.ts';
import { splitPatentDoc, refListWritable } from './docSplit.ts';
import { readDocx } from './docx/read.ts';
import { para, DE_BODY, EN_BODY, makeDocx } from './docx/fixture.ts';

const split = (body: string) => splitPatentDoc(readDocx(makeDocx(body)));

describe('splitPatentDoc — German application', () => {
  const r = split(DE_BODY);
  it('takes only the detailed description into the description buffer', () => {
    expect(r.description).toBe(
      'Die Vorrichtung 10 umfasst ein Gehäuse 12.\nDas Gehäuse 12 besteht aus Aluminium.'
    );
  });
  it('excludes the abstract, the figure listing and the Bezugszeichenliste', () => {
    expect(r.description).not.toContain('Die Erfindung betrifft'); // abstract
    expect(r.description).not.toContain('Fig. 1 zeigt'); // figure listing
    expect(r.description).not.toContain('10 Vorrichtung'); // sign list
    expect(r.claims).not.toContain('10 Vorrichtung');
  });
  it('takes the claims and derives the language from the headings', () => {
    expect(r.claims).toContain('Vorrichtung (10) mit einem Gehäuse (12).');
    expect(r.lang).toBe('de');
    expect(r.detected.claimsHeading).toBe('Patentansprüche');
    expect(r.detected.descHeading).toBe('Detaillierte Beschreibung');
    expect(r.detected.fellBack).toBe(false);
  });
});

describe('splitPatentDoc — English application', () => {
  const r = split(EN_BODY);
  it('slices on the English headings and reports EN', () => {
    expect(r.description).toBe(
      'The device 10 comprises a housing 12.\nThe housing 12 is made of aluminium.'
    );
    expect(r.claims).toBe(
      '1. A device (10) comprising a housing (12).\n2. A device (10) according to claim 1.'
    );
    expect(r.lang).toBe('en');
  });
  it('does not renumber claims that already carry typed numbers', () => {
    expect(r.synthesizedClaimNumbers).toBe(0);
  });
});

describe('splitPatentDoc — auto-numbered claims', () => {
  it('synthesizes the numbers Word would have rendered', () => {
    const r = split(DE_BODY);
    // The DE fixture's claims use <w:numPr>, so the text carries no digits.
    expect(r.claims.split('\n')[0]).toMatch(/^1\. /);
    expect(r.claims.split('\n')[1]).toMatch(/^2\. /);
    expect(r.synthesizedClaimNumbers).toBe(2);
    expect(r.unusualNumbering).toBe(false);
  });
  it('records the synthesized prefix so export can strip it again', () => {
    const r = split(DE_BODY);
    expect(r.claimsParas[0].src.synthesizedPrefix).toBe('1. ');
  });
  it('leaves a paragraph that already starts with a number alone', () => {
    const body = para('Claims', { style: 'Heading1' }) + para('1. A device (10).', { num: true });
    const r = split(body);
    expect(r.claims).toBe('1. A device (10).');
    expect(r.synthesizedClaimNumbers).toBe(0);
  });
  it('puts the number in front of the text, not of a page break the claim opens with', () => {
    const body =
      para('Claims', { style: 'Heading1' }) +
      para('first', { num: true }) +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' +
      '<w:r><w:br w:type="page"/></w:r><w:r><w:t>second</w:t></w:r></w:p>';
    expect(split(body).claims).toBe('1. first\n\n2. second');
  });
  const claims = (...items: string[]) =>
    split(para('Claims', { style: 'Heading1' }) + items.join(''));
  const item = (text: string, numId = 1, ilvl = 0) => para(text, { num: true, numId, ilvl });

  it('flags claims with numbers that are no claim numbers instead of guessing at them', () => {
    const r = claims(item('A device (10).', 1, 1), item('A device (10) of claim a).', 1, 1));
    expect(r.unusualNumbering).toBe(true);
    expect(r.claims).toBe('A device (10).\nA device (10) of claim a).');
  });
  it('gives the steps and features inside a claim no number, and nothing to flag', () => {
    const r = claims(
      item('A method comprising the steps of:'),
      item('heating (S1);', 2),
      item('cooling (S2), by', 2),
      item('air; or', 9),
      item('water.', 1, 1),
      item('The method of claim 1, comprising:'),
      item('drying (S3).', 3),
      item('The method of claim 2.')
    );
    expect(r.claims.split('\n')).toEqual([
      '1. A method comprising the steps of:',
      'heating (S1);',
      'cooling (S2), by',
      'air; or',
      'water.',
      '2. The method of claim 1, comprising:',
      'drying (S3).',
      '3. The method of claim 2.',
    ]);
    expect(r.unusualNumbering).toBe(false);
  });
  it('gives the steps inside a typed claim no number either', () => {
    const r = claims(para('1. A method of:'), item('heating (S1);'), item('cooling (S2).'));
    expect(r.claims).toBe('1. A method of:\nheating (S1);\ncooling (S2).');
  });
  it('shows a second list of claims with the numbers Word gives it', () => {
    // Counted from 1 again: the checker has to see that, as the reader will.
    expect(claims(item('First.'), item('Second.'), item('Other list.', 7)).claims).toBe(
      '1. First.\n2. Second.\n1. Other list.'
    );
    // Carrying on from the claim before, although that lacks its full stop.
    expect(claims(para('1. First'), item(''), item('Second.')).claims).toBe(
      '1. First\n\n2. Second.'
    );
  });
  it('counts an empty list item, as Word does', () => {
    expect(claims(item('First.'), item(''), item('Second.')).claims).toBe(
      '1. First.\n\n3. Second.'
    );
  });
  it('counts what stands before the claims, if it is in the same list', () => {
    const r = split(item('An embodiment.') + para('Claims', { style: 'Heading1' }) + item('A.'));
    expect(r.claims).toBe('2. A.');
  });
});

describe('splitPatentDoc — fallbacks', () => {
  it('falls back to the whole document when no description heading exists', () => {
    const body = para('Some prose about a device 10.') + para('More prose about a housing 12.');
    const r = split(body);
    expect(r.detected.fellBack).toBe(true);
    expect(r.detected.description).toBe(false);
    expect(r.description).toContain('Some prose about a device 10.');
    expect(r.claims).toBe('');
  });
  it('falls back to everything before the claims when only claims are found', () => {
    const body =
      para('Prose about a device 10.') +
      para('CLAIMS', { style: 'Heading1' }) +
      para('1. A device (10).');
    const r = split(body);
    expect(r.detected.fellBack).toBe(true);
    expect(r.description).toBe('Prose about a device 10.');
    expect(r.claims).toBe('1. A device (10).');
    expect(r.lang).toBe('en');
  });
  it('leaves claims empty and says so when there is no claims heading', () => {
    const body = para('DETAILED DESCRIPTION', { style: 'Heading1' }) + para('The device 10.');
    const r = split(body);
    expect(r.claims).toBe('');
    expect(r.detected.claims).toBe(false);
    expect(r.description).toBe('The device 10.');
  });
  it('returns empty buffers for an empty document', () => {
    const r = splitPatentDoc({ paragraphs: [] });
    expect(r.description).toBe('');
    expect(r.claims).toBe('');
    expect(r.lang).toBeNull();
  });
});

describe('splitPatentDoc — boundary precision', () => {
  it('does not end the description on a sentence mentioning "Ansprüche"', () => {
    const body =
      para('Detaillierte Beschreibung', { style: 'Heading1' }) +
      para('Die Vorrichtung 10 gemäß den Ansprüchen 1 bis 4 weist ein Gehäuse 12 auf.') +
      para('Das Gehäuse 12 ist aus Alu.') +
      para('Patentansprüche', { style: 'Heading1' }) +
      para('Vorrichtung (10).');
    const r = split(body);
    expect(r.description).toContain('gemäß den Ansprüchen 1 bis 4');
    expect(r.description).toContain('Das Gehäuse 12 ist aus Alu.');
    expect(r.claims).toBe('Vorrichtung (10).');
  });
  it('trims blank paragraphs from the edges of each buffer', () => {
    const body =
      para('CLAIMS', { style: 'Heading1' }) + '<w:p/>' + para('1. A device (10).') + '<w:p/>';
    expect(split(body).claims).toBe('1. A device (10).');
  });
});

describe('breaks at the edge of a section', () => {
  it('trims a page break off the last claim, as it trims a blank paragraph', () => {
    const body =
      para('Claims', { style: 'Heading1' }) +
      '<w:p><w:r><w:t>1. A device (10).</w:t></w:r><w:r><w:br w:type="page"/></w:r></w:p>' +
      para('Abstract', { style: 'Heading1' });
    expect(split(body).claims).toBe('1. A device (10).');
  });
});

describe('reference-sign list', () => {
  // The list is excluded from both buffers by design, but it is exactly what
  // the reference-list check wants, so it is returned rather than discarded.
  it('returns the Bezugszeichenliste separately', () => {
    const r = split(DE_BODY);
    expect(r.signList).toBe('10 Vorrichtung\n12 Gehäuse');
    expect(r.detected.signList).toBe(true);
  });

  it('keeps the list out of the description and claims buffers', () => {
    const r = split(DE_BODY);
    expect(r.description).not.toMatch(/Vorrichtung$/m);
    expect(r.claims).not.toContain('10 Vorrichtung');
  });

  it('reports no list when the document has no such heading', () => {
    const r = split(EN_BODY);
    expect(r.signList).toBe('');
    expect(r.detected.signList).toBe(false);
  });

  it('stops at the claims heading when the list is placed before the claims', () => {
    // Common layout: Description -> reference signs list -> Claims, rather
    // than Description -> Claims -> reference signs list.
    const body =
      para('DETAILED DESCRIPTION', { style: 'Heading1' }) +
      para('The device 10 comprises a housing 12.') +
      para('LIST OF REFERENCE SIGNS', { style: 'Heading1' }) +
      para('10 device') +
      para('12 housing') +
      para('PATENT CLAIMS', { style: 'Heading1' }) +
      para('1. A device (10) comprising a housing (12).');
    const r = split(body);
    expect(r.signList).toBe('10 device\n12 housing');
    expect(r.claims).toBe('1. A device (10) comprising a housing (12).');
    expect(r.signList).not.toContain('PATENT CLAIMS');
  });
});

// Export rewrites the paragraphs a buffer came from. For the reference-sign
// list that is only safe when the source marks it out unambiguously — the two
// ways it does not would each damage the file rather than update it.
describe('refListWritable', () => {
  const H = (t: string) => para(t, { style: 'Heading1' });
  const check = (body: string) => refListWritable(split(body));

  it('accepts a list that is its own section of plain paragraphs', () => {
    const body = [
      H('DETAILED DESCRIPTION'),
      para('The device 10 comprises a housing 12.'),
      H('CLAIMS'),
      para('1. A device (10).'),
      H('LIST OF REFERENCE SIGNS'),
      para('10 device'),
      para('12 housing'),
    ].join('');
    expect(check(body)).toEqual({ ok: true });
  });

  it('refuses when the document has no reference-sign section', () => {
    const body = [
      H('DETAILED DESCRIPTION'),
      para('The device 10 comprises a housing 12.'),
      H('CLAIMS'),
      para('1. A device (10).'),
    ].join('');
    expect(check(body)).toEqual({ ok: false, reason: 'noSection' });
  });

  it('refuses a list laid out as a table', () => {
    // Every cell is its own <w:p>, so the buffer reads "10 / device" down the
    // lines; diffing edited text against that moves values between cells.
    const body =
      [
        H('DETAILED DESCRIPTION'),
        para('The device 10 comprises a housing 12.'),
        H('CLAIMS'),
        para('1. A device (10).'),
        H('LIST OF REFERENCE SIGNS'),
      ].join('') +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>10</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>device</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    expect(split(body).signListParas.every((p) => p.inTable)).toBe(true);
    expect(check(body)).toEqual({ ok: false, reason: 'table' });
  });
});

// Export splices into the paragraphs a buffer names, so two buffers naming the
// same paragraph means two texts written over one range — and one of them lost.
// The stop-kind lists alone do not guarantee this: they assume the usual section
// order, and a document does not have to be in it.
describe('sections never overlap', () => {
  const indicesOf = (paras: Para[]) => paras.map((p) => p.src.xmlStart);
  const disjoint = (r: SplitResult) => {
    const all = [
      ...indicesOf(r.descParas),
      ...indicesOf(r.claimsParas),
      ...indicesOf(r.signListParas),
    ];
    return new Set(all).size === all.length;
  };

  it('when the claims come before the description (an amendment sheet)', () => {
    const body =
      para('PATENT CLAIMS', { style: 'Heading1' }) +
      para('1. A device (10).') +
      para('DETAILED DESCRIPTION', { style: 'Heading1' }) +
      para('The device 10 comprises a housing 12.');
    const r = split(body);
    expect(r.claims).toBe('1. A device (10).');
    expect(r.description).toBe('The device 10 comprises a housing 12.');
    expect(disjoint(r)).toBe(true);
  });

  it('when the sign list comes before the description', () => {
    const body =
      para('LIST OF REFERENCE SIGNS', { style: 'Heading1' }) +
      para('10 device') +
      para('DETAILED DESCRIPTION', { style: 'Heading1' }) +
      para('The device 10 comprises a housing 12.') +
      para('CLAIMS', { style: 'Heading1' }) +
      para('1. A device (10).');
    const r = split(body);
    expect(r.signList).toBe('10 device');
    expect(r.description).toBe('The device 10 comprises a housing 12.');
    expect(r.claims).toBe('1. A device (10).');
    expect(disjoint(r)).toBe(true);
  });

  it('in the ordinary layouts too', () => {
    expect(disjoint(split(EN_BODY))).toBe(true);
    expect(disjoint(split(DE_BODY))).toBe(true);
  });

  it('does not truncate a description at its own sub-heading', () => {
    // "Ausführungsbeispiel 2" matches the detailed-description prefix. Clipping
    // at every heading of a section KIND — rather than at the sections actually
    // located — would cut the description in half here.
    const body =
      para('Detaillierte Beschreibung', { style: 'Heading1' }) +
      para('Die Vorrichtung 10 umfasst ein Gehäuse 12.') +
      para('Ausführungsbeispiel 2', { style: 'Heading2' }) +
      para('Das Gehäuse 12 ist aus Aluminium.') +
      para('Patentansprüche', { style: 'Heading1' }) +
      para('1. Vorrichtung (10).');
    const r = split(body);
    expect(r.description).toContain('Das Gehäuse 12 ist aus Aluminium.');
    expect(r.claims).toBe('1. Vorrichtung (10).');
  });
});

describe('headings that depend on what stands around them', () => {
  const H = (t: string) => para(t, { style: 'Heading1' });
  const DESC = para('The device 10 comprises a housing 12.');
  const CLAIM = para('1. A device (10).');

  it('are not looked for in a table of contents', () => {
    const real = [H('Detailed Description'), DESC, H('Claims'), CLAIM].join('');
    const entry = (t: string, style?: string) => para(t, { style });
    for (const toc of [
      entry('Detailed Description\t2') + entry('Claims\t9'),
      entry('Detailed Description', 'TOC1') + entry('Claims', 'TOC1'),
      entry('Detailed Description', 'Verzeichnis1') + entry('Claims', 'Verzeichnis1'),
      entry('Detailed Description') + entry('Claims') + entry('Abstract'),
    ]) {
      const r = split(toc + real);
      expect(r.description).toBe('The device 10 comprises a housing 12.');
      expect(r.claims).toBe('1. A device (10).');
    }
  });

  it('take "Description of the Drawings" for the list of figures where it is one', () => {
    const figures = para('Fig. 1 is a side view.') + para('Fig. 2 is a section along Fig. 1.');
    const listed = split(
      [H('Description of the Drawings'), figures, H('Detailed Description'), DESC].join('')
    );
    expect(listed.description).toBe('The device 10 comprises a housing 12.');
    // With nothing else to be the description, it is that.
    const alone = split(H('Description of the Drawings') + figures);
    expect(alone.description).toContain('Fig. 1 is a side view.');
    // A description that opens with the figures names the parts by their signs.
    const shows = para('Fig. 1 shows the device 10 with a housing 12.');
    const both = split(
      [H('Beschreibung der Zeichnungen'), shows, H('Ausführungsbeispiel 2'), DESC].join('')
    );
    expect(both.description).toContain('Fig. 1 shows the device 10');
  });

  it('take a bare "Description" only after the list of figures', () => {
    const title = H('Description') + para('Field of the invention.');
    const figures = H('Brief Description of the Drawings') + para('Fig. 1 is a view.');
    expect(split(title + figures + H('Description') + DESC).description).toBe(
      'The device 10 comprises a housing 12.'
    );
    expect(split(title + DESC).detected.fellBack).toBe(true);
  });

  it('take a line about claims for a heading only when a claim follows', () => {
    const lead = 'Having thus described the invention, it is claimed:';
    expect(split(H('Detailed Description') + DESC + para(lead) + CLAIM)).toMatchObject({
      description: 'The device 10 comprises a housing 12.',
      claims: '1. A device (10).',
    });
    expect(split(DESC + para(lead) + DESC).detected.claims).toBe(false);
    const own = para('2. The device of claim 1, comprising:') + para('3. A cover (14).');
    expect(split(H('Claims') + CLAIM + own).claims.split('\n')).toHaveLength(3);
  });

  it('do not end the description at a long "Summary"', () => {
    const long = para('The invention relates to a device 10. '.repeat(80).trim());
    const doc = (body: string) =>
      split([H('Detailed Description'), DESC, H('Summary'), body, DESC].join(''));
    expect(doc(long).description).toContain('The invention relates');
    expect(doc(para('A device.')).description).toBe('The device 10 comprises a housing 12.');
  });
});

describe('a draft without a description heading', () => {
  it('keeps the reference list out of the description, wherever it stands', () => {
    const H = (t: string) => para(t, { style: 'Heading1' });
    const list = [H('Bezugszeichenliste'), para('10 Vorrichtung'), para('12 Gehäuse')].join('');
    const text = para('Die Vorrichtung 10 umfasst ein Gehäuse 12.');
    const claims = H('Patentansprüche') + para('1. Vorrichtung (10).');
    for (const body of [text + list + claims, list + text + claims]) {
      const r = split(body);
      expect(r.description).toBe('Die Vorrichtung 10 umfasst ein Gehäuse 12.');
      expect(r.signList).toBe('10 Vorrichtung\n12 Gehäuse');
      expect(refListWritable(r)).toEqual({ ok: true });
    }
  });
});
