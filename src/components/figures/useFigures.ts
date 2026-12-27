import { useCallback, useEffect, useRef, useState } from 'react';
import { figureFileKind } from '../../logic/fileKind.ts';
import {
  EMPTY_DOC,
  addSheets,
  commit,
  redo,
  startHistory,
  undo,
} from '../../logic/figures/model.ts';
import { readSource } from './engine.ts';
import { loadFigures, saveDoc, saveSources } from './store.ts';
import type { FigDoc, History } from '../../logic/figures/model.ts';
import type { FigSource, ReadSheet } from './engine.ts';

// ── useFigures ───────────────────────────────────────────────────────────────
// The figure document and the files behind it: loading what was saved, taking in
// new files, undo, and writing changes back. Nothing here knows about pointers
// or panes.

/** A page with more text than this is prose, not a drawing. */
const PROSE_CHARS = 1200;

export interface AddResult {
  /** The first sheet that came in, to open it. */
  first: number | null;
  /** Names of files that could not be read. */
  failed: string[];
  /** Pages of prose left out, ready to be added after all. */
  prose: ReadSheet[];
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

  const addRead = useCallback(
    (read: ReadSheet[]): number | null => {
      if (!read.length) return null;
      const before = live.current.now;
      // Without a single "Fig. N" to go by, take the sheets in order: that is
      // how drawings are filed, and the number is there to be corrected.
      const unnamed = read.every((r) => !r.sheet.figs);
      const next = edit((d) =>
        addSheets(
          d,
          read.map((r, i) =>
            unnamed ? { ...r.sheet, figs: String(d.sheets.length + i + 1) } : r.sheet
          )
        )
      );
      return next.sheets[before.sheets.length]?.id ?? null;
    },
    [edit]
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
      // A whole application dropped in: its drawings are what is wanted here.
      const isProse = (r: ReadSheet) => r.chars > PROSE_CHARS;
      const drawings = read.filter((r) => !isProse(r));
      if (!drawings.length) return { first: addRead(read), failed, prose: [] };
      return { first: addRead(drawings), failed, prose: read.filter(isProse) };
    },
    [addRead]
  );

  return {
    doc,
    ready,
    sources: sources.current,
    edit,
    addFiles,
    addRead,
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
