import {
  boxesOverlap,
  dist,
  labelBox,
  leaderLine,
  pathHitsBox,
  pathOf,
  pathThrough,
  pathsCross,
  sheetScale,
} from './geometry.ts';
import type { Box, Path, Pt } from './geometry.ts';
import type { FigLabel, Sheet } from './model.ts';

// ── WHERE A NUMBER GOES ──────────────────────────────────────────────────────
// The drafter clicks the element; this decides where its number stands. That is
// what makes one click per sign possible, so it has to land where a draughtsman
// would have put it: in clear paper, close by (37 CFR 1.84(q) wants lead lines
// "as short as possible"), outside the drawing rather than inside a hollow part
// of it, without crossing the leaders already there.
//
// It works on an INK MAP — the sheet reduced to a coarse grid of marked/blank
// cells — so it needs no idea of what the drawing shows, and it treats a scan, a
// photo and a CAD export alike. All box queries go through summed-area tables
// and cost four lookups whatever the size, because this also runs on every
// pointer move to preview the result.

export interface InkMap {
  /** Sheet units per cell. */
  cell: number;
  w: number;
  h: number;
  /** Summed area of marked cells, (w+1)×(h+1). */
  ink: Uint32Array;
  /** Summed area of cells ENCLOSED by the drawing (or marked themselves). */
  inside: Uint32Array;
  /** The drawing's extent in sheet units, without page numbers and captions;
   *  null for a blank sheet. */
  bounds: Box | null;
}

function summed(cells: Uint8Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += cells[y * w + x] ?? 0;
      out[(y + 1) * (w + 1) + x + 1] = row + (out[y * (w + 1) + x + 1] ?? 0);
    }
  }
  return out;
}

/**
 * Reduce a rendered sheet (RGBA) to cells of `px`×`px` pixels: marked when any
 * pixel in the cell is clearly darker than the paper. The paper is whatever tone
 * is most common, not white — a grey scan would otherwise be ink all over.
 */
export function inkCells(rgba: Uint8ClampedArray, w: number, h: number, px: number): Uint8Array {
  const tone = (i: number) =>
    ((rgba[i] ?? 0) * 77 + (rgba[i + 1] ?? 0) * 150 + (rgba[i + 2] ?? 0) * 29) >> 8;
  const seen = new Uint32Array(256);
  for (let i = 0; i < rgba.length; i += 4 * 7) seen[tone(i)]!++;
  const paper = seen.indexOf(Math.max(...seen));
  const cw = Math.ceil(w / px);
  const out = new Uint8Array(cw * Math.ceil(h / px));
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / px) * cw;
    for (let x = 0; x < w; x++)
      if (tone((y * w + x) * 4) < paper - 30) out[row + Math.floor(x / px)] = 1;
  }
  return out;
}

/** Marks closer together than this (sheet units) belong to one drawing. */
const APART = 12;

/**
 * The extent of the drawing itself. A sheet also carries its number ("1/3") at
 * the edge and a "FIG. 1" below, and signs parked around all of that end up half
 * a page from the elements they belong to. So the marks are grouped into blobs,
 * and only the blobs of a size comparable to the largest count — every figure on
 * a sheet with several, but no captions.
 */
function drawingBounds(marked: Uint8Array, w: number, h: number, cell: number): Box | null {
  const k = Math.max(1, Math.round(APART / cell));
  const bw = Math.ceil(w / k);
  const bh = Math.ceil(h / k);
  const open = new Uint8Array(bw * bh);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (marked[y * w + x]) open[Math.floor(y / k) * bw + Math.floor(x / k)] = 1;

  const blobs: Box[] = [];
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    open[start] = 0;
    const b = { x0: bw, y0: bh, x1: 0, y1: 0 };
    const stack = [start];
    for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
      const x = i % bw;
      const y = (i - x) / bw;
      b.x0 = Math.min(b.x0, x);
      b.y0 = Math.min(b.y0, y);
      b.x1 = Math.max(b.x1, x + 1);
      b.y1 = Math.max(b.y1, y + 1);
      for (let ny = Math.max(0, y - 1); ny <= Math.min(bh - 1, y + 1); ny++)
        for (let nx = Math.max(0, x - 1); nx <= Math.min(bw - 1, x + 1); nx++) {
          const j = ny * bw + nx;
          if (!open[j]) continue;
          open[j] = 0;
          stack.push(j);
        }
    }
    blobs.push(b);
  }
  if (!blobs.length) return null;
  const extent = (b: Box) => Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const largest = Math.max(...blobs.map(extent));
  const main = blobs.filter((b) => extent(b) >= largest / 4);
  const u = k * cell;
  return {
    x0: Math.min(...main.map((b) => b.x0)) * u,
    y0: Math.min(...main.map((b) => b.y0)) * u,
    x1: Math.max(...main.map((b) => b.x1)) * u,
    y1: Math.max(...main.map((b) => b.y1)) * u,
  };
}

/** Build the map from a grid of 0/1 cells, row by row. */
export function buildInk(marked: Uint8Array, w: number, h: number, cell: number): InkMap {
  // Flood the blank paper from the edges; whatever it cannot reach is enclosed.
  const inside = new Uint8Array(w * h).fill(1);
  const stack: number[] = [];
  const visit = (i: number) => {
    if (inside[i] && !marked[i]) {
      inside[i] = 0;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    visit(x);
    visit((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    visit(y * w);
    visit(y * w + w - 1);
  }
  for (let i = stack.pop(); i !== undefined; i = stack.pop()) {
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }

  return {
    cell,
    w,
    h,
    ink: summed(marked, w, h),
    inside: summed(inside, w, h),
    bounds: drawingBounds(marked, w, h, cell),
  };
}

function areaSum(m: InkMap, table: Uint32Array, b: Box): number {
  const clampX = (v: number) => Math.max(0, Math.min(m.w, v));
  const clampY = (v: number) => Math.max(0, Math.min(m.h, v));
  const x0 = clampX(Math.floor(b.x0 / m.cell));
  const x1 = clampX(Math.ceil(b.x1 / m.cell));
  const y0 = clampY(Math.floor(b.y0 / m.cell));
  const y1 = clampY(Math.ceil(b.y1 / m.cell));
  const at = (x: number, y: number) => table[y * (m.w + 1) + x] ?? 0;
  return at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0);
}

export const inkIn = (m: InkMap | null, b: Box): number => (m ? areaSum(m, m.ink, b) : 0);
const enclosed = (m: InkMap | null, b: Box): boolean => !!m && areaSum(m, m.inside, b) > 0;

/** How many separate strokes a line passes over. */
function strokesCrossed(m: InkMap | null, path: Pt[]): number {
  if (!m) return 0;
  let count = 0;
  let on = false;
  path.forEach((b, j) => {
    const a = path[j - 1];
    if (!a) return;
    const n = Math.max(1, Math.ceil(dist(a, b) / m.cell));
    for (let i = 0; i < n; i++) {
      const x = Math.floor((a.x + ((b.x - a.x) * i) / n) / m.cell);
      const y = Math.floor((a.y + ((b.y - a.y) * i) / n) / m.cell);
      const hit =
        x >= 0 &&
        y >= 0 &&
        x < m.w &&
        y < m.h &&
        inkIn(m, {
          x0: x * m.cell,
          y0: y * m.cell,
          x1: (x + 1) * m.cell,
          y1: (y + 1) * m.cell,
        }) > 0;
      if (hit && !on) count++;
      on = hit;
    }
  });
  return count;
}

/** What a new number has to keep clear of. */
export interface Surroundings {
  sheet: Pick<Sheet, 'w' | 'h'>;
  ink: InkMap | null;
  /** Font size on this sheet (already scaled). */
  size: number;
  /** The labels to avoid — without the one being placed. */
  labels: FigLabel[];
  /** The one being placed points with an arrow. */
  arrow?: boolean;
}

/** The label size of a sheet: the document's, scaled up on oversize paper. */
export const sizeOn = (sheet: Pick<Sheet, 'w' | 'h'>, size: number): number =>
  size * sheetScale(sheet.w, sheet.h);

/** The leaders of a label already on the sheet, and the arrow it is on. Kept, because a preview asks for
 *  them a few hundred times per pointer move and labels are never modified. */
const drawn = new WeakMap<FigLabel, { size: number; paths: Path[] }>();
function leadersOf(l: FigLabel, size: number): Path[] {
  let known = drawn.get(l);
  if (known?.size !== size) {
    const paths = l.tips.flatMap((t) => {
      const line =
        l.leader === 'none' ? null : leaderLine(l.sign, l, size, t, l.leader === 'arrow');
      return line ? [pathOf(line)] : [];
    });
    if (l.axis) paths.push(pathThrough(l.axis));
    known = { size, paths };
    drawn.set(l, known);
  }
  return known.paths;
}

/** Cost of a leader line, in the same unit as its length. Past `limit` the place
 *  is lost anyway, so counting stops there. */
function leaderCost(s: Surroundings, at: Pt, sign: string, target: Pt, limit = Infinity): number {
  const line = leaderLine(sign, at, s.size, target, s.arrow);
  if (!line) return 0;
  const path = pathOf(line);
  let cost = strokesCrossed(s.ink, path.pts) * s.size * 0.4;
  for (const l of s.labels) {
    if (cost > limit) break;
    if (pathHitsBox(path, labelBox(l.sign, l, s.size, s.size * 0.15))) cost += s.size * 20;
    for (const other of leadersOf(l, s.size)) if (pathsCross(path, other)) cost += s.size * 20;
  }
  return cost;
}

export const onPaper = (b: Box, sheet: { w: number; h: number }, margin: number): boolean =>
  b.x0 >= margin && b.y0 >= margin && b.x1 <= sheet.w - margin && b.y1 <= sheet.h - margin;

/** Clear of ink, labels, leader lines and the edge of the sheet. */
function isClear(s: Surroundings, sign: string, at: Pt): boolean {
  const box = labelBox(sign, at, s.size, s.size * 0.3);
  return (
    onPaper(box, s.sheet, s.size * 0.5) &&
    inkIn(s.ink, box) === 0 &&
    s.labels.every(
      (l) =>
        !boxesOverlap(box, labelBox(l.sign, l, s.size, s.size * 0.2)) &&
        leadersOf(l, s.size).every((path) => !pathHitsBox(path, box))
    )
  );
}

// Lead lines run at an angle so they cannot be read as part of a drawing that is
// mostly horizontals and verticals — hence the penalty on the axes below, and
// the order: up and to the right first, which is where a draughtsman starts.
const ANGLES = Array.from({ length: 24 }, (_, i) => ((-45 + i * 15) * Math.PI) / 180);

/** The best place for `sign` given that its leader ends at `target`. */
export function bestSpot(s: Surroundings, sign: string, target: Pt): Pt {
  const { size, sheet } = s;
  const step = size * 0.5;
  // Room enough for the leader to swing; any shorter and it is a mere tick. The
  // head of an arrow takes up some of it.
  const nearest = size * (s.arrow ? 4 : 2.8);
  const reach = Math.hypot(sheet.w, sheet.h);
  let best: Pt | null = null;
  let bestCost = Infinity;
  for (const a of ANGLES) {
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const onAxis = Math.abs(ux) < 0.1 || Math.abs(uy) < 0.1 ? size * 1.5 : 0;
    for (let r = nearest; r < reach && r + onAxis < bestCost; r += step) {
      const at = { x: target.x + ux * r, y: target.y + uy * r };
      if (at.x < 0 || at.y < 0 || at.x > sheet.w || at.y > sheet.h) break;
      if (!isClear(s, sign, at)) continue;
      const within = enclosed(s.ink, labelBox(sign, at, size));
      const base = r + onAxis + (within ? size * 8 : 0);
      if (base < bestCost) {
        const cost = base + leaderCost(s, at, sign, target, bestCost - base);
        if (cost < bestCost) {
          bestCost = cost;
          best = at;
        }
      }
      // Going further out only gets longer — unless this was a hollow part and
      // the open paper beyond it is still worth reaching.
      if (!within) break;
    }
  }
  if (best) return best;
  // Nowhere is clear: up and to the right, kept on the sheet, for the drafter
  // to move.
  const m = size * 1.5;
  return {
    x: Math.min(sheet.w - m, Math.max(m, target.x + size * 2.5)),
    y: Math.min(sheet.h - m, Math.max(m, target.y - size * 2.5)),
  };
}

/**
 * Parking places around the drawing, in rings working outwards, each running
 * clockwise from the top left — so consecutive signs sit next to each other.
 */
function parkingSpots(s: Surroundings, count: number, sign: string): Pt[] {
  const { size, sheet, ink } = s;
  const edge = size * 1.6;
  const b = ink?.bounds ?? {
    x0: sheet.w * 0.25,
    y0: sheet.h * 0.25,
    x1: sheet.w * 0.75,
    y1: sheet.h * 0.75,
  };
  const spots: Pt[] = [];
  const dx = size * 3.4;
  const dy = size * 2.4;
  const take = (x: number, y: number) => {
    const p = { x, y };
    if (
      isClear(s, sign, p) &&
      spots.every((q) => Math.abs(q.x - x) >= dx || Math.abs(q.y - y) >= dy)
    )
      spots.push(p);
  };
  for (let ring = 0; ring < 12 && spots.length < count; ring++) {
    const x0 = Math.max(edge, b.x0 - size * 2 - ring * dx);
    const x1 = Math.min(sheet.w - edge, b.x1 + size * 2 + ring * dx);
    const y0 = Math.max(edge, b.y0 - size * 1.8 - ring * dy);
    const y1 = Math.min(sheet.h - edge, b.y1 + size * 1.8 + ring * dy);
    for (let x = x0; x <= x1; x += dx) take(x, y0);
    for (let y = y0 + dy; y <= y1; y += dy) take(x1, y);
    for (let x = x1 - dx; x >= x0; x -= dx) take(x, y1);
    for (let y = y1 - dy; y > y0; y -= dy) take(x0, y);
  }
  // A drawing that fills its sheet has no margin to park in; any clear paper
  // will do then.
  for (let y = edge; y < sheet.h - edge && spots.length < count; y += dy)
    for (let x = edge; x < sheet.w - edge && spots.length < count; x += dx) take(x, y);
  return spots;
}

const widest = (signs: string[]): string =>
  signs.reduce((a, b) => (b.length > a.length ? b : a), '00');

/** Positions for `signs`, spread evenly around the drawing. */
export function distribute(s: Surroundings, signs: string[]): Pt[] {
  const spots = parkingSpots(s, signs.length, widest(signs));
  // Few signs in many places: use every k-th, so they surround the drawing
  // instead of queueing along its top edge.
  const k = Math.max(1, spots.length / signs.length);
  return signs.map((_, i) => {
    const spot = spots[Math.floor(i * k)];
    if (spot) return spot;
    // More signs than clear paper: stack the rest in the corner, slightly
    // offset so each can still be grabbed.
    const n = i - spots.length;
    return {
      x: s.size * (2 + (n % 8) * 2.5),
      y: s.size * (1.5 + (Math.floor(n / 8) % 12) * 1.4),
    };
  });
}

export interface Connection {
  /** Where the connected label ends up. */
  at: Pt;
  /** The parked label that had been there, and where it goes instead. */
  swap: { id: number; at: Pt } | null;
}

/**
 * Connect a label Distribute parked. Its place was a guess made before anyone
 * knew which element it belongs to, so it takes the best parking place for that
 * element now — trading with whichever unconnected label is on it. Without this
 * the leaders run right across the drawing.
 */
export function connectParked(s: Surroundings, label: FigLabel, target: Pt): Connection {
  const parked = s.labels.filter((l) => l.auto && !l.axis && !l.tips.length);
  const fixed: Surroundings = { ...s, labels: s.labels.filter((l) => !parked.includes(l)) };
  const cost = (p: Pt, limit?: number) => {
    const d = dist(p, target);
    return limit !== undefined && d > limit
      ? d
      : d + leaderCost(fixed, p, label.sign, target, limit === undefined ? limit : limit - d);
  };

  let best: Connection = { at: { x: label.x, y: label.y }, swap: null };
  let bestCost = cost(best.at);
  for (const p of parked) {
    const c = cost(p, bestCost);
    if (c < bestCost) {
      bestCost = c;
      best = { at: { x: p.x, y: p.y }, swap: { id: p.id, at: { x: label.x, y: label.y } } };
    }
  }
  // The row around the drawing is the tidier place, but a drawing that fills its
  // sheet has none, and then the nearest clear paper is better than a long line.
  const near = bestSpot(s, label.sign, target);
  const spots = [...parkingSpots(s, 48, label.sign), near];
  for (const p of spots) {
    const c = cost(p, bestCost) + (p === near ? s.size * 6 : 0);
    if (c < bestCost) {
      bestCost = c;
      best = { at: p, swap: null };
    }
  }
  return best;
}
