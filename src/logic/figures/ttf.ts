// ── A FONT, CUT DOWN TO WHAT A SIGN NEEDS ────────────────────────────────────
// Arial is read off the drafter's own computer for the export (see
// components/figures/arial.ts) and weighs about a megabyte. This keeps the
// outlines of the few characters a reference sign can hold, and the tables a PDF
// reader needs for them — the ones ISO 32000 lists for an embedded TrueType
// font — and nothing else. Glyph numbers stay as they are, so nothing inside the
// outlines or the hinting has to be rewritten.

/** Every character a sign may contain, and a few more for safety. */
export const SIGN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.,'-/() ′";

export interface Face {
  bytes: Uint8Array;
  /** Advance widths in 1/1000 em. */
  widths: Map<string, number>;
  /** Extent of the glyphs in 1/1000 em, as the PDF wants to know it. */
  bbox: number[];
}

/** OS/2 fsType: embedding restricted, no subsetting, bitmaps only. */
const MAY_NOT_EMBED = 0x0002 | 0x0100 | 0x0200;
const KEPT = ['cvt ', 'fpgm', 'prep'];

/** Glyph of `code` in a format 4 character map at `at`. */
function glyphOf(v: DataView, at: number, code: number): number {
  const segs = v.getUint16(at + 6) / 2;
  for (let i = 0; i < segs; i++) {
    if (code > v.getUint16(at + 14 + i * 2)) continue;
    const start = v.getUint16(at + 16 + segs * 2 + i * 2);
    if (code < start) return 0;
    const delta = v.getUint16(at + 16 + segs * 4 + i * 2);
    const roAt = at + 16 + segs * 6 + i * 2;
    const ro = v.getUint16(roAt);
    if (!ro) return (code + delta) & 0xffff;
    const g = v.getUint16(roAt + ro + (code - start) * 2);
    return g && (g + delta) & 0xffff;
  }
  return 0;
}

/** A character map with one segment per character, codes ascending. */
export function cmapOf(glyphs: [code: number, gid: number][]): Uint8Array {
  const segs = glyphs.length + 1;
  const v = new DataView(new ArrayBuffer(12 + 16 + segs * 8));
  const head = [0, 1, 3, 1, 0, 12, 4, 16 + segs * 8, 0, segs * 2];
  const pow = 2 ** Math.floor(Math.log2(segs));
  [...head, pow * 2, Math.log2(pow), (segs - pow) * 2].forEach((x, i) => v.setUint16(i * 2, x));
  [...glyphs, [0xffff, 0] as const].forEach(([code, gid], i) => {
    v.setUint16(26 + i * 2, code);
    v.setUint16(28 + segs * 2 + i * 2, code);
    v.setUint16(28 + segs * 4 + i * 2, (gid - code) & 0xffff);
  });
  return new Uint8Array(v.buffer);
}

const checksum = (b: Uint8Array): number => {
  let sum = 0;
  for (let i = 0; i < b.length; i++) sum = (sum + ((b[i] ?? 0) << (24 - (i % 4) * 8))) >>> 0;
  return sum;
};

/** Tables to a font file. */
export function assemble(tables: Map<string, Uint8Array>): Uint8Array {
  const n = tables.size;
  const pad = (len: number) => (len + 3) & ~3;
  const size = [...tables.values()].reduce((sum, t) => sum + pad(t.length), 12 + n * 16);
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  const pow = 2 ** Math.floor(Math.log2(n));
  v.setUint32(0, 0x00010000);
  [n, pow * 16, Math.log2(pow), (n - pow) * 16].forEach((x, i) => v.setUint16(4 + i * 2, x));
  let at = 12 + n * 16;
  let head = 0;
  [...tables]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .forEach(([tag, t], i) => {
      const row = 12 + i * 16;
      for (let c = 0; c < 4; c++) out[row + c] = tag.charCodeAt(c);
      v.setUint32(row + 4, checksum(t));
      v.setUint32(row + 8, at);
      v.setUint32(row + 12, t.length);
      out.set(t, at);
      if (tag === 'head') head = at;
      at += pad(t.length);
    });
  v.setUint32(head + 8, (0xb1b0afba - checksum(out)) >>> 0);
  return out;
}

/**
 * Cut `font` down to SIGN_CHARS. Throws when it is not a TrueType font, lacks one
 * of the characters, or does not permit embedding — the caller has another.
 */
export function cutDown(font: Uint8Array): Face {
  const v = new DataView(font.buffer, font.byteOffset, font.byteLength);
  if (v.getUint32(0) !== 0x00010000 && v.getUint32(0) !== 0x74727565)
    throw new Error('not a TrueType font');
  const dir = new Map<string, { at: number; len: number }>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const row = 12 + i * 16;
    const tag = String.fromCharCode(...font.subarray(row, row + 4));
    dir.set(tag, { at: v.getUint32(row + 8), len: v.getUint32(row + 12) });
  }
  const where = (tag: string) => {
    const t = dir.get(tag);
    if (!t) throw new Error(`no ${tag} table`);
    return t.at;
  };
  const copy = (tag: string) => {
    const at = where(tag);
    return font.slice(at, at + (dir.get(tag)?.len ?? 0));
  };
  if (dir.has('OS/2') && v.getUint16(where('OS/2') + 8) & MAY_NOT_EMBED)
    throw new Error('embedding not permitted');

  const cmap = where('cmap');
  let map = 0;
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const row = cmap + 4 + i * 8;
    const at = cmap + v.getUint32(row + 4);
    if (v.getUint16(row) === 3 && v.getUint16(row + 2) === 1 && v.getUint16(at) === 4) map = at;
  }
  if (!map) throw new Error('no Unicode character map');
  const glyphs = [...SIGN_CHARS]
    .map((c): [number, number] => [c.charCodeAt(0), glyphOf(v, map, c.charCodeAt(0))])
    .sort(([a], [b]) => a - b);
  if (glyphs.some(([, gid]) => !gid)) throw new Error('a character is missing');

  const head = where('head');
  const long = v.getUint16(head + 50) === 1;
  const loca = where('loca');
  const glyf = where('glyf');
  const offset = (g: number) =>
    glyf + (long ? v.getUint32(loca + g * 4) : v.getUint16(loca + g * 2) * 2);

  // Glyph 0 is what a reader shows for a missing one, and must be there. An
  // accented or otherwise composed glyph is drawn from others, which come along.
  const wanted = new Set([0]);
  const want = (g: number) => {
    if (wanted.has(g)) return;
    wanted.add(g);
    const at = offset(g);
    if (offset(g + 1) === at || v.getInt16(at) >= 0) return;
    let p = at + 10;
    let flags: number;
    do {
      flags = v.getUint16(p);
      want(v.getUint16(p + 2));
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
    } while (flags & 0x20);
  };
  for (const [, g] of glyphs) want(g);

  // Everything past the last glyph wanted goes; the ones in between are empty.
  const count = Math.max(...wanted) + 1;
  const parts: Uint8Array[] = [];
  const newLoca = new DataView(new ArrayBuffer((count + 1) * 4));
  let size = 0;
  for (let g = 0; g < count; g++) {
    newLoca.setUint32(g * 4, size);
    if (!wanted.has(g)) continue;
    const part = font.subarray(offset(g), offset(g + 1));
    parts.push(part);
    size += (part.length + 3) & ~3;
  }
  newLoca.setUint32(count * 4, size);
  const newGlyf = new Uint8Array(size);
  let to = 0;
  for (const part of parts) {
    newGlyf.set(part, to);
    to += (part.length + 3) & ~3;
  }

  const metrics = v.getUint16(where('hhea') + 34);
  const hmtx = where('hmtx');
  const advance = (g: number) => v.getUint16(hmtx + Math.min(g, metrics - 1) * 4);
  const newHmtx = new DataView(new ArrayBuffer(count * 4));
  for (let g = 0; g < count; g++) {
    newHmtx.setUint16(g * 4, advance(g));
    const side = g < metrics ? hmtx + g * 4 + 2 : hmtx + metrics * 4 + (g - metrics) * 2;
    newHmtx.setInt16(g * 4 + 2, v.getInt16(side));
  }

  const patched = (tag: string, at: number, value: number, wide = false) => {
    const t = copy(tag);
    const d = new DataView(t.buffer);
    if (wide) d.setUint32(at, value);
    else d.setUint16(at, value);
    return t;
  };
  const newHead = patched('head', 8, 0, true);
  new DataView(newHead.buffer).setUint16(50, 1);

  const tables = new Map<string, Uint8Array>([
    ['head', newHead],
    ['hhea', patched('hhea', 34, count)],
    ['maxp', patched('maxp', 4, count)],
    ['hmtx', new Uint8Array(newHmtx.buffer)],
    ['loca', new Uint8Array(newLoca.buffer)],
    ['glyf', newGlyf],
    ['cmap', cmapOf(glyphs)],
  ]);
  for (const tag of KEPT) if (dir.has(tag)) tables.set(tag, copy(tag));

  const em = (x: number) => Math.round((x * 1000) / v.getUint16(head + 18));
  return {
    bytes: assemble(tables),
    widths: new Map(glyphs.map(([code, g]) => [String.fromCharCode(code), em(advance(g))])),
    bbox: [36, 38, 40, 42].map((at) => em(v.getInt16(head + at))),
  };
}
