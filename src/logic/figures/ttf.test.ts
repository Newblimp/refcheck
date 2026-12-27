import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SIGN_CHARS, assemble, cmapOf, cutDown } from './ttf.ts';
import { glyphWidth } from './geometry.ts';

const standIn = new Uint8Array(
  readFileSync(new URL('../../assets/refsign-sans.ttf', import.meta.url))
);

/** A table by its tag, and the file read as numbers. */
function table(font: Uint8Array, tag: string): DataView {
  const v = new DataView(font.buffer, font.byteOffset, font.byteLength);
  for (let i = 0; i < v.getUint16(4); i++) {
    const row = 12 + i * 16;
    if (String.fromCharCode(...font.subarray(row, row + 4)) === tag)
      return new DataView(
        font.buffer,
        font.byteOffset + v.getUint32(row + 8),
        v.getUint32(row + 12)
      );
  }
  throw new Error(`no ${tag}`);
}
const tags = (font: Uint8Array) =>
  Array.from({ length: font[5] }, (_, i) =>
    String.fromCharCode(...font.subarray(12 + i * 16, 16 + i * 16))
  );
/** Bytes a glyph takes up; the result always has long offsets. */
const glyphSize = (font: Uint8Array, g: number) => {
  const loca = table(font, 'loca');
  return loca.getUint32((g + 1) * 4) - loca.getUint32(g * 4);
};

const COUNT = 400;
const PART = 300;
const NESTED = 301;
const gidOf = (c: string) => 10 + SIGN_CHARS.indexOf(c);

/** A font laid out unlike the stand-in: short offsets, fewer widths than glyphs,
 *  glyphs nobody asked for, and an "a" drawn from another glyph drawn from a third. */
function synthetic({ fsType = 8, without = '' } = {}): Uint8Array {
  const words = (n: number, set: Record<number, number>) => {
    const v = new DataView(new ArrayBuffer(n * 2));
    for (const [i, x] of Object.entries(set)) v.setUint16(Number(i) * 2, x);
    return new Uint8Array(v.buffer);
  };
  const simple = () => words(6, { 0: 1 });
  const composed = (of: number) => words(8, { 0: 0xffff, 5: 0, 6: of });
  const glyphs = Array.from({ length: COUNT }, simple);
  glyphs[gidOf('a')] = composed(PART);
  glyphs[PART] = composed(NESTED);
  const loca = new DataView(new ArrayBuffer((COUNT + 1) * 2));
  let at = 0;
  const glyf = new Uint8Array(glyphs.reduce((n, g) => n + g.length, 0));
  glyphs.forEach((g, i) => {
    glyf.set(g, at);
    at += g.length;
    loca.setUint16((i + 1) * 2, at / 2);
  });
  const metrics = 20;
  const hmtx = words(metrics * 2 + (COUNT - metrics), {});
  const h = new DataView(hmtx.buffer);
  for (let g = 0; g < metrics; g++) h.setUint16(g * 4, 100 + g);
  h.setInt16(metrics * 4 + (gidOf('Z') - metrics) * 2, -7);
  const cmap = [...SIGN_CHARS]
    .filter((c) => c !== without)
    .map((c): [number, number] => [c.charCodeAt(0), gidOf(c)])
    .sort(([a], [b]) => a - b);
  return assemble(
    new Map([
      ['OS/2', words(48, { 4: fsType })],
      ['cmap', cmapOf(cmap)],
      ['glyf', glyf],
      ['head', words(27, { 9: 1000 })],
      ['hhea', words(18, { 17: metrics })],
      ['hmtx', hmtx],
      ['loca', new Uint8Array(loca.buffer)],
      ['maxp', words(16, { 2: COUNT })],
      ['name', words(500, {})],
      ['prep', words(4, { 0: 0xb0ff })],
    ])
  );
}

describe('cutDown', () => {
  it('keeps every character of a sign, at the widths labels are laid out with', () => {
    const { widths, bytes } = cutDown(standIn);
    for (const c of SIGN_CHARS) expect(widths.get(c), c).toBe(glyphWidth(c));
    // Its own output is a font it can read, and there is nothing left to cut.
    expect(cutDown(bytes).bytes).toEqual(bytes);
  });

  it('drops what a sign has no use for', () => {
    const font = synthetic();
    const { bytes } = cutDown(font);
    expect(bytes.length).toBeLessThan(font.length);
    expect(tags(bytes)).toEqual([
      'cmap',
      'glyf',
      'head',
      'hhea',
      'hmtx',
      'loca',
      'maxp',
      'prep', // without the hinting programs, small type goes ragged on screen
    ]);
    expect(glyphSize(bytes, gidOf('b'))).toBe(12);
    expect(glyphSize(bytes, 200)).toBe(0);
    expect(table(bytes, 'maxp').getUint16(4)).toBe(NESTED + 1);
  });

  it('brings along the glyphs a composed one is drawn from, however deep', () => {
    const { bytes } = cutDown(synthetic());
    expect(glyphSize(bytes, gidOf('a'))).toBe(16);
    expect(glyphSize(bytes, PART)).toBe(16);
    expect(glyphSize(bytes, NESTED)).toBe(12);
  });

  it('reads the widths of glyphs beyond the last one listed', () => {
    const { bytes, widths } = cutDown(synthetic());
    expect(widths.get('0')).toBe(110);
    expect(widths.get('Z')).toBe(119); // the last width stands for the rest
    expect(table(bytes, 'hmtx').getInt16(gidOf('Z') * 4 + 2)).toBe(-7);
  });

  it('writes checksums that add up', () => {
    const { bytes } = cutDown(synthetic());
    const v = new DataView(bytes.buffer);
    let sum = 0;
    for (let i = 0; i < bytes.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0;
    expect(sum).toBe(0xb1b0afba);
  });

  it('refuses a font that may not be embedded, and one it cannot use', () => {
    expect(() => cutDown(synthetic({ fsType: 2 }))).toThrow('not permitted');
    expect(() => cutDown(synthetic({ fsType: 0x0104 }))).toThrow('not permitted');
    expect(() => cutDown(synthetic({ without: '7' }))).toThrow('missing');
    expect(() => cutDown(new TextEncoder().encode('OTTO and the rest'))).toThrow('TrueType');
    expect(() => cutDown(new Uint8Array(0))).toThrow();
  });
});
