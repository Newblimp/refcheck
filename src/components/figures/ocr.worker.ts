import * as ort from 'onnxruntime-web/wasm';
import { readSheet } from '../../logic/figures/readSheet.ts';
import type { Grey, Tensor } from '../../logic/figures/textBoxes.ts';
import type { SheetReading } from '../../logic/figures/readSheet.ts';

// ── READING A SCAN, OFF THE MAIN THREAD ──────────────────────────────────────
// Runs the two PP-OCRv6 networks (src/assets/ocr) with ONNX Runtime. Everything
// happens in this worker on the drafter's own computer: what comes in is a sheet,
// what goes out is its reading, and the only requests are for the three files
// below, from the app's own address.

/** Addresses of the runtime and the two networks. */
export interface OcrFiles {
  runtime: string;
  search: string;
  read: string;
}
export type OcrRequest = { files: OcrFiles } | { sheet: Grey };
export type OcrReply = { ready: true } | { reading: SheetReading } | { failed: string };

// The project is typed for a window; this is what a worker has of it.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<OcrRequest>) => void) | null;
  postMessage: (reply: OcrReply) => void;
};

/** Fetch one of the files. They are gzipped at rest, but a server may have undone
 *  that on the way, and the dev server has the runtime plain. */
async function fetchFile(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const bytes = await res.arrayBuffer();
  const [a, b] = new Uint8Array(bytes, 0, 2);
  if (a !== 0x1f || b !== 0x8b) return bytes;
  const plain = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(plain).arrayBuffer();
}

async function load(files: OcrFiles) {
  const [runtime, search, read] = await Promise.all(
    [files.runtime, files.search, files.read].map(fetchFile)
  );
  ort.env.wasm.wasmBinary = runtime;
  // More would need headers that a static host does not send.
  ort.env.wasm.numThreads = 1;
  ort.env.logLevel = 'error';
  const network = async (model: ArrayBuffer | undefined) => {
    const session = await ort.InferenceSession.create(new Uint8Array(model ?? new ArrayBuffer(0)), {
      executionProviders: ['wasm'],
    });
    const [input = ''] = session.inputNames;
    const [output = ''] = session.outputNames;
    return async (t: Tensor): Promise<Float32Array> => {
      const x = new ort.Tensor('float32', t.data, [1, 3, t.h, t.w]);
      return (await session.run({ [input]: x }))[output]?.data as Float32Array;
    };
  };
  return { search: await network(search), read: await network(read) };
}

let networks: ReturnType<typeof load> | null = null;

scope.onmessage = async ({ data }) => {
  try {
    if ('files' in data) {
      networks = load(data.files);
      await networks;
      scope.postMessage({ ready: true });
    } else if (networks) {
      scope.postMessage({ reading: await readSheet(data.sheet, await networks) });
    }
  } catch (e) {
    scope.postMessage({ failed: String(e) });
  }
};
