import { zlibSync } from 'fflate';
import { PDFDocument, PDFName } from 'pdf-lib';
import { sizeOn } from './autoPlace.ts';
import { layoutFlow } from './flow.ts';
import { flowOps, overlayOps, patchOps, PRIME_CODE } from './overlay.ts';
import { layoutPatch } from './relabel.ts';
import { cutDown } from './ttf.ts';
import type { PDFPage, PDFRef } from 'pdf-lib';
import type { FigDoc, Sheet } from './model.ts';
import type { Face } from './ttf.ts';

// ── WRITING THE FIGURES ──────────────────────────────────────────────────────
// The only module that imports pdf-lib. An uploaded PDF page is COPIED, not
// redrawn: its vectors stay vectors and its scans keep every pixel, and the
// labels go on top as one more content stream with an embedded font (filing
// portals ask for embedded fonts). Pictures become a sheet of their own.
//
// DOM-free: whatever needs a canvas — decoding a WebP, rasterising a page that
// cannot be copied — comes in through `raster`.

/** A picture ready to be written: a JPEG as it is, or raw 8-bit samples. */
export type Raster =
  | { jpeg: Uint8Array }
  | { jpeg?: undefined; w: number; h: number; channels: 1 | 3; data: Uint8Array };

export interface ExportInput {
  doc: Pick<FigDoc, 'sheets' | 'size'>;
  /** The uploaded PDFs, by Sheet.src. */
  pdfs: Map<string, Uint8Array>;
  /** Arial as found on this computer, if it was. */
  arial: Uint8Array | null;
  /** The face to embed otherwise (assets/refsign-sans.ttf). */
  font: Uint8Array;
  /** The picture of a sheet: an uploaded image, or a rendering of the whole
   *  sheet for a PDF page that could not be copied. */
  raster: (sheet: Sheet) => Promise<Raster>;
}

export interface ExportOutput {
  bytes: Uint8Array;
  /** Ids of PDF sheets that had to be written as pictures (encrypted files). */
  rasterized: number[];
  /** Whether the signs are set in Arial proper. */
  arial: boolean;
}

/** Embed a face as a simple TrueType font. pdf-lib only embeds custom fonts
 *  through fontkit, which is several times the size of this whole feature. */
function embedFont(doc: PDFDocument, face: Face, name: string): PDFRef {
  const ctx = doc.context;
  const file = ctx.register(ctx.flateStream(face.bytes, { Length1: face.bytes.length }));
  const descriptor = ctx.register(
    ctx.obj({
      Type: 'FontDescriptor',
      FontName: name,
      Flags: 32,
      FontBBox: face.bbox,
      ItalicAngle: 0,
      // The same in both faces: one was made to replace the other.
      Ascent: 905,
      Descent: -212,
      CapHeight: 716,
      StemV: 80,
      FontFile2: file,
    })
  );
  const chars = Array.from({ length: 122 }, (_, i) => String.fromCharCode(i + 1));
  chars[PRIME_CODE - 1] = '′';
  return ctx.register(
    ctx.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: name,
      FirstChar: 1,
      LastChar: chars.length,
      Widths: chars.map((c) => face.widths.get(c) ?? 0),
      Encoding: {
        Type: 'Encoding',
        BaseEncoding: 'WinAnsiEncoding',
        Differences: [PRIME_CODE, PDFName.of('minute')],
      },
      FontDescriptor: descriptor,
    })
  );
}

/** Arial if there is one and it can be used, else the face the app brings. */
function embedSignFont(doc: PDFDocument, input: ExportInput): { font: PDFRef; arial: boolean } {
  if (input.arial)
    try {
      return { font: embedFont(doc, cutDown(input.arial), 'RFSIGN+ArialMT'), arial: true };
    } catch {
      // An unusual file under that name; the other face has the same widths.
    }
  return { font: embedFont(doc, cutDown(input.font), 'RFSIGN+RefSignSans'), arial: false };
}

function write(page: PDFPage, ops: string): void {
  const ctx = page.doc.context;
  page.node.addContentStream(ctx.register(ctx.flateStream(ops)));
}

async function drawRaster(page: PDFPage, sheet: Sheet, r: Raster): Promise<void> {
  const ctx = page.doc.context;
  let ref: PDFRef;
  if (r.jpeg) ref = (await page.doc.embedJpg(r.jpeg)).ref;
  else
    ref = ctx.register(
      ctx.stream(zlibSync(r.data, { level: 6 }), {
        Type: 'XObject',
        Subtype: 'Image',
        Width: r.w,
        Height: r.h,
        ColorSpace: r.channels === 1 ? 'DeviceGray' : 'DeviceRGB',
        BitsPerComponent: 8,
        Filter: 'FlateDecode',
      })
    );
  const name = page.node.newXObject('Im', ref).decodeText();
  const b = sheet.image ?? { x0: 0, y0: 0, x1: sheet.w, y1: sheet.h };
  // An image fills the unit square, first row at the top.
  write(page, `q ${b.x1 - b.x0} 0 0 ${b.y1 - b.y0} ${b.x0} ${sheet.h - b.y1} cm /${name} Do Q`);
}

export async function exportFigures(input: ExportInput): Promise<ExportOutput> {
  const { doc: figs, pdfs, raster } = input;
  const out = await PDFDocument.create();
  out.setCreator('RefSign Checker');
  const { font, arial } = embedSignFont(out, input);

  // Copy all wanted pages of a file in one go: pages of one file share fonts and
  // images, and copying page by page would write each of them once per page.
  const copied = new Map<number, PDFPage>();
  for (const [src, bytes] of pdfs) {
    const wanted = figs.sheets.filter((s) => s.src === src && !s.image && !s.flow);
    if (!wanted.length) continue;
    try {
      const from = await PDFDocument.load(bytes, { updateMetadata: false });
      const pages = await out.copyPages(
        from,
        wanted.map((s) => s.page)
      );
      pages.forEach((p, i) => copied.set(wanted[i]?.id ?? -1, p));
    } catch {
      // Encrypted or damaged beyond what pdf-lib reads, though PDF.js could
      // display it. Those sheets go out as pictures below.
    }
  }

  const rasterized: number[] = [];
  for (const sheet of figs.sheets) {
    const copy = copied.get(sheet.id);
    let page: PDFPage;
    let matrix = sheet.matrix;
    if (copy) page = out.addPage(copy);
    else {
      page = out.addPage([sheet.w, sheet.h]);
      matrix = [1, 0, 0, -1, 0, sheet.h];
      if (!sheet.flow) {
        if (!sheet.image) rasterized.push(sheet.id);
        await drawRaster(page, sheet, await raster(sheet));
      }
    }
    const patches = sheet.patches ?? [];
    if (!sheet.flow && !sheet.labels.length && !patches.length) continue;
    const key = page.node.newFontDictionary('RefSign', font).decodeText();
    if (patches.length) {
      const its = patches.map((p) => layoutPatch(sheet.figs, p));
      write(page, patchOps(its, matrix, key));
    }
    const size = sizeOn(sheet, figs.size);
    // A flowchart is drawn here, and nothing can be placed on it.
    if (sheet.flow)
      write(page, flowOps(layoutFlow({ ...sheet, flow: sheet.flow }, size), matrix, key));
    else write(page, overlayOps(sheet.labels, size, matrix, key));
  }
  return { bytes: await out.save(), rasterized, arial };
}
