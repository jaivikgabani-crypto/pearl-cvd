'use client';
// Photos: a preview (longest side ≤ 960 px, JPEG; 1600 px before 22-12-2026) and the full original (owner 12-12-2026) are kept in IndexedDB and uploaded
// to AWS S3 through signed links from /api/photos when online. After upload the original leaves the phone; the preview stays.
// Floor actions reference photos by id + path; sync waits until those photos are uploaded.
import { db, type PhotoItem } from './db';
import { uuid } from './outbox';
import { supabase } from './supabase';
import { imageSize } from './imageSize';

/** = MAX_BYTES.preview in src/lib/s3.ts (the server refuses a bigger preview) */
const PREVIEW_MAX = 3 * 1024 * 1024;

export interface PhotoRef { id: string; path: string; kind: string; taken_at: string }

/** A JPEG the browser's own encoder wrote ends with the End-Of-Image marker FF D9. A cut one (a thin strip on screen, seen
 *  21-12-2026 on LJ/0044 Result C9 and Run Feed defect thumbnails) does not. Only for our canvas output: camera files may carry
 *  extra data after the marker (Samsung), so they are never judged by this. */
export async function jpegComplete(b: Blob): Promise<boolean> {
  if (b.size < 4) return false;
  const tail = new Uint8Array(await b.slice(Math.max(0, b.size - 64)).arrayBuffer());
  for (let i = tail.length - 2; i >= 0; i--) if (tail[i] === 0xff && tail[i + 1] === 0xd9) return true;
  return false;
}
/** the encoded copy reads back whole at the size it was drawn (an early-aborted encode decodes short or fails) */
async function encodedOk(b: Blob, w: number, h: number): Promise<boolean> {
  if (!(await jpegComplete(b))) return false;
  try { const bm = await createImageBitmap(b); const ok = bm.width === w && bm.height === h; bm.close?.(); return ok; } catch { return false; }
}

// owner 22-12-2026: previews 960 px at 0.72 (about a quarter of the 1600 px / 0.8 bytes) — the thumbnails in a 3-column grid on a phone are
// ~120 px wide and the viewer opens the full original for zoom; photos already taken keep their 1600 px preview
export const PREVIEW_PX = 960; export const PREVIEW_Q = 0.72;
export async function compress(file: File, maxPx = PREVIEW_PX, quality = PREVIEW_Q): Promise<Blob> {
  let bmp: ImageBitmap;
  try {
    // 24-12-2026: a 48 MP photo opened whole takes ~190 MB and can close Safari on an iPhone: a big one is scaled while it is opened
    const s = await imageSize(file).catch(() => null); const f = s ? Math.min(1, maxPx / Math.max(s.w, s.h), Math.sqrt(16_000_000 / (s.w * s.h))) : 1;
    bmp = s && s.w * s.h > 16_000_000 ? await createImageBitmap(file, { resizeWidth: Math.round(s.w * f), resizeHeight: Math.round(s.h * f), resizeQuality: 'high' }) : await createImageBitmap(file);
  } catch { return file; }   // a type this browser cannot draw: keep the file as it is
  const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  // 21-12-2026: never keep a half-written copy: check the encoded JPEG, try once more, else keep the file itself (savePhoto decides)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
      const out = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('compress failed'))), 'image/jpeg', quality));
      canvas.width = canvas.height = 0;   // free the canvas memory at once (older phones)
      if (!(await encodedOk(out, w, h))) continue;
      // a JPEG already within maxPx: re-encoding can make it bigger (seen 13-12-2026), so keep the smaller one
      return scale === 1 && file.type === 'image/jpeg' && file.size <= out.size ? file : out;
    } catch { /* try again */ }
  }
  return file;
}

// the full photos taken a moment ago (24-12-2026): the block cropper opens right after the save, when the upload has already dropped the
// original from this phone's store. Only the last few; a File stays on disk, it is not held in memory.
const recent = new Map<string, Blob>();
const keepRecent = (id: string, b: Blob) => { recent.set(id, b); if (recent.size > 4) recent.delete(recent.keys().next().value!); };
/** the full photo: from this phone, else from the store. null = not reachable */
export async function originalPhoto(p: { id: string; path: string }): Promise<Blob | null> {
  const here = recent.get(p.id) ?? (await db().photos.get(p.id))?.original; if (here) return here;
  for (const fresh of [false, true]) {
    const url = (await photoLinks([p.path], 'original', fresh).catch(() => ({} as Record<string, string>)))[p.path];
    // no-store: a copy the browser kept from an <img> has no CORS header and would be refused here
    const r = url ? await fetch(url, { cache: 'no-store' }).catch(() => null) : null; if (r?.ok) return r.blob();
  }
  return null;
}

/** name: a standard file name (S10-0001) put in front of the id in the store path (bulk image import). */
export async function savePhoto(file: File, siteCode: string, kind: string, name?: string): Promise<PhotoRef> {
  const id = uuid(); const now = new Date(); const std = name && /^[A-Z0-9][A-Z0-9-]{0,47}$/.test(name) ? `${name}_` : '';
  const path = `${siteCode}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${std}${id}.jpg`;
  const blob = await compress(file);
  // the preview must be a small, whole copy: compress() hands back the file itself when it could not make one; that is only
  // usable as the preview when it fits the preview limit, else the photo is refused here instead of saving a broken preview
  if (blob === file && file.size > PREVIEW_MAX) throw new Error('This photo could not be prepared. Take it again.');
  // keep the camera file as it is when a browser can show it; otherwise (e.g. HEIC) a full-size JPEG
  const original = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file : await compress(file, Number.MAX_SAFE_INTEGER, 0.92);
  await db().photos.add({ id, blob, original, path, status: 'pending', created_at: Date.now(), taken_at: now.toISOString() });
  keepRecent(id, original);
  void uploadPhoto(id);   // at once, in the background (owner 16-12-2026)
  return { id, path, kind, taken_at: now.toISOString() };
}

export async function photoUrl(id: string): Promise<string | null> {
  const p = await db().photos.get(id); return p ? URL.createObjectURL(p.blob) : null;
}

async function photoApi<T>(body: unknown): Promise<T | null> {
  const token = (await supabase().auth.getSession()).data.session?.access_token;
  if (!token) return null;
  const res = await fetch('/api/photos', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return res.ok ? ((await res.json()) as T) : null;
}

/** Signed view links (1 hour) by photo path. 'preview' for lists and thumbnails, 'original' to open the full photo. */
// signed links are valid for an hour: reuse one for 50 minutes, so the same link (and the phone's cached copy) serves every screen
const linkCache = new Map<string, { url: string; at: number }>(); const LINK_MS = 50 * 60_000;
/** fresh: new links (a new URL, so a cut copy the browser cached is not used again; a thumbnail retry) */
export async function photoLinks(paths: string[], variant: 'preview' | 'original' = 'preview', fresh = false): Promise<Record<string, string>> {
  const out: Record<string, string> = {}; const need: string[] = []; const now = Date.now();
  for (const p of paths) { const c = linkCache.get(`${variant}|${p}`); if (!fresh && c && now - c.at < LINK_MS) out[p] = c.url; else need.push(p); }
  for (let i = 0; i < need.length; i += 200) {
    const r = await photoApi<{ urls: Record<string, string> }>({ op: 'get', paths: need.slice(i, i + 200), variant });
    for (const [p, url] of Object.entries(r?.urls ?? {})) { out[p] = url; linkCache.set(`${variant}|${p}`, { url, at: now }); }
  }
  return out;
}

/** the full photo's link; null when there is none or the network is down (never throws, PEARL-CVD-C) */
export const originalLink = async (path: string): Promise<string | null> => (await photoLinks([path], 'original').catch(() => ({} as Record<string, string>)))[path] ?? null;

const sha256 = async (b: Blob) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))));
const imageType = (b: Blob) => (['image/png', 'image/webp'].includes(b.type) ? b.type : 'image/jpeg');

// ───── upload (owner 16-12-2026: online-only saves) ─────
// A photo starts uploading the moment it is picked, while the form is filled in; Save waits for it (ensurePhotosUploaded) and never
// saves a record whose photo is not in the store. State per photo for the thumbnail badge: uploading → uploaded, or failed (Retry).
export type PhotoState = 'uploading' | 'uploaded' | 'failed';
const states = new Map<string, PhotoState>(); const inflight = new Map<string, Promise<boolean>>(); const stateListeners = new Set<() => void>();
const setState = (id: string, s: PhotoState) => { states.set(id, s); stateListeners.forEach((f) => f()); };
export const photoState = (id: string) => states.get(id);
export const onPhotoState = (fn: () => void) => { stateListeners.add(fn); return () => { stateListeners.delete(fn); }; };

type Uploader = (p: PhotoItem) => Promise<boolean>;
const r2Upload: Uploader = (p) => r2UploadMany([p]);
/** several photos with one ask for links (at most 10: /api/photos signs 20 files at a time) */
const r2UploadMany = async (ps: PhotoItem[]): Promise<boolean> => {
  const files = ps.flatMap((p) => [{ path: p.path, variant: 'preview' as const, blob: p.blob }, { path: p.path, variant: 'original' as const, blob: p.original ?? p.blob }]);
  const items = await Promise.all(files.map(async (f) => ({ path: f.path, variant: f.variant, type: imageType(f.blob), size: f.blob.size, sha256: await sha256(f.blob) })));
  const signed = await photoApi<{ links: { url: string; headers: Record<string, string> }[] }>({ op: 'put', items }).catch(() => null);
  if (!signed) return false;
  // never overwrite: each photo has its own unique path. 412 = the store already has it (an earlier upload whose reply
  // was lost on bad Wi-Fi): the same photo, so count it as uploaded instead of retrying forever. Cloudflare R2 answers 409
  // instead when the bucket's 1-year lock already holds that path (seen 13-12-2026: a photo stuck on "1 photo to upload").
  const ok = await Promise.all(signed.links.map(async (l, i) => {
    const r = await fetch(l.url, { method: 'PUT', headers: l.headers, body: files[i].blob }).catch(() => null);
    return !!r && (r.ok || r.status === 412 || r.status === 409);
  }));
  return ok.every(Boolean);
};
let uploader: Uploader = r2Upload; let uploadMany = r2UploadMany;
export const _setUploaderForTests = (u: Uploader | null) => { uploader = u ?? r2Upload; uploadMany = u ? async (ps) => (await Promise.all(ps.map(u))).every(Boolean) : r2UploadMany; states.clear(); inflight.clear(); };

/** Upload one photo (both sizes). Shared while running: a second call waits for the same upload. */
export function uploadPhoto(id: string): Promise<boolean> {
  const running = inflight.get(id); if (running) return running;
  const job = (async () => {
    const p = await db().photos.get(id);
    if (!p) return true;                                     // not on this phone: the server decides
    if (p.status === 'uploaded') { setState(id, 'uploaded'); return true; }
    setState(id, 'uploading');
    const ok = await uploader(p).catch(() => false);
    if (ok) await db().photos.update(id, { status: 'uploaded', original: undefined });
    setState(id, ok ? 'uploaded' : 'failed');
    return ok;
  })().finally(() => inflight.delete(id));
  inflight.set(id, job); return job;
}

/** Block crops (24-12-2026): already small, so the crop is its own preview. Kept on the phone first, then sent ten at a time; a group that fails
 *  stays 'pending' and only that group is sent again. Same id + path every time, so a retry never makes a second photo. */
export async function uploadCrops(crops: { id: string; path: string; blob: Blob; taken_at: string }[], onDone?: (n: number) => void): Promise<boolean> {
  const have = new Set((await db().photos.bulkGet(crops.map((c) => c.id))).flatMap((r) => (r ? [r.id] : [])));
  await db().photos.bulkAdd(await Promise.all(crops.filter((c) => !have.has(c.id)).map(async (c) => {
    const s = await imageSize(c.blob).catch(() => null); const small = !s || Math.max(s.w, s.h) <= PREVIEW_PX ? c.blob : await compress(new File([c.blob], 'crop', { type: c.blob.type }));
    return { id: c.id, blob: small, original: c.blob, path: c.path, status: 'pending' as const, created_at: Date.now(), taken_at: c.taken_at }; })));
  let sent = 0, all = true;
  for (let i = 0; i < crops.length; i += 10) {
    const rows = (await db().photos.bulkGet(crops.slice(i, i + 10).map((c) => c.id))).filter((r): r is PhotoItem => !!r && r.status !== 'uploaded');
    const ok = !rows.length || (await uploadMany(rows).catch(() => false)) || (await uploadMany(rows).catch(() => false));
    if (ok) { await Promise.all(rows.map((r) => db().photos.update(r.id, { status: 'uploaded', original: undefined }))); sent += Math.min(10, crops.length - i); onDone?.(sent); } else all = false;
  }
  return all;
}

/** Before a save: wait for photos still uploading; a failed one is tried once more. false = a photo is not in the store. */
export async function ensurePhotosUploaded(ids: string[]): Promise<boolean> {
  const res = await Promise.all(ids.map(async (id) => (await uploadPhoto(id)) || uploadPhoto(id)));
  return res.every(Boolean);
}

/** Photos of older entries still on this phone (before online-only): upload them one by one, a failed one does not stop the rest. */
export async function uploadPendingPhotos(): Promise<number> {
  let n = 0;
  for (const p of await db().photos.where('status').equals('pending').toArray()) if (await uploadPhoto(p.id)) n++;
  return n;
}

export async function photosUploaded(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const rows = await db().photos.bulkGet(ids);
  return rows.every((r) => !r || r.status === 'uploaded');   // unknown id (other phone) → let the server decide
}
export const pendingPhotoCount = () => db().photos.where('status').equals('pending').count();
