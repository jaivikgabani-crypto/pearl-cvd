// Width and height of a photo read from its first bytes, upright (EXIF turn applied), without decoding it: a 48 MP photo decoded just to
// learn its size takes ~190 MB on an iPhone. JPEG, PNG and WebP; anything else (HEIC) → null.
const HEAD = 512 * 1024;   // the EXIF block with its small preview comes before the size in a JPEG
export async function imageSize(b: Blob): Promise<{ w: number; h: number } | null> { return sizeOf(new Uint8Array(await b.slice(0, HEAD).arrayBuffer())); }
export function sizeOf(u: Uint8Array): { w: number; h: number } | null {
  const d = new DataView(u.buffer, u.byteOffset, u.byteLength); const str = (i: number, n: number) => String.fromCharCode(...u.subarray(i, i + n));
  try {
    if (u.length > 24 && str(1, 3) === 'PNG') return ok(d.getUint32(16), d.getUint32(20));
    if (u.length > 30 && str(0, 4) === 'RIFF' && str(8, 4) === 'WEBP') { const t = str(12, 4);
      if (t === 'VP8X') return ok(1 + (u[24] | (u[25] << 8) | (u[26] << 16)), 1 + (u[27] | (u[28] << 8) | (u[29] << 16)));
      if (t === 'VP8 ') return ok(d.getUint16(26, true) & 0x3fff, d.getUint16(28, true) & 0x3fff);
      if (t === 'VP8L') { const v = d.getUint32(21, true); return ok(1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)); }
      return null; }
    if (d.getUint16(0) !== 0xffd8) return null;
    let turned = false;
    for (let i = 2; i + 9 < u.length;) {
      if (u[i] !== 0xff) return null;
      const m = u[i + 1]; if (m === 0xff) { i++; continue; }
      if ((m >= 0xc0 && m <= 0xcf) && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { const h = d.getUint16(i + 5), w = d.getUint16(i + 7); return turned ? ok(h, w) : ok(w, h); }
      if (m === 0xda) return null;
      if (m === 0xe1 && str(i + 4, 4) === 'Exif') turned = exifTurn(d, i + 10) >= 5;
      i += 2 + d.getUint16(i + 2);
    }
  } catch { /* cut short */ }
  return null;
}
const ok = (w: number, h: number) => (w > 0 && h > 0 ? { w, h } : null);
function exifTurn(d: DataView, t: number): number {
  const le = d.getUint16(t) === 0x4949, ifd = t + d.getUint32(t + 4, le), n = d.getUint16(ifd, le);
  for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (d.getUint16(e, le) === 0x0112) return d.getUint16(e + 8, le); }
  return 1;
}
