import { memo } from 'react';
import {
  CAP,
  axisLine,
  labelBox,
  leaderGap,
  leaderLine,
  lineWidth,
} from '../../logic/figures/geometry.ts';
import { isLoose } from '../../logic/figures/model.ts';
import type { Pt } from '../../logic/figures/geometry.ts';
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

const at = (p: Pt) => `${p.x},${p.y}`;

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
  const arrow = l.axis && axisLine(l.axis, size);
  return (
    <g className={cls} data-label={ghost ? undefined : l.id}>
      {arrow && (
        <>
          {/* The arrow itself is too thin to take hold of. */}
          <path className="fl-axis" data-axis="" d={`M${l.axis?.map(at).join('L')}`} />
          <path
            className="fl-ink"
            d={`M${arrow.line.map(at).join('L')}`}
            strokeWidth={lineWidth(size)}
          />
          <polygon className="fl-head" points={arrow.head.map(at).join(' ')} />
        </>
      )}
      {l.leader !== 'none' &&
        l.tips.map((tip, i) => {
          const line = leaderLine(l.sign, l, size, tip, l.leader === 'arrow');
          if (!line) return null;
          const [from, c1, c2, end] = line.curve;
          return (
            <g key={i}>
              <path
                className="fl-ink"
                d={`M${at(from)}C${at(c1)} ${at(c2)} ${at(end)}`}
                strokeWidth={lineWidth(size)}
              />
              {line.head && <polygon className="fl-head" points={line.head.map(at).join(' ')} />}
            </g>
          );
        })}
      {l.sign && (
        <>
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
        </>
      )}
      {selected &&
        l.axis?.map((end, i) => (
          <circle className="fl-tip" key={`e${i}`} data-axis={i} cx={end.x} cy={end.y} r={r} />
        ))}
      {selected &&
        l.leader !== 'none' &&
        l.tips.map((tip, i) => (
          <circle className="fl-tip" key={i} data-tip={i} cx={tip.x} cy={tip.y} r={r} />
        ))}
    </g>
  );
}

export const LabelView = memo(LabelViewImpl);
