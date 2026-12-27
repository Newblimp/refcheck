import { useEffect, useRef, useState } from 'react';
import { applyReading } from '../../logic/figures/model.ts';
import { greySheet } from './engine.ts';
import { openReader } from './ocr.ts';
import type { MutableRef } from 'preact/hooks';
import type { History, Sheet } from '../../logic/figures/model.ts';
import type { FigSource, ReadSheet } from './engine.ts';
import type { Reader } from './ocr.ts';

// ── useReading ───────────────────────────────────────────────────────────────
// Works through the sheets whose figure number is only there to see, in the
// background: the drafter is already placing signs, on a sheet numbered by its
// turn until its own number has been read. The sheet they are on comes first.

export interface ReadingState {
  /** Sheets still to be read, and how many this round began with. */
  left: number;
  total: number;
  /** What reads them could not be fetched, or does not run in this browser. */
  failed: boolean;
}

interface Options {
  ready: boolean;
  live: MutableRef<History>;
  sheets: Sheet[];
  sources: Map<string, FigSource>;
  current: number | null;
  learn: (change: (sheets: Sheet[]) => Sheet[]) => void;
  /** Pages that turned out to be text, taken out again. */
  onProse: (pages: ReadSheet[]) => void;
}

/** Two sheets at a time where there is a processor to spare for it. */
const READERS = (globalThis.navigator?.hardwareConcurrency ?? 1) >= 6 ? 2 : 1;

export function useReading(o: Options): ReadingState {
  const [failed, setFailed] = useState(false);
  const now = useRef(o);
  now.current = o;
  const running = useRef(false);
  const gone = useRef(false);
  const total = useRef(0);
  const left = o.sheets.filter((s) => s.unread).length;
  // Sheets that came in while others were being read join the round.
  total.current = left ? Math.max(total.current, left) : 0;

  useEffect(() => () => void (gone.current = true), []);
  // New files are a new chance; what failed may only have been the connection.
  useEffect(() => setFailed(false), [o.sheets.length]);
  useEffect(() => {
    if (!o.ready || !left || running.current || failed) return;
    running.current = true;
    const taken = new Set<number>();
    const next = (): Sheet | undefined => {
      if (gone.current) return undefined;
      const open = now.current.live.current.now.sheets.filter((s) => s.unread && !taken.has(s.id));
      return open.find((s) => s.id === now.current.current) ?? open[0];
    };
    const work = async (reader: Reader) => {
      for (let sheet = next(); sheet; sheet = next()) {
        const { id, src } = sheet;
        taken.add(id);
        const source = now.current.sources.get(src);
        const reading = source
          ? await greySheet(source, sheet)
              .then(reader.read)
              .catch(() => null)
          : null;
        const { live, learn, onProse } = now.current;
        const { sheets } = live.current.now;
        const its = sheets.find((s) => s.id === id);
        // Not one that somebody has already worked on, and not the last there is.
        if (its && reading?.prose && !its.labels.length && sheets.length > 1) {
          learn((all) => all.filter((s) => s.id !== id));
          const { src, page, w, h, matrix, image, printed } = its;
          const again = { src, page, w, h, matrix, image, printed, figs: '' };
          onProse([{ sheet: again, chars: Infinity }]);
        } else learn((all) => applyReading(all, id, reading));
      }
      reader.close();
    };
    void (async () => {
      try {
        // The second one finds the files in the cache, and is not worth starting
        // for a sheet or two.
        const first = await openReader();
        const more = READERS > 1 && left > 2 ? openReader().then(work, () => {}) : null;
        await Promise.all([work(first), more]);
      } catch {
        // Offline before the first scan, most likely. The sheets stay unread, so
        // the next visit tries again.
        setFailed(true);
      }
      running.current = false;
    })();
  }, [o.ready, left, failed]);

  return { left: failed ? 0 : left, total: total.current, failed: failed && left > 0 };
}
