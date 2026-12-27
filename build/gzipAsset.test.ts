import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dropOwnWasm } from './gzipAsset.ts';

const RUNTIME = 'node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs';

describe('gzipAsset', () => {
  it('stops the bundler from shipping the plain 14.8 MB beside the packed file', () => {
    // Against the installed version, whose minified code this depends on.
    const code = readFileSync(RUNTIME, 'utf8');
    expect(code).toMatch(/new URL\("ort-wasm[^)]*\.wasm"/);
    expect(dropOwnWasm(code)).not.toMatch(/new URL\((["'])[^"')]*\.wasm\1/);
  });

  it('is what the networks beside it are packed with, which their licence travels with', () => {
    const dir = 'src/assets/ocr';
    for (const name of ['search.bin', 'read.bin'])
      expect(gunzipSync(readFileSync(`${dir}/${name}`)).length).toBeGreaterThan(2e6);
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(['LICENSE.txt', 'NOTICE.txt']));
  });
});
