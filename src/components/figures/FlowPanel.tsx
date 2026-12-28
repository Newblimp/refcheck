import { useEffect, useRef, useState } from 'react';
import {
  PER_SHEET,
  addSigns,
  chartFigs,
  follows,
  hosts,
  insertAfter,
  isRoman,
  parseAfter,
  removeStep,
  setAfter,
  setSign,
  stepSigns,
} from '../../logic/figures/flow.ts';
import { asSign } from '../../logic/figures/typeSign.ts';
import type { Flow, Step } from '../../logic/figures/flow.ts';
import type { FigStrings } from '../../figureText.ts';

export type StepChange = (steps: Step[], newId: () => number) => Step[];

export interface FlowPanelProps {
  t: FigStrings;
  flow: Flow;
  /** The figure numbers of the sheet. */
  figs: string;
  /** What the text calls a sign. */
  names: Map<string, string>;
  /** Numerals on the figures that the text does not have. */
  bad: Set<string>;
  /** Steps of the text that are on no figure yet. */
  open: string[];
  /** The steps do not fit at the size chosen. */
  crowded: boolean;
  /** The step to go to; a new object each time. */
  focus: { id: number } | null;
  /** The step being edited, or null. */
  onActive: (id: number | null) => void;
  /** Change the steps of the flowchart with this place on the sheet. */
  onEdit: (chart: number, change: StepChange) => void;
  onArrows: (arrows: boolean) => void;
  /** Put a second flowchart on the sheet. */
  onAddChart: () => void;
  onRemoveChart: (chart: number) => void;
}

const twiceIn = (signs: string[]) => signs.filter((s, i) => signs.indexOf(s) !== i);

// ── THE STEPS OF A METHOD ────────────────────────────────────────────────────
// One row per box: its numeral, and which step it follows. Both are filled in by
// themselves — the numerals count on, a step follows the one above it — so a plain
// sequence takes no typing at all, and a branch or a repetition one field. The rows of
// sub-steps are set in below the step whose box they stand in.
export function FlowPanel(p: FlowPanelProps) {
  const { t, flow } = p;
  const { charts } = flow;
  const list = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (p.focus)
      list.current
        ?.querySelector<HTMLInputElement>(`[data-row="${p.focus.id}"] .flow-after`)
        ?.focus();
  }, [p.focus]);

  const signs = charts.map(stepSigns);
  const unknown = [...new Set(signs.flat())].filter((s) => p.bad.has(s));
  // The same step in both flowcharts is one step shown twice, and fine.
  const twice = [...new Set(signs.flatMap(twiceIn))];
  const notes = [
    ...(p.crowded ? [t.flowCrowded] : []),
    ...(twice.length ? [t.flowTwice(twice)] : []),
    ...(unknown.length ? [t.flowUnknown(unknown)] : []),
  ];
  const figs = chartFigs(p.figs, charts.length);

  return (
    <div className="fig-signs">
      <div className="pane-hdr">
        <span className="pane-title">{t.flowLbl}</span>
      </div>
      <div className="fig-top">
        <p className="fig-note">{t.flowHow}</p>
        <div className="flow-join">
          {t.flowJoin}
          <div className="pill-toggle" role="group" aria-label={t.flowJoin}>
            {([true, false] as const).map((arrows) => (
              <button
                key={String(arrows)}
                className={flow.arrows === arrows ? 'active' : ''}
                aria-pressed={flow.arrows === arrows}
                onClick={() => p.onArrows(arrows)}
              >
                {arrows ? t.flowArrows : t.flowLines}
              </button>
            ))}
          </div>
        </div>
        {notes.length > 0 && (
          <div className="flow-notes" role="status">
            {notes.map((x) => (
              <p key={x}>⚠ {x}</p>
            ))}
          </div>
        )}
      </div>
      <div className="fig-list" ref={list}>
        {charts.map((steps, i) => {
          const fig = figs[i] ? t.fig(figs[i]) : t.flowNth(i + 1);
          return (
            <section key={i} className="flow-chart" aria-label={fig}>
              {charts.length > 1 && (
                <div className="flow-title">
                  {fig}
                  <button
                    className="fig-act"
                    title={t.flowRemoveChart(fig)}
                    aria-label={t.flowRemoveChart(fig)}
                    onClick={() => p.onRemoveChart(i)}
                  >
                    ×
                  </button>
                </div>
              )}
              <Steps {...p} steps={steps} onEdit={(change) => p.onEdit(i, change)} />
            </section>
          );
        })}
        {charts.length < PER_SHEET && (
          <button className="file-btn" title={t.flowSecondHint} onClick={p.onAddChart}>
            + {t.flowSecond}
          </button>
        )}
      </div>
    </div>
  );
}

type StepsProps = Pick<FlowPanelProps, 't' | 'names' | 'bad' | 'open' | 'onActive'> & {
  steps: Step[];
  onEdit: (change: StepChange) => void;
};

/** The steps of one flowchart. */
function Steps({ t, steps, names, bad, open, onActive, onEdit }: StepsProps) {
  const signs = stepSigns(steps);
  const twice = twiceIn(signs);
  const signOf = new Map(steps.map((s, i) => [s.id, signs[i] ?? '']));
  const before = follows(steps).map((ids) => ids.map((id) => signOf.get(id)).join(', ') || '–');
  const host = hosts(steps);
  const add = (after: number | null, sub?: boolean) =>
    onEdit((all, newId) => insertAfter(all, after, [sub ? { id: newId(), sub } : { id: newId() }]));
  const take = () => onEdit((all, newId) => addSigns(all, open, newId));
  /** What the next sub-step of a step will be called. */
  const nextIn = (id: number) => {
    const more = insertAfter(steps, id, [{ id: 0, sub: true }]);
    return stepSigns(more)[more.findIndex((s) => !s.id)] ?? '';
  };
  const last = steps[host.lastIndexOf(null)];

  return (
    <ol className="flow-steps">
      <li className="flow-step flow-head" aria-hidden="true">
        <span>{t.flowStep}</span>
        <span>{t.flowAfter}</span>
      </li>
      {steps.map((s, i) => {
        const sign = signs[i] ?? '';
        return (
          <li
            key={s.id}
            data-row={s.id}
            className={s.sub ? 'flow-step sub' : 'flow-step'}
            onFocusCapture={() => onActive(s.id)}
            onBlurCapture={() => onActive(null)}
          >
            <Field
              className={bad.has(sign) || twice.includes(sign) ? 'flow-sign bad' : 'flow-sign'}
              value={sign}
              label={t.flowSign(sign)}
              hint={t.flowSignHint}
              valid={(v) => !v.trim() || !!asNumeral(v)}
              onChange={(v) => onEdit((all) => setSign(all, s.id, asNumeral(v)))}
            />
            <Field
              className="flow-after"
              value={s.after ? (before[i] ?? '') : ''}
              // What it follows without anybody saying so.
              placeholder={before[i]}
              label={t.flowAfterAria(sign)}
              hint={t.flowAfterHint}
              valid={(v) => parseAfter(steps, s.id, v) !== undefined}
              onChange={(v) =>
                onEdit((all) => setAfter(all, s.id, parseAfter(all, s.id, v) ?? null))
              }
            />
            <span className="fig-term">{names.get(sign)}</span>
            {!s.sub && (
              <button
                className="fig-act flow-in"
                title={t.flowInto(sign, nextIn(s.id))}
                aria-label={t.flowInto(sign, nextIn(s.id))}
                onClick={() => add(s.id, true)}
              >
                ↳
              </button>
            )}
            <button
              className="fig-act"
              title={t.flowInsert(sign)}
              aria-label={t.flowInsert(sign)}
              onClick={() => add(s.id, s.sub)}
            >
              +
            </button>
            {(s.sub || host.indexOf(null) !== host.lastIndexOf(null)) && (
              <button
                className="fig-act"
                title={host.includes(i) ? t.flowRemoveAll(sign) : t.flowRemove(sign)}
                aria-label={t.flowRemove(sign)}
                onClick={() => onEdit((all) => removeStep(all, s.id))}
              >
                ×
              </button>
            )}
          </li>
        );
      })}
      <li className="flow-more">
        {/* Keeps the focus, so that Enter goes on adding. */}
        <button className="file-btn" onClick={() => add(null)}>
          + {t.flowAdd}
        </button>
        {last && (
          <button className="file-btn" title={t.flowSubHint} onClick={() => add(null, true)}>
            + {t.flowSub(nextIn(last.id))}
          </button>
        )}
        {open.length > 0 && (
          <button className="file-btn" title={t.flowTakeHint} onClick={take}>
            {t.flowTake(open)}
          </button>
        )}
      </li>
    </ol>
  );
}

/** What was typed as a numeral; "iv" will do for IV. */
function asNumeral(raw: string): string | null {
  const roman = raw.trim().toUpperCase();
  return isRoman(roman) ? roman : asSign(raw);
}

interface FieldProps {
  className: string;
  value: string;
  placeholder?: string;
  label: string;
  hint: string;
  valid: (v: string) => boolean;
  onChange: (v: string) => void;
}

/** A short field that takes effect when it is left, as a half-typed "I" on the way to
 *  "IV" would turn the chart over. What makes no sense is marked, and not kept. */
function Field({ className, value, placeholder, label, hint, valid, onChange }: FieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const dropped = useRef(false);
  const own = draft ?? value;
  return (
    <input
      className={className}
      value={own}
      placeholder={placeholder}
      title={hint}
      aria-label={label}
      aria-invalid={!valid(own)}
      onInput={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        if (draft !== null && !dropped.current && draft.trim() !== value && valid(draft))
          onChange(draft);
        dropped.current = false;
        setDraft(null);
      }}
      onKeyDown={(e) => {
        dropped.current = e.key === 'Escape';
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}
