// Share in the photo viewer (owner 27-12-2026): a phone opens its share sheet with the pictures themselves (WhatsApp, one message), a computer or an old browser saves them.
/** the whole picture as bytes; null = not reachable. A copy the browser kept from an <img> has no CORS header and is refused: then asked anew */
export async function photoBytes(url: string, signal?: AbortSignal): Promise<Blob | null> {
  for (const cache of ['default', 'no-store'] as const) {
    try { const r = await fetch(url, { cache, signal }); if (r.ok) { const b = await r.blob(); return b.size ? b : null; } return null; } catch { if (signal?.aborted) return null; }
  }
  return null;
}
const EXT: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp' };
/** "PE07 Reading 9:05 am" → PE07-Reading-9-05-am.jpg */
export function photoFile(b: Blob, alt: string): File {
  const type = /^image\//.test(b.type) ? b.type : 'image/jpeg'; const name = alt.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'photo';
  return new File([b], `${name}.${EXT[type] ?? 'jpg'}`, { type });
}
/** two photos of one minute carry the same name: the second is …-2.jpg, so a phone or a download folder keeps both */
export function uniqueNames(files: File[]): File[] {
  const n = new Map<string, number>();
  return files.map((f) => { const k = (n.get(f.name) ?? 0) + 1; n.set(f.name, k); return k === 1 ? f : new File([f], f.name.replace(/(\.\w+)$/, `-${k}$1`), { type: f.type }); });
}
/** only a phone or tablet that can share files; a computer downloads, also where its browser has a share window */
export function sharesFiles(): boolean {
  try { return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] }) && matchMedia('(pointer: coarse)').matches; } catch { return false; }
}
function download(f: File) {
  const url = URL.createObjectURL(f); const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** 'again' = the pictures took so long that the phone wants a new tap; they are there now. 'many' = the phone does not take this many together.
 *  The files go alone: with a text beside them WhatsApp can drop the pictures */
export async function sendPhotos(files: File[], share = sharesFiles()): Promise<'done' | 'again' | 'many'> {
  const save = () => { files.forEach((f, i) => { if (i) setTimeout(() => download(f), i * 250); else download(f); }); return 'done' as const; };   // a browser drops downloads that start in the same moment
  if (!share) return save();
  if (files.length > 1 && !navigator.canShare({ files })) return 'many';
  try { await navigator.share({ files }); return 'done'; }
  catch (e) { const n = (e as Error).name; return n === 'AbortError' ? 'done' : n === 'NotAllowedError' ? 'again' : save(); }
}
