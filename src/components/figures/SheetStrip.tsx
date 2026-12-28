import { memo, useEffect, useRef } from 'react';
import { activatable } from '../cardProps.ts';
import { SheetPic, useSheetDrag } from './SheetPic.tsx';
import type { FigStrings } from '../../figureText.ts';
import type { Sheet } from '../../logic/figures/model.ts';
import type { FigSource } from './engine.ts';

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
  const { t, sheet, name, active, open } = p;
  const card = useRef<HTMLDivElement | null>(null);
  const marks = sheet.flow?.charts.flat().length ?? sheet.labels.filter((l) => l.sign).length;

  useEffect(() => {
    if (active) card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <div className={`fig-thumb${active ? ' active' : ''}`} ref={card}>
      {/* Not a <button>: Firefox starts no drag from one. */}
      <div
        className="fig-thumb-open"
        aria-current={active}
        aria-label={name}
        {...activatable(() => p.onOpen(sheet.id))}
      >
        <SheetPic sheet={sheet} source={p.source} size={p.size} width={104} />
        <span className="fig-thumb-name">
          {name}
          <span className="fig-thumb-n">
            {open === 0 && sheet.labels.length > 0 ? '✓ ' : ''}
            {marks || ''}
          </span>
        </span>
      </div>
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
  onMove: (id: number, before: number | null) => void;
  /** Sheets left out, and the way to all of them. */
  left: number;
  onPages: () => void;
  onAdd: () => void;
  onAddFlow: () => void;
}

/** The sheets, in the order they are exported. */
export const SheetStrip = memo(function SheetStrip(p: SheetStripProps) {
  const { t } = p;
  const ids = p.sheets.map((s) => s.id);
  const drag = useSheetDrag(ids, p.onMove, true);
  return (
    <nav className="fig-strip" aria-label={t.sheetsLbl}>
      <button className="file-btn" onClick={p.onPages} title={t.pagesHint}>
        {t.pagesOpen}
        {p.left > 0 && <small> {t.pagesLeft(p.left)}</small>}
      </button>
      {p.sheets.map((s) => (
        <div key={s.id} {...drag(s.id)}>
          <Thumb
            t={t}
            sheet={s}
            source={p.sources.get(s.src)}
            name={p.sheetName(s.id)}
            size={p.size}
            active={s.id === p.current}
            open={p.open.get(s.id) ?? null}
            onOpen={p.onOpen}
            onRemove={p.onRemove}
          />
        </div>
      ))}
      <button className="file-btn" onClick={p.onAdd}>
        + {t.addMore}
      </button>
      <button className="file-btn" onClick={p.onAddFlow} title={t.addFlowHint}>
        + {t.addFlow}
      </button>
    </nav>
  );
});
