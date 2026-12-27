import { describe, it, expect } from 'vitest';
import { jpegOrientation } from './jpeg.ts';

/** A JPEG header with an EXIF block saying `o`, in either byte order. */
const jpeg = (o: number, le: boolean) => {
  const u16 = (n: number) => (le ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) => (le ? [n, 0, 0, 0] : [0, 0, 0, n]);
  const tiff = [
    ...(le ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...u16(1),
    ...u16(0x0112),
    ...u16(3),
    ...u32(1),
    ...u16(o),
    0,
    0,
  ];
  const app0 = [0xff, 0xe0, 0, 4, 0, 0];
  return new Uint8Array([
    ...[0xff, 0xd8, ...app0, 0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0],
    ...tiff,
    ...[0xff, 0xda, 0, 2],
  ]);
};

describe('jpegOrientation', () => {
  it('reads the orientation in both byte orders, past other headers', () => {
    expect(jpegOrientation(jpeg(6, true))).toBe(6);
    expect(jpegOrientation(jpeg(3, false))).toBe(3);
  });
  it('says upright for anything that does not say', () => {
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    expect(jpegOrientation(new Uint8Array([0x89, 0x50]))).toBe(1);
    expect(jpegOrientation(new Uint8Array())).toBe(1);
  });
});
