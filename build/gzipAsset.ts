// Ships ONNX Runtime's WebAssembly gzipped.
//
// It is 14.8 MB plain and 3.8 MB gzipped, and whether a static host compresses a
// .wasm on the way is the host's business — so the file is compressed here and
// unpacked by the worker that uses it (src/components/figures/ocr.worker.ts), like
// the models beside it. `import url from '….wasm?gzip'` gives the address of the
// packed file; the dev server serves the plain one, and the worker takes both.

import type { Plugin } from 'vite';

const QUERY = '?gzip';
/** How ONNX Runtime's own bundle refers to the file. Vite would follow that and
 *  emit the plain 14.8 MB as well, though the worker never lets it be fetched. */
const OWN = /new URL\((["'])ort-wasm-[\w.-]+\.wasm\1,\s*import\.meta\.url\)\.href/g;

export const dropOwnWasm = (code: string): string => code.replace(OWN, '""');

export function gzipAssetPlugin(): Plugin {
  let building = false;
  return {
    name: 'refcheck-gzip-asset',
    enforce: 'pre',
    configResolved(config) {
      building = config.command === 'build';
    },
    async resolveId(id, importer) {
      if (!id.endsWith(QUERY)) return null;
      const file = await this.resolve(id.slice(0, -QUERY.length), importer, { skipSelf: true });
      return file && file.id + QUERY;
    },
    async load(id) {
      if (!id.endsWith(QUERY)) return null;
      const file = id.slice(0, -QUERY.length);
      if (!building) return `export default ${JSON.stringify('/@fs' + file)}`;
      const { readFile } = await import('node:fs/promises');
      const { gzipSync } = await import('node:zlib');
      const source = gzipSync(await readFile(file), { level: 9 });
      const ref = this.emitFile({ type: 'asset', name: 'ocr-runtime.bin', source });
      return `export default import.meta.ROLLUP_FILE_URL_${ref}`;
    },
    transform(code, id) {
      if (!/onnxruntime-web[\\/]dist/.test(id)) return null;
      const out = dropOwnWasm(code);
      return out === code ? null : { code: out, map: null };
    },
  };
}
