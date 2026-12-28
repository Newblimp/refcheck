import { memo } from 'react';
import { lineWidth } from '../../logic/figures/geometry.ts';
import type { FlowLayout, Word } from '../../logic/figures/flow.ts';
import type { Pt } from '../../logic/figures/geometry.ts';

const at = (p: Pt) => `${p.x},${p.y}`;

export interface FlowViewProps {
  layout: FlowLayout;
  /** The step being edited; its box is marked. */
  active?: number | null;
}

/** The flowcharts of a sheet, from the same layout as its page in the PDF (overlay.ts). */
export const FlowView = memo(function FlowView({ layout: l, active }: FlowViewProps) {
  const word = (w: Word) => (
    <text x={w.x} y={w.y}>
      {w.text}
    </text>
  );
  return (
    <g className="flow" fontSize={l.size} strokeWidth={lineWidth(l.size)}>
      {l.boxes.map(({ id, box: b, sign }) => (
        <g key={id} data-step={id} className={id === active ? 'on' : ''}>
          <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} />
          {word(sign)}
        </g>
      ))}
      {/* One path, as in the PDF: some of them share a stretch. */}
      <path d={l.links.map((path) => `M${path.map(at).join('L')}`).join('')} />
      {l.heads.map((head, i) => (
        <polygon key={i} points={head.map(at).join(' ')} />
      ))}
      {l.captions.map((c, i) => (
        <g key={i} fontSize={c.size}>
          {word(c)}
        </g>
      ))}
    </g>
  );
});
