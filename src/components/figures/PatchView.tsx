import { memo } from 'react';
import { CAP } from '../../logic/figures/geometry.ts';
import { layoutPatch } from '../../logic/figures/relabel.ts';
import type { Box, Pt } from '../../logic/figures/geometry.ts';
import type { Patch } from '../../logic/figures/relabel.ts';

export interface PatchViewProps {
  patch: Patch;
  /** The figure numbers of its sheet. */
  figs: string;
  /** Screen pixels per sheet unit, for the handles. */
  zoom?: number;
  selected?: boolean;
}

export const corners = (b: Box): Pt[] => [
  { x: b.x0, y: b.y0 },
  { x: b.x1, y: b.y0 },
  { x: b.x1, y: b.y1 },
  { x: b.x0, y: b.y1 },
];

/** A white box glued over the drawing, from the same layout as in the PDF (overlay.ts). */
export const PatchView = memo(function PatchView(p: PatchViewProps) {
  const { box: b, at, size, turn, text } = layoutPatch(p.figs, p.patch);
  return (
    <g className={`fp${p.selected ? ' sel' : ''}`} data-patch={p.patch.id}>
      <rect x={b.x0} y={b.y0} width={b.x1 - b.x0} height={b.y1 - b.y0} />
      <text
        transform={`translate(${at.x} ${at.y}) rotate(${turn})`}
        y={(size * CAP) / 2}
        fontSize={size}
      >
        {text}
      </text>
      {p.selected &&
        corners(b).map((c, i) => (
          <circle
            className="fl-tip"
            key={i}
            data-corner={i}
            cx={c.x}
            cy={c.y}
            r={5 / (p.zoom ?? 1)}
          />
        ))}
    </g>
  );
});
