import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { JSX } from 'preact';
import { T } from '../i18n.ts';
import { extractData, classify } from '../logic/extract.ts';
import { getAllErrors, errorGroup } from '../logic/errorSpans.ts';
import { ERROR_KINDS, KIND_BY_ID, sameFocus } from '../logic/errorKinds.ts';
import { buildHtml, findAtPos } from '../logic/buildHtml.ts';
import { findText, matchFrom, MAX_MATCHES } from '../logic/findText.ts';
import { computeCrossRef } from '../logic/crossref.ts';
import { reconcileRefList } from '../logic/reconcile.ts';
import { listTermIndex, appliedListTerms } from '../logic/listTerms.ts';
import { claimStats } from '../logic/claimStats.ts';
import { compareSigns, disKey } from '../logic/constants.ts';
import { FIG_DB } from '../logic/figures/db.ts';
import { ctxMenuItems } from '../logic/ctxMenuItems.ts';
import { useDebounced } from '../hooks/useDebounced.ts';
import { usePersistentState, jsonCodec, setCodec, oneOf } from '../hooks/usePersistentState.ts';
import { useTheme } from '../hooks/useTheme.ts';
import { useBee } from '../hooks/useBee.ts';
import { useHotkeys } from '../hooks/useHotkeys.ts';
import { useEditorSync } from '../hooks/useEditorSync.ts';
import { useDocumentIO } from '../hooks/useDocumentIO.ts';
import { CtxMenu } from './CtxMenu.tsx';
import { Sidebar } from './Sidebar.tsx';
import { RefPane } from './RefPane.tsx';
import { LazyHelpDialog, preloadHelpDialog } from './LazyHelpDialog.tsx';
import { LazyFigures, preloadFigures } from './LazyFigures.tsx';
import { DropOverlay } from './DropOverlay.tsx';
import { ImportBanner } from './ImportBanner.tsx';
import { TopBar } from './TopBar.tsx';
import { StatusBar } from './StatusBar.tsx';
import { FindBar } from './FindBar.tsx';
import { LazyBee } from './LazyBee.tsx';
import type { ErrorKindId, ErrorRecord, Focus } from '../logic/errorKinds.ts';
import type { CtxAction, CtxActionData, CtxMenu as CtxMenuData } from '../logic/ctxMenuItems.ts';
import type { BareTerm, ExtractResult, SignEntry, SignPosition } from '../logic/extract.ts';
import type { ErrorEntry } from '../logic/errorSpans.ts';
import type { Lang } from '../logic/constants.ts';
import type { FindHighlight } from '../logic/buildHtml.ts';
import type { IOBuffers, IOReport } from '../hooks/useDocumentIO.ts';
import type { View } from './TopBar.tsx';

/** Which single pane a narrow screen is showing. */
type MobilePane = 'ref' | 'editor' | 'signs';

/** Which side panes are open. Persisted, so it round-trips through JSON. */
interface Panes {
  left: boolean;
  right: boolean;
}

/** The context menu, plus where the right-click happened. */
type OpenCtxMenu = CtxMenuData & { x: number; y: number };

// The shape extractData returns, with nothing in it.
//
// Written out and ANNOTATED rather than spread from ERROR_KINDS. The derived
// form existed so a new category could not be forgotten here — an omission
// surfaces as a crash on an empty buffer, the one moment nobody tests by hand —
// but Object.fromEntries types its result too loosely to assign, so it needed
// `as ExtractResult`, and that cast silenced the very check it was there to
// make. Spelling the object out lets the annotation do the work: a category
// added to ExtractResult fails THIS LINE at compile time.
const EMPTY_RESULT: ExtractResult = {
  signData: {},
  termData: {},
  noTermSigns: new Set<string>(),
  claimGraph: null,
  artErrors: [],
  bareTerms: [],
  numErrors: [],
  depErrors: [],
};

// How long the text buffers wait before being written to localStorage. Long
// enough that a burst of typing produces one write, short enough that a refresh
// straight after typing keeps the text.
const SAVE_MS = 400;

const HIDDEN = { display: 'none' };

// Storage failures used to be swallowed, so a user pasting an oversized patent
// lost their work at the next refresh with no warning at all.
const STORAGE_FULL: IOReport = { kind: 'error', messageKey: 'storageFull' };

// ── APP ─────────────────────────────────────────────────────────────────────
// State and wiring. The imperative editor plumbing lives in useEditorSync, the
// .docx round trip in useDocumentIO, and the chrome in TopBar/StatusBar.
export function App() {
  // Persisted preferences and buffers (all survive a refresh; see CLAUDE.md for keys)
  const [lang, setLang] = usePersistentState('rsc_lang', 'en', oneOf(['en', 'de'], 'en'));
  const [mode, setMode] = usePersistentState(
    'rsc_mode',
    'description',
    oneOf(['description', 'claims'], 'description')
  );
  // The figure editor is a third view beside the two modes rather than a mode:
  // `mode` keeps naming the text it returns to (see View in TopBar.tsx).
  const [view, setView] = usePersistentState(
    'rsc_view',
    'text',
    oneOf(['text', 'figures'], 'text')
  );
  const inFigures = view === 'figures';
  // How many sheets it holds, for the dot on its button — the figures themselves
  // are in IndexedDB, which only the editor's own chunk opens.
  const [figCount, setFigCount] = usePersistentState('rsc_figs', '');
  // Files on their way to it, which may arrive before its chunk does.
  const [figFiles, setFigFiles] = useState<File[] | null>(null);
  // Mounted when first shown and kept from then on; a new key starts it afresh.
  const [figKey, setFigKey] = useState(0);
  const figOpened = useRef(false);
  if (inFigures) figOpened.current = true;
  // The two text buffers are the only large values stored, so they are the only
  // ones that need a debounce (an undebounced write serialised the whole buffer
  // on every keystroke) and the only ones that can realistically hit the quota.
  const [storageFull, setStorageFull] = useState(false);
  const textOpts = { debounce: SAVE_MS, onError: () => setStorageFull(true) };
  const [descText, setDescText] = usePersistentState('rsc_desc', '', undefined, textOpts);
  const [claimsText, setClaimsText] = usePersistentState('rsc_claims', '', undefined, textOpts);
  // The drafter's own reference-sign list, checked against the active buffer.
  // Small enough not to need the debounce the text buffers use.
  const [refListText, setRefListText] = usePersistentState('rsc_reflist', '');
  // Which side panes are open. Persisted because it is a working preference,
  // not transient state — a drafter who folds the reference pane away wants it
  // to stay away.
  const [panes, setPanes] = usePersistentState<Panes>(
    'rsc_panes',
    { left: true, right: true },
    jsonCodec<Panes>()
  );
  // Narrow screens show exactly one pane; ignored by the desktop layout.
  const [mobilePane, setMobilePane] = useState<MobilePane>('editor');
  const [helpOpen, setHelpOpen] = useState(false);
  const [mwo, setMwo] = usePersistentState<Record<string, number>>(
    'rsc_mwo',
    {},
    jsonCodec<Record<string, number>>()
  );
  const [dis, setDis] = usePersistentState<Set<string>>('rsc_dis', new Set(), setCodec);
  const [theme, setTheme] = useTheme();
  // Transient UI state
  const text = mode === 'description' ? descText : claimsText;
  const setText = mode === 'description' ? setDescText : setClaimsText;
  // The card the sidebar highlights — see Focus in logic/errorKinds.ts.
  const [focus, setFocus] = useState<Focus | null>(null);
  const [search, setSearch] = useState('');
  // Ctrl+F: find text in the editor. Separate from `search`, which filters the
  // sidebar's cards — the two answer different questions (see FindBar.tsx).
  const [find, setFind] = useState<{ open: boolean; query: string; idx: number; token: number }>({
    open: false,
    query: '',
    idx: 0,
    token: 0,
  });
  // Where the caret was when the bar was opened, so a search starts from what
  // the drafter is reading rather than from the top of the document.
  const findAnchor = useRef(0);
  const [navIdx, setNavIdx] = useState(0);
  const [ctx, setCtx] = useState<OpenCtxMenu | null>(null);
  // Occurrence cursor for click-to-cycle on the sidebar error cards: which
  // occurrence of the currently-focused error the next click should advance from.
  const focusOcc = useRef<{ id: string | null; idx: number }>({ id: null, idx: 0 });
  const t = T[lang];

  // Debounce the expensive extraction on large documents; the textarea value
  // stays immediate so typing is never blocked.
  //
  // The third argument defers the FIRST extraction of a restored buffer past
  // first paint. Both buffers come back from localStorage already full, and
  // extracting them ran synchronously inside the very first render — so a
  // returning user waited out both before seeing anything. The editor still
  // shows its text immediately (the textarea reads the raw buffer); only the
  // highlights and the sidebar arrive a frame later.
  const debDesc = useDebounced(descText, descText.length > 5000 ? 200 : 0, '');
  const debClaims = useDebounced(claimsText, claimsText.length > 5000 ? 200 : 0, '');
  const debText = mode === 'description' ? debDesc : debClaims;

  // Multi-word terms read out of the drafter's own reference list, applied to
  // BOTH buffers — the list describes the invention, not one section of it.
  // Debounced on the same rule as the buffers: editing the list box re-runs
  // extraction, so on a large document it must not do so per keystroke.
  const bigDoc = descText.length + claimsText.length > 5000;
  const debRefList = useDebounced(refListText, bigDoc ? 200 : 0, '');
  const rawListIdx = useMemo(() => listTermIndex(debRefList, lang), [debRefList, lang]);
  // Hold the identity stable while the parsed content is unchanged: most edits
  // in that box (a typo in a term, a re-ordered line, a sign whose entry has no
  // second word) change nothing the extraction can see, and a fresh object
  // would still invalidate both extraction memos.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const listIdx = useMemo(() => rawListIdx, [rawListIdx.sig]);

  const descResult = useMemo(
    () => (debDesc ? extractData(debDesc, lang, mwo, true, false, listIdx) : null),
    [debDesc, lang, mwo, listIdx]
  );
  const claimsResult = useMemo(
    () => (debClaims ? extractData(debClaims, lang, mwo, true, true, listIdx) : null),
    [debClaims, lang, mwo, listIdx]
  );
  const res = (mode === 'description' ? descResult : claimsResult) ?? EMPTY_RESULT;
  const { signData, termData } = res;

  const orphaned = useMemo(
    () => computeCrossRef(descResult, claimsResult),
    [descResult, claimsResult]
  );

  const allErrors = useMemo(() => getAllErrors(res, mode, dis), [res, mode, dis]);

  // The reference list describes the invention as a whole, so it is checked
  // against the description when there is one and the claims otherwise.
  const refListTarget = descResult || claimsResult;
  const reconciled = useMemo(
    () => reconcileRefList(refListText, refListTarget, lang),
    [refListText, refListTarget, lang]
  );
  // Which of the list's multi-word terms the text actually uses as such — the
  // panel reports what the automatic extension did, so a drafter is never left
  // guessing why a term suddenly reads wider (or, after a manual reduce, why it
  // does not).
  const listMultiWord = useMemo(
    () => appliedListTerms(listIdx, refListTarget?.termData),
    [listIdx, refListTarget]
  );
  const claimSetStats = useMemo(() => claimStats(claimsResult?.claimGraph), [claimsResult]);

  useEffect(() => setNavIdx(0), [allErrors.length]);

  // Keep <html lang> in step with the checking language. It was hardcoded to
  // "en" in index.html, so screen readers announced German patent text with
  // English pronunciation rules.
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = lang;
  }, [lang]);

  const focusSign = focus?.type === 'sign' ? focus.key : null;
  // Matched against the DEBOUNCED buffer, which is the text the backdrop is
  // built from — the offsets become <mark> spans, so they have to describe the
  // same string the marks are placed in.
  const matches = useMemo(
    () => (find.open ? findText(debText, find.query) : []),
    [find.open, find.query, debText]
  );
  const findHl = useMemo<FindHighlight | null>(
    () => (matches.length ? { matches, current: find.idx } : null),
    [matches, find.idx]
  );
  const html = useMemo(
    () => buildHtml(debText, res, mode, dis, focusSign, findHl),
    [debText, res, mode, dis, focusSign, findHl]
  );

  // Everything imperative about the editor's two layers: scroll mirroring, the
  // per-sign mark index behind hover highlighting, scroll-to-span and the caret
  // restore after an edit the app made itself.
  const {
    taRef,
    bdRef,
    hoverSign,
    setHoverSign,
    syncScroll,
    scrollTo,
    onEditorHover,
    setCaretAfterCommit,
  } = useEditorSync({ html, text });

  // ── Find in text (Ctrl+F) ─────────────────────────────────────────────────
  // The matches and the index live in `find`; everything below is the plumbing
  // that keeps the editor showing the one the drafter is on.
  //
  // The index is clamped rather than trusted: the match list is rebuilt from the
  // buffer, so an edit (or a .docx import) can leave the stored cursor past the
  // end of a shorter list.
  const findIdx = matches.length ? Math.min(find.idx, matches.length - 1) : 0;
  // Live mirror, so the callbacks and effects below keep stable identities and
  // deliberately narrow dependency lists.
  const live = useRef({ find, matches, findIdx });
  live.current = { find, matches, findIdx };

  const openFind = useCallback(() => {
    // A search starts from where the drafter is reading. Only re-anchored on
    // open, so typing into the box does not drag the anchor along behind it.
    findAnchor.current = taRef.current?.selectionStart ?? 0;
    setFind((f) => ({ ...f, open: true, token: f.token + 1 }));
  }, [taRef]);

  const closeFind = useCallback(() => {
    if (!live.current.find.open) return;
    setFind((f) => ({ ...f, open: false }));
    // Back to the editor, with the caret on the match that was showing —
    // scrollTo already set the selection, it just did not take focus.
    taRef.current?.focus();
  }, [taRef]);

  const setFindQuery = useCallback((query: string) => setFind((f) => ({ ...f, query })), []);

  const stepFind = useCallback((delta: number) => {
    const { matches, findIdx } = live.current;
    const n = matches.length;
    if (!n) return;
    const next = (((findIdx + delta) % n) + n) % n;
    // Stepping moves the anchor with it, so refining the query afterwards
    // carries on from here rather than jumping back to where Ctrl+F was pressed.
    const m = matches[next];
    if (m) findAnchor.current = m[0];
    setFind((f) => ({ ...f, idx: next }));
  }, []);

  // A new query (or a fresh Ctrl+F) lands on the match nearest the anchor.
  // Deliberately NOT re-run when the buffer changes: the drafter typing in the
  // editor with the bar open should not be yanked to a match.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live.current.find.open) return;
    const i = matchFrom(live.current.matches, findAnchor.current);
    setFind((f) => (f.idx === i ? f : { ...f, idx: i }));
  }, [find.open, find.query, find.token]);

  // Whatever moved the cursor — a new query, Enter, the arrows — shows it.
  // `false` keeps focus in the search box while the editor scrolls under it.
  useEffect(() => {
    if (!find.open) return;
    const m = live.current.matches[findIdx];
    if (m) scrollTo(m[0], m[1], false);
  }, [find.open, find.query, findIdx, scrollTo]);

  // ── Search-filtered card lists (also drive the status-bar chips) ──
  // Signs by state, and the four non-sign categories by ERROR_KINDS row — each
  // list search-filtered, the error lists dismissal-filtered too. They stay
  // memoized because they feed Sidebar and every card under it: a fresh array
  // identity per render would defeat the React.memo on each of them and
  // re-render the whole sidebar on every hover, keystroke and bee frame.
  const { errSignsActive, errSignsDismissed, okSigns } = useMemo(() => {
    const q = search.toLowerCase();
    const active: [string, SignEntry][] = [];
    const dismissed: [string, SignEntry][] = [];
    const ok: [string, SignEntry][] = [];
    for (const [sign, sData] of Object.entries(signData)) {
      if (
        q &&
        !sign.toLowerCase().includes(q) &&
        !Object.keys(sData.terms).some((ts) =>
          [...(termData[ts]?.rawTerms ?? [])].some((r) => r.includes(q))
        )
      )
        continue;
      const list =
        classify(sData, termData, mode) !== 'warn'
          ? ok
          : dis.has(disKey.sign(sign))
            ? dismissed
            : active;
      list.push([sign, sData]);
    }
    const byN = (a: [string, SignEntry], b: [string, SignEntry]) => compareSigns(a[0], b[0]);
    return {
      errSignsActive: active.sort(byN),
      errSignsDismissed: dismissed.sort(byN),
      okSigns: ok.sort(byN),
    };
  }, [signData, termData, mode, search, dis]);

  const errorLists = useMemo(() => {
    const q = search.toLowerCase();
    const out = {} as Record<ErrorKindId, ErrorRecord[]>;
    for (const kind of ERROR_KINDS)
      out[kind.id] = kind
        .items(res)
        .filter((e) => (!q || kind.matches(e, q, termData)) && !dis.has(kind.disKey(e)));
    return out;
  }, [res, termData, search, dis]);

  const disCt = dis.size;
  const totalSigns = Object.keys(signData).length;
  const anyActive =
    errSignsActive.length > 0 || ERROR_KINDS.some((k) => errorLists[k.id].length > 0);

  // Live mirrors of state the card callbacks below read. Keeping them in refs is
  // what lets those callbacks be genuinely stable: every one of them is passed
  // down to Sidebar and the cards, so a fresh identity per render would defeat
  // the React.memo on each of them and re-render the whole sidebar on every
  // keystroke, hover and bee frame.
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const signDataRef = useRef(signData);
  signDataRef.current = signData;

  // Click an error card: the first click focuses it and jumps to its first
  // occurrence; each further click on the same card advances to the next
  // occurrence (in document order); the click after the last one clears the
  // focus. `occs` is the sorted [start, end] spans for the error, so a
  // single-occurrence card (article/bare/numbering/dependency) simply toggles,
  // exactly as before, while a multi-occurrence sign cycles through its marks.
  const focusCycle = useCallback(
    (next: Focus, occs: [number, number][]) => {
      if (!occs.length) return;
      // The cycle's identity. A sign card and one of its term chips focus the
      // same sign, so the term has to be part of this or clicking "axle" after
      // "shaft" would read as advancing the shaft cycle.
      const id =
        next.type === 'sign' ? `sign:${next.key}|${next.term ?? ''}` : `${next.type}:${next.key}`;
      const cur = focusOcc.current;
      // Only continue an existing cycle if this same error is still focused.
      const advancing = sameFocus(focusRef.current, next) && cur.id === id;
      const idx = advancing ? cur.idx + 1 : 0;
      if (advancing && idx >= occs.length) {
        // stepped past the last → unfocus
        focusOcc.current = { id: null, idx: 0 };
        setFocus(null);
        return;
      }
      const occ = occs[idx];
      if (!occ) return;
      focusOcc.current = { id, idx };
      setFocus(next);
      scrollTo(occ[0], occ[1]);
    },
    [scrollTo]
  );
  // Click a sign card: cycle every occurrence of the sign. Click one of its
  // term chips: cycle only the occurrences written with THAT term, selecting
  // the term together with its sign ("shaft 22", not a bare number) — which is
  // what a sign-to-term conflict needs: "shaft 22 and axle 22" is one card with
  // two chips, and cycling the card alone walked both spellings with no way to
  // ask for the shaft ones.
  const onFocusSign = useCallback(
    (sign: string, term?: string) => {
      const occs = (signDataRef.current[sign]?.positions ?? [])
        .filter((p) => !term || p.termStem === term)
        .map((p): [number, number] => [
          term ? Math.min(p.termStart, p.signStart) : p.signStart,
          p.signEnd,
        ])
        .sort((a, b) => a[0] - b[0]);
      focusCycle({ type: 'sign', key: sign, term }, occs);
    },
    [focusCycle]
  );
  // One handler for all four non-sign categories. Each has a single occurrence,
  // so the card simply toggles; the focus key is the span start, which is the
  // convention every card's `focused` comparison uses. (Signs keep their own
  // handler: their key is the sign string, and they cycle through occurrences.)
  const onFocusError = useCallback(
    (kindId: ErrorKindId, item: ErrorRecord) => {
      const kind = KIND_BY_ID[kindId];
      const start = kind.start(item);
      focusCycle({ type: kindId, key: start }, [[start, kind.end(item)]]);
    },
    [focusCycle]
  );

  function goToError(idx: number) {
    const e = allErrors[idx];
    if (!e) return;
    setNavIdx(idx);
    scrollTo(e.start, e.end);
    setFocus(e.type === 'sign' ? { type: 'sign', key: e.sign } : { type: e.type, key: e.start });
    focusOcc.current = { id: null, idx: 0 }; // arrows drive their own cursor; restart card-cycling
  }

  function navigate(dir: number) {
    if (!allErrors.length) return;
    goToError((navIdx + dir + allErrors.length) % allErrors.length);
  }

  // Which error a jump measures from. The arrows own navIdx, but a sidebar card
  // click focuses an error without moving it — so when the focus points at a
  // different error than navIdx does, the focus is the more recent intent.
  function anchorIdx() {
    const f = focusRef.current;
    if (!f) return navIdx;
    const matches = (e: ErrorEntry | undefined) =>
      !!e && e.type === f.type && (e.type === 'sign' ? e.sign === f.key : e.start === f.key);
    if (matches(allErrors[navIdx])) return navIdx;
    const i = allErrors.findIndex(matches);
    return i >= 0 ? i : navIdx;
  }

  // Ctrl+Shift+↓/↑: the next error about the SAME term, skipping everything
  // else — stepping through every faulty "banana" without wading through the
  // "kiwi" errors between them. Errors with no term (claim numbering,
  // dependencies) step within their own category; see errorGroup.
  function navigateTerm(dir: number) {
    const n = allErrors.length;
    if (!n) return;
    const from = anchorIdx();
    const group = errorGroup(allErrors[from]);
    // Walk outwards, wrapping. `step === n` lands back on `from`, so a term with
    // a single error simply stays put instead of jumping to an unrelated one.
    for (let step = 1; step <= n; step++) {
      const i = (((from + dir * step) % n) + n) % n;
      if (errorGroup(allErrors[i]) === group) {
        goToError(i);
        return;
      }
    }
  }

  // ── .docx import / export ─────────────────────────────────────────────────
  // The hook owns the file plumbing and the banner report; App keeps deciding
  // what loading a document means for the rest of its state.
  const buffers = useMemo(
    () => ({ description: descText, claims: claimsText, refList: refListText }),
    [descText, claimsText, refListText]
  );
  const applyDoc = useCallback(
    (next: IOBuffers & { lang: Lang }) => {
      setDescText(next.description);
      setClaimsText(next.claims);
      setRefListText(next.refList);
      setLang(next.lang);
      setFocus(null);
    },
    [setDescText, setClaimsText, setRefListText, setLang]
  );
  const openFigures = useCallback(
    (files: File[]) => {
      setFigFiles(files);
      setView('figures');
    },
    [setView]
  );
  const figuresTaken = useCallback(() => setFigFiles(null), []);
  const countFigures = useCallback((n: number) => setFigCount(n ? String(n) : ''), [setFigCount]);
  const {
    imported,
    report,
    setReport,
    dragging,
    fileRef,
    pickFile,
    openPicker,
    doExport,
    undoImport,
    canUndo,
    clear: clearDocIO,
  } = useDocumentIO({ t, lang, buffers, apply: applyDoc, onFigures: openFigures });

  // Keyboard shortcuts. Every binding takes Ctrl/Cmd, because the editor holds
  // focus almost always and useHotkeys suppresses unmodified keys while typing
  // — a shortcut that dies mid-sentence is worse than none.
  //
  // The choice of keys is a German-layout decision. "[" and "]" need AltGr
  // there and "/" needs Shift, so the old bindings were awkward to reach on the
  // very keyboards this tool is written for. Arrows, F and ? are unshifted or
  // standard on both layouts. Up/Down rather than Left/Right: Ctrl+Left/Right
  // is word-by-word cursor movement inside a textarea, which a drafter uses
  // constantly and which we must not take away.
  //
  // "?" arrives as Shift+ß on a German layout and Shift+/ on a US one; both
  // report e.key === '?', so one binding covers both — with the shift-less
  // spelling accepted too, since some layouts get there without it.
  const searchRef = useRef<HTMLInputElement | null>(null);
  // Description → Claims → Figures, the last only once there are any: whoever
  // never adds a drawing keeps a plain toggle.
  const toggleMode = () => {
    if (!inFigures && mode === 'claims' && figCount) return setView('figures');
    setView('text');
    setMode(mode === 'description' && !inFigures ? 'claims' : 'description');
  };
  const openHelp = useCallback(() => setHelpOpen(true), []);
  useHotkeys({
    'mod+m': toggleMode,
    'mod+o': openPicker,
    'mod+shift+?': openHelp,
    'mod+?': openHelp,
    Escape: () => {
      setCtx(null);
      closeFind();
    },
  });
  // These act on the text, so they rest while the figures cover it: the figure
  // editor binds some of the same keys to its own search and export.
  useHotkeys(
    {
      'mod+ArrowDown': () => navigate(1),
      'mod+ArrowUp': () => navigate(-1),
      'mod+shift+ArrowDown': () => navigateTerm(1),
      'mod+shift+ArrowUp': () => navigateTerm(-1),
      // Ctrl+F searches the DRAFT; Ctrl+Shift+F filters the findings beside it.
      'mod+f': openFind,
      'mod+shift+f': () => searchRef.current?.focus(),
      'mod+b': () => setPanes((p) => ({ ...p, left: !p.left })),
      'mod+shift+b': () => setPanes((p) => ({ ...p, right: !p.right })),
      'mod+s': doExport,
      // Kept from before: harmless on a US layout, and muscle memory is cheap to
      // honour. The help screen documents the arrows.
      'mod+[': () => navigate(-1),
      'mod+]': () => navigate(1),
    },
    !inFigures
  );

  const toggleDis = useCallback(
    (key: string) => {
      setDis((d) => {
        const n = new Set(d);
        if (n.has(key)) n.delete(key);
        else n.add(key);
        return n;
      });
    },
    [setDis]
  );
  function disAll() {
    const k = new Set<string>();
    Object.keys(signData).forEach((s) => k.add(disKey.sign(s)));
    // Every category, including ones added after this was written.
    for (const kind of ERROR_KINDS) for (const e of kind.items(res)) k.add(kind.disKey(e));
    setDis(k);
  }
  const restoreAll = useCallback(() => setDis(new Set()), [setDis]);

  function handleCtxMenu(e: JSX.TargetedMouseEvent<HTMLTextAreaElement>) {
    e.preventDefault();
    const pos = taRef.current?.selectionStart ?? 0;
    // findAtPos names artErrors/bareTerms directly rather than going through
    // ERROR_KINDS: the menu is genuinely per-category, so there is no uniform
    // behaviour for a registry to drive. See logic/ctxMenuItems.ts.
    const menu = ctxMenuItems(findAtPos(pos, signData, res.artErrors, res.bareTerms), {
      t,
      lang,
      dis,
      termData,
    });
    if (!menu) return;
    setCtx({ x: e.clientX, y: e.clientY, ...menu });
  }

  /**
   * Replace [start, end) of the active buffer on the drafter's behalf and leave
   * the caret after what was written, so they carry on where they were reading.
   */
  function spliceText(start: number, end: number, replacement: string) {
    setText(text.slice(0, start) + replacement + text.slice(end));
    setFocus(null);
    setCaretAfterCommit(start + replacement.length);
  }

  /**
   * Write a bare term's reference sign into the text, right after the term.
   * Claims mode brackets it, because a bare sign there is an error of its own.
   *
   * The spans come from the (debounced) extraction, so the buffer may have
   * moved on: both edits re-check that the text is still what was offered
   * before splicing into the middle of some other word.
   */
  function insertSign(bt: BareTerm, sign: string) {
    const at = text.slice(bt.termStart, bt.termEnd).toLowerCase().replace(/\s+/g, ' ');
    if (at === bt.term)
      spliceText(bt.termEnd, bt.termEnd, mode === 'claims' ? ` (${sign})` : ` ${sign}`);
  }

  /** Replace a mistyped sign with the one its term usually carries — only the
   *  sign's own characters, so a claims-mode "(2)" keeps its brackets. */
  function fixSign(p: SignPosition, from: string, to: string) {
    if (text.slice(p.signStart, p.signEnd) === from) spliceText(p.signStart, p.signEnd, to);
  }

  function handleCtxAction(a: CtxAction, d: CtxActionData) {
    // Both write an ABSOLUTE width (extra words beyond the base noun) measured
    // from what is on screen, so the override lands where the drafter expects
    // whatever widened the term in the first place. Reduce stores an explicit 0
    // rather than deleting the key — deleting it would just hand the term back
    // to the reference list, and the reduction would appear not to work.
    if (a === 'extend' && d && 'bs' in d) setMwo((m) => ({ ...m, [d.bs]: d.cur }));
    else if (a === 'reduce' && d && 'bs' in d)
      setMwo((m) => ({ ...m, [d.bs]: Math.max(0, d.cur - 2) }));
    else if (a === 'insert-sign' && d && 'bt' in d) insertSign(d.bt, d.sign);
    else if (a === 'fix-sign' && d && 'pos' in d) fixSign(d.pos, d.from, d.to);
    else if (a === 'toggle-dis' && d && 'key' in d) toggleDis(d.key);
    else if (a === 'dis-all') disAll();
    else if (a === 'restore-all') restoreAll();
  }

  function doReset() {
    if (typeof window !== 'undefined' && !window.confirm(t.resetConfirm)) return;
    setDis(new Set());
    setMwo({});
    setDescText('');
    setClaimsText('');
    setRefListText('');
    clearDocIO();
    // Deleted before the editor is remounted, whose first act is to read it.
    try {
      indexedDB.deleteDatabase(FIG_DB);
    } catch {
      // No IndexedDB (private mode): there is nothing stored to delete.
    }
    setFigCount('');
    setFigKey((k) => k + 1);
  }

  const switchView = useCallback(
    (v: View) => {
      setView(v === 'figures' ? 'figures' : 'text');
      if (v !== 'figures') setMode(v);
      setFocus(null);
    },
    [setMode, setView]
  );

  // Watch both buffers at once, so switching modes never looks like new text.
  const [bees, beeDone] = useBee(`${descText}\n${claimsText}`, lang);

  return (
    <>
      {ctx && <CtxMenu menu={ctx} onClose={() => setCtx(null)} onAction={handleCtxAction} />}
      <DropOverlay visible={dragging} t={t} />
      {bees.map((id) => (
        <LazyBee key={id} t={t} onDone={() => beeDone(id)} />
      ))}

      <TopBar
        t={t}
        lang={lang}
        onLang={setLang}
        view={inFigures ? 'figures' : mode}
        onView={switchView}
        onFiguresHover={preloadFigures}
        theme={theme}
        onTheme={setTheme}
        hasDesc={!!descText}
        hasClaims={!!claimsText}
        hasFigs={!!figCount}
        imported={imported}
        fileRef={fileRef}
        onPickFile={pickFile}
        onImportClick={openPicker}
        onExport={doExport}
        onHelp={openHelp}
        onHelpHover={preloadHelpDialog}
      />

      {helpOpen && <LazyHelpDialog lang={lang} onClose={() => setHelpOpen(false)} />}

      <ImportBanner
        report={report}
        t={t}
        onUndo={canUndo ? undoImport : null}
        onDismiss={() => setReport(null)}
      />

      <ImportBanner
        report={storageFull ? STORAGE_FULL : null}
        t={t}
        onDismiss={() => setStorageFull(false)}
      />

      {figOpened.current && (
        <LazyFigures
          key={figKey}
          lang={lang}
          active={inFigures}
          desc={descResult}
          descText={debDesc}
          claims={claimsResult}
          refList={debRefList}
          incoming={figFiles}
          onTaken={figuresTaken}
          onChoose={openPicker}
          onCount={countFigures}
        />
      )}

      {/* Mobile shows one pane at a time — three columns do not fit a phone,
          and stacking them buries the reference list under a long scroll. */}
      <div
        className="pane-tabs"
        role="tablist"
        aria-label={t.paneTabsLbl}
        style={inFigures ? HIDDEN : undefined}
      >
        {(
          [
            ['ref', t.refPaneLbl],
            ['editor', t.editorLbl],
            ['signs', t.ovLbl],
          ] as [MobilePane, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={mobilePane === id}
            className={mobilePane === id ? 'active' : ''}
            onClick={() => setMobilePane(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <main
        className={`main pane-${mobilePane}${panes.left ? '' : ' left-off'}${panes.right ? '' : ' right-off'}`}
        // Hidden, not unmounted: the caret, the scroll position and the
        // browser's own undo history are still there on the way back.
        style={inFigures ? HIDDEN : undefined}
      >
        <aside className="ref-pane" aria-label={t.refPaneLbl}>
          <div className="pane-hdr">
            <span className="pane-title">{t.refPaneLbl}</span>
            <button
              className="pane-collapse"
              onClick={() => setPanes((p) => ({ ...p, left: !p.left }))}
              title={panes.left ? t.paneHideRef : t.paneShowRef}
              aria-label={panes.left ? t.paneHideRef : t.paneShowRef}
              aria-expanded={panes.left}
            >
              {panes.left ? '‹' : '›'}
            </button>
          </div>
          {/* Always mounted; collapsing is CSS, so the mobile tab bar and the
              desktop chevron cannot disagree about what exists. */}
          <RefPane
            t={t}
            signData={signData}
            termData={termData}
            refListText={refListText}
            onRefListChange={setRefListText}
            reconciled={reconciled}
            multiWord={listMultiWord}
          />
        </aside>

        <div className="editor-pane">
          <div className="pane-hdr">
            <span className="pane-title">{t.editorLbl}</span>
            <span
              style={{ fontSize: '11px', color: 'var(--text-dim)', fontFamily: 'var(--font-mono)' }}
            >
              {t.charCount(text.length)}
            </span>
          </div>
          {find.open && (
            <FindBar
              t={t}
              query={find.query}
              onQuery={setFindQuery}
              count={matches.length}
              index={findIdx}
              capped={matches.length >= MAX_MATCHES}
              onStep={stepFind}
              onClose={closeFind}
              focusToken={find.token}
            />
          )}
          <div
            className="editor-wrap"
            onMouseMove={onEditorHover}
            onMouseLeave={() => setHoverSign(null)}
          >
            <div
              className="backdrop"
              ref={bdRef}
              aria-hidden="true"
              dangerouslySetInnerHTML={{ __html: html }}
            />
            <textarea
              className="editor-ta"
              aria-label={t.editorAria}
              ref={taRef}
              value={text}
              placeholder={mode === 'description' ? t.placeholder_desc : t.placeholder_claims}
              onChange={(e) => {
                setText(e.currentTarget.value);
                setFocus(null);
              }}
              onScroll={syncScroll}
              onContextMenu={handleCtxMenu}
              spellcheck={false}
              autoCorrect="off"
              autoCapitalize="off"
            />
          </div>
          <StatusBar
            t={t}
            mode={mode}
            hasText={text.length > 0}
            signErrCount={errSignsActive.length}
            errorLists={errorLists}
            totalSigns={totalSigns}
            anyActive={anyActive}
            errorCount={allErrors.length}
            navIdx={navIdx}
            onNavigate={navigate}
            disCt={disCt}
            onRestoreAll={restoreAll}
          />
        </div>

        <Sidebar
          t={t}
          mode={mode}
          signData={signData}
          termData={termData}
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          errSignsActive={errSignsActive}
          errSignsDismissed={errSignsDismissed}
          okSigns={okSigns}
          errorLists={errorLists}
          focus={focus}
          dis={dis}
          disCt={disCt}
          hoverSign={hoverSign}
          onHover={setHoverSign}
          onFocusSign={onFocusSign}
          onFocusError={onFocusError}
          onDismiss={toggleDis}
          onRestoreAll={restoreAll}
          orphaned={orphaned}
          collapsed={!panes.right}
          onToggleCollapse={() => setPanes((p) => ({ ...p, right: !p.right }))}
          claimSetStats={claimSetStats}
          // The claim tree is navigation into the claims text, so it is drawn
          // only while that text is the one on screen — its spans index debText.
          claimGraph={mode === 'claims' ? res.claimGraph : null}
          claimText={debText}
          onJumpClaim={scrollTo}
        />
      </main>
      <button className="reset-btn" onClick={doReset} title={t.resetAll}>
        {t.resetAll}
      </button>
    </>
  );
}
