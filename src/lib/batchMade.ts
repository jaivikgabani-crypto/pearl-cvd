'use client';
// Who made a batch (signed with PIN) and its plotting photo (owner 07-12-2026). Made on this phone → kept on the phone (works offline),
// else read from the server when online.
import { useEffect, useState } from 'react';
import { kvGet, kvSet } from './db';
import { type PhotoRef, photoUrl } from './photos';
import { supabase } from './supabase';

export interface BatchMade { made_by: string | null; photo: { id: string; path: string } | null; url: string | null }

export const rememberBatchMade = (batchId: string, madeBy: string, photos: PhotoRef[]) =>
  kvSet(`batchmade:${batchId}`, { made_by: madeBy, photo: photos[0] ? { id: photos[0].id, path: photos[0].path } : null });

export function useBatchMade(batchId: string | null | undefined) {
  const [v, setV] = useState<BatchMade | null>(null); const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!batchId) return; let stop = false;
    (async () => {
      let r = (await kvGet<Omit<BatchMade, 'url'>>(`batchmade:${batchId}`)) ?? null;
      if (!r && navigator.onLine) {
        const { data } = await supabase().rpc('batch_made', { p_batch: batchId });
        r = (data as Omit<BatchMade, 'url'> | null) ?? null;
      }
      let url: string | null = null;
      if (r?.photo) {
        url = await photoUrl(r.photo.id);
        if (!url && navigator.onLine) url = (await supabase().storage.from('photos').createSignedUrl(r.photo.path, 3600)).data?.signedUrl ?? null;
      }
      if (!stop) { setV(r ? { ...r, url } : null); setLoaded(true); }
    })().catch(() => { if (!stop) setLoaded(true); });
    return () => { stop = true; };
  }, [batchId]);
  return { made: v, loaded };
}
