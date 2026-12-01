'use client';
// Photos: compressed on the phone (longest side ≤ 1600 px, JPEG), kept in IndexedDB, uploaded to Supabase Storage when online.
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
    return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('compress failed'))), 'image/jpeg', quality));
  } catch { return file; }
}

export async function savePhoto(file: File, siteCode: string, kind: string): Promise<PhotoRef> {
  const id = uuid(); const now = new Date();
  const path = `${siteCode}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${id}.jpg`;
  const blob = await compress(file);
  await db().photos.add({ id, blob, path, status: 'pending', created_at: Date.now(), taken_at: now.toISOString() });
  return { id, path, kind, taken_at: now.toISOString() };
}

export async function photoUrl(id: string): Promise<string | null> {
  const p = await db().photos.get(id); return p ? URL.createObjectURL(p.blob) : null;
}

let uploading: Promise<number> | null = null;
export function uploadPendingPhotos(): Promise<number> {
  if (uploading) return uploading;
  uploading = (async () => {
    let n = 0;
    try {
      for (const p of await db().photos.where('status').equals('pending').toArray()) {
        // never overwrite: each photo has its own unique path. If the server already has it (an earlier upload whose reply was lost
        // on bad Wi-Fi), it is the same photo, so count it as uploaded instead of retrying forever.
        const { error } = await supabase().storage.from('photos').upload(p.path, p.blob, { contentType: 'image/jpeg', upsert: false });
        if (error && !/exist|duplicate|409/i.test(`${error.message} ${(error as { statusCode?: string }).statusCode ?? ''}`)) break;
        await db().photos.update(p.id, { status: 'uploaded' }); n++;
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
