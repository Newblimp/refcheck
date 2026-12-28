// ── EXPORT INTEGRITY ─────────────────────────────────────────────────────────
// The promise the export button makes is narrow and total: the file contains
// every change the user made, and nothing else. These tests are about that
// promise rather than about any one feature — the file must be well-formed XML,
// the parts nobody edited must be identical byte for byte, and the text must
// come back exactly as the buffer had it.
//
// Note that re-importing is NOT enough to catch the failures here. The reader is
// a tag scanner and reads badly nested markup happily; Word does not. So these
// check the markup as well as the round trip.

import { describe, it, expect } from 'vitest';
import { strToU8, unzipSync } from 'fflate';
import { writeDocx, documentXmlOf, planEdits, orderSplices } from './write.ts';
import { readDocx, DocxError } from './read.ts';
import { splitPatentDoc } from '../docSplit.ts';
import { exportPatentDoc, importPatentDoc } from '../importDoc.ts';
import {
  DE_BODY,
  EN_BODY,
  level,
  list,
  makeDocx,
  numberingXml,
  para,
  xmlFault,
} from './fixture.ts';

const load = (body: string) => {
  const doc = readDocx(makeDocx(body));
  return { doc, split: splitPatentDoc(doc) };
};

const DESC = (...ps: string[]) =>
  [para('DETAILED DESCRIPTION', { style: 'Heading1' }), ...ps].join('');

describe('xmlFault (the check the other tests lean on)', () => {
  it('passes well-formed markup', () => {
    expect(xmlFault('<a><b/><c>text &amp; more</c></a>')).toBe('');
    expect(xmlFault('<?xml version="1.0"?><a x="1"/>')).toBe('');
  });
  it('catches the shapes a bad splice produces', () => {
    expect(xmlFault('<a><b></a>')).not.toBe('');
    expect(xmlFault('<a>x</a>/w:t><b/>')).not.toBe('');
    expect(xmlFault('<a><b/>')).not.toBe('');
  });
});

// The bug: a line inserted after paragraph P lands at P's xmlEnd, which is the
// same offset as paragraph P+1's xmlStart. When P+1 was edited too, both
// splices sat at that offset; the insertion went in first, so the replacement's
// range then pointed at the freshly inserted paragraph and cut the next one in
// half. The result was not XML at all, and the inserted line was gone.
describe('an insertion and a replacement meeting at the same offset', () => {
  // Paragraph 2 spans two lines via <w:br/>, so the insertion after paragraph 1
  // anchors on paragraph 1's last line while paragraph 2 still changes.
  const body = DESC(
    para('alpha 10'),
    '<w:p><w:r><w:t xml:space="preserve">x 12</w:t><w:br/>' +
      '<w:t xml:space="preserve">y 14</w:t></w:r></w:p>'
  );

  it('produces well-formed XML and keeps both changes', () => {
    const { doc, split } = load(body);
    expect(split.description).toBe('alpha 10\nx 12\ny 14');
    const edited = 'alpha 10\nNEW 99\nx 12\ny 16';

    const out = writeDocx(doc, [{ paras: split.descParas, text: edited }]);
    expect(xmlFault(documentXmlOf(out))).toBe('');
    expect(splitPatentDoc(readDocx(out)).description).toBe(edited);
  });

  it('orders the replacement before the insertion at that offset', () => {
    const { split } = load(body);
    const edits = planEdits(split.descParas, 'alpha 10\nNEW 99\nx 12\ny 16');
    const ordered = orderSplices(edits, 1e6);
    const at = ordered.filter((s) => s.xmlStart === ordered[0].xmlStart);
    expect(at).toHaveLength(2);
    expect(at[0].append).toBeFalsy(); // the replacement first…
    expect(at[1].append).toBe(true); // …then the insertion in front of it
  });
});

describe('orderSplices', () => {
  it('sorts descending so earlier offsets stay valid', () => {
    const s = orderSplices(
      [
        { xmlStart: 10, xmlEnd: 20, xml: 'a' },
        { xmlStart: 40, xmlEnd: 50, xml: 'b' },
        { xmlStart: 25, xmlEnd: 25, xml: 'c', append: true },
      ],
      100
    );
    expect(s.map((x) => x.xmlStart)).toEqual([40, 25, 10]);
  });

  it('refuses overlapping ranges rather than mangling the document', () => {
    expect(() =>
      orderSplices(
        [
          { xmlStart: 10, xmlEnd: 30, xml: 'a' },
          { xmlStart: 20, xmlEnd: 40, xml: 'b' },
        ],
        100
      )
    ).toThrow(DocxError);
  });

  it('refuses an insertion that falls inside a replaced range', () => {
    expect(() =>
      orderSplices(
        [
          { xmlStart: 10, xmlEnd: 30, xml: 'a' },
          { xmlStart: 20, xmlEnd: 20, xml: 'b', append: true },
        ],
        100
      )
    ).toThrow(DocxError);
  });

  it('refuses a range outside the document', () => {
    expect(() => orderSplices([{ xmlStart: 0, xmlEnd: 500, xml: '' }], 100)).toThrow(DocxError);
    expect(() => orderSplices([{ xmlStart: -1, xmlEnd: 5, xml: '' }], 100)).toThrow(DocxError);
  });

  it('allows an insertion exactly at the boundary between two replacements', () => {
    expect(() =>
      orderSplices(
        [
          { xmlStart: 10, xmlEnd: 30, xml: 'a' },
          { xmlStart: 30, xmlEnd: 30, xml: 'b', append: true },
          { xmlStart: 30, xmlEnd: 50, xml: 'c' },
        ],
        100
      )
    ).not.toThrow();
  });
});

// A .docx whose claims heading comes BEFORE the description heading — an
// amendment sheet, or a response to an office action. The claims section used to
// run to the end of the document and swallow the description, so both buffers
// owned the same paragraphs and exporting wrote two texts over one range: the
// description vanished from the exported file without a word.
describe('sections that would otherwise overlap', () => {
  const body = [
    para('CLAIMS', { style: 'Heading1' }),
    para('1. A device (10).'),
    para('DETAILED DESCRIPTION', { style: 'Heading1' }),
    para('The device 10 has a housing 12.'),
  ].join('');

  it('splits into disjoint buffers', () => {
    const { split } = load(body);
    expect(split.claims).toBe('1. A device (10).');
    expect(split.description).toBe('The device 10 has a housing 12.');
  });

  it('exports both edits, keeping each section', () => {
    const { doc, split } = load(body);
    const out = writeDocx(doc, [
      { paras: split.descParas, text: 'The device 10 has a housing 14.' },
      { paras: split.claimsParas, text: '1. A device (14).', claims: true },
    ]);
    expect(xmlFault(documentXmlOf(out))).toBe('');
    const again = splitPatentDoc(readDocx(out));
    expect(again.claims).toBe('1. A device (14).');
    expect(again.description).toBe('The device 10 has a housing 14.');
  });
});

// Text pasted out of a PDF or an older word processor carries characters XML
// 1.0 simply cannot hold. Written through, they make a file Word refuses to
// open at all — and the drafter is told nothing beyond "unreadable content".
describe('characters that cannot go into XML', () => {
  it('drops a pasted form feed rather than emitting invalid XML', () => {
    const { doc, split } = load(DESC(para('alpha 10')));
    const out = writeDocx(doc, [{ paras: split.descParas, text: 'a page\x0Cbreak 10' }]);
    const xml = documentXmlOf(out);
    expect(xmlFault(xml)).toBe('');
    expect(xml).not.toMatch(/[\x00-\x08\x0B\x0C\x0E-\x1F]/);
    expect(splitPatentDoc(readDocx(out)).description).toBe('a pagebreak 10');
  });

  it('drops a lone surrogate left behind by a truncating copy', () => {
    const { doc, split } = load(DESC(para('alpha 10')));
    const out = writeDocx(doc, [
      { paras: split.descParas, text: 'half ' + String.fromCharCode(0xd83d) + ' emoji 10' },
    ]);
    expect(splitPatentDoc(readDocx(out)).description).toBe('half  emoji 10');
  });

  it('does not rewrite every paragraph when the buffer arrives with CRLF', () => {
    const { doc, split } = load(DESC(para('alpha 10'), para('beta 12')));
    // A paste from another tool can bring \r\n. Line for line the text is
    // unchanged, so nothing should be written at all.
    expect(planEdits(split.descParas, 'alpha 10\r\nbeta 12')).toEqual([]);
    const out = writeDocx(doc, [{ paras: split.descParas, text: 'alpha 10\r\nbeta 14' }]);
    expect(splitPatentDoc(readDocx(out)).description).toBe('alpha 10\nbeta 14');
  });
});

// read.js turns <w:noBreakHyphen/> into a character; write.js has to turn it
// back, or editing a paragraph silently swaps a non-breaking hyphen for a plain
// one — or, when it was simply dropped on the way in, deletes it outright.
describe('hyphens Word stores as elements', () => {
  it('round-trips through an edit', () => {
    const body = DESC(
      '<w:p><w:r><w:t>cross</w:t><w:noBreakHyphen/>' +
        '<w:t xml:space="preserve">section 10 of the device</w:t></w:r></w:p>'
    );
    const { doc, split } = load(body);
    expect(split.description).toBe('cross\u2011section 10 of the device');
    const edited = 'cross\u2011section 12 of the device';
    const out = writeDocx(doc, [{ paras: split.descParas, text: edited }]);
    expect(documentXmlOf(out)).toContain('<w:noBreakHyphen/>');
    expect(splitPatentDoc(readDocx(out)).description).toBe(edited);
  });
});

describe('everything the user did not touch survives', () => {
  it('keeps every other zip part byte for byte', () => {
    const { doc, split } = load(EN_BODY);
    const before = unzipSync(makeDocx(EN_BODY));
    const after = unzipSync(
      writeDocx(doc, [{ paras: split.descParas, text: `${split.description} Extra 20.` }])
    );
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());
    // Names alone were all the old test compared. Compare the bytes.
    for (const name of Object.keys(before)) {
      if (name === 'word/document.xml') continue;
      expect(Array.from(after[name]), name).toEqual(Array.from(before[name]));
    }
  });

  it('leaves document.xml identical outside the edited paragraph', () => {
    const { doc, split } = load(EN_BODY);
    const before = doc.documentXml;
    const after = documentXmlOf(
      writeDocx(doc, [
        {
          paras: split.descParas,
          text: split.description.replace('housing 12 is made', 'housing 14 is made'),
        },
        { paras: split.claimsParas, text: split.claims, claims: true },
      ])
    );
    // One paragraph differs; the head and the tail around it are untouched.
    const cut = before.indexOf('<w:p><w:r><w:t xml:space="preserve">The housing 12 is made');
    expect(cut).toBeGreaterThan(0);
    expect(after.slice(0, cut)).toBe(before.slice(0, cut));
    const tailFrom = before.indexOf('CLAIMS');
    expect(after.slice(after.indexOf('CLAIMS'))).toBe(before.slice(tailFrom));
  });

  it('writes nothing at all when neither buffer changed', () => {
    const { doc, split } = load(DE_BODY);
    const out = writeDocx(doc, [
      { paras: split.descParas, text: split.description },
      { paras: split.claimsParas, text: split.claims, claims: true },
    ]);
    expect(documentXmlOf(out)).toBe(doc.documentXml);
  });
});

// A section the source document does not have cannot be written into it. That
// is a legitimate limitation, but it must not be a silent one.
describe('exportPatentDoc verification', () => {
  const exportOf = (
    body: string,
    buffers: { description: string; claims: string; refList?: string }
  ) => exportPatentDoc(importPatentDoc(makeDocx(body)), buffers, {});

  it('reports a clean round trip as verified', () => {
    const imported = importPatentDoc(makeDocx(EN_BODY));
    const res = exportPatentDoc(
      imported,
      {
        description: imported.split.description.replace('housing 12', 'housing 14'),
        claims: imported.split.claims,
      },
      {}
    );
    expect(res.mode).toBe('roundTrip');
    expect(res.diffs).toEqual([]);
    expect(res.verified).toBe(true);
  });

  it('stays verified when a Word list renumbers the claims', () => {
    // The buffer says "3." where Word will render "2." — the numbering check's
    // whole purpose. That is not an export fault and must not be reported.
    const imported = importPatentDoc(makeDocx(DE_BODY));
    const res = exportPatentDoc(
      imported,
      {
        description: imported.split.description,
        claims: '1. Vorrichtung (10) mit einem Gehäuse (12).\n3. Vorrichtung (10) nach Anspruch 1.',
      },
      {}
    );
    expect(res.verified).toBe(true);
  });

  it('reports claims text that the source document has nowhere to put', () => {
    // No claims heading, so there are no claims paragraphs to splice into and
    // the claims buffer is silently dropped. The user has to be told.
    const res = exportOf(DESC(para('The device 10 has a housing 12.')), {
      description: 'The device 10 has a housing 12.',
      claims: '1. A device (10).',
    });
    expect(res.verified).toBe(false);
    expect(res.diffs[0]).toMatchObject({
      section: 'claims',
      line: 1,
      expected: '1. A device (10).',
      actual: '',
    });
  });

  it('names the section and line of the first difference', () => {
    const imported = importPatentDoc(makeDocx(EN_BODY));
    // Ask for something the writer cannot deliver by corrupting the provenance:
    // the paragraph offsets no longer point where the text is.
    imported.split.descParas = imported.split.descParas.map((p) => ({
      ...p,
      src: { ...p.src, xmlStart: p.src.xmlStart, xmlEnd: p.src.xmlStart },
    }));
    const res = exportPatentDoc(
      imported,
      { description: 'Completely different 20.', claims: imported.split.claims },
      {}
    );
    expect(res.verified).toBe(false);
    expect(res.diffs[0].section).toBe('description');
  });

  it('treats a fresh export as verified — there is no source to disagree with', () => {
    const res = exportPatentDoc(null, { description: 'The device 10.', claims: '' }, {});
    expect(res).toMatchObject({ mode: 'fresh', verified: true, diffs: [] });
  });
});

// Each of these came out of the export as a different claim set, or without the
// formatting of a paragraph nobody touched — and passed verification.
describe('claims come out as the buffer has them', () => {
  const list = (id = 1) => `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`;
  const p = (text: string, pPr = '', rPr = '') =>
    `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
  const section = (...claims: string[]) =>
    DESC(para('The device 10.')) + para('CLAIMS', { style: 'Heading1' }) + claims.join('');

  /** Edit the claims of a document, export it, and hand back what the file holds. */
  const edit = (body: string, change: (claims: string) => string) => {
    const imported = importPatentDoc(makeDocx(body));
    const { description, claims } = imported.split;
    const out = exportPatentDoc(imported, { description, claims: change(claims) });
    return { out, xml: documentXmlOf(out.bytes), again: importPatentDoc(out.bytes).split.claims };
  };

  it('does not read "2.5 mm" as claim 2 and export "5 mm"', () => {
    const { xml, again } = edit(
      section(
        p('A sheet (10) of a thickness of', list()),
        p('2.5 mm or more.'),
        p('B (10).', list())
      ),
      (c) => c.replace('A sheet', 'A plate')
    );
    expect(xml).toContain('2.5 mm or more.');
    expect(again).toBe('1. A plate (10) of a thickness of\n2.5 mm or more.\n2. B (10).');
  });

  it('does not make a claim of the second half of one', () => {
    const { out, again } = edit(
      section(
        p('A device (10) comprising a housing (12).', list()),
        p('A device (10) of claim 1.', list())
      ),
      (c) => c.replace('comprising a', 'comprising\na')
    );
    expect(again).toBe(
      '1. A device (10) comprising\na housing (12).\n2. A device (10) of claim 1.'
    );
    expect(out.verified).toBe(true);
  });

  it('keeps typed claims typed when one of them holds a list', () => {
    const claims = [p('1. A device (10) having:'), p('a housing (12);', list(7)), p('2. B (10).')];
    const { xml } = edit(section(...claims), (c) => c.replace('A device', 'An apparatus'));
    expect(xml).toContain(p('1. An apparatus (10) having:'));
    expect(xml).toContain(claims[1]);
    expect(xml).toContain(claims[2]);
  });

  it('leaves the claims nobody edited alone, whatever the first one looks like', () => {
    const second = p('B (10) of claim 1.', `${list()}<w:jc w:val="both"/>`, '<w:i/>');
    const { xml } = edit(section(p('A (10).', list()), second), (c) =>
      c.replace('A (10)', 'A (11)')
    );
    expect(xml).toContain(second);
  });

  it('keeps every claim in its own paragraph when one is inserted and the rest renumbered', () => {
    const [one, two, three] = ['One', 'Two', 'Three'].map((t, i) =>
      p(`${t} (10).`, `${list()}<w:ind w:left="${i}"/>`, '<w:i/>')
    );
    const { xml, again } = edit(
      section(one, two, three),
      () => '1. One (10).\n2. New (10).\n3. Two (10).\n4. Three (10).'
    );
    for (const old of [one, two, three]) expect(xml).toContain(old);
    expect(again).toBe('1. One (10).\n2. New (10).\n3. Two (10).\n4. Three (10).');
  });

  it('puts a new first claim first', () => {
    const { xml, again, out } = edit(
      section(p('1. A (10).'), p('2. B (10).')),
      (c) => `0. N (9).\n${c}`
    );
    expect(again).toBe('0. N (9).\n1. A (10).\n2. B (10).');
    expect(xmlFault(xml)).toBe('');
    expect(out.verified).toBe(true);
  });
});

describe('what the buffer does not show', () => {
  const BREAK = '<w:r><w:br w:type="page"/></w:r>';
  const body =
    DESC(para('The device 10.'), para('The cover 12.')) +
    para('CLAIMS', { style: 'Heading1' }) +
    `<w:p><w:r><w:t>1. A device (10).</w:t></w:r>${BREAK}</w:p>` +
    para('ABSTRACT', { style: 'Heading1' });

  it('leaves a page break after the last claim where it is', () => {
    const imported = importPatentDoc(makeDocx(body));
    const { description, claims } = imported.split;
    const same = exportPatentDoc(imported, { description, claims });
    expect(documentXmlOf(same.bytes)).toBe(imported.doc.documentXml);
    const other = exportPatentDoc(imported, {
      description: description.replace('10', '11'),
      claims,
    });
    expect(documentXmlOf(other.bytes)).toContain(`1. A device (10).</w:t></w:r>${BREAK}</w:p>`);
  });

  it('empties a table cell instead of removing the paragraph it cannot do without', () => {
    const cell = (...t: string[]) => `<w:tc>${t.map((x) => para(x)).join('')}</w:tc>`;
    const table = `<w:tbl><w:tr>${cell('Part', 'No.')}${cell('Steel')}</w:tr></w:tbl>`;
    const imported = importPatentDoc(makeDocx(DESC(para('The device 10.'), table, para('End.'))));
    const out = exportPatentDoc(imported, {
      description: 'The device 10.\nNo.\nEnd.', // 'Part' and 'Steel' deleted
      claims: '',
    });
    const cells = documentXmlOf(out.bytes).match(/<w:tc>.*?<\/w:tc>/g) ?? [];
    expect(cells.map((c) => c.split('</w:p>').length - 1)).toEqual([1, 1]);
    expect(cells[1]).not.toContain('Steel');
    // The empty cell reads as a blank line the buffer does not have.
    expect(out).toMatchObject({ verified: true, diffs: [] });
  });
});

describe('the numbers Word gives', () => {
  const DOC = DESC(para('The device 10.')) + para('CLAIMS', { style: 'Heading1' });
  const item = (text: string, numId = 1) => para(text, { num: true, numId });
  const edit = (
    claims: string[],
    change: (claims: string) => string,
    parts: Record<string, string> = {}
  ) => {
    const extra = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]));
    const imported = importPatentDoc(makeDocx(DOC + claims.join(''), extra));
    const { description, claims: text } = imported.split;
    const out = exportPatentDoc(imported, { description, claims: change(text) });
    const again = importPatentDoc(out.bytes);
    return { was: text, out, xml: documentXmlOf(out.bytes), again: again.split.claims };
  };

  it('are read, and taken away again, where only the style gives them', () => {
    const styles =
      '<w:styles><w:style w:type="paragraph" w:styleId="Claim"><w:pPr><w:numPr>' +
      '<w:numId w:val="1"/></w:numPr></w:pPr></w:style></w:styles>';
    const claim = (text: string) => para(text, { style: 'Claim' });
    const { was, out, xml, again } = edit(
      [claim('A device (10) having a housing (12).'), claim('A device (10) of claim 1.')],
      (c) => c.replace('having a', 'having\na') + '\n3. New (14).',
      { 'word/styles.xml': styles }
    );
    expect(was).toBe('1. A device (10) having a housing (12).\n2. A device (10) of claim 1.');
    expect(again).toBe(
      '1. A device (10) having\na housing (12).\n2. A device (10) of claim 1.\n3. New (14).'
    );
    // Without a word about it Word would go on numbering the second half.
    expect(xml).toContain(
      '<w:pStyle w:val="Claim"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/>'
    );
    expect(out).toMatchObject({ verified: true, renumbered: undefined });
  });

  it('run on across two lists with one definition, so nothing is renumbered', () => {
    const two =
      '<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>' +
      '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>';
    const { abstract } = list(1, level(0, '%1.'));
    const { was, out } = edit(
      [item('A (10).'), item('B (10).', 2)],
      () => '1. A (10).\n2. New (12).\n3. B (10).',
      { 'word/numbering.xml': `<w:numbering>${abstract}${two}</w:numbering>` }
    );
    expect(was).toBe('1. A (10).\n2. B (10).');
    expect(out).toMatchObject({ verified: true, renumbered: undefined });
  });

  it('are reported where a second list starts at a number of its own', () => {
    const three = level(0, '%1.').replace('w:start w:val="1"', 'w:start w:val="2"');
    const lists = numberingXml([list(1, level(0, '%1.')), list(2, three)]);
    const { was, out } = edit(
      [item('A (10).'), item('B (10).', 2)],
      () => '1. A (10).\n2. New (12).\n3. B (10).',
      { 'word/numbering.xml': lists }
    );
    expect(was).toBe('1. A (10).\n2. B (10).');
    expect(out).toMatchObject({ verified: true, renumbered: { typed: 3, word: 2 } });
  });

  it('do not turn the steps of a method into claims once the claim is reworded', () => {
    const steps = [item('heating (S1);', 2), item('cooling (S2).', 2)];
    const { was, out, xml } = edit(
      [item('A method of:'), ...steps, item('The method of claim 1.')],
      (c) => c.replace('A method of:', 'A method. Its steps are.').replace('cooling', 'chilling')
    );
    expect(was).toBe('1. A method of:\nheating (S1);\ncooling (S2).\n2. The method of claim 1.');
    expect(xml).toContain(steps[0]);
    expect(xml).toContain(steps[1].replace('cooling', 'chilling'));
    expect(out).toMatchObject({ verified: true, diffs: [], renumbered: undefined });
  });
});

const LONG = 'the cover 14, the shaft 16 and the bearing 18 in a frame 20. '.repeat(6);

describe('what a paragraph holds besides text', () => {
  const r = (content: string) => `<w:r>${content}</w:r>`;
  const PICTURE = r('<w:drawing><wp:docPr id="1"/></w:drawing>');
  const NOTE = r('<w:footnoteReference w:id="2"/>');
  const p = (...runs: string[]) => `<w:p>${runs.join('')}</w:p>`;
  const t = (text: string) => r(`<w:t xml:space="preserve">${text}</w:t>`);

  const edit = (body: string, change: (description: string) => string) => {
    const imported = importPatentDoc(makeDocx(DESC(body)));
    const { description, claims } = imported.split;
    const out = exportPatentDoc(imported, { description: change(description), claims });
    const xml = documentXmlOf(out.bytes);
    expect(xmlFault(xml)).toBe('');
    return { out, xml };
  };

  it('stays when its text is edited', () => {
    const body = p(t('The device 10'), NOTE, t(' has a housing 12.'), PICTURE);
    const { out, xml } = edit(body, (d) => d.replace('12', '14'));
    expect(xml).toContain(body.replace('12', '14'));
    expect(out).toMatchObject({ verified: true, notesLost: undefined });
  });

  it('stays when the blank line that stands for a picture is deleted', () => {
    const body = para('The device 10.') + p(PICTURE) + para('The cover 12.');
    const { out, xml } = edit(body, (d) => d.replace('\n\n', '\n'));
    expect(xml).toContain(p(PICTURE));
    expect(out).toMatchObject({ verified: true, diffs: [] });
  });

  it('stays, without a number or the text, when its paragraph is deleted', () => {
    const num = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
    const body = para('The device 10.') + p(`<w:pPr>${num}</w:pPr>`, t('Gone.'), PICTURE);
    const { out, xml } = edit(body, () => 'The device 10.');
    expect(xml).toContain(PICTURE);
    expect(xml).not.toMatch(/Gone|numPr/);
    expect(out.verified).toBe(true);
  });

  it('is reported when it is a footnote and goes with a deleted paragraph', () => {
    const body = para('The device 10.') + p(t('Gone.'), NOTE);
    const { out } = edit(body, () => 'The device 10.');
    expect(out).toMatchObject({ verified: true, notesLost: 1 });
  });

  it('stays with its own text when the paragraph above is split and both are edited', () => {
    const body =
      para('The device 10 has a housing 12 and a cover 14.') + p(t('The shaft 16 turns.'), NOTE);
    const { xml } = edit(
      body,
      () => 'The device 10 has a housing 12\nand a cover 14.\nThe shaft 18 turns.'
    );
    expect(xml).toContain(p(t('The shaft 18 turns.'), NOTE));
  });
});

it('exports a document in which every paragraph changed in good time', () => {
  // Applied one by one, each splice copied the whole document: 4 s for this one.
  const body = DESC(
    Array.from({ length: 3000 }, (_, i) =>
      para(`Paragraph ${i}: the housing 12 holds ${LONG}`)
    ).join('')
  );
  const imported = importPatentDoc(makeDocx(body));
  const { description, claims } = imported.split;
  const t0 = performance.now();
  const out = exportPatentDoc(imported, { description: description.replace(/12/g, '14'), claims });
  expect(out.verified).toBe(true);
  expect(performance.now() - t0).toBeLessThan(4000);
});
