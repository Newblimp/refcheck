import { settle } from './captions.ts';
import { figNumbers } from './figureRefs.ts';
import { nextSign, signAfter, stepSigns, withSigns } from './flow.ts';
import { A4 } from './imageSheet.ts';
import type { Flow, Step } from './flow.ts';
import type { Box, Pt } from './geometry.ts';
import type { SheetReading } from './readSheet.ts';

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
  /** Id of the uploaded file this sheet comes from; empty for a flowchart. */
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
  /** How `figs` came about. Absent when the file itself says so. `count`: nobody
   *  knows, it is the sheet's turn. `scan`: read off the picture (while the sheet is
   *  `unread`, by whoever scanned it). */
  from?: 'count' | 'scan' | 'drafter';
  /** For `scan`: the numbers as read. What `figs` says also depends on what the
   *  other sheets turn out to say — see settle(). */
  read?: string[];
  /** The picture has yet to be read (components/figures/useReading.ts). */
  unread?: boolean;
  /** Signs already printed in the drawing. */
  printed: string[];
  labels: FigLabel[];
  /** The steps of a method: this sheet is drawn from them (flow.ts). */
  flow?: Flow;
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

/** A page with more characters of text than this is prose, not a drawing. */
export const PROSE_CHARS = 1200;

/** Waiting for its leader line. */
export const isLoose = (l: FigLabel): boolean => l.leader !== 'none' && l.tips.length === 0;

export const findSheet = (doc: FigDoc, id: number | null): Sheet | undefined =>
  doc.sheets.find((s) => s.id === id);

export type NewSheet = Omit<Sheet, 'id' | 'labels'>;
export type NewLabel = Omit<FigLabel, 'id'>;
export type LabelPatch = Partial<Omit<FigLabel, 'id'>>;

/**
 * Number the sheets nobody knows the number of by their neighbours: that is how
 * drawings are filed. A number that stands on another sheet is not given twice;
 * the sheet goes without rather than claim it. Not so a flowchart: its caption is
 * ours to write, so it takes the next number nobody has.
 */
function count(sheets: Sheet[]): Sheet[] {
  const leading = (s: Sheet) => figNumbers(s.figs).map((n) => parseInt(n, 10));
  const taken = new Set(sheets.flatMap((s) => (s.from === 'count' ? [] : leading(s))));
  let last = 0;
  return sheets.map((s) => {
    if (s.from !== 'count') {
      last = Math.max(last, ...leading(s));
      return s;
    }
    const free = !taken.has(last + 1);
    if (free) last++;
    else if (s.flow) last = Math.max(last, ...taken) + 1;
    const figs = free || s.flow ? String(last) : '';
    return figs === s.figs ? s : { ...s, figs };
  });
}

export function addSheets(doc: FigDoc, sheets: NewSheet[]): FigDoc {
  let seq = doc.seq;
  const made = sheets.map((s): Sheet => ({
    ...s,
    ...(s.figs ? {} : { from: 'count' }),
    id: ++seq,
    labels: [],
  }));
  // A flowchart made before there was any drawing follows the drawings, as its
  // number does — unless it was given one.
  const first = doc.sheets.every((s) => s.flow && s.from === 'count');
  const all = first ? [...made, ...doc.sheets] : [...doc.sheets, ...made];
  return { ...doc, sheets: count(all), seq };
}

/** How many steps a flowchart starts with when the text does not say. */
const STEPS = 3;

/** A new last sheet: a flowchart of the steps with these numerals, or, without any,
 *  of a few that carry on from the other flowcharts. */
export function addFlow(doc: FigDoc, signs: string[]): FigDoc {
  const flows = doc.sheets.flatMap((s) => s.flow ?? []);
  const numerals = signs.length ? signs : [signAfter(flows)];
  while (!signs.length && numerals.length < STEPS)
    numerals.push(nextSign(numerals[numerals.length - 1] ?? ''));
  const { w, h } = A4;
  const id = doc.seq + 1;
  const sheet: Sheet = {
    id,
    src: '',
    page: 0,
    w,
    h,
    matrix: [1, 0, 0, -1, 0, h],
    image: null,
    figs: '',
    from: 'count',
    printed: [],
    labels: [],
    flow: {
      arrows: flows[flows.length - 1]?.arrows ?? true,
      steps: withSigns(
        numerals.map((_, i) => ({ id: id + 1 + i })),
        numerals
      ),
    },
  };
  return { ...doc, sheets: count([...doc.sheets, sheet]), seq: id + numerals.length };
}

export const removeSheet = (doc: FigDoc, id: number): FigDoc => ({
  ...doc,
  sheets: count(doc.sheets.filter((s) => s.id !== id)),
});

const onSheet = (doc: FigDoc, id: number, fn: (s: Sheet) => Sheet): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) => (s.id === id ? fn(s) : s)),
});

export function setFigs(doc: FigDoc, id: number, figs: string): FigDoc {
  const { sheets, ...rest } = onSheet(doc, id, ({ read: _, ...s }) => ({
    ...s,
    figs,
    from: 'drafter',
  }));
  return { ...rest, sheets: count(sheets) };
}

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

/** Change the steps of a flowchart; `newId` numbers the ones put in. */
export function editSteps(
  doc: FigDoc,
  sheet: number,
  change: (steps: Step[], newId: () => number) => Step[]
): FigDoc {
  let seq = doc.seq;
  const next = onSheet(doc, sheet, (s) =>
    s.flow ? { ...s, flow: { ...s.flow, steps: change(s.flow.steps, () => ++seq) } } : s
  );
  return { ...next, seq };
}

export const setArrows = (doc: FigDoc, sheet: number, arrows: boolean): FigDoc =>
  onSheet(doc, sheet, (s) => (s.flow ? { ...s, flow: { ...s.flow, arrows } } : s));

export const removeLabel = (doc: FigDoc, sheet: number, id: number): FigDoc =>
  onSheet(doc, sheet, (s) => ({ ...s, labels: s.labels.filter((l) => l.id !== id) }));

/** Give every label and every step carrying `from` the sign `to`, on every sheet. */
export const renumber = (doc: FigDoc, from: string, to: string, term: string): FigDoc => ({
  ...doc,
  sheets: doc.sheets.map((s) => {
    const signs = s.flow ? stepSigns(s.flow.steps) : [];
    if (s.flow && signs.includes(from)) {
      // The other steps keep the numerals they have.
      const steps = withSigns(
        s.flow.steps,
        signs.map((x) => (x === from ? to : x))
      );
      s = { ...s, flow: { ...s.flow, steps } };
    }
    return s.labels.some((l) => l.sign === from)
      ? { ...s, labels: s.labels.map((l) => (l.sign === from ? { ...l, sign: to, term } : l)) }
      : s;
  }),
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

/** Take in what was read off a sheet, or that nothing could be. What the file or
 *  the drafter said about its number stands. */
export function applyReading(sheets: Sheet[], id: number, r: SheetReading | null): Sheet[] {
  const read = sheets.map((s): Sheet => {
    if (s.id !== id) return s;
    const { unread: _, ...rest } = s;
    if (!r) return rest;
    const printed = [...new Set([...s.printed, ...r.signs])];
    return r.figs.length && (s.from === 'count' || s.from === 'scan')
      ? { ...rest, printed, read: r.figs, from: 'scan' }
      : { ...rest, printed };
  });
  // Every sheet read may shed light on another, a counted number on none.
  const all = settle(read.map((s) => s.read ?? (s.from === 'count' ? [] : figNumbers(s.figs))));
  return count(
    read.map((s, i) => {
      const figs = all[i]?.join(', ') ?? '';
      return s.read && figs !== s.figs ? { ...s, figs } : s;
    })
  );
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

/**
 * Change the sheets in every state there is to go back to. For what is found out
 * about a sheet rather than done to it: undo takes back the drafter's last step,
 * not the reading of a number that happened to arrive after it.
 */
export function amend(h: History, change: (sheets: Sheet[]) => Sheet[]): History {
  // States share the sheets they have in common, and are compared by that.
  const made = new Map<number, Sheet[]>();
  const share = (s: Sheet): Sheet => {
    const known = made.get(s.id) ?? [];
    const twin = known.find(
      (k) =>
        k.labels === s.labels &&
        k.flow === s.flow &&
        k.figs === s.figs &&
        k.from === s.from &&
        k.unread === s.unread &&
        k.printed.join() === s.printed.join()
    );
    if (!twin) made.set(s.id, [...known, s]);
    return twin ?? s;
  };
  const on = (d: FigDoc): FigDoc => ({ ...d, sheets: change(d.sheets).map(share) });
  return { past: h.past.map(on), now: on(h.now), future: h.future.map(on) };
}
