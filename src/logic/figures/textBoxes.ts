import type { Box } from './geometry.ts';

// ── PICTURES INTO NUMBERS AND BACK ───────────────────────────────────────────
// The two networks that read a scan (components/figures/ocr.worker.ts) take and
// return arrays. This is the arithmetic on both sides of them: a sheet made
// small enough to search, the places with writing on them, one of those cut out
// at the height the reader was trained on, and its answer spelled out.

/** A sheet as brightness, one byte per pixel. */
export interface Grey {
  data: Uint8Array;
  w: number;
  h: number;
}

/** What a network takes in: three colour channels, one after the other. */
export interface Tensor {
  data: Float32Array;
  w: number;
  h: number;
}

/** Turned a quarter clockwise. */
export function turned(g: Grey): Grey {
  const { w, h } = g;
  const out: Grey = { w: h, h: w, data: new Uint8Array(w * h) };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) out.data[x * h + (h - 1 - y)] = g.data[y * w + x] ?? 255;
  return out;
}

/** The colour statistics the detector was trained with. */
const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];
/** Both sides have to be a multiple of this. */
const STEP = 32;

/** The sheet with its longer side `side` pixels, averaged so that thin strokes
 *  fade instead of vanishing. */
export function searchInput(g: Grey, side: number): Tensor {
  const k = Math.min(1, side / Math.max(g.w, g.h));
  const w = Math.max(1, Math.round((g.w * k) / STEP)) * STEP;
  const h = Math.max(1, Math.round((g.h * k) / STEP)) * STEP;
  const data = new Float32Array(w * h * 3);
  const [kx, ky] = [g.w / w, g.h / h];
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * ky);
    const y1 = Math.min(g.h, Math.max(y0 + 1, Math.floor((y + 1) * ky)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * kx);
      const x1 = Math.min(g.w, Math.max(x0 + 1, Math.floor((x + 1) * kx)));
      let sum = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) sum += g.data[v * g.w + u] ?? 255;
      const light = sum / ((y1 - y0) * (x1 - x0) * 255);
      for (let c = 0; c < 3; c++)
        data[(c * h + y) * w + x] = (light - (MEAN[c] ?? 0)) / (SPREAD[c] ?? 1);
    }
  }
  return { data, w, h };
}

/** From this likelihood a pixel belongs to writing; a place needs this mean. */
const PIXEL = 0.3;
const PLACE = 0.5;
/** The detector marks the core of the writing; the whole of it is this much more. */
const GROW = 1.6;

/** The places with writing on them, in pixels of `g`, from the likelihood map the
 *  detector made of `searchInput`. */
export function textBoxes(map: ArrayLike<number>, w: number, h: number, g: Grey): Box[] {
  const seen = new Uint8Array(w * h);
  const todo: number[] = [];
  const out: Box[] = [];
  const visit = (i: number) => {
    if (seen[i] || (map[i] ?? 0) < PIXEL) return;
    seen[i] = 1;
    todo.push(i);
  };
  for (let start = 0; start < w * h; start++) {
    visit(start);
    if (!todo.length) continue;
    let [x0, y0, x1, y1, n, sum] = [w, h, 0, 0, 0, 0];
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      const x = i % w;
      const y = (i - x) / w;
      n++;
      sum += map[i] ?? 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y + 1);
      if (x) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (n < 12 || sum / n < PLACE) continue;
    const by = ((x1 - x0) * (y1 - y0) * GROW) / (2 * (x1 - x0 + y1 - y0));
    const [kx, ky] = [g.w / w, g.h / h];
    out.push({
      x0: Math.max(0, (x0 - by) * kx),
      y0: Math.max(0, (y0 - by) * ky),
      x1: Math.min(g.w, (x1 + by) * kx),
      y1: Math.min(g.h, (y1 + by) * ky),
    });
  }
  return out;
}

/** Height of a row as the reader takes it, and the widest and narrowest. */
const ROW = 48;
const WIDEST = 640;

/** One place, cut out for the reader. */
export function rowInput(g: Grey, b: Box): Tensor {
  const k = (b.y1 - b.y0) / ROW;
  const used = Math.max(16, Math.min(WIDEST, Math.round((b.x1 - b.x0) / k)));
  const w = Math.max(ROW, used);
  const data = new Float32Array(w * ROW * 3).fill(1);
  const n = Math.max(1, Math.round(k));
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= g.w || y >= g.h
      ? 255
      : (g.data[Math.floor(y) * g.w + Math.floor(x)] ?? 255);
  for (let y = 0; y < ROW; y++)
    for (let x = 0; x < used; x++) {
      let sum = 0;
      if (k >= 1) {
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++)
            sum += at(b.x0 + (x + (i + 0.5) / n) * k, b.y0 + (y + (j + 0.5) / n) * k);
        sum /= n * n;
      } else {
        // Small writing is enlarged smoothly: steps read as strokes.
        const [u, v] = [b.x0 + (x + 0.5) * k - 0.5, b.y0 + (y + 0.5) * k - 0.5];
        const [fx, fy] = [u - Math.floor(u), v - Math.floor(v)];
        sum =
          (at(u, v) * (1 - fx) + at(u + 1, v) * fx) * (1 - fy) +
          (at(u, v + 1) * (1 - fx) + at(u + 1, v + 1) * fx) * fy;
      }
      const light = sum / 127.5 - 1;
      for (let c = 0; c < 3; c++) data[(c * ROW + y) * w + x] = light;
    }
  return { data, w, h: ROW };
}

/** What the reader can answer, in the order of its outputs; the first output says
 *  "no letter here". build/ocrModels.py cuts the model down to these. */
export const LETTERS =
  "&'(),-./:;0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzÄÖÜßäöü ";

export interface Reading {
  text: string;
  /** The likeliest digit in the place of each character. */
  digits: string;
  /** How sure the reader was of its letters on average, 0–1. */
  sure: number;
}

/** Spell out the reader's answer: the likeliest letter at every step, repeats
 *  and gaps dropped. */
export function spell(answer: ArrayLike<number>): Reading {
  const kinds = LETTERS.length + 1;
  const zero = LETTERS.indexOf('0') + 1;
  const likeliest = (step: number, from: number, to: number) => {
    let best = from;
    for (let c = from; c < to; c++)
      if ((answer[step + c] ?? 0) > (answer[step + best] ?? 0)) best = c;
    return best;
  };
  let text = '';
  let digits = '';
  let sum = 0;
  let before = 0;
  for (let i = 0; i + kinds <= answer.length; i += kinds) {
    const c = likeliest(i, 0, kinds);
    // Leading blanks would only shift the rest.
    if (c && c !== before && (text || LETTERS[c - 1] !== ' ')) {
      text += LETTERS[c - 1];
      digits += LETTERS[likeliest(i, zero, zero + 10) - 1];
      sum += answer[i + c] ?? 0;
    }
    before = c;
  }
  return { text: text.trimEnd(), digits, sure: text ? sum / text.length : 0 };
}
