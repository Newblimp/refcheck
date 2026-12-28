import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { exportFigures } from './exportPdf.ts';
import { layOutImage } from './imageSheet.ts';
import { flowOps, invert, overlayOps, patchOps, pdfString } from './overlay.ts';
import { layoutFlow } from './flow.ts';
import { CAP, textWidth } from './geometry.ts';
import { addChart, addFlow, addLabels, glue, kept, moveSheet, setJoin, setOff } from './model.ts';
import { layoutPatch } from './relabel.ts';
import { docOf, labelOf } from './fixture.ts';
import type { Raster } from './exportPdf.ts';
import type { Axis } from './geometry.ts';
import type { FigDoc } from './model.ts';

const font = new Uint8Array(
  readFileSync(new URL('../../assets/refsign-sans.ttf', import.meta.url))
);
const noRaster = () => Promise.reject(new Error('unexpected raster'));
const open = (bytes: Uint8Array) => getDocument({ data: bytes.slice(), verbosity: 0 }).promise;

/** A source PDF: one page per entry, each with a line of text on it. */
async function source(pages: { rotate?: number; crop?: [number, number, number, number] }[]) {
  const pdf = await PDFDocument.create();
  for (const { rotate, crop } of pages) {
    const p = pdf.addPage([595, 842]);
    p.drawText('FIG. 1', { x: 200, y: 200, size: 12 });
    if (rotate) p.setRotation(degrees(rotate));
    if (crop) p.setCropBox(...crop);
  }
  return pdf.save();
}

/** The sheets PDF.js reports for a file, the way the engine builds them. */
async function sheetsOf(bytes: Uint8Array): Promise<FigDoc> {
  const pdf = await open(bytes);
  const sheets = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const v = (await pdf.getPage(i + 1)).getViewport({ scale: 1 });
    sheets.push({ page: i, w: v.width, h: v.height, matrix: v.transform });
  }
  return docOf(...sheets);
}

/** Text of a page with its position in sheet units. */
async function textOf(bytes: Uint8Array, page: number) {
  const p = await (await open(bytes)).getPage(page + 1);
  const v = p.getViewport({ scale: 1 });
  const { items } = await p.getTextContent();
  return items.flatMap((it) => {
    if (!('str' in it) || !it.str.trim()) return [];
    const [x, y] = v.convertToViewportPoint(it.transform[4], it.transform[5]);
    return [{ str: it.str, x, y }];
  });
}

describe('exportFigures', () => {
  it('writes each sign where it was placed — rotated and cropped pages included', async () => {
    const bytes = await source([
      {},
      { rotate: 90 },
      { rotate: 180 },
      { rotate: 270, crop: [50, 60, 400, 500] },
    ]);
    let doc = await sheetsOf(bytes);
    for (const s of doc.sheets)
      doc = addLabels(doc, s.id, [
        labelOf({ sign: '12a', x: 120, y: 240, tips: [{ x: 200, y: 300 }] }),
      ]);
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    expect(out.rasterized).toEqual([]);
    for (let i = 0; i < 4; i++) {
      const text = await textOf(out.bytes, i);
      const label = text.find((t) => t.str === '12a');
      expect(label, `page ${i}`).toBeTruthy();
      expect(label!.x).toBeCloseTo(120 - textWidth('12a', 14) / 2, 0);
      expect(label!.y).toBeCloseTo(240 + (14 * CAP) / 2, 0);
      // The page itself came along, still as text rather than as a picture.
      expect(text.some((t) => t.str.includes('FIG. 1'))).toBe(true);
    }
  });

  it('embeds its font and keeps a prime readable', async () => {
    const bytes = await source([{}]);
    const doc = addLabels(await sheetsOf(bytes), 1, [
      labelOf({ sign: '10′' }),
      labelOf({ sign: 'IV.2', y: 200 }),
    ]);
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    const text = (await textOf(out.bytes, 0)).map((t) => t.str);
    expect(text).toContain('10′');
    expect(text).toContain('IV.2');
    const raw = await PDFDocument.load(out.bytes);
    const dicts = raw.context.enumerateIndirectObjects().map(([, o]) => o.toString());
    expect(dicts.some((d) => d.includes('/FontFile2') && d.includes('RefSignSans'))).toBe(true);
  });

  it('sets the signs in Arial when this computer has it, and says when it could not', async () => {
    const bytes = await source([{}]);
    const doc = addLabels(await sheetsOf(bytes), 1, [labelOf({ sign: '12a' })]);
    const run = async (arial: Uint8Array | null) => {
      const out = await exportFigures({
        doc,
        pdfs: new Map([['a', bytes]]),
        arial,
        font,
        raster: noRaster,
      });
      const objects = (await PDFDocument.load(out.bytes)).context.enumerateIndirectObjects();
      const name = objects.map(([, o]) => o.toString()).find((o) => o.includes('/FontFile2'));
      return { said: out.arial, name: name?.match(/RFSIGN\+(\w+)/)?.[1] };
    };
    // Any TrueType file will do for the test; what counts is where it came from.
    expect(await run(font)).toEqual({ said: true, name: 'ArialMT' });
    expect(await run(null)).toEqual({ said: false, name: 'RefSignSans' });
    expect(await run(new Uint8Array(64))).toEqual({ said: false, name: 'RefSignSans' });
  });

  it('writes the sheets in the order and number shown, not those of the source', async () => {
    const bytes = await source([{}, { rotate: 90 }, {}]);
    const doc = await sheetsOf(bytes);
    const picked = { ...doc, sheets: [doc.sheets[1], doc.sheets[0]] };
    const out = await exportFigures({
      doc: picked,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    const pdf = await open(out.bytes);
    expect(pdf.numPages).toBe(2);
    expect((await pdf.getPage(1)).rotate).toBe(90);
  });

  it('gives an uploaded picture a sheet of its own', async () => {
    const img = layOutImage(4, 2);
    const doc = addLabels(docOf({ ...img, src: 'p' }), 1, [labelOf()]);
    const raster = (): Promise<Raster> =>
      Promise.resolve({ w: 4, h: 2, channels: 1, data: new Uint8Array(8).fill(200) });
    const out = await exportFigures({ doc, pdfs: new Map(), arial: null, font, raster });
    expect(out.rasterized).toEqual([]);
    const page = await (await open(out.bytes)).getPage(1);
    expect(page.getViewport({ scale: 1 }).width).toBeCloseTo(842, 0); // landscape A4
    expect((await textOf(out.bytes, 0)).map((t) => t.str)).toEqual(['10']);
  });

  it('falls back to a picture for a file it cannot copy, and says so', async () => {
    const doc = docOf({});
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', new TextEncoder().encode('%PDF-1.7 nonsense')]]),
      arial: null,
      font,
      raster: () => Promise.resolve({ w: 1, h: 1, channels: 3, data: new Uint8Array(3) }),
    });
    expect(out.rasterized).toEqual([1]);
    expect((await open(out.bytes)).numPages).toBe(1);
  });
});

describe('exportFigures: a label glued over the printed one', () => {
  it('stands on a white box in its place, whichever way page and writing are turned', async () => {
    const bytes = await source([
      {},
      { rotate: 90 },
      { rotate: 180 },
      { rotate: 270, crop: [50, 60, 400, 500] },
    ]);
    let doc = await sheetsOf(bytes);
    const turns = [0, 90, 180, 270] as const;
    doc.sheets.forEach((s, i) => {
      const box =
        i % 2 ? { x0: 200, y0: 90, x1: 225, y1: 190 } : { x0: 90, y0: 200, x1: 190, y1: 225 };
      doc = glue(doc, s.id, [{ box, turn: turns[i], text: 'Figur #' }]);
    });
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    for (let i = 0; i < 4; i++) {
      const s = doc.sheets[i];
      const p = await (await open(out.bytes)).getPage(i + 1);
      const v = p.getViewport({ scale: 1 });
      const it = (await p.getTextContent()).items.find(
        (t) => 'str' in t && t.str === `Figur ${i + 1}`
      );
      if (!it || !('str' in it)) throw new Error(`page ${i}: no label`);
      const [a, b, , , e, f] = it.transform;
      const [x0, y0] = v.convertToViewportPoint(e, f);
      const [x1, y1] = v.convertToViewportPoint(e + a, f + b);
      const way = (Math.round((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI) + 360) % 360;
      expect(way, `page ${i}`).toBe(turns[i]);
      const l = layoutPatch(s.figs, s.patches![0]);
      // Its middle along the writing is the middle of the box.
      const half = textWidth(l.text, l.size) / 2;
      const rad = (turns[i] * Math.PI) / 180;
      const up = (l.size * CAP) / 2;
      expect(x0 + Math.cos(rad) * half + Math.sin(rad) * up).toBeCloseTo(l.at.x, 0);
      expect(y0 + Math.sin(rad) * half - Math.cos(rad) * up).toBeCloseTo(l.at.y, 0);
    }
  });

  it('is painted white first, under the signs, and written afterwards', () => {
    const doc = glue(docOf({ figs: '3' }), 1, [
      { box: { x0: 100, y0: 700, x1: 200, y1: 725 }, turn: 0, text: 'Fig. # (Prior Art)' },
    ]);
    const [s] = doc.sheets;
    const ops = patchOps([layoutPatch(s.figs, s.patches![0])], [1, 0, 0, -1, 0, 842], 'F');
    expect(ops.indexOf('1 g')).toBeLessThan(ops.indexOf(' re f'));
    expect(ops.indexOf(' re f')).toBeLessThan(ops.indexOf('0 g BT'));
    expect(ops).toContain(String.raw`(Fig. 3 \(Prior Art\)) Tj`);
  });
});

describe('exportFigures: several files', () => {
  it('writes the chosen pages of all of them in the order given', async () => {
    const make = async (names: string[]) => {
      const pdf = await PDFDocument.create();
      for (const n of names) pdf.addPage([595, 842]).drawText(n, { x: 100, y: 100, size: 12 });
      return pdf.save();
    };
    let doc = docOf(
      ...[0, 1, 2].map((page) => ({ src: 'a', page, figs: '1' })),
      ...[0, 1].map((page) => ({ src: 'b', page, figs: '1' }))
    );
    doc = kept(setOff(moveSheet(doc, 5, 1), [2], true));
    const out = await exportFigures({
      doc,
      pdfs: new Map([
        ['a', await make(['a1', 'a2', 'a3'])],
        ['b', await make(['b1', 'b2'])],
      ]),
      arial: null,
      font,
      raster: noRaster,
    });
    const said = await Promise.all([0, 1, 2, 3].map((i) => textOf(out.bytes, i)));
    expect(said.map((t) => t.map((x) => x.str).join())).toEqual(['b2', 'a1', 'a3', 'b1']);
    expect((await open(out.bytes)).numPages).toBe(4);
  });
});

describe('exportFigures: a flowchart', () => {
  it('is a page of its own behind the drawings, with its numerals and its figure number', async () => {
    const bytes = await source([{}]);
    const doc = addFlow(await sheetsOf(bytes), ['I', 'II', 'III']);
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    expect(out.rasterized).toEqual([]);
    const pdf = await open(out.bytes);
    expect(pdf.numPages).toBe(2);
    expect((await pdf.getPage(2)).view[3]).toBeCloseTo(841.89, 1);
    const text = await textOf(out.bytes, 1);
    // The numerals alone, and nothing else but the caption below them.
    expect(text.map((x) => x.str)).toEqual(['I', 'II', 'III', 'Fig. 2']);
    const flow = doc.sheets[1].flow!;
    const l = layoutFlow({ ...doc.sheets[1], flow }, 14);
    text.slice(0, 3).forEach((x, i) => {
      expect(x.x).toBeCloseTo(l.boxes[i].sign.x, 0);
      expect(x.y).toBeCloseTo(l.boxes[i].sign.y, 0);
    });
  });

  it('shares its page with a second one, each above its own figure number', async () => {
    const bytes = await source([{}]);
    const one = addFlow(await sheetsOf(bytes), ['I', 'II']);
    const doc = addChart(one, one.sheets[1].id, ['III', 'IV']);
    const out = await exportFigures({
      doc,
      pdfs: new Map([['a', bytes]]),
      arial: null,
      font,
      raster: noRaster,
    });
    expect((await open(out.bytes)).numPages).toBe(2);
    const text = (await textOf(out.bytes, 1)).sort((a, b) => a.y - b.y);
    expect(text.map((x) => x.str)).toEqual(['I', 'II', 'Fig. 2', 'III', 'IV', 'Fig. 3']);
  });

  it('has arrowheads or plain lines, as chosen', () => {
    const doc = addFlow(docOf(), ['I', 'II', 'III']);
    const heads = (d: FigDoc) =>
      flowOps(
        layoutFlow({ ...d.sheets[0], flow: d.sheets[0].flow! }, 14),
        [1, 0, 0, -1, 0, 842],
        'F'
      )
        .split('\n')
        .filter((x) => x.endsWith(' h f')).length;
    expect(heads(doc)).toBe(2);
    expect(heads(setJoin(doc, 1, { arrows: false }))).toBe(0);
  });
});

describe('overlayOps', () => {
  it('inverts the page matrix', () => {
    expect(invert([1, 0, 0, -1, 0, 842]).map((v) => v + 0)).toEqual([1, 0, 0, -1, 0, 842]);
    expect(invert([0, 1, 1, 0, 5, 7]).map((v) => v + 0)).toEqual([0, 1, 1, 0, -7, -5]);
  });

  it('escapes what would end a PDF string', () => {
    expect(pdfString("10'")).toBe("(10')");
    expect(pdfString('a)(\\')).toBe('(a\\)\\(\\\\)');
    expect(pdfString('10′')).toBe('(10\\001)');
  });

  it('draws a head for an arrow only, and nothing for a sign without a leader', () => {
    const tips = [{ x: 200, y: 100 }];
    const ops = (leader: 'line' | 'arrow' | 'none') =>
      overlayOps([labelOf({ leader, tips })], 14, [1, 0, 0, -1, 0, 842], 'F');
    expect(ops('line')).toMatch(/ c S/); // a curve
    expect(ops('line')).not.toMatch(/ h f/);
    expect(ops('arrow')).toMatch(/ h f/);
    expect(ops('none')).not.toMatch(/ S$/m);
    expect(ops('none')).toContain('(10) Tj');
  });

  it('draws an arrow for a direction, with its sign or without', () => {
    const axis: Axis = [
      { x: 100, y: 700 },
      { x: 170, y: 700 },
    ];
    const ops = (sign: string) =>
      overlayOps([labelOf({ sign, axis, leader: 'none' })], 14, [1, 0, 0, -1, 0, 842], 'F');
    for (const sign of ['', 'A']) {
      expect(ops(sign).match(/ l S/g)).toHaveLength(1);
      expect(ops(sign).match(/ h f/g)).toHaveLength(1);
      expect(ops(sign)).toContain('100 700 m');
    }
    expect(ops('')).not.toContain('Tj');
    expect(ops('A')).toContain('(A) Tj');
  });

  it('draws one line per element a sign points at', () => {
    const tips = [
      { x: 200, y: 100 },
      { x: 200, y: 200 },
    ];
    expect(
      overlayOps([labelOf({ tips })], 14, [1, 0, 0, -1, 0, 842], 'F').match(/ c S/g)
    ).toHaveLength(2);
  });
});

describe('layOutImage', () => {
  it('fits a picture into the usable area of A4, turning the sheet for a wide one', () => {
    const tall = layOutImage(800, 1000);
    expect(tall.w).toBeLessThan(tall.h);
    expect(tall.image.x0).toBeGreaterThanOrEqual(70.8);
    const wide = layOutImage(2000, 1000);
    expect(wide.w).toBeGreaterThan(wide.h);
    expect((wide.image.x1 - wide.image.x0) / (wide.image.y1 - wide.image.y0)).toBeCloseTo(2);
  });
  it('takes the scan of a whole sheet as the sheet', () => {
    const { image, w, h } = layOutImage(2480, 3508);
    expect(image.x1 - image.x0).toBeCloseTo(w, 0);
    expect(image.y1 - image.y0).toBeCloseTo(h, 0);
  });
});
