import { useCallback, useRef, useState } from 'react';
import { fileKind, wordExt } from '../logic/fileKind.ts';
import { download } from './download.ts';
import { useFileDrop } from './useFileDrop.ts';
import type { ExportResult, ImportResult, RefListStatus } from '../logic/importDoc.ts';
import type { Lang } from '../logic/constants.ts';
import type { ExportDiffSummary, RenumberedClaim, Strings } from '../i18n.ts';

// ── useDocumentIO ────────────────────────────────────────────────────────────
// The whole .docx round trip: picking or dropping a file, reading it into the
// buffers, undoing that, and writing the buffers back out again.
//
// Nothing in it renders, so it lives apart from App: the flow can be reasoned
// about without mounting the app, and App is left holding state and wiring.
//
// The hook does NOT own the buffers. It reads them through `buffers` and writes
// through `apply`, so App keeps deciding what a load means for the rest of its
// state (clearing the focused error, for instance). The banner text is returned
// as i18n KEYS rather than resolved strings: an import may have just switched
// the language, and resolving at render time also keeps an open banner correct
// if the user toggles EN/DE afterwards.

// The .docx pipeline (and fflate with it) is loaded on demand — most sessions
// paste text and never touch it, so it does not belong in the initial bundle.
// The service worker precaches every emitted chunk, so this still resolves
// offline for a user who imports for the first time with no connection.
const loadDocIO = () => import('../logic/importDoc.ts');

// Why an edited reference list was left out of the export, per refListWritable.
const REF_SKIPPED: Partial<Record<RefListStatus, keyof Strings>> = {
  noSection: 'expRefNoSection',
  table: 'expRefTable',
};

const MIME = {
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.docm': 'application/vnd.ms-word.document.macroEnabled.12',
};

/** The three buffers this hook reads and writes. */
export interface IOBuffers {
  description: string;
  claims: string;
  refList: string;
}

/** One extra line under the banner's headline. */
export interface BannerWarning {
  key: keyof Strings;
  /** Argument for the i18n formatter, when it takes one. */
  arg?: number | ExportDiffSummary | RenumberedClaim;
}

/**
 * What the import/export banner should say.
 *
 * Deliberately one shape with optional fields rather than a union: the banner
 * renders whichever parts are present, and an import summary and an error
 * report differ by which fields are filled rather than by kind alone (a `warn`
 * is either).
 */
export interface IOReport {
  kind: 'ok' | 'warn' | 'error';
  /** i18n key naming what happened; absent for a plain import summary. */
  messageKey?: keyof Strings;
  messageArg?: BannerWarning['arg'];
  descChars?: number;
  claimsChars?: number;
  lang?: Lang;
  warnings?: BannerWarning[];
}

export interface DocumentIOOpts {
  /** Resolved i18n strings (for the confirm dialogs only). */
  t: Strings;
  lang: Lang;
  buffers: IOBuffers;
  /** Load a document (or an undo) into App. */
  apply: (next: IOBuffers & { lang: Lang }) => void;
  /** PDFs and pictures belong to the figure editor, whichever way they came in. */
  onFigures: (files: File[]) => void;
}

export function useDocumentIO({ t, lang, buffers, apply, onFigures }: DocumentIOOpts) {
  // The parsed source document plus the paragraph provenance round-trip export
  // needs. Deliberately NOT persisted — a 200 KB document would blow the
  // localStorage quota alongside the text buffers — so a refresh keeps the text
  // but drops round-trip export.
  const [imported, setImported] = useState<ImportResult | null>(null);
  const [report, setReport] = useState<IOReport | null>(null);
  /** What the import replaced: the text, and the file that text came from. */
  const undoRef = useRef<(IOBuffers & { lang: Lang; imported: ImportResult | null }) | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Live mirrors, so every callback below can be a stable identity rather than
  // re-created on each keystroke.
  const bufRef = useRef(buffers);
  bufRef.current = buffers;
  const langRef = useRef(lang);
  langRef.current = lang;
  const tRef = useRef(t);
  tRef.current = t;
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const figuresRef = useRef(onFigures);
  figuresRef.current = onFigures;
  const importedRef = useRef(imported);
  importedRef.current = imported;

  const handleFile = useCallback(async (file: File) => {
    const kind = fileKind(file?.name);
    if (kind !== 'ok') {
      setReport({
        kind: 'error',
        messageKey: kind === 'legacyDoc' ? 'impErrLegacy' : 'impErrUnsupported',
      });
      return;
    }
    let result: ImportResult;
    try {
      const { importPatentDoc } = await loadDocIO();
      result = importPatentDoc(await file.arrayBuffer());
    } catch {
      setReport({ kind: 'error', messageKey: 'impErrRead' });
      return;
    }
    const cur = bufRef.current;
    // Filling the buffers discards whatever is in them — same stance Reset takes.
    if (
      (cur.description || cur.claims) &&
      typeof window !== 'undefined' &&
      !window.confirm(tRef.current.impConfirm)
    )
      return;

    undoRef.current = { ...cur, lang: langRef.current, imported: importedRef.current };
    const { split, lang: detectedLang } = result;
    result.fileName = file.name;
    applyRef.current({
      description: split.description,
      claims: split.claims,
      // The Bezugszeichenliste is excluded from both buffers, but it is exactly
      // what the reference-list check wants, so hand it over instead of dropping
      // it. An absent one must not wipe a list the user already pasted.
      refList: split.signList || cur.refList,
      lang: detectedLang,
    });
    setImported(result);

    const warnings: BannerWarning[] = [];
    const d = split.detected;
    if (!d.description) warnings.push({ key: 'impNoDesc' });
    if (!d.claims) warnings.push({ key: 'impNoClaims' });
    if (split.synthesizedClaimNumbers)
      warnings.push({ key: 'impRenumbered', arg: split.synthesizedClaimNumbers });
    if (split.unusualNumbering) warnings.push({ key: 'impUnusualNum' });
    setReport({
      kind: warnings.length ? 'warn' : 'ok',
      descChars: split.description.length,
      claimsChars: split.claims.length,
      lang: detectedLang,
      warnings,
    });
  }, []);

  // Drawings go to the figure editor together, however many there are; of
  // anything else the first is taken, as there is one text to replace.
  const handleFiles = useCallback(
    (files: File[]) => {
      const isFigure = (f: File) => fileKind(f.name, f.type) === 'figure';
      const figures = files.filter(isFigure);
      const other = files.find((f) => !isFigure(f));
      if (figures.length) figuresRef.current(figures);
      if (other) void handleFile(other);
    },
    [handleFile]
  );

  const dragging = useFileDrop(handleFiles);

  const pickFile = useCallback(
    (e: Event) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;
      const files = [...(input.files ?? [])];
      input.value = ''; // re-selecting the same file must fire change again
      handleFiles(files);
    },
    [handleFiles]
  );

  const openPicker = useCallback(() => fileRef.current?.click(), []);

  /** Forget the imported document — part of Reset all. */
  const clear = useCallback(() => {
    setImported(null);
    setReport(null);
    undoRef.current = null;
  }, []);

  const undoImport = useCallback(() => {
    const was = undoRef.current;
    clear();
    if (!was) return;
    applyRef.current(was);
    // The text came from this file, so it is what an export has to write into.
    setImported(was.imported);
  }, [clear]);

  const doExport = useCallback(async () => {
    const cur = bufRef.current;
    const l = langRef.current;
    let result: ExportResult;
    try {
      const { exportPatentDoc } = await loadDocIO();
      result = exportPatentDoc(imported, cur, {
        claimsHeading: l === 'de' ? 'Patentansprüche' : 'Claims',
        refListHeading: l === 'de' ? 'Bezugszeichenliste' : 'Reference signs',
      });
    } catch {
      // The writer refuses to emit a document it knows is broken, or its chunk
      // could not be loaded. Say so — silently downloading nothing is the one
      // outcome a drafter cannot act on.
      setReport({ kind: 'error', messageKey: 'expErrFailed' });
      return;
    }
    const { bytes, verified, diffs, verifyError, renumbered, notesLost, refList } = result;
    const notes: BannerWarning[] = [];
    if (diffs[0]) notes.push({ key: 'expDiffAt', arg: diffs[0] });
    if (verifyError === 'touched') notes.push({ key: 'expTouched' });
    if (renumbered) notes.push({ key: 'expRenumbered', arg: renumbered });
    if (notesLost) notes.push({ key: 'expNotesLost', arg: notesLost });
    const skipped = REF_SKIPPED[refList];
    if (skipped) notes.push({ key: skipped });
    // Reading the file back did not reproduce the buffers. It is still handed
    // over — the drafter needs a way to get their work out — but that outranks
    // the notes: one says the file may be wrong, the others that it is right in
    // a way worth knowing about.
    const [first, ...rest] = notes;
    if (!verified) setReport({ kind: 'warn', messageKey: 'expErrUnverified', warnings: notes });
    else if (first)
      setReport({ kind: 'warn', messageKey: first.key, messageArg: first.arg, warnings: rest });
    // Nothing to say, so an earlier message must not go on claiming otherwise.
    // The summary of an import has no message and stays.
    else setReport((r) => (r?.messageKey ? null : r));
    const base = imported?.fileName ? imported.fileName.replace(/\.docm?x?$/i, '') : 'refcheck';
    const ext = wordExt(imported?.fileName);
    download(bytes, `${base}-checked${ext}`, MIME[ext]);
  }, [imported]);

  return {
    imported,
    report,
    setReport,
    dragging,
    fileRef,
    pickFile,
    openPicker,
    doExport,
    undoImport,
    // The banner offers Undo only for a load that actually replaced something,
    // never for an error report.
    canUndo: !!undoRef.current && !report?.messageKey,
    clear,
  };
}
