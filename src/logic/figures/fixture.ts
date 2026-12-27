// Test helper: small documents, labels and ink maps for the figure tests.
import { buildInk } from './autoPlace.ts';
import { EMPTY_DOC, addSheets } from './model.ts';
import type { InkMap } from './autoPlace.ts';
import type { Box } from './geometry.ts';
import type { FigDoc, FigLabel, NewSheet } from './model.ts';

export const sheetOf = (patch: Partial<NewSheet> = {}): NewSheet => ({
  src: 'a',
  page: 0,
  w: 595,
  h: 842,
  matrix: [1, 0, 0, -1, 0, 842],
  image: null,
  figs: '',
  printed: [],
  ...patch,
});

export const docOf = (...sheets: Partial<NewSheet>[]): FigDoc =>
  addSheets(EMPTY_DOC, sheets.map(sheetOf));

export const labelOf = (patch: Partial<FigLabel> = {}): FigLabel => ({
  id: 1,
  sign: '10',
  term: 'housing',
  x: 100,
  y: 100,
  tips: [],
  leader: 'line',
  auto: false,
  ...patch,
});

/** An ink map of the outlines of `boxes` (sheet units) on an A4 sheet. */
export function inkOf(boxes: Box[], w = 595, h = 842, cell = 2): InkMap {
  const cw = Math.ceil(w / cell);
  const ch = Math.ceil(h / cell);
  const grid = new Uint8Array(cw * ch);
  const mark = (x: number, y: number) => {
    grid[Math.floor(y / cell) * cw + Math.floor(x / cell)] = 1;
  };
  for (const b of boxes) {
    for (let x = b.x0; x <= b.x1; x += cell / 2) {
      mark(x, b.y0);
      mark(x, b.y1);
    }
    for (let y = b.y0; y <= b.y1; y += cell / 2) {
      mark(b.x0, y);
      mark(b.x1, y);
    }
  }
  return buildInk(grid, cw, ch, cell);
}
