import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

type Query = (opts: { postscriptNames: string[] }) => Promise<unknown>;
const allow = (query: Query) =>
  Object.assign(window, { queryLocalFonts: vi.fn(query) }).queryLocalFonts;

// The font is kept once read, so each test gets the module fresh.
let localArial: () => Promise<Uint8Array | null>;
let PATIENCE: number;
beforeEach(async () => {
  vi.resetModules();
  ({ localArial, PATIENCE } = await import('./arial.ts'));
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as { queryLocalFonts?: unknown }).queryLocalFonts;
});

const arial = {
  postscriptName: 'ArialMT',
  blob: async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }),
};

describe('localArial', () => {
  it('reads Arial Regular once and keeps it', async () => {
    const query = allow(async () => [arial]);
    expect(await localArial()).toEqual(new Uint8Array([1, 2, 3]));
    expect(await localArial()).toEqual(new Uint8Array([1, 2, 3]));
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith({ postscriptNames: ['ArialMT'] });
  });

  it('does without in a browser that cannot, or on a computer that has none', async () => {
    expect(await localArial()).toBeNull();
    allow(async () => []);
    expect(await localArial()).toBeNull();
  });

  it('takes a refusal for an answer, and asks again the next time', async () => {
    allow(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    expect(await localArial()).toBeNull();
    allow(async () => [arial]);
    expect(await localArial()).not.toBeNull();
  });

  it('does not hold an export up for ever over a question nobody answers', async () => {
    vi.useFakeTimers();
    allow(() => new Promise(() => {}));
    const got = localArial();
    await vi.advanceTimersByTimeAsync(PATIENCE);
    expect(await got).toBeNull();
  });
});
