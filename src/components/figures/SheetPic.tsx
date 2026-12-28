import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX } from 'preact';
import { sizeOn } from '../../logic/figures/autoPlace.ts';
import { layoutFlow } from '../../logic/figures/flow.ts';
import { renderSheet } from './engine.ts';
import { FlowView } from './FlowView.tsx';
import { PatchView } from './PatchView.tsx';
import type { Sheet } from '../../logic/figures/model.ts';
import type { FigSource } from './engine.ts';

/** Small pictures are drawn one after the other: thirty at once would keep the
 *  sheet the drafter is waiting for at the back of the queue. */
let line: Promise<unknown> = Promise.resolve();

export interface SheetPicProps {
  sheet: Sheet;
  source: FigSource | undefined;
  /** Font size, for a flowchart. */
  size: number;
  /** On screen, in pixels. */
  width: number;
}

/** A sheet as a small picture, drawn once it scrolls into view. */
export function SheetPic({ sheet, source, size, width }: SheetPicProps) {
  const host = useRef<HTMLSpanElement | null>(null);
  const flow = useMemo(
    () => sheet.flow && layoutFlow({ ...sheet, flow: sheet.flow }, sizeOn(sheet, size)),
    [sheet, size]
  );

  useEffect(() => {
    const el = host.current;
    if (!el || !source) return;
    const abort = new AbortController();
    const draw = () => {
      const scale = (width / sheet.w) * (window.devicePixelRatio || 1);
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

  return (
    <span className="fig-thumb-pic" style={{ aspectRatio: `${sheet.w} / ${sheet.h}` }}>
      <span ref={host} />
      {(flow || !!sheet.patches?.length) && (
        <svg viewBox={`0 0 ${sheet.w} ${sheet.h}`}>
          {flow && <FlowView layout={flow} />}
          {sheet.patches?.map((p) => (
            <PatchView key={p.id} patch={p} figs={sheet.figs} />
          ))}
        </svg>
      )}
    </span>
  );
}

// ── Dragging sheets into another order ───────────────────────────────────────

const PAGE_DRAG = 'text/x-refsheet';

/**
 * What makes the box around a sheet something to drag, and to drop another beside.
 * `ids` are the sheets as shown; `down` when they stand below each other.
 */
export function useSheetDrag(
  ids: number[],
  onMove: (id: number, before: number | null) => void,
  down = false
): (id: number) => Omit<JSX.HTMLAttributes<HTMLElement>, 'ref'> {
  const [over, setOver] = useState<{ id: number; after: boolean } | null>(null);
  const side = (e: DragEvent): boolean => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return down ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
  };
  return (id) => ({
    draggable: true,
    className: `fig-drag${over?.id === id ? (over.after ? ' after' : ' before') : ''}`,
    onDragStart: (e) => {
      e.dataTransfer?.setData(PAGE_DRAG, String(id));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (e) => {
      if (!e.dataTransfer?.types.includes(PAGE_DRAG)) return;
      e.preventDefault();
      const after = side(e);
      if (over?.id !== id || over.after !== after) setOver({ id, after });
    },
    onDragLeave: (e) => {
      if (!(e.currentTarget as Node).contains(e.relatedTarget as Node | null)) setOver(null);
    },
    onDragEnd: () => setOver(null),
    onDrop: (e) => {
      const moved = Number(e.dataTransfer?.getData(PAGE_DRAG));
      setOver(null);
      if (!moved) return;
      e.preventDefault();
      const before = side(e) ? (ids[ids.indexOf(id) + 1] ?? null) : id;
      if (moved !== id && moved !== before) onMove(moved, before);
    },
  });
}
