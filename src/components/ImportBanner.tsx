import type { BannerWarning, IOReport } from '../hooks/useDocumentIO.ts';
import type { Strings } from '../i18n.ts';

// Result line shown after an import or an export — and, with a bare messageKey,
// any other one-line report App has to make (a full localStorage).
//
// The import fills both buffers without a confirm step, so this is what makes a
// wrong guess visible and reversible: it states what was detected, warns when a
// heading was missing or claim numbers had to be reconstructed, and offers a
// one-step undo back to the previous buffers.
export interface ImportBannerProps {
  report: IOReport | null;
  t: Strings;
  /** Omitted when there is nothing to undo. */
  onUndo?: (() => void) | null;
  onDismiss: () => void;
}

export function ImportBanner({ report, t, onUndo, onDismiss }: ImportBannerProps) {
  if (!report) return null;
  const { kind, descChars, claimsChars, lang, warnings = [], messageKey, messageArg } = report;

  // Messages are stored as keys and resolved here, so they always render in the
  // language that is active now — including the one the import itself just set.
  //
  // The cast is narrow and unavoidable: `t[key]` is a union of every string and
  // every formatter in the table, and this banner's contract is that a key it
  // stores is either a plain string or a formatter of one argument. Nothing
  // short of a cast can say "this particular key's formatter takes this arg".
  const str = (key: keyof Strings, arg?: BannerWarning['arg']): string => {
    const v = t[key] as string | ((a?: BannerWarning['arg']) => string);
    return typeof v === 'function' ? v(arg) : v;
  };

  return (
    <div className={`imp-banner imp-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span className="imp-main">
        {/* A message key means "this is a stated result" (an import that failed,
            an export that could not be verified). Only a report WITHOUT one is
            the successful-import summary, which is the only thing that has
            character counts to show. */}
        {messageKey ? (
          <strong>{str(messageKey, messageArg)}</strong>
        ) : (
          <>
            <strong>{t.impDone}</strong>
            <span className="imp-sep">·</span>
            <span className="imp-lang">{lang?.toUpperCase()}</span>
            <span className="imp-sep">·</span>
            <span>{t.impDesc(descChars ?? 0)}</span>
            <span className="imp-sep">·</span>
            <span>{t.impClaims(claimsChars ?? 0)}</span>
          </>
        )}
      </span>
      {warnings.length > 0 && (
        <span className="imp-warnings">
          {warnings.map((w, i) => (
            <span key={i}>⚠ {str(w.key, w.arg)}</span>
          ))}
        </span>
      )}
      <span className="imp-actions">
        {onUndo && (
          <button className="restore-btn" onClick={onUndo}>
            ↩ {t.impUndo}
          </button>
        )}
        <button className="imp-x" onClick={onDismiss} aria-label={t.dismiss}>
          ×
        </button>
      </span>
    </div>
  );
}
