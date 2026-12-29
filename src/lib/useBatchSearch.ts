'use client';
// A batch number typed or scanned into a Vault search (29-12-2026): the list shows what that batch is now. Rules: lib/batchLots.ts.
import { useEffect, useState } from 'react';
import { type BatchMembers, findBatch, isBatchNo } from './batchLots';
import type { BoxLot } from './boxView';

export const lotInBatch = (m: BatchMembers, l: BoxLot) => (l.kind === 'CH' ? m.chocolates.some((c) => c.id === l.id) : l.parts.some((i) => m.pieces.has(i.id)));

/** `on`: the query is a batch number (and the app knows no other meaning for it); `m` null = still looking, or `failed` */
export function useBatchSearch(q: string): { on: boolean; no: string; m: BatchMembers | null; failed: boolean; /** "P1056 → " before a count, "" when this is no batch search */ lead: string; /** what to say instead of "nothing matches" */ wait: string | null } {
  const no = isBatchNo(q) ? q.trim().toUpperCase() : '';
  const [got, setGot] = useState<{ no: string; r: BatchMembers | 'none' | null }>({ no: '', r: null });
  useEffect(() => {
    if (!no) return; let live = true;
    const t = setTimeout(() => { void findBatch(no).catch(() => null).then((r) => { if (live) setGot({ no, r }); }); }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [no]);
  const here = got.no === no; const none = here && got.r === 'none'; const m = here && got.r && got.r !== 'none' ? got.r : null; const failed = !!no && here && got.r === null;
  const on = !!no && !none;
  return { on, no, m, failed, lead: on && m ? `${no} → ` : '', wait: !on || m ? null : failed ? `${no}: finding a batch label needs internet. Try again.` : `Looking up ${no}…` };
}
