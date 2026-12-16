'use client';
// Photos: a preview (longest side ≤ 1600 px, JPEG) and the full original (owner 12-12-2026) are kept in IndexedDB and uploaded
// to AWS S3 through signed links from /api/photos when online. After upload the original leaves the phone; the preview stays.
// Floor actions reference photos by id + path; sync waits until those photos are uploaded.
import { db } from './db';
import { uuid } from './outbox';
import { supabase } from './supabase';

export interface PhotoRef { id: string; path: string; kind: string; taken_at: string }

export async function compress(file: File, maxPx = 1600, quality = 0.8): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    const out = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('compress failed'))), 'image/jpeg', quality));
    // a JPEG already within maxPx: re-encoding can make it bigger (seen 13-12-2026), so keep the smaller one
    return scale === 1 && file.type === 'image/jpeg' && file.size <= out.size ? file : out;
  } catch { return file; }
}

export async function savePhoto(file: File, siteCode: string, kind: string): Promise<PhotoRef> {
  const id = uuid(); const now = new Date();
  const path = `${siteCode}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${id}.jpg`;
  const blob = await compress(file);
  // keep the camera file as it is when a browser can show it; otherwise (e.g. HEIC) a full-size JPEG
  const original = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? file : await compress(file, Number.MAX_SAFE_INTEGER, 0.92);
  await db().photos.add({ id, blob, original, path, status: 'pending', created_at: Date.now(), taken_at: now.toISOString() });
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
export async function photoLinks(paths: string[], variant: 'preview' | 'original' = 'preview'): Promise<Record<string, string>> {
  const out: Record<string, string> = {}; const need: string[] = []; const now = Date.now();
  for (const p of paths) { const c = linkCache.get(`${variant}|${p}`); if (c && now - c.at < LINK_MS) out[p] = c.url; else need.push(p); }
  for (let i = 0; i < need.length; i += 200) {
    const r = await photoApi<{ urls: Record<string, string> }>({ op: 'get', paths: need.slice(i, i + 200), variant });
    for (const [p, url] of Object.entries(r?.urls ?? {})) { out[p] = url; linkCache.set(`${variant}|${p}`, { url, at: now }); }
  }
  return out;
}

const sha256 = async (b: Blob) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', await b.arrayBuffer()))));
const imageType = (b: Blob) => (['image/png', 'image/webp'].includes(b.type) ? b.type : 'image/jpeg');

let uploading: Promise<number> | null = null;
export function uploadPendingPhotos(): Promise<number> {
  if (uploading) return uploading;
  uploading = (async () => {
    let n = 0;
    try {
      for (const p of await db().photos.where('status').equals('pending').toArray()) {
        const files = [{ variant: 'preview' as const, blob: p.blob }, { variant: 'original' as const, blob: p.original ?? p.blob }];
        const items = await Promise.all(files.map(async (f) => ({ path: p.path, variant: f.variant, type: imageType(f.blob), size: f.blob.size, sha256: await sha256(f.blob) })));
        const signed = await photoApi<{ links: { url: string; headers: Record<string, string> }[] }>({ op: 'put', items });
        if (!signed) break;
        // never overwrite: each photo has its own unique path. 412 = the store already has it (an earlier upload whose reply
        // was lost on bad Wi-Fi): the same photo, so count it as uploaded instead of retrying forever. Cloudflare R2 answers 409
        // instead when the bucket's 1-year lock already holds that path (seen 13-12-2026: a photo stuck on "1 photo to upload").
        const ok = await Promise.all(signed.links.map(async (l, i) => {
          const r = await fetch(l.url, { method: 'PUT', headers: l.headers, body: files[i].blob }).catch(() => null);
          return !!r && (r.ok || r.status === 412 || r.status === 409);
        }));
        if (!ok.every(Boolean)) continue;   // this photo failed: try the others (owner 16-12-2026: one stuck photo held up everything)
        await db().photos.update(p.id, { status: 'uploaded', original: undefined }); n++;
      }
    } finally { uploading = null; }
    return n;
  })();
  return uploading;
}

export async function photosUploaded(ids: string[]): Promise<boolean> {
  if (!ids.length) return true;
  const rows = await db().photos.bulkGet(ids);
  return rows.every((r) => !r || r.status === 'uploaded');   // unknown id (other phone) → let the server decide
}
export const pendingPhotoCount = () => db().photos.where('status').equals('pending').count();
