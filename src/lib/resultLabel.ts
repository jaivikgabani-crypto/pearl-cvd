'use client';
// What a Result label carries (29-12-2026): the thing's own number in the QR, CH_1062 or PKT-48, with the batch number printed beside it. Pieces get
// their packet with the box confirm, after the result: the label reads it again then. Until there is a packet it can only carry the batch number.
import { useEffect, useState } from 'react';
import { type BatchLot, batchLots, fetchBatchMembers } from './batchLots';
import type { Box } from './boxView';
import { packetTag } from './packets';
import { supabase } from './supabase';

/** the one packet the label can name: it holds all the pieces the label counts. A held (OK / REJECT) packet is not this label's. null = none, or several */
export function slipPacket(pcs: number | null, lots: BatchLot[], boxes: Box[]): string | null {
  const free = lots.filter((l) => l.type === 'packet' && !packetTag(boxes.find((b) => b.id === l.id)?.name ?? null));
  return free.length === 1 && (pcs == null || free[0].items.length === pcs) ? free[0].no : null;
}

export interface Own { batch: string | null; /** the packet the QR carries */ packet: string | null; /** every packet that holds pieces of the batch */ packets: BatchLot[] }
async function read(cycleId: string, kind: 'chocolate' | 'packet', pcs: number | null): Promise<Own | null> {
  const db = supabase();
  const c = await db.from('cycles').select('batch_id').eq('id', cycleId).maybeSingle(); const id = (c.data as { batch_id: string | null } | null)?.batch_id; if (c.error || !id) return null;
  const b = await db.from('batches').select('batch_no').eq('id', id).maybeSingle(); const batch = (b.data as { batch_no: string | null } | null)?.batch_no ?? null; if (b.error) return null;
  if (kind === 'chocolate') return { batch, packet: null, packets: [] };
  const [m, board] = await Promise.all([fetchBatchMembers(id, batch ?? ''), db.rpc('box_board')]); if (!m || board.error) return null;
  const boxes = (board.data ?? []) as Box[]; const lots = batchLots(m, boxes).filter((l) => l.type === 'packet');
  return { batch, packet: slipPacket(pcs, lots, boxes), packets: lots };
}

/** undefined = still reading (print waits for it), null = it could not be read: the label keeps what the slip says */
export function useOwnCode(s: { cycle_id: string; kind: 'chocolate' | 'packet'; pcs: number | null } | null | undefined): Own | null | undefined {
  const [got, setGot] = useState<{ id: string; own: Own | null }>(); const [tick, setTick] = useState(0);
  const id = s?.cycle_id; const kind = s?.kind; const pcs = s?.pcs ?? null;
  useEffect(() => {
    if (!id || !kind) return; let live = true;
    // a network that hangs never keeps Print shut
    void Promise.race([read(id, kind, pcs).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 8000))]).then((own) => { if (live) setGot({ id, own }); });
    return () => { live = false; };
  }, [id, kind, pcs, tick]);
  // the box confirm makes the packet: read again when it is saved, and once more for a slow sync
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined; const f = () => { setTick((n) => n + 1); clearTimeout(t); t = setTimeout(() => setTick((n) => n + 1), 4000); };
    window.addEventListener('pearl-saved', f); return () => { clearTimeout(t); window.removeEventListener('pearl-saved', f); };
  }, []);
  return got && got.id === id ? got.own : undefined;
}
