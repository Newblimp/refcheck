import { useEffect, useMemo, useRef, useState } from 'react';
import { renumberFigs } from '../../logic/figures/model.ts';
import { activatable } from '../cardProps.ts';
import { SheetPic, useSheetDrag } from './SheetPic.tsx';
import type { FigStrings } from '../../figureText.ts';
import type { FigDoc, Sheet } from '../../logic/figures/model.ts';
import type { FigSource } from './engine.ts';

export interface PagesProps {
  t: FigStrings;
  /** With the pages that were left out. */
  doc: FigDoc;
  sources: Map<string, FigSource>;
  sheetName: (id: number) => string;
  /** Numbers are still being read off the drawings. */
  reading: boolean;
  onOff: (ids: number[], off: boolean) => void;
  onMove: (id: number, before: number | null) => void;
  onRenumber: () => void;
  onForget: () => void;
  onOpen: (id: number) => void;
  onAdd: () => void;
  onExport: () => void;
  onClose: () => void;
  busy: boolean;
}

const numbers = (d: FigDoc) => d.sheets.map((s) => s.figs).join('|');

// ── THE PAGES OF THE PDF ─────────────────────────────────────────────────────
// Every page of every file, side by side: which of them go into the PDF, and in
// which order. A page left out stays where it is, so it can be taken back in; what
// is placed on the pages is not touched by any of this.
export function Pages(p: PagesProps) {
  const { t, doc, sources } = p;
  const [hide, setHide] = useState(false);
  const shown = hide ? doc.sheets.filter((s) => !s.off) : doc.sheets;
  const kept = doc.sheets.filter((s) => !s.off);
  const left = doc.sheets.length - kept.length;
  const drag = useSheetDrag(
    shown.map((s) => s.id),
    p.onMove
  );
  const disorder = useMemo(() => numbers(renumberFigs(doc)) !== numbers(doc), [doc]);

  // A page moved by key keeps the focus, whatever moving it in the document does.
  const grid = useRef<HTMLOListElement | null>(null);
  const focus = useRef<number | null>(null);
  const cards = () => [...(grid.current?.querySelectorAll<HTMLElement>('.fig-card-pic') ?? [])];
  useEffect(() => {
    const at = shown.findIndex((s) => s.id === focus.current);
    if (at >= 0) cards()[at]?.focus();
    focus.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.sheets]);

  /** One place on among the pages that are in, past any that were left out. */
  const step = (sheet: Sheet, by: 1 | -1) => {
    const { sheets } = doc;
    let to = sheets.indexOf(sheet) + by;
    while (sheets[to]?.off) to += by;
    if (sheets[to]) p.onMove(sheet.id, sheets[by > 0 ? to + 1 : to]?.id ?? null);
  };
  const onKey = (e: KeyboardEvent, i: number, sheet: Sheet) => {
    const all = cards();
    const perRow = all.filter((c) => c.offsetTop === all[0]?.offsetTop).length;
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: perRow, ArrowUp: -perRow }[e.key];
    if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.shiftKey) return all[i + by]?.focus();
    focus.current = sheet.id;
    step(sheet, by > 0 ? 1 : -1);
  };

  const pdfs = [...new Set(doc.sheets.filter((s) => !s.image && !s.flow).map((s) => s.src))];
  const from = (s: Sheet) => {
    const name = sources.get(s.src)?.name ?? '';
    return s.flow ? t.addFlow : s.image ? name : `${name} · ${s.page + 1}`;
  };

  return (
    <main className="fig-pages">
      <div className="fig-tools">
        <strong>{t.pagesTitle}</strong>
        <span className="fig-note" role="status">
          {t.pagesCount(kept.length, doc.sheets.length)}
        </span>
        <div className="spacer" />
        <button className="file-btn" onClick={p.onAdd}>
          + {t.addMore}
        </button>
        <button className="file-btn" onClick={p.onExport} disabled={p.busy || !kept.length}>
          {t.export}
        </button>
        <button className="fig-main-btn" onClick={p.onClose}>
          {t.pagesDone}
        </button>
      </div>
      {pdfs.length > 0 && (
        <div className="fig-tools">
          {pdfs.map((src) => {
            const its = doc.sheets.filter((s) => s.src === src);
            const on = its.filter((s) => !s.off).length;
            const name = sources.get(src)?.name ?? '';
            return (
              <button
                key={src}
                className="fig-row fig-file"
                aria-pressed={on === its.length ? true : on ? 'mixed' : false}
                title={on === its.length ? t.pagesNone(name) : t.pagesAll(name)}
                onClick={() =>
                  p.onOff(
                    its.map((s) => s.id),
                    on === its.length
                  )
                }
              >
                <span className="fig-check" aria-hidden="true" />
                <span className="fig-term">{name}</span>
                <span>
                  {on}/{its.length}
                </span>
              </button>
            );
          })}
          {left > 0 && (
            <>
              <button className="fig-all" aria-pressed={hide} onClick={() => setHide(!hide)}>
                {t.pagesHide(left)}
              </button>
              <button className="fig-all" onClick={p.onForget} title={t.pagesForgetHint}>
                {t.pagesForget(left)}
              </button>
            </>
          )}
        </div>
      )}
      {disorder && (
        <div className="fig-tools">
          <span>ⓘ {t.disorder}</span>
          <button
            className="restore-btn"
            onClick={p.onRenumber}
            disabled={p.reading}
            title={p.reading ? t.renumberWait : t.renumberFigsHint}
          >
            {t.renumberFigs}
          </button>
        </div>
      )}
      <ol className="fig-grid" ref={grid} aria-label={t.sheetsLbl}>
        {shown.map((s, i) => {
          const name = s.off && !s.figs ? t.pagesOff : p.sheetName(s.id);
          const { onKeyDown, ...press } = activatable(() => p.onOff([s.id], !s.off));
          const { className, ...drags } = drag(s.id);
          return (
            <li key={s.id} {...drags} className={`${className} fig-card${s.off ? ' off' : ''}`}>
              <div
                className="fig-card-pic fig-row"
                aria-pressed={!s.off}
                aria-label={`${name}, ${from(s)}`}
                {...press}
                onKeyDown={(e) => {
                  onKey(e, i, s);
                  onKeyDown(e);
                }}
              >
                <SheetPic sheet={s} source={sources.get(s.src)} size={doc.size} width={168} />
                <span className="fig-check" aria-hidden="true" />
              </div>
              <div className="fig-card-name">
                {s.off ? (
                  <span>{t.pagesOff}</span>
                ) : (
                  <button className="restore-btn" onClick={() => p.onOpen(s.id)} title={t.pagesGo}>
                    {name}
                  </button>
                )}
                {!s.off && (
                  <span className="fig-group">
                    <button
                      onClick={() => step(s, -1)}
                      disabled={s === kept[0]}
                      title={t.pagesEarlier}
                      aria-label={`${t.pagesEarlier}: ${name}`}
                    >
                      ←
                    </button>
                    <button
                      onClick={() => step(s, 1)}
                      disabled={s === kept[kept.length - 1]}
                      title={t.pagesLater}
                      aria-label={`${t.pagesLater}: ${name}`}
                    >
                      →
                    </button>
                  </span>
                )}
              </div>
              <small title={from(s)}>{from(s)}</small>
            </li>
          );
        })}
      </ol>
      <div className="fig-hint">
        <span>{t.pagesHow}</span>
        <span className="fig-more">{t.pagesKeys}</span>
      </div>
    </main>
  );
}
