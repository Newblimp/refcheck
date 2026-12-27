import runtime from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?gzip';
import read from '../../assets/ocr/read.bin?url';
import search from '../../assets/ocr/search.bin?url';
import type { SheetReading } from '../../logic/figures/readSheet.ts';
import type { Grey } from '../../logic/figures/textBoxes.ts';
import type { OcrFiles, OcrReply, OcrRequest } from './ocr.worker.ts';

// ── THE READERS ──────────────────────────────────────────────────────────────
// What reads a scan is 8.5 MB, so it is fetched when the first sheet needs it and
// let go when the last one is done: it holds a few hundred MB while it runs.

export interface Reader {
  /** Rejects when this sheet cannot be read; the next one still may. */
  read: (sheet: Grey) => Promise<SheetReading>;
  close: () => void;
}

/** Start a reader. Rejects when it cannot be fetched or does not run here. */
export async function openReader(): Promise<Reader> {
  const worker = new Worker(new URL('./ocr.worker.ts', import.meta.url), { type: 'module' });
  const ask = (message: OcrRequest, move: Transferable[] = []) =>
    new Promise<OcrReply>((ok, fail) => {
      worker.onmessage = (e: MessageEvent<OcrReply>) =>
        'failed' in e.data ? fail(new Error(e.data.failed)) : ok(e.data);
      worker.onerror = (e) => fail(new Error(e.message));
      worker.postMessage(message, move);
    });
  const files: OcrFiles = { runtime, read, search };
  try {
    await ask({ files });
  } catch (e) {
    worker.terminate();
    throw e;
  }
  return {
    read: async (sheet) => {
      const reply = await ask({ sheet }, [sheet.data.buffer as ArrayBuffer]);
      if (!('reading' in reply)) throw new Error('no reading');
      return reply.reading;
    },
    close: () => worker.terminate(),
  };
}
