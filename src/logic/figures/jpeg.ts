/**
 * The EXIF orientation of a JPEG (1–8); 1 when it does not say.
 *
 * A PDF viewer shows a JPEG's samples as they are stored, a browser turns them
 * the way EXIF says. A phone photo would therefore be sideways in the export and
 * upright under the labels — so only a JPEG with orientation 1 may be passed
 * through as it is.
 */
export function jpegOrientation(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  try {
    if (v.getUint16(0) !== 0xffd8) return 1;
    let at = 2;
    while (v.getUint8(at) === 0xff) {
      const marker = v.getUint8(at + 1);
      if (marker === 0xda) return 1; // image data: no more headers
      if (marker === 0xe1 && v.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const le = v.getUint16(tiff) === 0x4949;
        const ifd = tiff + v.getUint32(tiff + 4, le);
        for (let i = 0; i < v.getUint16(ifd, le); i++) {
          const entry = ifd + 2 + i * 12;
          if (v.getUint16(entry, le) === 0x0112) return v.getUint16(entry + 8, le) || 1;
        }
        return 1;
      }
      at += 2 + v.getUint16(at + 2);
    }
  } catch {
    // Truncated: let the decoder be the one to complain.
  }
  return 1;
}
