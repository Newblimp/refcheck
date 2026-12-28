import { useCallback, useEffect, useRef, useState } from 'react';
import { figureFileKind } from '../../logic/fileKind.ts';
import {
  EMPTY_DOC,
  PROSE_CHARS,
  addSheets,
  amend,
  commit,
  redo,
  startHistory,
  undo,
} from '../../logic/figures/model.ts';
import { readSource } from './engine.ts';
import { loadFigures, saveDoc, saveSources } from './store.ts';
import type { FigDoc, History, Sheet } from '../../logic/figures/model.ts';
import type { FigSource, ReadSheet } from './engine.ts';

// ── useFigures ───────────────────────────────────────────────────────────────
// The figure document and the files behind it: loading what was saved, taking in
// new files, undo, and writing changes back. Nothing here knows about pointers
// or panes.

export interface AddResult {
  /** The first sheet that came in, to open it. */
  first: number | null;
  /** Names of files that could not be read. */
  failed: string[];
  /** How many pages of prose came in left out, to be chosen after all. */
  prose: number;
  /** A PDF has come to join another one. */
  merging: boolean;
}

export function useFigures(onSaveFailed: () => void) {
  const [hist, setHist] = useState<History>(() => startHistory(EMPTY_DOC));
  const [ready, setReady] = useState(false);
  // Edits are computed from this mirror, not from the state of the last render:
  // two of them in one frame must build on each other.
  const live = useRef(hist);
  const sources = useRef(new Map<string, FigSource>());
  const failedRef = useRef(onSaveFailed);
  failedRef.current = onSaveFailed;

  const set = useCallback((h: History) => {
    live.current = h;
    setHist(h);
  }, []);

  // Everything waits for this: a file dropped before the store has answered must
  // join the saved figures, not replace them.
  const loading = useRef<Promise<void> | null>(null);
  loading.current ??= loadFigures()
    .catch(() => null)
    .then((saved) => {
      if (!saved) return;
      for (const s of saved.sources) sources.current.set(s.id, s);
      written.current = saved.doc;
      set(startHistory(saved.doc));
    });
  useEffect(() => {
    let alive = true;
    void loading.current?.then(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  // Every change is written at once: they come at the speed of clicks (a drag is
  // one change, on release), the record is small, and a write left for the page's
  // last moment would not make it — opening the database takes longer than a
  // closing tab waits. While one write runs, only the newest state waits.
  const doc = hist.now;
  const written = useRef<FigDoc>(EMPTY_DOC);
  const writing = useRef(false);
  useEffect(() => {
    if (!ready || writing.current) return;
    writing.current = true;
    void (async () => {
      while (written.current !== live.current.now) {
        const next = live.current.now;
        await saveDoc(next).catch(() => failedRef.current());
        written.current = next;
      }
      writing.current = false;
    })();
  }, [doc, ready]);

  const edit = useCallback(
    (fn: (d: FigDoc) => FigDoc): FigDoc => {
      const h = commit(live.current, fn(live.current.now));
      if (h !== live.current) set(h);
      return h.now;
    },
    [set]
  );

  /** Something was found out about the sheets, rather than done to them. */
  const learn = useCallback(
    (change: (sheets: Sheet[]) => Sheet[]) => set(amend(live.current, change)),
    [set]
  );

  const addFiles = useCallback(
    async (files: File[]): Promise<AddResult> => {
      const failed: string[] = [];
      const read: ReadSheet[] = [];
      const fresh: FigSource[] = [];
      await loading.current;
      for (const f of files) {
        const src: FigSource = {
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          kind: figureFileKind(f.name, f.type) ?? 'image',
          name: f.name,
          blob: f,
        };
        try {
          read.push(...(await readSource(src)));
          sources.current.set(src.id, src);
          fresh.push(src);
        } catch {
          failed.push(f.name);
        }
      }
      if (fresh.length) saveSources(fresh).catch(() => failedRef.current());
      // A whole application dropped in: its drawings are what is wanted here. The
      // signs a text mentions are not on a drawing, nor are its figures shown there.
      const isProse = (r: ReadSheet) => r.chars > PROSE_CHARS;
      const all = read.every(isProse);
      const sheets = read.map((r) =>
        all || !isProse(r) ? r.sheet : { ...r.sheet, figs: '', printed: [], prose: true, off: true }
      );
      const before = new Set(live.current.now.sheets.map((s) => s.id));
      const next = sheets.length ? edit((d) => addSheets(d, sheets)) : live.current.now;
      return {
        first: next.sheets.find((s) => !before.has(s.id) && !s.off)?.id ?? null,
        failed,
        prose: sheets.filter((s) => s.off).length,
        merging:
          fresh.some((f) => f.kind === 'pdf') &&
          new Set(next.sheets.flatMap((s) => (s.image || s.flow ? [] : s.src))).size > 1,
      };
    },
    [edit]
  );

  return {
    doc,
    ready,
    sources: sources.current,
    live,
    edit,
    learn,
    addFiles,
    /** Both return the document as it is afterwards. */
    undo: useCallback(() => {
      set(undo(live.current));
      return live.current.now;
    }, [set]),
    redo: useCallback(() => {
      set(redo(live.current));
      return live.current.now;
    }, [set]),
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
  };
}
