import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { swPrecachePlugin } from './build/swPrecache.ts';
import { inlineCssPlugin } from './build/inlineCss.ts';
import { gzipAssetPlugin } from './build/gzipAsset.ts';

// Defaults to a root-domain deploy (Cloudflare Workers/Pages, or any host that
// serves the app at "/"). GitHub Pages serves a project site instead, at
// https://<user>.github.io/refcheck/, so assets there must be referenced under
// the /refcheck/ base path — .github/workflows/deploy.yml sets VITE_BASE for
// that build specifically, rather than this file guessing which host it is on.
export default defineConfig({
  base: process.env.VITE_BASE || '/',
  // inlineCssPlugin folds the stylesheet into index.html (and removes the CSS
  // asset) so the static shell paints from the first response; swPrecachePlugin
  // then injects the resulting asset list into dist/sw.js so the app shell is
  // cached at install time rather than opportunistically — see
  // build/swPrecache.ts for why that distinction decides whether the app is
  // actually usable offline after one visit. The order matters: the precache
  // list must be built from the bundle the inliner has already pruned.
  // The app is written against the React API and stays that way; only the
  // implementation underneath it changed. @preact/preset-vite aliases react and
  // react-dom to preact/compat, which took React+ReactDOM's 140.78 KB (45.23 KB
  // gzipped, 62% of the bundle and 26% of everything the first visit fetched)
  // down to a few KB. It was viable because the API surface here is plain: only
  // the standard hooks plus createRoot and StrictMode — no portals, no Suspense,
  // no React.lazy, no flushSync, no concurrent features. The 668-test suite runs
  // through this same config, so it is the gate on the swap rather than an
  // afterthought.
  plugins: [preact(), gzipAssetPlugin(), inlineCssPlugin(), swPrecachePlugin()],
  // The one worker built here reads scanned figures (figures/ocr.worker.ts).
  worker: { format: 'es', plugins: () => [gzipAssetPlugin()] },
  // Declared here rather than left to @preact/preset-vite, which does not apply
  // its aliases under Vitest — the app would run on preact while the tests drove
  // the real react-dom, and the two runtimes cannot share a component tree.
  //
  // The array form is used because it is ORDER-SENSITIVE and two of these are
  // prefixes of each other: 'react-dom/test-utils' must be matched before
  // 'react-dom', or it resolves to preact/compat/test-utils and the test
  // helpers are missing. 'react-dom/client' needs no entry of its own — the
  // 'react-dom' rule rewrites it to preact/compat/client, which preact exports.
  resolve: {
    alias: [
      { find: /^react-dom\/test-utils$/, replacement: 'preact/test-utils' },
      { find: /^react-dom$/, replacement: 'preact/compat' },
      { find: /^react-dom\//, replacement: 'preact/compat/' },
      { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
      { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
      { find: /^react$/, replacement: 'preact/compat' },
    ],
  },
  build: {
    // One stylesheet, tracked by no chunk. With code splitting on, Vite records
    // it as a dependency of the entry chunk, so a lazy chunk that loads another
    // lazy one (Figures → exportPdf) preloads it first — and inlineCssPlugin has
    // deleted that file, so the import failed with it.
    cssCodeSplit: false,
    // Terser rather than Vite's default esbuild. This is the only lever left on
    // the critical path that actually moves it: measured against this bundle it
    // takes the entry chunk 29.0 KB → 27.9 KB gzipped and the lazy .docx chunk
    // 13.0 → 12.7, for ~1.1s of build time and one devDependency. Everything
    // cheaper was tried first and measured at zero — see the note in
    // build/budget.ts on why "remove the duplication" does not shrink a gzipped
    // payload.
    //
    // Three compress passes rather than the default one: the later passes are
    // what fold the constant-heavy tables in constants.ts and errorKinds.ts.
    // `mangle` is names-only — property mangling would rename the i18n keys and
    // the ERROR_KINDS accessors, which are looked up by string.
    minify: 'terser',
    terserOptions: {
      compress: { passes: 3 },
      mangle: true,
    },
    rollupOptions: {
      output: {
        // The framework changes only when the dependency is upgraded, while the
        // app code changes every deploy. As one chunk, a one-line app change
        // re-downloaded all of it; split, the service worker's install carries
        // the unchanged vendor chunk over from the previous build's cache (see
        // sw.js) instead of refetching it.
        //
        // The same argument, at twenty times the size, for the libraries behind
        // the .docx round trip and the figure export: named here so they do not
        // share a hash with the app code that calls them. (pdf.js needs no entry
        // — it is a dynamic import of its own, so it already is one chunk.)
        manualChunks: {
          vendor: ['preact', 'preact/compat', 'preact/hooks'],
          zip: ['fflate'],
          pdflib: ['pdf-lib'],
        },
      },
    },
  },
  test: {
    // Pure-logic tests run fast under node; only interactive component tests
    // (*.ui.test.tsx) need a DOM, so jsdom is scoped to them.
    environment: 'node',
    include: ['{src,build}/**/*.test.{ts,tsx}'],
    environmentMatchGlobs: [['src/**/*.ui.test.tsx', 'jsdom']],
    setupFiles: ['src/test/setup.ts'],
    globals: true,
  },
});
