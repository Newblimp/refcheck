import { FIG_DB } from '../../logic/figures/db.ts';
import type { FigDoc } from '../../logic/figures/model.ts';
import type { FigSource } from './engine.ts';

// ── KEEPING THE FIGURES ──────────────────────────────────────────────────────
// The uploaded files and the labels on them survive a refresh like the text
// does. localStorage cannot hold a PDF, so these live in IndexedDB: one record
// per file, written once, and one small record for the document, rewritten as it
// changes. Every failure (private mode, a full disk) degrades to working in
// memory; the caller is told so it can say so.

const STORE = 'kv';

const done = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((ok, fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });

/** Run one transaction. The connection is closed right after, so that Reset can
 *  delete the database without waiting for it. */
async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => Promise<T>
): Promise<T> {
  const req = indexedDB.open(FIG_DB, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  const db = await done(req);
  try {
    const tx = db.transaction(STORE, mode);
    const finished = new Promise<void>((ok, fail) => {
      tx.oncomplete = () => ok();
      tx.onabort = tx.onerror = () => fail(tx.error);
    });
    const out = await fn(tx.objectStore(STORE));
    await finished;
    return out;
  } finally {
    db.close();
  }
}

/** What was saved, or null. Files no sheet uses any more are dropped here rather
 *  than when their last sheet goes, because undo may still bring that back. */
export function loadFigures(): Promise<{ doc: FigDoc; sources: FigSource[] } | null> {
  return withStore('readwrite', async (s) => {
    const doc = (await done(s.get('doc'))) as FigDoc | undefined;
    const sources = (await done(s.getAll(IDBKeyRange.bound('src:', 'src;')))) as FigSource[];
    if (!doc) return null;
    const used = new Set(doc.sheets.map((x) => x.src));
    for (const x of sources) if (!used.has(x.id)) s.delete(`src:${x.id}`);
    const kept = sources.filter((x) => used.has(x.id));
    const have = new Set(kept.map((x) => x.id));
    // A sheet whose file did not make it to disk cannot be shown; a flowchart has none.
    const sheets = doc.sheets.filter((x) => x.flow || have.has(x.src));
    return { doc: { ...doc, sheets }, sources: kept };
  });
}

export const saveDoc = (doc: FigDoc): Promise<void> =>
  withStore('readwrite', async (s) => void s.put(doc, 'doc'));

export const saveSources = (sources: FigSource[]): Promise<void> =>
  withStore('readwrite', async (s) => {
    for (const x of sources) s.put(x, `src:${x.id}`);
  });
