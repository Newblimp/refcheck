import { buildInk, inkCells } from '../../logic/figures/autoPlace.ts';
import { figFromName, figsInText } from '../../logic/figures/figureRefs.ts';
import { layOutImage } from '../../logic/figures/imageSheet.ts';
import { jpegOrientation } from '../../logic/figures/jpeg.ts';
import { PROSE_CHARS } from '../../logic/figures/model.ts';
import { captionsIn } from '../../logic/figures/relabel.ts';
import { isSignToken } from '../../logic/constants.ts';
import type { PDFDocumentProxy, PDFPageProxy, PageViewport } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import type { InkMap } from '../../logic/figures/autoPlace.ts';
import type { Raster } from '../../logic/figures/exportPdf.ts';
import type { NewSheet, Sheet } from '../../logic/figures/model.ts';
import type { Run, Turn } from '../../logic/figures/relabel.ts';
import type { Grey } from '../../logic/figures/textBoxes.ts';

// ── READING AND DRAWING THE UPLOADED FILES ───────────────────────────────────
// The only module that imports PDF.js, and everything about the figures that
// needs a canvas. PDF.js is loaded when the first PDF arrives, so labelling a
// few pictures never fetches it; it parses in its own worker, so opening a
// hundred-page file does not stall the window.

/** An uploaded file. */
export interface FigSource {
  id: string;
  kind: 'pdf' | 'image';
  name: string;
  blob: Blob;
}

const fetchPdfJs = async () => {
  const [lib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
};
let pdfjs: ReturnType<typeof fetchPdfJs> | null = null;
/** Loaded once; a failure is not kept, so the next file tries again. */
const loadPdfJs = () =>
  (pdfjs ??= fetchPdfJs().catch((e) => {
    pdfjs = null;
    throw e;
  }));

/** Opened files, by source id. Promises, so two callers share one parse. */
const pdfs = new Map<string, Promise<PDFDocumentProxy>>();
const pictures = new Map<string, Promise<HTMLImageElement>>();

function openPdf(src: FigSource): Promise<PDFDocumentProxy> {
  let doc = pdfs.get(src.id);
  if (!doc) {
    doc = (async () => {
      const lib = await loadPdfJs();
      const data = new Uint8Array(await src.blob.arrayBuffer());
      return lib.getDocument({ data, isEvalSupported: false }).promise;
    })();
    pdfs.set(src.id, doc);
  }
  return doc;
}

// An <img> rather than an ImageBitmap: it is the one decoder that also takes
// SVG, and it stays sharp when an SVG is drawn large.
function openPicture(src: FigSource): Promise<HTMLImageElement> {
  let pic = pictures.get(src.id);
  if (!pic) {
    const url = URL.createObjectURL(src.blob);
    const img = new Image();
    img.src = url;
    pic = img.decode().then(() => img);
    pic.catch(() => URL.revokeObjectURL(url));
    pictures.set(src.id, pic);
  }
  return pic;
}

/** A sheet as read, with how much running text is on it. */
export interface ReadSheet {
  sheet: NewSheet;
  /** Characters of text: a drawing has a few dozen, a page of prose thousands. */
  chars: number;
}

/** Whether the page carries text nobody sees: what a scanner made of its picture,
 *  so that it can be searched. It is often wrong on a drawing ("Fig. 56" for 5G),
 *  and we can do better. */
async function hasHiddenText(page: PDFPageProxy): Promise<boolean> {
  const { OPS } = await loadPdfJs();
  const { fnArray, argsArray } = await page.getOperatorList();
  return fnArray.some((op, i) => op === OPS.setTextRenderingMode && argsArray[i]?.[0] === 3);
}

/** A piece of text as it lies on the sheet; none if it runs askew. */
function runOf(item: TextItem, v: PageViewport): Run[] {
  const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
  const [x, y] = v.convertToViewportPoint(e, f) as [number, number];
  const [x1, y1] = v.convertToViewportPoint(e + a, f + b) as [number, number];
  const angle = (Math.atan2(y1 - y, x1 - x) * 180) / Math.PI + 360;
  const turn = ((Math.round(angle / 90) * 90) % 360) as Turn;
  if (Math.abs(angle - Math.round(angle / 90) * 90) > 3) return [];
  return [{ str: item.str, x, y, turn, size: Math.hypot(c, d), width: item.width }];
}

/** Turn an uploaded file into sheets. Rejects when it cannot be read. */
export async function readSource(src: FigSource): Promise<ReadSheet[]> {
  if (src.kind === 'image') {
    const img = await openPicture(src);
    // An SVG without a size reports 0; any shape will do, it scales.
    const layout = layOutImage(img.naturalWidth || 1000, img.naturalHeight || 1000);
    const figs = figFromName(src.name);
    const sheet = { src: src.id, page: 0, ...layout, figs, printed: [], unread: true };
    return [{ sheet, chars: 0 }];
  }
  const pdf = await openPdf(src);
  const read = async (page: number): Promise<ReadSheet> => {
    const p = await pdf.getPage(page + 1);
    const v = p.getViewport({ scale: 1 });
    const { items } = await p.getTextContent();
    const words = items.flatMap((i) => ('str' in i && i.str.trim() ? [i.str.trim()] : []));
    const text = words.join(' ');
    const named = figsInText(text);
    const figs = named.join(', ');
    const drawing = text.length <= PROSE_CHARS;
    const scan = drawing && !!text && (await hasHiddenText(p));
    return {
      chars: text.length,
      sheet: {
        src: src.id,
        page,
        w: v.width,
        h: v.height,
        matrix: [...v.transform],
        image: null,
        figs,
        printed: scan ? [] : [...new Set(words.filter(isSignToken))],
        // A scan, or a drawing whose letters are lines: the number is there to see
        // and not in the text.
        ...(drawing && (scan || !figs) && { unread: true }),
        ...(scan && figs && { from: 'scan' as const }),
        ...(drawing &&
          !scan && {
            captions: captionsIn(
              items.flatMap((i) => ('str' in i ? runOf(i, v) : [])),
              named
            ),
          }),
      },
    };
  };
  return Promise.all(Array.from({ length: pdf.numPages }, (_, i) => read(i)));
}

/** Browsers refuse larger canvases, and nobody can see the difference. */
const MAX_PIXELS = 16e6;

/** Draw a sheet at `scale` pixels per point on a canvas of its own. */
export async function renderSheet(
  src: FigSource,
  sheet: Sheet,
  scale: number,
  signal?: AbortSignal
): Promise<HTMLCanvasElement> {
  const k = Math.min(scale, Math.sqrt(MAX_PIXELS / (sheet.w * sheet.h)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sheet.w * k));
  canvas.height = Math.max(1, Math.round(sheet.h * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  if (sheet.image) {
    const img = await openPicture(src);
    const b = sheet.image;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, b.x0 * k, b.y0 * k, (b.x1 - b.x0) * k, (b.y1 - b.y0) * k);
  } else {
    const page = await (await openPdf(src)).getPage(sheet.page + 1);
    signal?.throwIfAborted();
    const task = page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: k }) });
    const cancel = () => task.cancel();
    signal?.addEventListener('abort', cancel);
    await task.promise.finally(() => signal?.removeEventListener('abort', cancel));
  }
  signal?.throwIfAborted();
  return canvas;
}

const pixels = (canvas: HTMLCanvasElement): ImageData => {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

/** What a scan is read at: about 300 dpi on A4, which is what drawings are scanned
 *  at. Drawn smaller, single strokes of a caption start to go missing. */
const SCAN_SIDE = 3300;

/** The sheet as brightness, for reading what is written on it (ocr.ts). */
export async function greySheet(src: FigSource, sheet: Sheet): Promise<Grey> {
  const canvas = await renderSheet(src, sheet, SCAN_SIDE / Math.max(sheet.w, sheet.h));
  const { data, width: w, height: h } = pixels(canvas);
  const out = new Uint8Array(w * h);
  for (let i = 0, o = 0; o < out.length; i += 4)
    out[o++] = ((data[i] ?? 0) * 77 + (data[i + 1] ?? 0) * 150 + (data[i + 2] ?? 0) * 29) >> 8;
  // Its memory now, not when the garbage collector gets to it.
  canvas.width = canvas.height = 0;
  return { data: out, w, h };
}

const inks = new Map<string, Promise<InkMap>>();

/** The sheet's ink map (autoPlace.ts), worked out once per page. */
export function inkMap(src: FigSource, sheet: Sheet): Promise<InkMap> {
  const key = `${src.id}#${sheet.page}`;
  let ink = inks.get(key);
  if (!ink) {
    // About a pixel per point on A4: enough for a hairline to leave a trace.
    const scale = 850 / Math.max(sheet.w, sheet.h);
    const PX = 2;
    ink = renderSheet(src, sheet, scale).then((canvas) => {
      const { data, width, height } = pixels(canvas);
      const cells = inkCells(data, width, height, PX);
      return buildInk(cells, Math.ceil(width / PX), Math.ceil(height / PX), PX / scale);
    });
    ink.catch(() => inks.delete(key));
    inks.set(key, ink);
  }
  return ink;
}

/** Raw samples of a canvas — one channel when it holds no colour. */
function samples(canvas: HTMLCanvasElement): Raster {
  const { data, width: w, height: h } = pixels(canvas);
  let grey = true;
  for (let i = 0; grey && i < data.length; i += 4)
    grey = data[i] === data[i + 1] && data[i] === data[i + 2];
  const channels = grey ? 1 : 3;
  const out = new Uint8Array(w * h * channels);
  for (let i = 0, o = 0; i < data.length; i += 4)
    for (let c = 0; c < channels; c++) out[o++] = data[i + c] ?? 0;
  return { w, h, channels, data: out };
}

const PRINT_SCALE = 300 / 72;

/** A sheet's picture for the export — see ExportInput.raster. */
export async function rasterFor(src: FigSource, sheet: Sheet): Promise<Raster> {
  if (!sheet.image) return samples(await renderSheet(src, sheet, PRINT_SCALE));
  if (/jpe?g$/i.test(src.blob.type) || /\.jpe?g$/i.test(src.name)) {
    const jpeg = new Uint8Array(await src.blob.arrayBuffer());
    if (jpeg[0] === 0xff && jpegOrientation(jpeg) === 1) return { jpeg };
  }
  const img = await openPicture(src);
  const canvas = document.createElement('canvas');
  // Its own pixels, except for an SVG, which has none: 300 dpi on the sheet.
  const svg = /svg/i.test(src.blob.type) || /\.svg$/i.test(src.name);
  const w = svg ? (sheet.image.x1 - sheet.image.x0) * PRINT_SCALE : img.naturalWidth;
  const h = svg ? (sheet.image.y1 - sheet.image.y0) * PRINT_SCALE : img.naturalHeight;
  const k = Math.min(1, Math.sqrt((MAX_PIXELS * 2) / (w * h)));
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return samples(canvas);
}
