import { memo, useState } from 'react';
import type { Ref } from 'preact';
import { activatable } from '../cardProps.ts';
import { Section } from '../Section.tsx';
import { asSign } from '../../logic/figures/typeSign.ts';
import { SIGN_DRAG, SignInput } from './Stage.tsx';
import type {
  FigureCheck,
  Placement,
  Queue,
  SignName,
  SignSource,
  UnknownRow,
} from '../../logic/figures/check.ts';
import type { FigStrings } from '../../figureText.ts';

export interface SignPaletteProps {
  t: FigStrings;
  source: SignSource;
  check: FigureCheck;
  /** What this sheet still needs, first in the list. */
  queue: Queue;
  /** The current sheet's name ("Fig. 2"), and any sheet's. */
  here: string;
  sheetName: (id: number) => string;
  armed: string | null;
  onArm: (sign: string) => void;
  onHot: (sign: string | null) => void;
  onSkip: (sign: string) => void;
  onRenumber: (from: string, to: string) => void;
  onJump: (at: Placement) => void;
  onDistribute: () => void;
  /** How many figures Distribute on all would fill; below two there is no "all". */
  allCount: number;
  onDistributeAll: () => void;
  inputRef: Ref<HTMLInputElement>;
}

const UNKNOWN_LBL = {
  description: 'gUnknown',
  claims: 'gUnknownClaims',
  list: 'gUnknownList',
  none: 'gUnknown',
} as const;

// ── THE SIGNS, AND THE CHECK ─────────────────────────────────────────────────
// One list does both jobs. What still has to go on a figure is what there is to
// pick from, and what is wrong stands above it — so "have I used them all" is
// answered by looking at the pane the drafter is working from anyway.
function SignPaletteImpl(p: SignPaletteProps) {
  const { t, check, queue, source } = p;
  const [filter, setFilter] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);

  const q = filter.trim().toLowerCase();
  const match = <T extends SignName>(rows: T[]): T[] =>
    q
      ? rows.filter((r) => r.sign.toLowerCase().startsWith(q) || r.term.toLowerCase().includes(q))
      : rows;

  const here = queue.described ? queue.signs : [];
  const inHere = new Set(here.map((s) => s.sign));
  const missing = check.missing.filter((s) => !inHere.has(s.sign));
  const done = check.total - check.missing.length;

  const enter = () => {
    // A sign as typed, whether the text knows it or not; otherwise the first
    // row the filter left over, so "hou⏎" picks the housing.
    const first = [here, missing, check.unknown, check.placed, check.skipped].flatMap(match)[0];
    const sign = asSign(filter) ?? first?.sign;
    if (!sign) return;
    p.onArm(sign);
    setFilter('');
  };

  const row = (r: SignName & { on?: Placement[] }, kind: 'todo' | 'placed' | 'bad' | 'skip') => (
    <div
      key={r.sign}
      className={`fig-row ${kind}${p.armed === r.sign ? ' armed' : ''}`}
      draggable
      onDragStart={(e) => e.dataTransfer?.setData(SIGN_DRAG, r.sign)}
      onMouseEnter={() => p.onHot(r.sign)}
      onMouseLeave={() => p.onHot(null)}
      aria-pressed={p.armed === r.sign}
      {...activatable(() => p.onArm(r.sign))}
    >
      {renaming === r.sign ? (
        <span onClick={(e) => e.stopPropagation()}>
          <SignInput
            t={t}
            sign={r.sign}
            style={{}}
            onDone={(to) => {
              setRenaming(null);
              if (to && to !== r.sign) p.onRenumber(r.sign, to);
            }}
          />
        </span>
      ) : (
        <span className="sign-n">{r.sign}</span>
      )}
      <span className="fig-term">{r.term}</span>
      {r.on?.map((at) => {
        const where = p.sheetName(at.sheet);
        const label = at.label === null ? `${where}: ${t.printed}` : t.goTo(r.sign, where);
        return (
          <button
            key={at.sheet}
            className={`fig-at${at.label === null ? ' printed' : ''}`}
            title={label}
            aria-label={label}
            onClick={(e) => {
              e.stopPropagation();
              p.onJump(at);
            }}
          >
            {where.replace(/^\D+ /, '')}
            {at.count > 1 && <small>×{at.count}</small>}
          </button>
        );
      })}
      {r.on ? (
        <button
          className="fig-act"
          title={t.renumber(r.sign)}
          aria-label={t.renumber(r.sign)}
          onClick={(e) => {
            e.stopPropagation();
            setRenaming(r.sign);
          }}
        >
          ✎
        </button>
      ) : (
        <button
          className="fig-act"
          title={(kind === 'skip' ? t.unskip : t.skip)(r.sign)}
          aria-label={(kind === 'skip' ? t.unskip : t.skip)(r.sign)}
          onClick={(e) => {
            e.stopPropagation();
            p.onSkip(r.sign);
          }}
        >
          {kind === 'skip' ? '↩' : '×'}
        </button>
      )}
    </div>
  );

  const badRow = (r: UnknownRow) => (
    <div key={r.sign}>
      {row(r, 'bad')}
      {r.now ? (
        <div className="fig-fix">
          {t.nowSign(r.now.sign)}
          <button className="restore-btn" onClick={() => r.now && p.onRenumber(r.sign, r.now.sign)}>
            {r.sign} → {r.now.sign}
          </button>
        </div>
      ) : (
        r.claimsOnly && <div className="fig-fix">{t.claimsOnly}</div>
      )}
    </div>
  );

  return (
    <div className="fig-signs">
      <div className="pane-hdr">
        <span className="pane-title">{t.signsLbl}</span>
      </div>
      <div className="fig-top">
        {source === 'none' ? (
          <p className="fig-note">{t.noText}</p>
        ) : (
          <>
            <div className="fig-progress" role="status">
              {check.missing.length ? t.progress(done, check.total) : `✓ ${t.allPlaced}`}
              <span className="fig-track">
                <span style={{ width: `${check.total ? (done / check.total) * 100 : 100}%` }} />
              </span>
            </div>
            {source !== 'description' && (
              <p className="fig-note">{source === 'claims' ? t.fromClaims : t.fromList}</p>
            )}
          </>
        )}
        {queue.signs.length > 0 && (
          <button className="fig-main-btn" onClick={p.onDistribute} title={t.distributeHint}>
            {t.distribute(queue.signs.length)}
          </button>
        )}
        {p.allCount > 1 && (
          <button className="file-btn" onClick={p.onDistributeAll} title={t.distributeAllHint}>
            {t.distributeAll(p.allCount)}
          </button>
        )}
        <input
          ref={p.inputRef}
          className="fig-type"
          value={filter}
          placeholder={t.typePh}
          title={t.typeHint}
          aria-label={t.typeHint}
          onInput={(e) => setFilter(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') enter();
            if (e.key === 'Escape') setFilter('');
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
        />
      </div>
      <div className="fig-list">
        <Section
          icon="⚠"
          label={t[UNKNOWN_LBL[source]]}
          color="var(--warn)"
          count={match(check.unknown).length}
        >
          {match(check.unknown).map(badRow)}
        </Section>
        <Section icon="◎" label={t.gHere(p.here)} color="var(--accent)" count={match(here).length}>
          {match(here).map((r) => row(r, 'todo'))}
        </Section>
        <Section
          icon="○"
          label={t.gMissing}
          color={queue.described ? undefined : 'var(--accent)'}
          count={match(missing).length}
        >
          {match(missing).map((r) => row(r, 'todo'))}
        </Section>
        <Section icon="✓" label={t.gPlaced} color="var(--ok)" count={match(check.placed).length}>
          {match(check.placed).map((r) => row(r, 'placed'))}
        </Section>
        <Section icon="–" label={t.gSkipped} count={match(check.skipped).length} defaultOpen={!!q}>
          {match(check.skipped).map((r) => row(r, 'skip'))}
        </Section>
      </div>
    </div>
  );
}

export const SignPalette = memo(SignPaletteImpl);
