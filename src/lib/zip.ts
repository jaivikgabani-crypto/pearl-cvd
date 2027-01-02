// Tiny ZIP writer/reader for the browser (owner 20-12-2026: Excel templates + bulk image import, no new npm package).
// Writer: STORE only (an .xlsx is a zip; Excel opens stored entries fine). Reader: STORE and DEFLATE (DecompressionStream).
const te = new TextEncoder();

let crcTable: Uint32Array | null = null;
export function crc32(d: Uint8Array): number {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; } }
  let c = 0xffffffff; for (let i = 0; i < d.length; i++) c = crcTable[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(files: { name: string; data: Uint8Array | string }[]): Uint8Array {
  const parts: Uint8Array[] = []; const central: Uint8Array[] = []; let off = 0;
  for (const f of files) {
    const name = te.encode(f.name); const data = typeof f.data === 'string' ? te.encode(f.data) : f.data; const crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    parts.push(new Uint8Array(h.buffer), name, data); central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const cSize = central.reduce((s, x) => s + x.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cSize, true); e.setUint32(16, off, true);
  const all = [...parts, ...central, new Uint8Array(e.buffer)]; const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

/** what a zip may open to (01-01-2027): a tiny file that unpacks to gigabytes would stop the phone */
export const ZIP_MAX_BYTES = 400 * 1024 * 1024, ZIP_MAX_FILES = 5000;
export const ZIP_TOO_BIG = 'This zip is too big to open here. Split it into smaller ones.';

async function inflateRaw(d: Uint8Array, room: number): Promise<Uint8Array> {
  const r = new Blob([d as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; n += value.length; if (n > room) { await r.cancel().catch(() => {}); throw new Error(ZIP_TOO_BIG); } parts.push(value); }
  const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** Entries of a zip (folders skipped), read from its central directory. */
export async function readZip(buf: ArrayBuffer | Uint8Array, maxBytes = ZIP_MAX_BYTES): Promise<{ name: string; data: Uint8Array }[]> {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf); const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 65_558); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('Not a zip file');
  const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const out: { name: string; data: Uint8Array }[] = []; const td = new TextDecoder();
  if (n > ZIP_MAX_FILES) throw new Error(ZIP_TOO_BIG);
  let room = maxBytes;
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = td.decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true); const raw = b.subarray(start, start + csize);
    if (method !== 0 && method !== 8) continue;
    if (method === 0 && raw.length > room) throw new Error(ZIP_TOO_BIG);
    const data = method === 0 ? raw.slice() : await inflateRaw(raw, room);
    room -= data.length; out.push({ name, data });
  }
  return out;
}
