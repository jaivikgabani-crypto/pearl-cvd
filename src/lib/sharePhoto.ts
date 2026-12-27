// One tap on a photo (owner 27-12-2026): a phone opens its share sheet with the picture itself (WhatsApp), a computer or an old browser saves it.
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
/** only a phone or tablet that can share files; a computer downloads, also where its browser has a share window */
export function sharesFiles(): boolean {
  try { return typeof navigator.share === 'function' && !!navigator.canShare?.({ files: [new File(['x'], 'x.jpg', { type: 'image/jpeg' })] }) && matchMedia('(pointer: coarse)').matches; } catch { return false; }
}
function download(f: File) {
  const url = URL.createObjectURL(f); const a = document.createElement('a'); a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** 'again' = the picture took so long that the phone wants a new tap; the picture is there now. The file goes alone: with a text beside it WhatsApp can drop the picture */
export async function sendPhoto(f: File, share = sharesFiles()): Promise<'done' | 'again'> {
  if (!share) { download(f); return 'done'; }
  try { await navigator.share({ files: [f] }); return 'done'; }
  catch (e) { const n = (e as Error).name; if (n === 'AbortError') return 'done'; if (n === 'NotAllowedError') return 'again'; download(f); return 'done'; }
}
