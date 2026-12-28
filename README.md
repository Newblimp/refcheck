# refcheck

Tiny helper to check reference-sign consistency in patent applications (German and English).

A browser-based **Reference Sign Checker**: paste a patent description or claim set and it
flags inconsistent sign↔term mappings, article-usage errors (antecedent basis in claims
mode), missing/orphaned signs, claims-parentheses issues, claim numbering and dependency
errors. It also reconciles the draft's own list of reference signs against the text, and
reports claim-set statistics — independent/dependent counts, multiple dependency, and the
claim-count thresholds that attract DPMA and EPO fees.

The reference list is not only checked against the text but read from: the multi-word
terms it spells out ("30 control unit") are matched in the description and the claims and
applied there automatically, so a listed term is checked as the whole phrase rather than
as its last noun. Right-click a term in the text to widen or reduce it by hand.

Word `.docx` files can be dragged straight in; description and claims are found by their
headings, and edits can be written back into the original file.

**Figures**: add a PDF or images of the drawings and put the reference signs on them. Click an
element and its number is placed beside it with a leader line or an arrow, and the next sign
described with that figure is ready; or distribute all of them, or just the ones selected in the
list, and click the elements to connect them. A sign that is not in the text yet is typed: `24
spring`. Figure numbers and signs are read off scanned and handwritten drawings as well, on
your own computer: no drawing is ever sent anywhere. It shows which signs of the text are on no figure yet, warns about signs the
text does not contain, and exports the finished figures as one PDF with the original drawings
untouched underneath. **Direction arrows** show what is axial and radial, or x and y: draw one, or click
for two at right angles, and give them letters, reference signs with leader lines, or nothing. A **method flowchart** is added as a further sheet with a figure number of its
own: one box per step with its Roman numeral, joined by arrows or plain lines. Say which step
follows which, and it draws itself. Sub-steps such as I.1 and I.2 stand inside the larger box of step I, as mere boxes or connected as well. Two flowcharts can share a sheet, each with its own figure number.

**Several PDFs become one**: drop them together, choose the pages to keep, drag them into order and
export. The figures can be renumbered in the new order, which glues a white label over every printed
"FIG. 3" that no longer fits; a single label can be replaced, moved, turned or reworded by hand. The
old label is covered, not deleted: it stays in the PDF underneath, where a text search finds it.

## Live app

Served via GitHub Pages — just open the link, nothing to install:
<https://newblimp.github.io/refcheck/>

It runs entirely in the browser (no backend, no account) and works fully offline
after the first visit — a service worker precaches the app shell at install time, the
stylesheet is inlined into the page and there are no web fonts, so no network requests
remain once it's loaded. Opening it takes **43.3 KB over the wire across 3 requests**; the PDF
libraries behind the figure editor (about 670 KB) follow in the background, once, so that
figures work offline too. What reads scans (8.2 MB) is fetched, from the same address, when the
first one is opened, and kept from then on.
You can also install it (Add to Home Screen / desktop PWA install) for a standalone
offline app.

## Development

The app is a Preact + Vite project in **TypeScript**, written against the React API
(`preact/compat`; components import from `react` and the alias lives in `vite.config.ts`).
Source lives in `src/`; the production site is built
to `dist/` and published to GitHub Pages automatically by
`.github/workflows/deploy.yml` on every push to `main`.

```bash
npm install        # install dependencies (first time only)
npm run dev        # start the dev server with hot reload
npm test           # run the unit tests (Vitest)
npm run typecheck  # tsc over src/, build/ and the service worker (see tsconfig*.json)
npm run format     # prettier --write . (CI checks this before the tests)
npm run build      # produce the production bundle in dist/
npm run budget     # check the payload budget against dist/ (CI runs it after the build)
npm run preview    # serve the production build locally
```

CI runs `format:check`, `typecheck` and the tests on every push and pull request.

> Note: because the app uses native ES modules, open it through the dev/preview server
> (or the live Page) — opening `index.html` directly from the filesystem won't work.

## Third-party material

Exported figures embed Arial from your own computer (Chrome and Edge, after you allow it). Where
that is not possible they embed `src/assets/refsign-sans.ttf`, a renamed subset of Liberation
Sans with the same widths, under the SIL Open Font License 1.1
([licence text](./src/assets/refsign-sans-OFL.txt)). `src/assets/bee.svg` is from Noto Color
Emoji (Apache-2.0).

Scans are read with the PP-OCRv6 models of
[PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache-2.0), cut down and compressed
([what was changed](./src/assets/ocr/NOTICE.txt), [licence text](./src/assets/ocr/LICENSE.txt),
[how](./build/ocrModels.py)), run by ONNX Runtime Web (MIT).

## Project layout

| Path                           | Purpose                                                                                                                          |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`                   | Vite entry (HTML shell, sets the initial theme)                                                                                  |
| `src/sw.ts`                    | Service worker — caches the app shell for offline use (type-stripped to `dist/sw.js`, never bundled)                             |
| `public/manifest.webmanifest`  | PWA manifest (installable / Add to Home Screen)                                                                                  |
| `src/main.tsx`                 | Mounts the app, registers the service worker                                                                                     |
| `src/styles.css`               | All styles (CSS custom properties for theming). No web fonts — `--font-ui`/`--font-mono` are system stacks                       |
| `build/`                       | Build plugins: service-worker precache list, CSS inlining, asset packing, payload budget                                         |
| `src/i18n.ts`                  | English/German UI strings                                                                                                        |
| `src/logic/`                   | Pure, framework-free logic (tokenizer, stemming, extraction, claim graph, `.docx` read/write, reference list) — covered by tests |
| `src/logic/errorKinds.ts`      | The table of error categories — the one place that knows a category exists                                                       |
| `src/logic/figures/`           | The figure editor's logic: automatic placement, the check against the text, PDF export                                           |
| `src/hooks/`                   | Hooks (state persistence, hotkeys, file drop, editor sync, `.docx` I/O)                                                          |
| `src/components/`              | Components (`App`, `TopBar`, `StatusBar`, `Sidebar`, `SignCard`, `ErrorCard`, `RefList`, `CtxMenu`)                              |
| `src/components/figures/`      | The figure editor (loaded on demand)                                                                                             |
| `src/**/*.test.ts(x)`          | Vitest unit tests (logic in `node`, `*.ui.test.tsx` in `jsdom`)                                                                  |
| `tsconfig*.json`               | The three TypeScript projects `npm run typecheck` runs                                                                           |
| `docs/architecture-review.md`  | Architecture review: what is load-bearing, and what was restructured                                                             |
| `docs/typescript-migration.md` | What the TypeScript migration changed, and what the compiler found                                                               |

See [`CLAUDE.md`](./CLAUDE.md) for a deeper architecture overview.
