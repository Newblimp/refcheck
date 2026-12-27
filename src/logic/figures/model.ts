import type { Box, Pt } from './geometry.ts';

// ── FIGURE DOCUMENT ──────────────────────────────────────────────────────────
// What the drafter has built: an ordered list of sheets, each with the signs
// placed on it. Plain immutable data and functions from document to document, so
// undo is a stack of snapshots that share everything they did not change.

/** How a sign is tied to its element. 'none' is a decision (the number sits on
 *  the part itself), which is why it is not the same as having no line yet. */
export type Leader = 'line' | 'arrow' | 'none';

export interface FigLabel {
  id: number;
  sign: string;
  /** The term the sign carried when it was placed. Kept so that a sign the
   *  drafter later renumbers in the text can be followed — see check.ts. */
  term: string;
  /** Centre of the sign. */
  x: number;
  y: number;
  /** Where its leader lines end; one sign may point at several elements. */
  tips: Pt[];
  leader: Leader;
  /** The position was chosen by Distribute and nobody has moved it since, so
   *  connecting it may still trade it for a closer one. */
  auto: boolean;
}

export interface Sheet {
  id: number;
  /** Id of the uploaded file this sheet comes from. */
  src: string;
  /** Zero-based page within that file. */
  page: number;
  w: number;
  h: number;
  /** PDF user space → sheet units ([a b c d e f]). */
  matrix: number[];
  /** Where the picture sits on the sheet; null for a PDF page. */
  image: Box | null;
  /** The figure numbers on it, as written: "1", "2a, 2b". */
  figs: string;
  /** Signs already printed in the drawing (from the PDF's own text). */
  printed: string[];
  labels: FigLabel[];
}

export interface FigDoc {
  sheets: Sheet[];
  /** Font size on an A4 sheet, in points. */
  size: number;
  /** Leader style for the next sign placed. */
  leader: Leader;
  /** Signs the drafter decided need no place in the figures. */
  skipped: string[];
  /** Last id handed out to a sheet or a label. */
  seq: number;
}

/** 14 pt gives 3.4 mm digits, just over the 3.2 mm the offices require. */
export const DEFAULT_SIZE = 14;

export const EMPTY_DOC: FigDoc = {
  sheets: [],
  size: DEFAULT_SIZE,
  leader: 'line',
  skipped: [],
  seq: 0,
};

/** Waiting for its leader line. */
export const isLoose = (l: FigLabel): boolean => l.leader !== 'none' && l.tips.length === 0;

export const findSheet = (doc: FigDoc, id: number | null): Sheet | undefined =>
  doc.sheets.find((s) => s.id === id);

export type NewSheet = Omit<Sheet, 'id' | 'labels'>;
export type NewLabel = Omit<FigLabel, 'id'>;
export type LabelPatch = Partial<Omit<FigLabel, 'id'>>;

export function addSheets(doc: FigDoc, sheets: NewSheet[]): FigDoc {
  let seq = doc.seq;
  return {
    ...doc,
    sheets: [...doc.sheets, ...sheets.map((s) => ({ ...s, id: ++seq, labels: [] }))],
    seq,
  };
}

export const removeSheet = (doc: FigDoc, id: number): FigDoc => ({
  ...doc,
  sheets: doc.sheets.filter((s) => s.id !== id),
});

const onSheet = (doc: FigDoc, id: number, fn: (s: Sheet) => Sheet): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) => (s.id === id ? fn(s) : s)),
});

export const setFigs = (doc: FigDoc, id: number, figs: string): FigDoc =>
  onSheet(doc, id, (s) => ({ ...s, figs }));

export function addLabels(doc: FigDoc, sheet: number, labels: NewLabel[]): FigDoc {
  let seq = doc.seq;
  const made = labels.map((l) => ({ ...l, id: ++seq }));
  return { ...onSheet(doc, sheet, (s) => ({ ...s, labels: [...s.labels, ...made] })), seq };
}

/** Change several labels of a sheet at once (connecting one may re-park another). */
export const patchLabels = (doc: FigDoc, sheet: number, patches: Map<number, LabelPatch>): FigDoc =>
  onSheet(doc, sheet, (s) => ({
    ...s,
    labels: s.labels.map((l) => {
      const p = patches.get(l.id);
      return p ? { ...l, ...p } : l;
    }),
  }));

export const removeLabel = (doc: FigDoc, sheet: number, id: number): FigDoc =>
  onSheet(doc, sheet, (s) => ({ ...s, labels: s.labels.filter((l) => l.id !== id) }));

/** Give every label carrying `from` the sign `to`, on every sheet. */
export const renumber = (doc: FigDoc, from: string, to: string, term: string): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) =>
    s.labels.some((l) => l.sign === from)
      ? { ...s, labels: s.labels.map((l) => (l.sign === from ? { ...l, sign: to, term } : l)) }
      : s
  ),
});

export const toggleSkip = (doc: FigDoc, sign: string): FigDoc => ({
  ...doc,
  skipped: doc.skipped.includes(sign)
    ? doc.skipped.filter((s) => s !== sign)
    : [...doc.skipped, sign],
});

// ── Undo ─────────────────────────────────────────────────────────────────────

export interface History {
  past: FigDoc[];
  now: FigDoc;
  future: FigDoc[];
}

const MAX_UNDO = 200;

export const startHistory = (now: FigDoc): History => ({ past: [], now, future: [] });

export const commit = (h: History, next: FigDoc): History =>
  next === h.now ? h : { past: [...h.past, h.now].slice(-MAX_UNDO), now: next, future: [] };

export function undo(h: History): History {
  const prev = h.past[h.past.length - 1];
  return prev ? { past: h.past.slice(0, -1), now: prev, future: [h.now, ...h.future] } : h;
}

export function redo(h: History): History {
  const [next, ...future] = h.future;
  return next ? { past: [...h.past, h.now], now: next, future } : h;
}
