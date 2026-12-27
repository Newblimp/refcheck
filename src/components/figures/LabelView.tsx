import { memo } from 'react';
import {
  CAP,
  arrowHead,
  labelBox,
  leaderGap,
  leaderStart,
  lineWidth,
} from '../../logic/figures/geometry.ts';
import { isLoose } from '../../logic/figures/model.ts';
import type { FigLabel } from '../../logic/figures/model.ts';

export interface LabelViewProps {
  label: FigLabel;
  /** Font size on this sheet, in sheet units. */
  size: number;
  /** Screen pixels per sheet unit — the handles keep their size on screen. */
  zoom: number;
  selected?: boolean;
  /** Its row is being pointed at in the list. */
  hot?: boolean;
  /** Not in the text. */
  bad?: boolean;
  /** A preview of what a click would do, not a label yet. */
  ghost?: boolean;
}

// ── ONE SIGN ON A FIGURE ─────────────────────────────────────────────────────
// The black parts are drawn from the same geometry as the PDF (overlay.ts); the
// coloured ones — frame, handles — are the editor's and never leave it.
//
// Memoized on the label's identity: while one is dragged, the others keep
// theirs, so a move redraws a single <g> however many signs the sheet has.
function LabelViewImpl({ label: l, size, zoom, selected, hot, bad, ghost }: LabelViewProps) {
  const box = labelBox(l.sign, l, size, leaderGap(size));
  const loose = isLoose(l) && !ghost;
  const cls = [
    'fl',
    selected && 'sel',
    hot && 'hot',
    bad && 'bad',
    ghost && 'ghost',
    loose && 'loose',
  ]
    .filter(Boolean)
    .join(' ');
  const r = 5 / zoom;
  return (
    <g className={cls} data-label={ghost ? undefined : l.id}>
      {l.leader !== 'none' &&
        l.tips.map((tip, i) => {
          const from = leaderStart(l.sign, l, size, tip);
          if (!from) return null;
          const head = l.leader === 'arrow' ? arrowHead(from, tip, size) : null;
          const end = head
            ? { x: (head[1].x + head[2].x) / 2, y: (head[1].y + head[2].y) / 2 }
            : tip;
          return (
            <g key={i}>
              <line
                className="fl-ink"
                x1={from.x}
                y1={from.y}
                x2={end.x}
                y2={end.y}
                strokeWidth={lineWidth(size)}
              />
              {head && (
                <polygon className="fl-head" points={head.map((p) => `${p.x},${p.y}`).join(' ')} />
              )}
            </g>
          );
        })}
      <rect
        className="fl-box"
        x={box.x0}
        y={box.y0}
        width={box.x1 - box.x0}
        height={box.y1 - box.y0}
        rx={size * 0.15}
      />
      <text x={l.x} y={l.y + (size * CAP) / 2} fontSize={size}>
        {l.sign}
      </text>
      {!ghost && (
        // Pull from here to an element: a leader line from the number's side.
        <circle className="fl-link" data-link="" cx={l.x} cy={box.y1 + r} r={r} />
      )}
      {selected &&
        l.leader !== 'none' &&
        l.tips.map((tip, i) => (
          <circle className="fl-tip" key={i} data-tip={i} cx={tip.x} cy={tip.y} r={r} />
        ))}
    </g>
  );
}

export const LabelView = memo(LabelViewImpl);
