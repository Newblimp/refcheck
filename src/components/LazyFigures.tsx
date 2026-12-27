import { useEffect, useState } from 'react';
import type { FunctionComponent } from 'preact';
import type { FiguresProps } from './figures/Figures.tsx';

type Loaded = FunctionComponent<FiguresProps> | null;

// The figure editor, deferred the way the help screen is (see LazyHelpDialog for
// the two rules it follows) — with its strings, its stylesheet and everything
// under logic/figures. The two PDF libraries are chunks further down still:
// Figures loads PDF.js for the first PDF and pdf-lib for the export.

let loaded: Loaded = null;
let pending: Promise<NonNullable<Loaded>> | null = null;

/** Start the fetch without rendering anything (hover/focus on the button). */
export const preloadFigures = () =>
  (pending ??= import('./figures/Figures.tsx').then((m) => (loaded = m.Figures)));

export function LazyFigures(props: FiguresProps) {
  // The thunk is required: a component IS a function, and useState would call a
  // bare one as a lazy initializer, with no props.
  const [Comp, setComp] = useState(() => loaded);

  useEffect(() => {
    if (Comp) return;
    let alive = true;
    preloadFigures().then((C) => alive && setComp(() => C));
    return () => {
      alive = false;
    };
  }, [Comp]);

  return Comp ? <Comp {...props} /> : null;
}
