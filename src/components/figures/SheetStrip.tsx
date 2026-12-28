import { memo, useEffect, useMemo, useRef } from 'react';
import { sizeOn } from '../../logic/figures/autoPlace.ts';
import { layoutFlow } from '../../logic/figures/flow.ts';
import { renderSheet } from './engine.ts';
import { FlowView } from './FlowView.tsx';
import type { FigStrings } from '../../figureText.ts';
import type { Sheet } from '../../logic/figures/model.ts';
import type { FigSource } from './engine.ts';

const THUMB = 104;

/** Thumbnails are drawn one after the other: thirty at once would keep the
 *  sheet the drafter is waiting for at the back of the queue. */
let line: Promise<unknown> = Promise.resolve();

interface ThumbProps {
  t: FigStrings;
  sheet: Sheet;
  source: FigSource | undefined;
  name: string;
  /** Font size, for a flowchart. */
  size: number;
  active: boolean;
  /** Signs the text describes here that are still to be placed; null = unknown. */
  open: number | null;
  onOpen: (id: number) => void;
  onRemove: (id: number) => void;
}

const Thumb = memo(function Thumb(p: ThumbProps) {
  const { t, sheet, source, name, active, open } = p;
  const host = useRef<HTMLSpanElement | null>(null);
  const card = useRef<HTMLDivElement | null>(null);
  const flow = useMemo(
    () => sheet.flow && layoutFlow({ ...sheet, flow: sheet.flow }, sizeOn(sheet, p.size)),
    [sheet, p.size]
  );
  const marks = sheet.flow?.charts.flat().length ?? sheet.labels.length;

  useEffect(() => {
    const el = host.current;
    if (!el || !source) return;
    const abort = new AbortController();
    const draw = () => {
      const scale = (THUMB / sheet.w) * (window.devicePixelRatio || 1);
      line = line
        .then(() => (abort.signal.aborted ? null : renderSheet(source, sheet, scale, abort.signal)))
        .then((c) => c && el.replaceChildren(c))
        .catch(() => {});
    };
    if (typeof IntersectionObserver === 'undefined') {
      draw();
      return () => abort.abort();
    }
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      draw();
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
      abort.abort();
    };
    // Only the drawing counts here, not the labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, sheet.id]);

  useEffect(() => {
    if (active) card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <div className={`fig-thumb${active ? ' active' : ''}`} ref={card}>
      <button
        className="fig-thumb-open"
        onClick={() => p.onOpen(sheet.id)}
        aria-current={active}
        aria-label={name}
      >
        <span
          className="fig-thumb-pic"
          ref={host}
          style={{ aspectRatio: `${sheet.w} / ${sheet.h}` }}
        >
          {flow && (
            <svg viewBox={`0 0 ${sheet.w} ${sheet.h}`}>
              <FlowView layout={flow} />
            </svg>
          )}
        </span>
        <span className="fig-thumb-name">
          {name}
          <span className="fig-thumb-n">
            {open === 0 && sheet.labels.length > 0 ? '✓ ' : ''}
            {marks || ''}
          </span>
        </span>
      </button>
      <button
        className="fig-act"
        onClick={() => p.onRemove(sheet.id)}
        title={t.removeSheet(name)}
        aria-label={t.removeSheet(name)}
      >
        ×
      </button>
    </div>
  );
});

export interface SheetStripProps {
  t: FigStrings;
  sheets: Sheet[];
  sources: Map<string, FigSource>;
  size: number;
  current: number | null;
  sheetName: (id: number) => string;
  open: Map<number, number | null>;
  onOpen: (id: number) => void;
  onRemove: (id: number) => void;
  onAdd: () => void;
  onAddFlow: () => void;
}

/** The sheets, in the order they are exported. */
export const SheetStrip = memo(function SheetStrip(p: SheetStripProps) {
  return (
    <nav className="fig-strip" aria-label={p.t.sheetsLbl}>
      {p.sheets.map((s) => (
        <Thumb
          key={s.id}
          t={p.t}
          sheet={s}
          source={p.sources.get(s.src)}
          name={p.sheetName(s.id)}
          size={p.size}
          active={s.id === p.current}
          open={p.open.get(s.id) ?? null}
          onOpen={p.onOpen}
          onRemove={p.onRemove}
        />
      ))}
      <button className="file-btn" onClick={p.onAdd}>
        + {p.t.addMore}
      </button>
      <button className="file-btn" onClick={p.onAddFlow} title={p.t.addFlowHint}>
        + {p.t.addFlow}
      </button>
    </nav>
  );
});
