# Reference Sign Checker (RefSign Checker)

A browser-based tool that validates reference-sign consistency in patent applications.
Preact + Vite, deployed to GitHub Pages, fully client-side and offline-capable after the
first load.

## Purpose

A patent draft must keep its reference signs (`10`, `12a`, `I.1`) and their terms
("housing", "cover") consistent. The tool reports:

1. **Inconsistent sign → term** (one sign, two terms) and **term → sign** (one term, two signs)
2. **Article errors** — definite vs indefinite (`the`/`a`, `der`/`ein`), plus German gender
   consistency; in claims mode this is a per-claim-chain **antecedent basis** check
3. **Claims formatting** — signs not written in parentheses
4. **Missing signs** — a known term written without its sign
5. **Cross-reference** — signs in the description but not the claims, or vice versa
6. **Claim numbering and dependencies** — gaps, references to nonexistent/later/own claims
7. **Reference-list drift** — the draft's own list of signs disagreeing with the text
8. **Claim-set structure** — counts, multiple dependency, DPMA/EPO fee thresholds (information, not errors),
   and the **claim tree**: the dependency graph drawn as an arc diagram

It also **makes** the other half of a draft: the **figure editor** puts the signs onto uploaded
drawings (PDF or images, scans and handwriting included) with leader lines, checks them against
the text, merges the chosen pages of several files in any order and exports a PDF. The flowchart of a method it draws itself. **Nothing leaves the browser**:
no feature may send a draft or a drawing anywhere, reading scans included.

What it must NOT report matters as much: a checker that cries wolf gets switched off. The
clearest case is **Cumulative References** below ("erste Welle 10 … die Wellen 10, 20 und
30" reads as three errors and is correct drafting).

## Architecture

- Written against the **React API** and compiled by `preact/compat` (aliases in
  `vite.config.ts` and `tsconfig.json` `paths`; components import from `react`). Plain
  hooks plus `createRoot`/`StrictMode` only — no portals, Suspense, `React.lazy`.
- **`src/logic/` is pure and DOM-free** and is unit-tested under the `node` environment.
  Nothing outside `logic/` imports fflate or touches OOXML; that seam keeps the suite fast.
- The production bundle is built to `dist/` and published by `.github/workflows/deploy.yml`
  (Pages source must be "GitHub Actions"; `VITE_BASE=/refcheck/` is set only there).
- Styling is one stylesheet with CSS custom properties per theme, inlined into `index.html`
  at build time.

```
index.html              Shell: inline theme script (no flash), manifest/icon links, empty
                        #root (a static shell measured ~20 ms SLOWER to first paint; do not
                        add one back without re-measuring). Comments here are stripped at
                        build time — index.html is the one critical-path file that is not
                        minified, and a paragraph for the maintainer was 0.5 KB gzipped
build/
  inlineCss.ts          Vite plugin: folds the stylesheet into index.html, deletes the .css
                        asset and strips HTML comments. Must run BEFORE swPrecache reads
                        the bundle keys. Fails the build if a chunk still names that asset
  swPrecache.ts         Vite plugin: type-strips src/sw.ts and injects the asset list + a
                        build id into dist/sw.js. Strip FIRST, substitute second.
                        ON_DEMAND names what is never precached (the scan reader)
  gzipAsset.ts          Vite plugin: `….wasm?gzip` ships a file gzipped, and keeps ONNX
                        Runtime from pulling in its plain 14.8 MB as well
  ocrModels.py          How assets/ocr/*.bin were made; run by hand, never by the build
  budget.ts             Payload budget (npm run budget, in CI after the build). Knows the
                        lazy chunks by name — a new lazy chunk must be added to LAZY or its
                        bytes count against the critical path under their own name
public/                 manifest.webmanifest, icon.svg (PWA install)
src/
  main.tsx              Mounts <App/>, imports styles.css, registers sw.js (prod only)
  sw.ts                 Hand-rolled service worker (precached shell). Ships as a classic
                        script at an unhashed URL, so it is NOT bundled
  styles.css            All styles. NO web fonts: --font-ui / --font-mono are system stacks
  i18n.ts               EN/DE UI strings (T). DE is typed against EN, so a missing key or a
                        drifted formatter is a compile error
  helpText.ts           The help screen's strings, in the lazy HelpDialog chunk
  figureText.ts         The figure editor's strings, in the lazy Figures chunk
  figures.css           The figure editor's styles — imported `?inline` and rendered as a
                        <style> by Figures.tsx, so they are not in index.html
  assets/bee.svg        Noto Color Emoji bee (Apache-2.0), vendored — no CDN
  assets/refsign-sans.ttf  7 KB subset of Liberation Sans (SIL OFL 1.1, licence beside it),
                        Arial's widths. Fetched on export only and embedded in the PDF where
                        the user's own Arial cannot be read; never a web font
  assets/ocr/           The two networks that read scans, PP-OCRv6 small (Apache-2.0; LICENSE
                        and NOTICE beside them). Fetched when the first scan is opened
  logic/
    constants.ts        Lang/Mode types, EXCL, article sets, the modifier vocabulary
                        (EN_ORD/DE_ORD), SIGN_RE/ROMAN_RE/isSignToken/compareSigns,
                        CLAIM_NUM_PREFIX_RE, CONNECTOR_ALT/RANGE_DASHES, disKey
    tokenize.ts         tokenize() (module-level regex; lastIndex reset per call)
    stem.ts             stemEn (Porter) / stemDe (Snowball) / stem() — memoized per language
    extract.ts          extractData + classify; the ExtractResult interfaces. Scans collect
                        occurrences, buildFromOccurrences settles terms in a second pass
    cumulative.ts       canonicalCumulativeTerms — which shortened terms are back-references
    claims.ts           segmentClaims / parseClaimRefs / computeClaimGraph
    claimStats.ts       claimStats + THRESHOLDS (counts, not currency; European only)
    claimTree.ts        buildClaimTree / claimChain / compactRanges — the claim tree's
                        arc-diagram layout (lazy chunk only, via ClaimTree.tsx)
    crossref.ts         computeCrossRef over two already-computed extraction results
    reflist.ts          buildRefList / toPlainText (the derived numeral list)
    refListParse.ts     parseRefList — reads a drafter's reference-sign list
    listTerms.ts        listTermIndex / listExtra / appliedListTerms — multi-word terms
                        from that list, indexed on the LAST TWO words
    reconcile.ts        reconcileRefList — list vs text, stem-compared
    errorKinds.ts       ERROR_KINDS — the table of the four non-sign categories; Focus,
                        sameFocus
    errorSpans.ts       eachErrorSpan / getAllErrors / errorGroup — ONE walk over errors
    buildHtml.ts        buildHtml (backdrop markup) + findAtPos (what sits at the caret)
    findText.ts         findText / matchFrom / MAX_MATCHES (Ctrl+F)
    ctxMenuItems.ts     What the right-click menu offers — pure, per-category on purpose
    signFix.ts          suggestSign — the sign a term usually carries
    scrollSync.ts       backdropScroll (overscroll split) + centerOffset
    quantity.ts         isQuantity — "2.5 mm" and "5 %" are no signs, "10,12" is a list of two
    escape.ts           escapeMarkup (HTML/XML text)
    blankEdges.ts       bufferLines — paragraphs → buffer lines without the blank edges, by LINE.
                        docSplit, docx/write and docx/verify MUST all go through it
    fileKind.ts         fileKind / wordExt alone, so classifying a drop needs no .docx chunk
    headings.ts         SECTION_KINDS + EN/DE heading dictionary and patterns (data) +
                        matchHeading, which judges a line by its words alone
    docSplit.ts         splitPatentDoc — document model → disjoint section buffers; `locate`
                        chooses among the headings by what stands around them; readSections —
                        the text of sections already located
    detectLang.ts       detectLang (headings first, stopwords second)
    importDoc.ts        importPatentDoc / exportPatentDoc — the seam App calls (lazy chunk)
    docx/read.ts        readDocx / docxXmlToParagraphs — the ONLY OOXML-aware reader
    docx/numbering.ts   Which number Word shows where: numbering.xml + styles.xml, counted over
                        the whole document (`Para.item`)
    docx/write.ts       planEdits / planDocx / orderSplices / spliceDocx / createDocx
    docx/paraXml.ts     editParagraph — new text into the runs that are there; newParagraph;
                        mustStay — what a deleted paragraph must not take with it; endBreaks —
                        the page and section breaks a paragraph ends with, taken off it
    docx/lineDiff.ts    alignLines — which imported line became which edited line: unchanged ones,
                        then similar ones, then by position; claims are paired by `claimKey`,
                        their text without WHICH number they have
    docx/textDiff.ts    textEdits — what changed inside one paragraph
    docx/pairs.ts       commonPairs / bestChain — what both diffs pair with. Too long for a table,
                        they start from the lines that occur once
    docx/claimNumbering.ts  conformClaim — Word list numbers vs typed numbers
    docx/xmlText.ts     xmlText — the ONLY producer of <w:t> content
    docx/verify.ts      verifyExport — re-reads the file, compares it with the buffers, and
                        everything nobody edited with the source
    docx/fixture.ts     Test helper: real .docx bytes in memory; xmlFault checks
                        well-formedness (the reader is a tag scanner and cannot)
    beeFlight.ts        The bee's motion model (lazy chunk only — nothing eager imports it)
    beeCount.ts         countBees, alone, because useBee runs it on every settled keystroke
    figures/            THE FIGURE EDITOR'S LOGIC (lazy; DOM-free like the rest)
      model.ts          FigDoc → Sheet → FigLabel, pure edits, snapshot undo
      geometry.ts       Label boxes, leaderLine (the swung leader), sheetScale, digitMm
      axis.ts           Arrows that show a direction: where the sign goes, straightening, moving
      autoPlace.ts      buildInk / bestSpot / distribute / connectParked — where a number goes
      figureRefs.ts     "Fig. 2 shows …" → which signs belong to which figure
      check.ts          textSigns / checkFigures / sheetQueue / nextInQueue
      flow.ts           The method flowchart: numerals, which step follows which, layoutFlow
      typeSign.ts       Digits typed over the figure → a sign; "24 spring" → sign and term
      readSheet.ts      readSheet — a scanned sheet → its figure numbers and signs, and where
                        the captions stand
      relabel.ts        Labels glued over printed ones: finding those (captionsIn), wording,
                        layoutPatch
      captions.ts       isCaption / readCaption / settle — "Fic.1" → 1, 14 beside 1b → 1a
      textBoxes.ts      The arithmetic around the networks; LETTERS must match read.bin
      overlay.ts        Labels → PDF operators; invert() of the sheet's matrix
      exportPdf.ts      exportFigures — the ONLY importer of pdf-lib
      ttf.ts            cutDown — a TrueType font reduced to the characters of a sign
      imageSheet.ts, jpeg.ts   Laying an image out on A4; EXIF orientation
      db.ts, fixture.ts The IndexedDB name (App needs it for Reset); test helpers
  hooks/
    useDebounced.ts     Debounce; delay 0 passes through; `initial` defers the first render
    useEditorSync.ts    The imperative half of the editor: scroll mirroring, mark index for
                        hover, scroll-to-span, caret restore. The only DOM-touching code
    useDocumentIO.ts    The .docx round trip (import, export, undo, banner report). Reads
                        the buffers through `buffers`, writes through `apply`
    usePersistentState.ts  useState + localStorage (jsonCodec / setCodec / oneOf; optional
                        debounce with flush on pagehide/visibilitychange, onError)
    useTheme.ts, useFileDrop.ts, useBee.ts, useHotkeys.ts
    download.ts         Hand bytes to the browser as a file (.docx and figure export)
  test/setup.ts, helpers.ts (must()/q()/maybe()), globals.d.ts
  components/
    App.tsx             State and wiring, editor pane
    TopBar.tsx, StatusBar.tsx, FindBar.tsx, Sidebar.tsx, RefPane.tsx, RefListCheck.tsx,
    ClaimStats.tsx, ImportBanner.tsx (also carries the storage-full report),
    DropOverlay.tsx, CtxMenu.tsx, HelpDialog.tsx (lazy) / LazyHelpDialog.tsx,
    Bee.tsx (lazy) / LazyBee.tsx, ClaimTree.tsx (lazy) / LazyClaimTree.tsx
    LazyFigures.tsx     The seam to the figure editor
    figures/            Figures.tsx (workspace: next sign, keyboard, export), Stage.tsx (the
                        sheet and every gesture on it), LabelView.tsx, SignPalette.tsx (the
                        list, which IS the check), FlowPanel.tsx and FlowView.tsx (a flowchart's
                        steps, and its drawing), Pages.tsx (the overview: which pages, in which
                        order), SheetStrip.tsx, SheetPic.tsx (what those two share: a page in
                        small, dragging it), PatchView.tsx, useFigures.ts (document,
                        undo, saving), useReading.ts (scans, in the background), ocr.ts /
                        ocr.worker.ts — the ONLY importer of onnxruntime-web —, store.ts
                        (IndexedDB), engine.ts — the ONLY importer of pdfjs-dist, and the
                        only place that touches a canvas; arial.ts — the user's own Arial,
                        through the Local Font Access API
    Section.tsx         The collapsible ▾/▸ header every list in both panes uses; an
                        optional `action` sits beside it (the reference list's Copy)
    SignCard.tsx        A sign with its term chips — each chip is a BUTTON cycling that
                        term's occurrences alone
    ErrorCard.tsx       ONE card for the four non-sign categories, driven by its row
    RefList.tsx         The derived numeral list (a Section) + copy
    OrphanCard.tsx, StatCell.tsx, DismissButton.tsx, icons.tsx, cardProps.ts (activatable)
    App.smoke.test.tsx  Server-render smoke test (node); App.ui.test.tsx (jsdom)
```

### Core functions

| Function                                                             | Module                                                | Purpose                                                                                         |
| -------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `tokenize()`                                                         | `logic/tokenize.ts`                                   | Text → word/number tokens with spans                                                            |
| `extractData(text, lang, mwo, autoMW, isClaims, listIdx)`            | `logic/extract.ts`                                    | Signs, terms, article/bare/numbering/dependency errors, `noTermSigns`, `claimGraph`             |
| `classify()`                                                         | `logic/extract.ts`                                    | `'warn'` / `'ok'` for a sign                                                                    |
| `canonicalCumulativeTerms()`                                         | `logic/cumulative.ts`                                 | Shortened term → the modified term of the SAME sign it refers back to                           |
| `isOrd()`                                                            | `logic/constants.ts`                                  | Is this word a distinguishing modifier (see the vocabulary table)                               |
| `suggestSign()`                                                      | `logic/signFix.ts`                                    | The majority sign for a term, or null when the evidence is not one-sided                        |
| `ERROR_KINDS` / `sameFocus()`                                        | `logic/errorKinds.ts`                                 | The category table; whether two focus values (chip included) name the same thing                |
| `eachErrorSpan()` / `getAllErrors()` / `errorGroup()`                | `logic/errorSpans.ts`                                 | One walk over every error; the navigator's list `(result, mode, dis)`; the same-term bucket     |
| `buildHtml(text, result, mode, dis, focusSign, find?)`               | `logic/buildHtml.ts`                                  | Backdrop markup; `findAtPos` names the sign/article/bare term at a position                     |
| `findText()` / `matchFrom()`                                         | `logic/findText.ts`                                   | Literal case-insensitive matches; which one a search starts on                                  |
| `ctxMenuItems()`                                                     | `logic/ctxMenuItems.ts`                               | The right-click menu for what `findAtPos` found                                                 |
| `computeClaimGraph()`                                                | `logic/claims.ts`                                     | Claim spans, refs, transitive `ancestors`, `depErrors`, `direct` parents                        |
| `claimStats()`                                                       | `logic/claimStats.ts`                                 | Counts, multiple dependency, DPMA/EPO thresholds                                                |
| `buildClaimTree()` / `claimChain()`                                  | `logic/claimTree.ts`                                  | Arc-diagram layout of the claim graph; what lights up while a claim is pointed at               |
| `computeCrossRef()`                                                  | `logic/crossref.ts`                                   | Description ↔ Claims comparison of two results                                                  |
| `buildRefList()` / `parseRefList()` / `reconcileRefList()`           | `logic/reflist.ts`, `refListParse.ts`, `reconcile.ts` | Derived list; the drafter's list; the diff between them                                         |
| `listTermIndex()` / `listExtra()` / `appliedListTerms()`             | `logic/listTerms.ts`                                  | Multi-word terms from the list (`sig` = content signature); how many extra words; which applied |
| `isSignToken()` / `compareSigns()` / `signVal()`                     | `logic/constants.ts`                                  | What counts as a sign (Arabic or Roman step); sort — all Arabic first, Roman grouped last       |
| `isClaimNumber()` / `startsWithClaimNumber()` / `stripClaimNumber()` | `logic/constants.ts`                                  | Line-leading claim numbers, never a decimal (`2.5 mm`) — all users must agree exactly           |
| `backdropScroll()` / `centerOffset()`                                | `logic/scrollSync.ts`                                 | Overscroll split; where to scroll so a span lands mid-editor                                    |
| `matchHeading()` / `splitPatentDoc()` / `detectLang()`               | `logic/headings.ts`, `docSplit.ts`, `detectLang.ts`   | Section detection, buffer split, language                                                       |
| `readDocx()` / `writeDocx()` / `planEdits()` / `orderSplices()`      | `logic/docx/read.ts`, `write.ts`                      | The OOXML edge                                                                                  |
| `alignLines()` / `conformClaim()` / `xmlText()` / `verifyExport()`   | `logic/docx/*`                                        | Line diff; claim-number placement; legal `<w:t>` text; read-back check                          |
| `editParagraph()` / `textEdits()` / `numberParagraphs()`             | `logic/docx/*`                                        | Edits inside the runs of a paragraph; the word diff behind it; the numbers Word shows           |
| `isQuantity()`                                                       | `logic/quantity.ts`                                   | Is this number a measurement (unit, decimals) rather than a sign                                |
| `importPatentDoc()` / `exportPatentDoc()`                            | `logic/importDoc.ts`                                  | The seam App calls (lazy)                                                                       |
| `bestSpot()` / `distribute()` / `connectParked()`                    | `logic/figures/autoPlace.ts`                          | Where a clicked sign's number stands; parking many at once; connecting a parked one             |
| `checkFigures()` / `sheetQueue()` / `signsByFigure()`                | `logic/figures/check.ts`, `figureRefs.ts`             | Missing/unknown signs; what a sheet still needs; which figure a sign is described with          |
| `readSheet()` / `readCaption()` / `settle()`                         | `logic/figures/readSheet.ts`, `captions.ts`           | A scan → figure numbers and signs; a caption as a pen left it; readings settled by neighbours   |
| `kept()` / `moveSheet()` / `renumberFigs()`                          | `logic/figures/model.ts`                              | The pages that go into the PDF; their order; figures numbered in it, printed labels covered     |
| `captionsIn()` / `layoutPatch()` / `retype()`                        | `logic/figures/relabel.ts`                            | Printed captions in a PDF's text; a glued label's box and type; what was typed on one           |
| `applyReading()` / `amend()`                                         | `logic/figures/model.ts`                              | Taking a reading in; changing every undo state at once                                          |
| `nameArrow()` / `leadTo()` / `dragArrow()`                           | `logic/figures/axis.ts`                               | A direction arrow's sign and its leader line; what a drag makes of the arrows of a system       |
| `layoutFlow()` / `stepsInText()` / `parseAfter()`                    | `logic/figures/flow.ts`                               | A sheet's flowcharts as boxes and lines; the text's steps; "I, IV" → the steps followed         |
| `exportFigures()`                                                    | `logic/figures/exportPdf.ts`                          | The figures with their labels as one PDF                                                        |
| `spawnBee()` / `stepBee()` / `beeGone()` / `countBees()`             | `logic/beeFlight.ts`, `beeCount.ts`                   | The easter egg                                                                                  |

## Features

### Modes

- **Description** and **Claims**, each with its own buffer; the mode buttons show a dot
  when their buffer has text
- Claims mode additionally requires signs in parentheses — a group such as `(6, 12; 13)`
  counts for every sign inside — validates claim numbering/dependencies and switches
  article checking to antecedent basis

### Claim dependencies (claims mode)

- `claims.ts` segments the buffer on the line-leading claim numbers and parses references:
  `according to claim 3`, `of claim 1 or 2`, `any one of claims 1 to 4`, `nach Anspruch 3`,
  `nach einem der Ansprüche 1 bis 4`, `preceding claims` / `vorhergehenden Ansprüche`. EN
  and DE patterns are always both parsed
- `depErrors`: references to **nonexistent**, **later** or the claim's **own** number, each
  with an edit-stable key (`claim>ref#ordinal`). Ranges expand into intermediates for the
  graph but only the literally written numbers are validated/highlighted. Bad references
  never create edges, so the graph is acyclic by construction
- The transitive closure takes parents highest-first and skips any already reached (a
  parent in the set arrived with its whole closure): O(claims²) rather than cubic on the
  ordinary "any one of the preceding claims" shape

### Cross-reference

- With both buffers non-empty, a sidebar section lists signs present in one and absent from
  the other, sign/term conflicts across buffers, and `notIntroducedInDesc` — claims signs
  that appear in the description only **bare** (mutually exclusive with `missingInDesc`)

### Word (.docx) import and export

- **Import**: drag a `.docx` anywhere (handlers on `window`, `preventDefault` on `dragover`
  AND `drop`, or the browser opens the file) or the Import button. Legacy `.doc` is
  rejected with a message. The drop overlay is `pointer-events:none` so the editor's
  `elementFromPoint` hover hit-testing keeps working
- **Sections come from dedicated heading lines only.** A paragraph qualifies when its
  ENTIRE text is a heading (after stripping a leading `III.`/`B)`/`5.1` label and a trailing
  colon). Description = after a `detailedDesc` heading up to the claims/sign list; Claims =
  after a `claims` heading up to the sign list/abstract. The abstract, figure listing and
  Bezugszeichenliste are excluded by construction; the sign list is returned as `signList`
  and fills the reference-list check
- The heading dictionary in `headings.ts` is data (add French = add an `fr` key). Exact
  whole-line matches cannot collide; the ordered `PATTERNS` take the long tail, up to 140
  characters, and refuse a line that reads as a sentence (a finite verb, a final `.`, `;` or `,`)
- **Some words make a heading only in the right place** (`depends`), and `locate` decides: an
  announcement of the claims needs a claim after it and must not be one; a bare "Description"
  counts only after the list of figures; "Description of the Drawings" over lines without signs
  is that list when another description follows; a table of contents (its styles, page numbers,
  or headings with nothing under them) is passed over; a "Summary" too long for an abstract ends
  nothing. Measured on 237 US patents: the claims found in 188 (181 before) and the description
  in 210 (186), all 188 opening with claim 1. **The German patterns are not measured**: they need
  real drafts
- **Without a description heading** the description is everything before the claims **except the
  reference list**: read as text, its rows gave every sign the term of the row above
- **Language comes from the matched headings** (claims heading wins); stopword scoring runs
  only when no heading matched
- **Word auto-numbered claims get the number Word shows** (`docx/numbering.ts`): lists sharing
  a definition count together, overrides restart them, a style can number a paragraph on its
  own, list 0 takes it out again, empty items count, bullets do not. `docSplit.ts` puts `N. `
  in front and records the prefix so export strips it again. Without this, claim segmentation,
  numbering, dependencies and antecedent basis all go silently dead
- **A list inside a claim is no list of claims.** Each claim is one sentence, so a list whose
  first item comes before the sentence has ended (and does not carry on its number) holds
  steps: no number in the buffer. `claimLists` records the decision, and `verify.ts` hands it to the second
  reading, as an edit may end that sentence. Claims labelled "1.2." or "IV." are flagged as
  `unusualNumbering`
- Headers/footers/comments/footnotes are separate ZIP parts (excluded for free); text boxes
  are skipped explicitly; tracked insertions kept; deletions, the place moved text came from
  and earlier formatting (`pPrChange`/`rPrChange`) skipped. The parts are found by their
  relationships, not by name
- **The reader and the writer are mirrors**: `<w:br/>`, `<w:tab/>`, `<w:noBreakHyphen/>`,
  `<w:softHyphen/>` ↔ `\n`, `\t`, U+2011, U+00AD. Add an element to one side and the other
  needs it too (dropping the hyphens once glued `cross‑section` together and deleted the
  hyphen on export)
- **Export writes back into the original file, character by character**: the reader records
  which markup holds which piece of the text (`TextPiece`), and `editParagraph` replaces only
  what changed, in the run it stands in. **Never rebuild a paragraph from its text**: that cost
  italics, pictures, equations, `w:sym`, footnotes, fields and bookmarks, silently. New text
  takes the formatting of most of what it replaces, or of what it follows; the second half of a
  split paragraph keeps its runs. With no imported source a fresh minimal `.docx` is generated
- **Deleting text never deletes what the buffer did not show** (`mustStay`): a paragraph with a
  picture, an equation, a section break or half a field stays, emptied and without a number.
  Footnotes and comments go with a deleted paragraph, and the banner says how many
- **Claim alignment** (each was a real defect): an inserted line becomes its own `<w:p>`,
  never a `<w:br/>`; `alignLines` never pairs a blank line with a real one; a new
  paragraph is cloned from the nearest paragraph WITH text (`templateNear`) and appends
  land after the last visible paragraph, lines above the first one before it (`head`); on
  an auto-numbered list ANY leading claim number is stripped (an insertion renumbers the
  ones below). Clones drop `w14:paraId`/`textId`, a section break, the marks of a tracked
  change and, when blank, their number. An edited line is known by its words (`similarPairs`),
  so what a paragraph holds stays with its text when lines above come or go
- **What the user left alone is not looked at again**: a paragraph whose text is unchanged is
  skipped before any numbering rule sees it. Conforming all of them gave every claim the first
  one's properties and cost it its formatting
- **The paragraph that closes a table cell is emptied, never removed** (`endsCell`): a cell
  without a paragraph is a corrupt file
- **Numbering style is preserved**: list in → list out, typed in → typed out, nothing
  imported → typed, and the FIRST claim decides which (a list further down may be the steps
  inside a typed claim). `conformClaim` makes a paragraph show what its line shows: a claim
  joins the list, and a line without a number leaves it — the second half of a split claim
  would otherwise be counted as a claim and shift all below. Opt-in per buffer
  (`planEdits(…, {claims: true})`) — a description line starting `1.` is prose. A list that
  comes from the style takes `numId` 0 to leave (`unlisted`): removing `<w:numPr>` does nothing
- **What is added at the end of a section stays inside it**: in front of the page or section
  break its last paragraph ends with (`endBreaks`: the new last paragraph takes the break over),
  and beside a table, not in its last cell (`ParaSrc.before`/`after`), unless the line was split
  off that cell's text. A page break outlives the paragraph it stood in
- **`.docm` comes back as `.docm`** (`wordExt`): macros and content types stay in the file, and
  Word refuses one whose name does not fit them
- **The reference list is not always written back.** `refListWritable` refuses
  `noSection` and
  `table` (cells are separate paragraphs; diffing would move values between cells). The
  other buffers still export and the banner names the reason — only if the list was edited
- Overwriting non-empty buffers asks first; a dismissible banner reports what was detected
  with a one-step **Undo**, which also brings back the file the restored text came from.
  Banner messages are i18n KEYS resolved at render time (the import may have just changed
  the language); a clean export takes an earlier message down
- An import deliberately keeps dismissals, term overrides and a list the new file has none for
- `imported` (bytes + provenance) is deliberately not persisted; a refresh keeps the text
  but drops round-trip export

#### Three guards on "exactly those changes and no others"

1. **Buffers are disjoint by construction** (`docSplit.ts`): each section is clipped at
   every other LOCATED section's heading. Without it an amendment sheet (claims before
   description) gave both buffers the same paragraphs and export wrote two texts over one
   range. Clipping only at located sections is deliberate — clipping at every heading of a
   kind would truncate a German description at its own `Ausführungsbeispiel 2`
2. **`orderSplices` refuses a splice set it cannot apply safely** (`docx/write.ts`).
   Splices apply back-to-front; at one offset an insertion and a replacement can meet, and
   applying the insertion first mangled the XML. Replacement goes first; anything still
   overlapping throws `DocxError('spliceOverlap')`. The comparator is a subtraction, not
   `? -1 : 1`
3. **The written file is read back and compared** (`docx/verify.ts`), all three buffers of it,
   tolerating blank lines the buffer need not show (trimmed edges, an emptied table cell) and,
   when the claims are a Word list, WHICH number a claim has. THAT a line is a claim must
   agree: dropping the numbers altogether hid a feature line that had become a claim. A number
   Word will show differently is reported apart (`renumbered`), as claims cite each other by
   number. Paragraphs nobody edited and everything outside the sections must come back byte
   for byte, except for a break that moved behind an added line, and no picture, equation or
   section break may be missing (`error: 'touched'`). The sections are found by following the
   splices (`offsetAfter`), not by looking for headings again: a line typed into a buffer may read
   as one. The file is still delivered on failure, with a banner naming the first differing line

Plus `docx/xmlText.ts`, the only producer of `<w:t>` content: pasted PDF text carries form
feeds, C0 controls and unpaired surrogates that XML 1.0 cannot hold; they are dropped (and
CR, which a parser would turn into a line break). Re-importing does not prove
well-formedness — use `xmlFault` in tests.

Known `.docx` limitations: text changed inside a field result goes back when Word updates the
field; new text has no sub- or superscripts; a buffer with no section in the source cannot be
written back; `<w:sym>` is not read; table paragraphs import as flat lines; in a very long block
where every line was edited, lines more than some hundred places from where they were expected are
paired by position (their text is right, their formatting may be a neighbour's). Checked with
LibreOffice, never with Word itself.

### Reference-list check (reconciliation)

- The left pane takes the draft's own list (pasted, or auto-filled by import) and diffs it
  against the active buffer's signs — description when there is one, else claims. Reports
  **listed but never used**, **used but never listed**, **term mismatch** and a sign
  **listed twice**. Terms compare on stems
- `parseRefList` is liberal about the separator (`10 housing`, `12 - cover`, `14\tshaft`,
  `16: seal`, `18) flange`) and strict about one thing: the line must START with a sign
- **One row may name several signs** (`8, 9 wheel`, `8/9`, `8 and 9`, `18-22 rivets`): an entry for each.
  Its term cannot tell them apart, so "front wheel 8" agrees with it (`shared`, and `kind` in
  `reconcile.ts`). What lies within a range counts as listed but is never missed (`implied`). A number
  that belongs to the term stays there: `10 12 V battery`, `10 - 12 V supply`, `1 - 5/2-way valve`
- The list is also **read into the extraction**: its multi-word terms apply to both buffers
  (see Multi-word Terms). The panel says so with an `ⓘ` note (information, not a finding)
- Persisted under `rsc_reflist`; cleared by Reset all; restored by import Undo. On a large
  document (>5000 chars) the list input is debounced with the buffers, and the index keeps
  its identity while its parsed content (`sig`) is unchanged, so typing in the box does not
  invalidate both extraction memos

### Claim-set statistics (claims mode)

- Total / independent / dependent / longest chain, **multiple dependency** (an EPO fee) and
  claims depending on a multiply-dependent claim; DPMA from the 11th claim, EPO from the
  16th and again from the 51st (the two EPO bands are exclusive; the two offices are
  reported independently). No USPTO thresholds — a test asserts none are emitted
- `THRESHOLDS` are counts, not currency. A range (`claims 1 to 4`) is ONE multiply-dependent
  claim. **Nothing here is an error** — rendered as `ⓘ`/`--info`, never the warning triangle

### Claim tree (claims mode)

- A Section below the claim-set panel, drawn when at least one claim cites another. An **arc
  diagram**: one row per claim number in document order, every back-reference drawn in a
  gutter left of the numbers with its **arrowhead on what is referred to** (`buildClaimTree`).
  Not an indented tree on purpose: drawn in document order, a parent's trunk runs through
  the claims between it and its child ("4. … of claim 2" crosses claim 3); one node column
  with every edge left of it cannot collide on any DAG
- **A run of consecutive claims cited together is ONE bracket**, not an arc per claim: "any
  one of the preceding claims", "claims 1 to 4", "claim 1 or 2". A claim's parents split
  into runs of adjacent ROWS; a run of two or more is a bar along the run (the claim's
  arrow into its near end; the far end turns into an arrow on the claim the run opens with,
  so the path reads claim → bar → claim 1 — a bare tick there left the direction unclear),
  a lone parent an arc. Twenty "preceding
  claims" claims were 190 arcs. **Brackets opening on the same claim share a lane**, so that
  set is one bar with an arrow from each claim; different openings share a lane only with a
  free row between them (`LANE` apart otherwise, longest outermost). Arcs reach with √span
  up to `MAX_BULGE` and never into the lanes
- Pills: independent = `--accent` fill, multiple dependency = `--info` ring, a claim with an
  invalid reference = dashed `--dep` ring (wins over the fill — a claim whose only reference
  is invalid has no parent). Independent claims carry their opening words as a label
- Pointing at a row (hover or focus) lights its ancestors, its descendants and the edges
  between them (`claimChain`; a bracket lights whole), dimming the rest by **token swaps,
  not opacity** — each edge is a `<g>` of line + arrowhead in `currentColor`, so a state is
  one `color`. A click selects the claim number in the editor. Rows are real buttons whose
  accessible name spells out the parents (`compactRanges`: `1–4, 7`)
- Lazy chunk (`LazyClaimTree`, in `budget.ts`'s `LAZY`): layout and component load only when
  claims mode has something to draw

### Figures (the figure editor)

A third **view** beside the two modes (`View` in `TopBar.tsx`). Deliberately not a `Mode`: the
logic layer's modes are two ways of checking a text. The text view is hidden behind it, not
unmounted (caret, scroll and undo survive), and the editor stays mounted behind the text.

- **One idea carries it: there is always a next sign, and a click puts it where it belongs.**
  The queue decides which (the signs the description mentions with this figure), typing
  digits anywhere overrides it (new or used again), `autoPlace` decides where the number
  stands. One click per sign; every departure starts from there, never from a dialog
- **A click in the list selects** (checkboxes; `Shift` a range, `all` a section). The selection is a
  queue made by hand (`chosen`): it comes before the one made from the text, survives turning the
  sheet, and is worked off click by click, so one row + one click in the drawing still places one
  sign. The main button then reads **Add N selected** and parks them all, as Distribute does
- **A sign the text does not have yet** is typed: over the figure, or in the box above the list,
  where `24 spring` keeps its term. It is listed under _Not in the description_ until the text has it
- **Gestures** (`Stage.tsx`): click an element = number + leader in the nearest clear paper
  (previewed under the pointer); drag from an element = the number goes where it is let go,
  or, dropped on an existing number, that one gets another line; drag a number or a tip to
  move it (a tip dropped on its number is removed); `Shift` keeps the sign, `Ctrl` adds a line
  to the last or selected number, `Alt` leaves the line out; double-click or `Enter` renames
- **Keys**: `↓`/`↑` step signs, `←`/`→` sheets, `L`/`A`/`N` line / arrow / none, `D` direction arrow, `Del`,
  `Ctrl`+`Z`/`Y`, `Ctrl`+`S` export, `Ctrl`+`F` the sign box, `Esc` stops placing (a drag then
  pans). Unmodified keys are safe here because no text field holds the focus; App's own
  text-only bindings are off meanwhile (its second `useHotkeys`)
- `L`/`A`/`N` restyle a number only when it was **picked by hand**; otherwise they set the style
  of the next one. An arrow for the device and lines for its parts is the usual mix, and
  restyling the number placed last undid it
- **Distribute** parks a figure's signs (or every figure's) around the drawing, dashed until
  connected; each click then connects the next. A parked label takes the best free or parked
  place for its element (`connectParked`) — its first place was a guess. One moved by hand
  (`auto: false`) stays put
- **Direction arrows** (`axis.ts`; axial and radial, x and y): a mode like _Replace label_ (button or `D`).
  A drag draws one, a click puts two at right angles, and the sign field opens for each in turn; empty is
  an answer. An arrow is a `FigLabel` that brings its own element (`axis`), so moving, renaming, leader
  styles, undo, saving and the PDF all work on it as on a number. **A letter stands at the tip, a number
  gets a leader line**, until the drafter sets it otherwise. Arrows that start at one point are one system
  and move together; a new end is straightened when it is within 4° of level, upright, or the axes
  already there. The check knows a letter is no sign ("X" and "C" are Roman numerals, too): on an
  arrow, only numbers and what the text has count. Arrows are obstacles for `autoPlace` like leaders
- **The ink map**: the sheet as a coarse marked/blank grid in summed-area tables, so any box
  query is four lookups and the preview holds 60 fps. Its `bounds` skip blobs under a quarter
  of the largest (page number, "FIG. 1"), or signs park half a page away
- **The check is the palette**: on no figure yet / on the figures / **not in the description**
  (warned about on the sheet too, and once more on export) / not needed (dismissed by the
  drafter). Signs already printed in the drawing's text layer count as placed. A sign whose
  term now has another number in the text offers `12 → 22` for all figures
- Without a description it checks against the claims, then the reference list, then nothing
- **A method flowchart** is a sheet nobody uploaded (`Sheet.flow`, `src: ''`): a box per step, joined
  by arrows or plain lines, captioned "Fig. N". **A box holds the step's Roman numeral and nothing
  else** but the boxes of its sub-steps — asked for that way, and PCT Rule 11.11 allows no more than short catchwords anyway. So the panel, which
  takes the place of the palette, describes only the flow: a row per step with its numeral and what
  it _follows_. Both fill themselves in (`Step.sign` and `Step.after` are set only where they differ
  from counting on and from "the one above"), so a sequence takes no typing, and a branch, a
  merge or a loop one field. A new chart starts with the Roman numerals of the text that are on no
  figure yet (`stepsInText`, "step IV" included), else with three that carry on from the last chart
- **Sub-steps** (I.1, I.2; `Step.sub`) stand inside the box of their step. The list stays flat: a sub-step
  belongs to the last step above it that is none (`hosts`), and numerals, "follows", inserting and removing go by
  box, so no line ever leads into one. **The numeral says where a step stands**: typing `I.1` below step I
  puts it in, `III` takes it out. A numeral set by hand is kept without its step's (`.5`), so it follows when that is
  renumbered. Numerals of the text go into the box of their step (`addSigns`); without that step they stand by
  themselves. **They are just boxes, stacked, unless the drafter has them connected** (`Flow.linked`; the choice shows
  once there is a sub-step): then they follow each other as steps do, and only then have they a "follows" field.
  In charts saved before there were sub-steps a `II.1` stays the box of its own it was. No third
  level: `I.1.1` is no sign
- **Two flowcharts can share a sheet** (`Flow.charts`, `PER_SHEET`), each with its own steps and its own
  figure number out of the sheet's `figs` ("3, 4"; `chartFigs` counts on where one is missing).
  Arrows or lines is one choice per sheet. They stand below each other or, where that leaves more room,
  side by side: `layoutFlow` tries every way and takes the largest type, then the fewest
  columns, then the widest gaps
- `layoutFlow` is the one layout, for screen, thumbnail and PDF. Steps stand in rows; a line that skips
  a row passes the chart on the right, one that leads back up on the left, so **no line runs through
  a box** (tests draw 300 random flows, 300 random pairs and 300 with sub-steps). Lines share a level stretch only where that still
  says who goes where (`isSquare`). What is in a box is a chart of the same kind, measured first (`boxesOf`), so rows
  differ in height: columns break by height, and what happens in a gap counts from the row (`lowOf`), not
  from the box. A long sequence wraps into columns before the type shrinks; the size
  control then shows the size really drawn, and warns below 3.2 mm
- **Several files become one PDF** in the page overview (`Pages.tsx`), which opens by itself when a second
  PDF arrives and otherwise by _Arrange pages_: click a page to leave it out or take it in, drag it (or
  `Shift`+arrow, or its buttons) to another place, a whole file at once. A page left out keeps its place and
  everything on it (`Sheet.off`); `kept(doc)` is the document without them, and **the check, the strip
  and the export only ever see that**. The whole one is for the overview and for edits
- **A printed "FIG. 3" is replaced by gluing** (`Patch`, `relabel.ts`): a white box with text over it, as with
  scissors and paper. The label holds `#` for the number, so it follows the sheet's; writing "Fig. 5" on it
  sets the sheet's, and any other text just stands there. Where the printed one is (`Sheet.captions`) comes from the
  PDF's text or from the reading, wording and "(PRIOR ART)" included, so _Replace label_ takes one
  click; without that the box is drawn, or put with a click. **It covers and does not delete**: the old label stays in the
  file underneath, and the help says so
- _Renumber the figures_ (offered when they do not run 1, 2, 3 …: PCT Rule 11.13(k), 37 CFR
  1.84(u)(1)) covers only the labels that change. Views of one figure stay together and are lettered
  anew, a single one loses its letter, and Fig. 1 of another file is another figure (`family`; `settle` goes by
  file for the same reason). A sheet whose number was only counted has no printed label to cover
- A flowchart always has a figure number, as its caption is ours to write; drawings added after a
  chart that was there first go before it. Its numerals count as placed in the check, nothing is
  ever placed on it, and a failed layout is not possible (the type shrinks until it fits)
- **Import**: PDF pages with more than 1200 characters are prose (`Sheet.prose`): left out, but there in the
  overview ("Choose pages"), and without a figure number if taken in; images are laid out on A4 inside the PCT margins. TIFF and password-protected PDFs are refused by name
- **Figure numbers** come from the PDF's own text where it names them. Everything else is `unread`:
  numbered by its turn at once (`from: 'count'`, shown as `Fig. 2?`) and read off the picture in the
  background. What the drafter says is never overwritten; `Enter` in the field confirms a counted
  number. A reading also yields the signs already in the drawing (0.9 sure or not at all: a wrong
  one hides a missing sign) and leaves scanned pages of text out, like those of a PDF
- **Hidden text is not the PDF's own text**: scanners and patent databases lay what their OCR made of
  a page invisibly over it (text rendering mode 3), and on drawings it is often wrong ("Fig. 56" for
  5G). Such a page is read like any scan; its number only stands in until then
- **A reading is not an edit**: `amend` applies it to every undo state, keeping the sheets they share
  identical, because `travel` finds the sheet an undo changed by identity. `Sheet.read` keeps the
  numbers as read, and `settle` starts from those after every sheet, so the order does not matter
- **How a scan is read** (PP-OCRv6 small on ONNX Runtime, WASM, one thread: more need headers GitHub
  Pages cannot send). The detector looks at 800 px for signs and small print and at 360/420/480 px
  for captions, since large script is only found small; captions are read several times, cut out of
  the full 300 dpi, and vote; a sheet with writing on its side is also read turned, and
  unless the first way round is sure, the other way too (upside down "FIG. 2A" makes a passable "Fig. 4"; 36
  made-up sheets on their side: 36 right, 33 before). The networks
  must take **handwriting**: Tesseract was tried and read none of the hand-lettered sheets. Measured
  on 110 sheets of issued US patents (1880–2013) **as `greySheet` renders them** (another renderer
  gives other results): 107 right, 8 of the 11 hand-lettered ones among
  them, none with a wrong number. Weak: ornate script and very dense
  old sheets. Repeat such a measurement when touching `captions.ts`: a looser pattern costs wrong
  numbers, and a wrong number is worse than an honest `?`
- **Sheet units are PDF points**, origin top left. `sheet.matrix` is PDF.js's viewport transform
  at scale 1; the export applies its inverse, which is what makes rotated and cropped pages
  come out right
- **Export copies pages, never redraws them**: vectors stay vectors. A PDF that forbids copying
  is written as an image and the banner says so
- **Leaders are swung**: one gentle S per leader (`leaderLine`, a single cubic), mirrored left
  and right of a figure, the arrow coming in straighter so its head points at the thing. Screen,
  preview, PDF and `autoPlace`'s collision checks all take it from there; the checks run on the
  curve flattened to 8 pieces, by extent first (straight-line checks would miss real crossings,
  and naive ones took 20 ms a preview)
- **The signs are Arial.** The screen asks for it by name. The PDF has to carry it and Arial must
  not be shipped with the app, so the export reads it from the user's computer (`arial.ts`, one
  permission prompt, Chrome/Edge only) and embeds the few glyphs needed. Otherwise it embeds the
  stand-in **under its own name** and the banner says so — never label it Arial. `localArial()`
  must be called straight from the click or key press: the API demands one
- Sign size defaults to 14 pt = 3.4 mm digits; below 3.2 mm (PCT Rule 11.13(h), 37 CFR
  1.84(p)(3)) the size control warns. `sheetScale` enlarges on oversize paper and must never
  shrink below 1
- **Saved in IndexedDB** (`refcheck-figures`; localStorage cannot hold a PDF), written on every
  change: a write left for `pagehide` does not finish. Reset all deletes the database and
  remounts the editor (`figKey`)
- Undo lands on the sheet that changed and offers the sign it took back

### Keyboard

- Chosen for a **German layout**: `Ctrl`/`Cmd`+`↓`/`↑` step through errors (Up/Down, not
  Left/Right — `Ctrl`+`←`/`→` is word movement in a textarea), `Ctrl`+`Shift`+`↓`/`↑` step
  within the **same term** (bucket = `errorGroup`: the term stem, or the category for
  term-less errors; a single-error term stays put; measured from the arrows' cursor unless
  a card click moved the focus — `anchorIdx`), `Ctrl`+`F` finds text, `Ctrl`+`Shift`+`F`
  focuses the sidebar filter, `Ctrl`+`M` mode, `Ctrl`+`B` / `Ctrl`+`Shift`+`B` fold the
  panes, `Ctrl`+`O` import, `Ctrl`+`S` export, `Ctrl`+`?` help (`?` reports `e.key === '?'`
  on both layouts), `Escape` closes the find bar / context menu. `Ctrl`+`[`/`]` still work,
  undocumented
- **Every binding takes a modifier**: `useHotkeys` suppresses unmodified keys while typing,
  and the editor holds focus nearly always. A bare `/` was removed for that reason
- The help screen (`?` button, lazy chunk preloaded on hover/focus) is the app's **only
  focus trap**; it restores focus to its opener, as `CtxMenu` does
- Cards are keyboard-reachable via `activatable()` (`role="button"`, `tabIndex`, Enter/Space)
  because they contain a nested dismiss button and cannot be `<button>`s. The handler fires
  only when `e.target === e.currentTarget`, so a nested button keeps its own activation

### Find in text (Ctrl+F)

- Searches the **draft**, not the findings (that is the sidebar filter). Literal,
  case-insensitive, via a regex with the `i` flag over the ORIGINAL string — `toLowerCase`
  is not length-preserving (U+0130), so offsets off a lowered copy can be wrong
- Capped at `MAX_MATCHES` (5000); the counter shows `+` at the cap
- Matches **win over the error marks they overlap** (`buildHtml` merges them in a separate
  pass), stepping keeps focus in the search box (`scrollTo(…, focus=false)`), the search
  starts **from the caret** and wraps, and matches are computed against the **debounced**
  buffer (the same string the marks are placed in). Editing with the bar open re-highlights
  but does not re-jump

### Reference numeral list

- A collapsed-by-default Section in the left pane: `sign → term → count`, with a Copy
  button (tab-separated) beside the header. Dominant term = most frequent, tie-broken by
  width, then first appearance — but a cumulative back-reference never competes (see
  Cumulative References)

### Error categories (`logic/errorKinds.ts`)

The four non-sign categories — article, missing sign, claim numbering, claim dependency —
are rows of one table. A row reaches its records (`items: (res) => res.artErrors`), gives
its dismissal key, span, term (or null), highlight class, search predicate and the
presentation data (glyph, colour token, i18n keys, message formatter). `errorSpans`,
`buildHtml`, `App`, `Sidebar`, `StatusBar` and `ErrorCard` loop the table.

**Adding a category**: produce it in `extract.ts`, add a row, add the i18n keys, define
`--<color>` / `--<color>-bg` in both themes, and list the field in `EMPTY_RESULT`
(`App.tsx`, spelled out and annotated so the compiler catches an omission).

Three things must not be "simplified" (guarded by `errorKinds.test.ts`):

1. **The dismissal prefixes are a storage format** (`s:` `a:` `b:` `n:` `d:` in users'
   `localStorage` under `rsc_dis`). They stay literal in `disKey`; never derive them from `id`
2. **`focus.key` is not uniform**: the sign string for a sign, a character offset otherwise.
   `focusCycle`, `anchorIdx` and each card's `focused` comparison depend on it
3. **`navProp`** (`ae`/`bt`/`ne`/`de`) is the property `getAllErrors` carries the raw record
   under; the tests read it by name

**Signs are deliberately not a row** (severity, several occurrences, term chips, their own
card), and `ctxMenuItems.ts` stays per-category for the same reason.

### Error management

- Click a card to jump to its occurrence; clicking the same card again cycles to the next
  (document order), and the click after the last clears the focus (`focusCycle`, keyed by
  the `focusOcc` cursor). A **term chip** on a sign card cycles only the occurrences written
  with THAT term, selecting term + sign ("shaft 22"); `Focus` carries an optional `term` and
  `sameFocus` decides advance vs restart. `onFocusSign(sign, term?)` is the one callback
- Hover a sign in the editor to highlight its card and vice versa; dismiss individually or
  all; the status bar steps through errors
- **Right-click menu** acts on a sign, an article or a bare term at the caret. Sign:
  extend/reduce term, **correct a mistyped sign** (`suggestSign`; frequency decides, the
  count is in the label, refused on an even split or a tie; only the sign's characters are
  replaced), dismiss. Bare term: extend/reduce, **insert the missing sign** (` 10` or
  ` (10)` in claims mode, offered only when the term has exactly one sign), dismiss.
  Article: dismiss. Both edits re-check the span against the live buffer before splicing
  (the spans come from the debounced extraction) and leave the caret after the edit
- **Reset all** (fixed bottom-right, behind a confirm) clears overrides, dismissals, both
  buffers, the reference list and the imported document

### Multi-word terms

A term is the base noun in front of a sign unless something widens it:

- **The drafter's reference list** (`listTerms.ts`): `30 control unit` states the term is two
  words. The match is on the **whole phrase** (a list holding `control unit` does not widen
  "the drive unit 40"); the longest listed phrase wins; stems compare; the index is keyed
  on the **last two words** so a list naming three hundred "… element"s stays O(1)
- **The ordinal pattern** ("first bearing" / "second bearing") — `detectOrdStems` learns the
  base noun from one modified occurrence and widens every later modified occurrence
- **A manual override** via Extend/Reduce term (`rsc_mwo`), an absolute width from the term
  as displayed. It **wins outright over both automatic sources, including an explicit 0**
  (deleting the key at width 1 handed the term straight back to the list). The two automatic
  sources take the wider

Words consumed by a multi-word term are not bare-term errors; a bare occurrence of a
widened term is reported as the whole phrase. The `2w` badge comes from the recorded term.

#### The modifier vocabulary (`EN_ORD` / `DE_ORD`)

`isOrd` matches the raw lowercased word against this table; any of them directly in front
of the base noun widens the term. **Numberings and qualifiers behave identically** (a
split, with only numberings droppable, cost a table and bought nothing). German is generated
as stem × the five adjective endings `-e -en -er -es -em`, because hand-listing is how
`oberer`/`oberes`/`oberem` once went missing — and a missing inflection silently drops the
term back to its base noun.

|        | **Numberings**                                                                                            | **Qualifiers**                                                                                                                                                        |
| ------ | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **EN** | `first` `second` `third` `fourth` `fifth` `sixth` `seventh` `eighth` `ninth` `tenth` `eleventh` `twelfth` | `further` `other` `another` `next` `upper` `lower` `inner` `outer` `front` `rear` `left` `right` `top` `bottom` `primary` `secondary` `main` `auxiliary` `additional` |
| **DE** | `erst` `zweit` `dritt` `viert` `fünft` `sechst` `siebt` `siebent` `acht` `neunt` `zehnt` `elft` `zwölft`  | `weiter` `zusätzlich` `primär` `sekundär` `ober` `unter` `inner` `äußer` `vorder` `hinter` `link` `recht` `ander`                                                     |

`constants.test.ts` pins the sets against this table in both directions. **A modifier may
also be an excluded word**: `EXCL` bars a word from being the **base noun** only, so
`a further 200 rivets` registers no term while `a further shaft 20` is `further shaft`
(`collectTermToks` ends on an excluded word unless it is a modifier and the base noun is in
hand). What catches a real slip is the **one-candidate rule** below: a CHANGED modifier is
two widened terms under one sign; only a DROPPED one is forgiven.

### Cumulative references (`logic/cumulative.ts`)

```
Die Vorrichtung umfasst eine erste Welle 10, eine zweite Welle 20 und eine dritte Welle 30.
Die Wellen 10, 20 und 30 sind koaxial zueinander angeordnet.
```

Read literally the second line is three errors; all are artefacts of a correct draft. The
rule folds the shortened occurrence into the widened term it refers back to when ALL of:

- **Same sign** — the identity; no proximity/plural/list heuristic on top
- **Exactly the modifier dropped** — the widened stem minus its first word, stem for stem
- **The dropped word is a modifier** (`isOrd`), not any first word — a list-declared
  `control unit` written as "the unit 30" is a departure, not a shorthand
- **One candidate** — a sign carrying both `erste Welle` and `zweite Welle` is the
  inconsistency the tool exists to report, so nothing folds

The folded occurrence is still counted and still needs parentheses in claims mode; it loses
its own term entry and stays out of the raw spellings (so the list prints the widened
form), the article check and that check's evidence positions (a German plural
back-reference takes "die" whatever the gender). A sign-less "die Wellen" is then not a
missing-sign finding. A manual reduction removes the widened form and the real conflict
is reported.

### Article checking

- **Description**: first use (by document position) must take an indefinite article, later
  uses a definite one
- **Claims (antecedent basis)**: "introduced" is per claim chain — earlier in the same
  claim, anywhere in an ancestor claim (transitive, ranges and "preceding claims" included),
  or before the first claim. A second independent claim may say "a device" again; "the
  seal" in a chain that never introduced one is flagged
- German der/die/das gender consistency applies in both modes

### Sign detection

- `SIGN_RE` (1–5 digits, optional trailing letter, optional prime — `10` and `10'` are
  distinct) and `ROMAN_RE` (UPPERCASE Roman step 1–3999 plus `I.1` substeps; `mm`/`cm` and
  `In`/`Die` never match). `isSignToken` branches on the first character (it is the hottest
  predicate — three passes per extraction)
- **Quantities are no signs** (`isQuantity`): a number with a unit ("2.5 mm", "5 %", "20 bis
  30 mm"), and the digits after a decimal point. "in", "min", "second" and "A" are missing from
  the units because they are words. Without a unit "10.1" stays sign 10 (some drafts number that
  way) and "10,12" a list
- **Bracketed paragraph numbers** (`[0012]`, `[18, 20]`) are never signs and do not satisfy a
  bare term. **Cross-reference words** (`figure`, `claim`, `Figur`, `Anspruch`, …) are in
  `EXCL`, as are the range connectors `to`/`bis`
- **Ranges/lists** register every literally listed sign under the shared preceding term:
  `18 to 22`, `18 bis 22`, `18–22`, `18, 20 and 22` / `6, 12; 13`, EN + DE. The
  digit-connector-digit adjacency keeps `a housing 12 and a cover 14` apart. Endpoints only.
  `CONNECTOR_ALT`/`RANGE_DASHES` are shared with the claim-reference parser — do not
  re-declare them
- **Parenthesised groups**: a `(…)` whose interior is only signs counts as parentheses for
  every sign inside; `(see 10)` does not qualify
- Signs with no preceding term go to `noTermSigns` (used by cross-ref only)
- Not handled: letter-prefix signs (`A10`); a date's trailing list (`January 3, 2020`
  registers `2020`); a sign glued to a word (`housing12`); an UPPERCASE abbreviation that
  is a valid numeral (`MM`, `DIV`) directly after a term word

### Layout, fonts, theme

- Three columns: reference list | editor | reference signs. Only the editor is fluid; both
  side panes collapse to a 34px rail (persisted in `rsc_panes`) — **collapsing is CSS, not
  unmounting**, so the mobile tab bar (≤860px, one pane at a time) and the desktop chevron
  cannot disagree; 861–1100px narrows the panes first. Both panes are named `complementary`
  landmarks. The left pane renders even with an empty document
- **No web fonts.** `--font-ui` (proportional) and `--font-mono` (the editor) are system
  stacks; six `.woff2` files were 54% of the critical path. The two are not interchangeable:
  the textarea and the backdrop must share `--font-mono` or highlights slide off the text
- Themes: light / dark / system (`rsc_theme`, applied to `<html data-theme>`; the inline
  script in `index.html` sets it before the app mounts). **Both palettes clear WCAG AA on
  every surface** (`palette.test.ts` also pins `text > text-muted > text-dim`, `--on-accent`
  on `--accent`, and scans the stylesheet: no partial `opacity` on text, no literal colours)
- `--info` marks informational content (claim-set panel, list note); `--find` is a hue no
  error category uses
- Section headers (`.sec-lbl`) are real buttons reset to read as uppercase labels; the
  `Section` component is the one implementation for both panes

### Persistence and the editor's two layers

- Buffers, language, mode, dismissals, overrides, list and panes persist (see the key
  table); everything goes through `usePersistentState`. The two buffers debounce their
  writes (400 ms — an undebounced write serialised 200 KB per keystroke) and flush on
  pagehide/visibilitychange; a quota failure shows the storage-full banner instead of
  silently losing work
- Extraction is debounced (200 ms) for documents ≥5000 chars, and the **first extraction of
  a restored buffer is deferred past first paint** (`useDebounced`'s `initial`): 4199 ms →
  227 ms to first render at 4× CPU throttle with two 112 KB buffers
- The textarea and the highlight backdrop are two scroll-synced layers built from the same
  debounced buffer. `buildHtml` appends a trailing-newline sentinel so both share one
  `scrollHeight`; `useEditorSync` re-mirrors the scroll after the backdrop commits (a large
  paste scrolls the textarea before the taller backdrop exists), but only once the editor
  has ever scrolled — reading the geometry at mount forced the whole first layout inside the
  mount task (46 of 78 ms)
- **Jumps land mid-editor, measured**: a `Range` over the backdrop (`spanBox`) gives the
  real position (a wrapped patent paragraph made the old newline-count estimate land a
  screenful off); `centerOffset` centres and clamps; the estimate survives as the fallback
  when there is no layout
- **Elastic overscroll**: `overscroll-behavior: none` on both layers (load-bearing, a test
  asserts it), and `backdropScroll` applies any residual overshoot as a `translateY`

### Offline support

- **The shell is precached at install** (`cache.addAll` over the list `swPrecache.ts`
  injects); a worker that only fills opportunistically is empty after the first visit
- **Lookups pass `ignoreVary`**: static hosts send `Vary: Origin`, module requests are CORS,
  and every precached entry was rejected — findable only in a real browser; do not remove
- **The cache name carries a build id**, so `activate` actually evicts the previous deploy;
  an unchanged hashed chunk is copied across from the old cache rather than refetched
  (hashed URLs only; navigation/manifest/icon are always refetched). Non-2xx rejects the
  whole install (`build/swInstall.test.ts` runs the shipped worker against a fake
  CacheStorage)
- Navigations and unhashed assets are network-first with a cached fallback; everything else
  cache-first. The lazy chunks (`.docx`, bee, help) are precached, which is the rule that
  makes deferring anything safe here
- Verified in Chromium: first visit precaches; offline hard reload boots, extracts, and a
  first-ever `.docx` export works

### The bee

- Two triggers: a rare random draw (Bernoulli per 10 s tick, mean 5 min — memoryless) and
  typing **bee** (or **Biene(n)** in German) — fires when the **count rises** in the
  **debounced** text, so a restored buffer or `beetle`/`Bienenstock` summon nothing; a
  language switch re-baselines. Up to `MAX_BEES` (5). `prefers-reduced-motion` suppresses
  only the random appearances
- `beeFlight.ts` is the pure motion model (jittery, hover ~25% of waypoints). `Bee` writes
  transforms straight to the DOM in a rAF loop (a 60 fps `setState` re-rendered the app),
  holds `onDone` in a ref with `[]` deps, and is `pointer-events:none` (hover bubble is
  geometric). Lazy chunk; `countBees` lives apart so nothing eager imports the model

## Data flow

```
textarea (per-mode buffer)                reference list (pasted or imported)
   │ debounced ≥5000 chars                     │
   ▼                                           ▼
tokenize() ─▶ extractData(text, lang, mwo, autoMW, isClaims, listTermIndex())
                 │  {signData, termData, artErrors, bareTerms, numErrors, depErrors,
                 │   noTermSigns, claimGraph}   (claims mode: computeClaimGraph inside)
                 ├─▶ classify()          per-sign 'warn' | 'ok'
                 ├─▶ getAllErrors()      status-bar navigation (via eachErrorSpan)
                 ├─▶ buildHtml()         backdrop marks (via eachErrorSpan) + find matches
                 ├─▶ computeCrossRef()   both results (App memoizes each buffer's)
                 ├─▶ reconcileRefList()  list vs the description (or claims) result
                 └─▶ claimStats()        the claims result's graph
```

The figure editor hangs off the same results: `textSigns()` takes the description's (else the
claims') `ExtractResult`, `signsByFigure()` its text, and `checkFigures()` compares them with
the `FigDoc`.

## localStorage keys

| Key           | Purpose                                                                |
| ------------- | ---------------------------------------------------------------------- |
| `rsc_theme`   | `'light'` / `'dark'` / `'system'`                                      |
| `rsc_lang`    | `'en'` / `'de'`                                                        |
| `rsc_mode`    | `'description'` / `'claims'`                                           |
| `rsc_desc`    | Description buffer (debounced write)                                   |
| `rsc_claims`  | Claims buffer (debounced write)                                        |
| `rsc_reflist` | The drafter's reference-sign list                                      |
| `rsc_dis`     | Dismissed-error keys (JSON array; see `disKey`)                        |
| `rsc_mwo`     | Manual multi-word overrides (base stem → extra words; explicit 0 wins) |
| `rsc_panes`   | Which side panes are open                                              |
| `rsc_view`    | `'text'` / `'figures'`                                                 |
| `rsc_figs`    | Number of figure sheets (the dot on the button); empty for none        |

The figures themselves are in IndexedDB, database `refcheck-figures`: one record per uploaded
file and one for the document.

## Payload

`npm run budget` (CI, after the build) measures gzipped transfer: **critical path 44.7 KB /
50 KB** (index.html with inline CSS 5.9, entry chunk 31.3, vendor 7.4), **precached shell
127.6 KB / 128 KB** (the ceiling was 120 before the page overview and the glued labels, 6.7 KB of the
lazy Figures chunk), and on a ceiling of their own the **PDF libraries 669 KB / 720 KB** (PDF.js
102 + its worker 394, pdf-lib 172). Ceilings, not targets.

The PDF libraries are precached too (offline import and export must work) but in the
background, and as chunks of their own (`manualChunks`) so a deploy carries them over instead of
refetching them. They are budgeted apart because at seven times the rest of the app they would
hide any growth in it.

**What reads scans is 8.2 MB / 9 MB** (runtime 3.6, reader 2.7, detector 1.8) and is NOT precached:
fetched when the first scan is opened, kept by the fetch handler, and carried from one deploy's
cache to the next (`carryOver` in `sw.ts`). Offline before that first time, sheets stay counted and
are read on the next visit. The files are gzipped at rest because not every host compresses them.

What moves the critical path and what does not — all measured, do not re-spend the effort:

- Done: no web fonts (−95.8 KB), stylesheet inlined, Preact via compat (45 → 7.5 KB),
  framework/app split so the vendor chunk carries over between deploys, lazy `.docx` / bee
  / help / claim-tree chunks, terser with three passes (−1.1 KB; `mangle` names-only — property
  mangling would break the i18n keys and the `ERROR_KINDS` accessors), HTML comments
  stripped from `index.html` (−0.5 KB — the one file that is not minified), dead i18n keys
  and duplicate component/logic code removed (−0.4 KB)
- Zero or negative, because gzip already collapses repetition and indirection replaces
  compressible text with novel tokens: merging duplicated CSS selectors (10 bytes),
  folding repeated JSX into a component (10 bytes), `mark.h-*` as one rule + tokens
  (−30 bytes, worse), bare preact without compat (90 bytes worse), i18n key dedup
  (~0.2 KB at most; deleting the ENTIRE German table buys 2.24 KB). Refactor duplication
  for maintainability, not bytes
- Per-module attribution: build with `--sourcemap` and map generated bytes to sources
  (i18n.ts is ~17% of the entry chunk; App.tsx, extract.ts, useEditorSync.ts, stem.ts,
  constants.ts, Sidebar.tsx follow)

## Development

```bash
npm install        # first-time setup
npm run dev        # dev server with hot reload
npm test           # Vitest
npm run typecheck  # tsc over src/, build/ and the service worker (3 projects)
npm run format     # prettier --write . (CI runs format:check first)
npm run build      # production bundle → dist/
npm run budget     # payload budget over dist/
npm run preview    # serve the production build
```

Native ES modules: run through the dev/preview server, not from disk.

- **Deployment**: `.github/workflows/deploy.yml` runs format:check, typecheck, tests, build
  and budget on every push/PR, and publishes `dist/` to Pages from `main`
  (`workflow_dispatch` deploys too, so a dropped Pages deployment can be retried)
- **Dependencies**: `preact` (+ `preact/compat`), `fflate` (the `.docx` ZIP, ~6 KB gzipped,
  lazy), `pdfjs-dist` (reads and draws figure PDFs; pinned to 4.x, whose worker is one file
  with no WASM beside it), `pdf-lib` (writes them) and `onnxruntime-web` (runs the scan reader). Dev: Vite + `@preact/preset-vite`, terser, TypeScript (checker only —
  nothing emits from it; Node strips the types in `build/*.ts` itself, hence
  `erasableSyntaxOnly`), Vitest + jsdom + `@testing-library/preact` + user-event + jest-dom,
  `preact-render-to-string` (the smoke test, and what `react-dom/server` resolves to)

## Testing

`npm test` runs **1406 tests** in ~13 s. Logic tests run under `node`; only `*.ui.test.tsx`
runs under `jsdom` (`environmentMatchGlobs` in `vite.config.ts`; `src/test/setup.ts` adds
jest-dom and `matchMedia`/`clipboard` stubs). `build/` is included, so the plugins are
tested too.

Everything is TypeScript. Three projects, all run by `npm run typecheck`:

| Project              | Covers                        | Notes                                                  |
| -------------------- | ----------------------------- | ------------------------------------------------------ |
| `tsconfig.json`      | `src/`, `build/`, vite config | `strict` + `noUncheckedIndexedAccess`                  |
| `tsconfig.test.json` | the test suite                | the same, `noUncheckedIndexedAccess` off (see below)   |
| `tsconfig.sw.json`   | `src/sw.ts` alone             | `lib: WebWorker` in place of DOM; the two cannot share |

- **`noUncheckedIndexedAccess` is the flag this codebase needs** (map lookups and regex
  captures everywhere; it found real latent faults). It is **off for tests deliberately**:
  `expect(res.signData['12'].count)` is an assertion about the fixture, and a guard there
  invites `?.` chains that let a broken fixture pass. Map types carry no redundant
  `| undefined`. `src/test/helpers.ts` provides `must()`, `q()`, `maybe()`
- **A union member whose discriminant is itself a union of literals is never narrowed
  away** — hence `SignSpan` and `SignTermSpan` are separate members. A boolean discriminant
  does narrow. `docs/typescript-migration.md` has the details
- Formatting is enforced (`.prettierrc`, `format:check` in CI)

Coverage by area (what each file pins that is easy to break):

| File                                                                                                                                                                 | Pins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokenize.test.ts`                                                                                                                                                   | spans, `12a` / `10'` / `10′`, Roman steps + word fall-through (`In`, `Die`), German letters, CRLF, repeat-call safety                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `stem.test.ts`                                                                                                                                                       | Porter/Snowball steps, dispatch, cache transparency across eviction and per-language isolation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `constants.test.ts`                                                                                                                                                  | `isClaimNumber` (Roman `I.` guard, CRLF), `isSignToken`, `romanToInt`/`signVal`, `compareSigns` grouping, the modifier vocabulary (two-way pin against the table above, all five DE inflections spelled out, no modifier in `EXCL` as a base-noun blocker), `disKey`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `extract.test.ts`                                                                                                                                                    | consistency/inconsistency, case-folded terms vs case-sensitive signs, parentheses, numbering keys, EN/DE articles + gender, ordinal widening + `mwo`, every DE qualifier inflection, excluded-word-as-modifier, bare terms, primes, Roman signs, ranges/lists (EN+DE, negatives), groups, `noTermSigns`, `[0012]`, antecedent basis, dependency errors, list-derived multi-word terms, cumulative references and every case that must stay an error                                                                                                                                                                                                                                                                                                                                                     |
| `claimTree.test.ts`                                                                                                                                                  | rows in document order, kinds, number spans, labels on independent claims only, invalid references (flagged, no arc), one row per duplicated number, arcs from the claim to an arrowhead on the cited claim reaching `bulge(span)` inside the drawing, runs as one bracket each (the 28-arc "preceding claims" set draws 7 edges), shared lanes for a shared opening and separate ones for overlap or adjacency, brackets opening upwards, arcs clear of the lanes, `claimChain` (siblings stay dark, every alternative lit, a bracket lights whole), `compactRanges`                                                                                                                                                                                                                                   |
| `claims.test.ts`                                                                                                                                                     | segmentation, refs (lists, ranges, DE, "preceding"), graph (transitive ancestors, error types, duplicate keys, acyclicity, full closure on a diamond)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `cumulative.test.ts`                                                                                                                                                 | what folds, and — the half that matters — what refuses to (across signs, changed modifier, non-modifier first word, two modifiers, lost more than the modifier, different noun, wrong language)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `crossref.test.ts`, `reflist.test.ts`, `reconcile.test.ts`, `listTerms.test.ts`, `claimStats.test.ts`, `signFix.test.ts`, `findText.test.ts`, `ctxMenuItems.test.ts` | each module's contract, including the numbered-form-wins list entry, the 300-entry list shape, no USPTO threshold, the refused sign corrections, the `MAX_MATCHES` cap and the length-shifting lowercase case                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `errorKinds.test.ts`                                                                                                                                                 | unique ids, the historical dismissal prefixes, `navProp` names, well-formed spans, i18n keys that exist, both colour tokens in both themes, `sameFocus`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `errorSpans.test.ts`                                                                                                                                                 | severity, `signTerm` spans, dismissed signs kept for the backdrop but dropped by the navigator, `term`/`errorGroup`, cumulative back-references, and that every emitted highlight class exists in `styles.css`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `buildHtml.test.ts`                                                                                                                                                  | marks, `h-dis`, focus, escaping, non-overlap, **strip-marks ≡ escapeMarkup(text) + sentinel**, `findAtPos`, find matches over every category                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `scrollSync.test.ts`                                                                                                                                                 | `backdropScroll`, `centerOffset`, and that `overscroll-behavior: none` is still in the stylesheet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `headings.test.ts`, `docSplit.test.ts`, `detectLang.test.ts`, `importDoc.test.ts`                                                                                    | heading normalisation, the long tail and its negatives, headings that depend on their place (contents pages, lists of figures, announced claims), EN/DE slicing, exclusions, auto-number synthesis, `signList`, **disjoint ranges**, the `Ausführungsbeispiel 2` subheading, language from headings, round-trip vs fresh export                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `docx/read.test.ts`, `write.test.ts`, `lineDiff.test.ts`, `claimNumbering.test.ts`, `xmlText.test.ts`, `verify.test.ts`, `integrity.test.ts`                         | the reader/writer mirror, byte-identical untouched parts, claim alignment and numbering style, LCS bail-out, forbidden characters, verification in both directions, **the insertion/replacement collision**, `orderSplices` refusals, claims that come out as the buffer has them, page breaks at a section's edge, table cells                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `docx/pairs.test.ts`                                                                                                                                                 | `bestChain` against every possible chain; equal items paired in order beyond the size of a table                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `docx/roundTrip.test.ts`                                                                                                                                             | random edits to random documents (seeded; prose, claims numbered by hand, by a list, by their style, with steps): the text comes back, the markup is sound, no page or section break is lost, what nobody edited is identical to the byte, what the buffer does not show stays in its paragraph, and `verify.ts` agrees without a false alarm                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `docx/paraXml.test.ts`, `textDiff.test.ts`, `numbering.test.ts`                                                                                                      | edits that leave every run, picture, footnote, field and page break where they are; which formatting new text takes; the word diff; Word's numbers (compared with LibreOffice, two marked exceptions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `quantity.test.ts`                                                                                                                                                   | what is a measurement and — the half that matters — which signs must stay signs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `palette.test.ts`                                                                                                                                                    | AA contrast of every token on every surface in both themes, ramp ordering, the stylesheet scans                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `beeFlight.test.ts`, `i18n.test.ts`, `swPrecache.test.ts`, `swInstall.test.ts`, `inlineCss.test.ts`, `budget.test.ts`                                                | the flight model, EN/DE key parity, the precache list and build id, the shipped install handler, stylesheet inlining + HTML comment stripping, the budget arithmetic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `figures/*.test.ts`                                                                                                                                                  | placement (clear paper, no crossed leaders, page numbers ignored, speed), the queue and the check, figure mentions EN/DE, undo, typed signs, reading a sheet with stand-in networks (turned either way, prose, votes, where captions stand), leaving pages out, order and renumbering, glued labels (wording, size, found in a PDF's text), flowcharts and what is inside their boxes, captions by hand and what must not be one, counted and read numbers across undo, the swing of a leader, the font cut down to size (composed glyphs, refused embedding), direction arrows (where their signs go, straightening, moving together), and the exported PDF read back: rotated and cropped pages, labels turned on them, pages of several files in a new order, which font it carries, protected files |
| `figures/Figures.ui.test.tsx`, `AppFigures.ui.test.tsx`                                                                                                              | the figure editor in jsdom with `engine.ts` and `store.ts` mocked: every gesture, warnings, renumbering, selecting from the list, new signs with a term, readings coming in, distribute/connect, the flowchart panel with its sub-steps, the page overview (click, drag, keys, whole files), direction arrows, replacing a label, undo, saving, export; and App's side: which files go where, shared shortcuts, Reset                                                                                                                                                                                                                                                                                                                                                                                   |
| `use*.ui.test.tsx`                                                                                                                                                   | debouncing and the deferred first render; persistence (debounce, flush, quota, codecs); hotkeys; file drop counting; that `useEditorSync` reads no geometry at mount                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `App.ui.test.tsx`                                                                                                                                                    | the app end to end in jsdom: cards, dismissal, cycling and term chips, the reference list copy, `.docx` import/undo/export, the context menu (extend, insert sign, fix sign), find bar, keyboard navigation, panes, landmarks, reference-list check, claim statistics, the claim tree (chain lighting, jump), the bee                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

Manual smoke test — `npm run dev`, paste into Description mode:

```
The device 10 comprises a housing 12 and a cover 14.
The housing 12 is made of aluminium.
The cover 14 is secured to the housing 12 by screws 18.
```

Signs 10, 12, 14, 18 appear as "Consistent". Adding `The housing 12 is connected to the
casing 12.` flags sign 12 with both "housing" and "casing".

## Working notes for the next agent

- Keep `logic/` free of DOM and of fflate; keep the reader/writer mirror; keep `disKey`
  literal; keep `EMPTY_RESULT` spelled out; keep both stacks in `styles.css` system fonts
- Anything deferred to a lazy chunk must stay in the precache list (automatic) AND in
  `build/budget.ts`'s `LAZY` (manual), or the win reports as a loss
- Only `figures/engine.ts` may import `pdfjs-dist`, only `figures/exportPdf.ts` `pdf-lib` and only
  `figures/ocr.worker.ts` `onnxruntime-web`: one stray import puts hundreds of KB into the wrong chunk
- **A lazy chunk that imports another lazy chunk** is where the build bites: Vite listed the
  entry's stylesheet, which `inlineCss.ts` deletes, among its preloads, and the import failed on
  a real host while the dev server hid it. `cssCodeSplit: false` prevents it and `writeBundle` in
  `inlineCss.ts` fails the build if it returns
- jsdom has no canvas, IndexedDB or layout, so check figure changes in Chromium too (offline
  reload included)
- Before claiming a payload win, build with `--sourcemap`, attribute bytes per module, and
  compare gzipped sizes against a saved baseline `dist/`. Screenshot before/after with the
  Chromium in `/opt/pw-browsers` for CSS changes
- Update the test count and the budget figures here when they change
