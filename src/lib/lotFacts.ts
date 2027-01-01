'use client';
// The facts under every lot's name (owner 23-12-2026): pieces · average height · weight · where it is, in this order, never cut, "—" when not known.
import { useEffect, useState } from 'react';
import { kvSaveSoon, memGet, memLoad, memSet } from './db';
import type { Batch } from './floor';
import { avgOf, ctStats, factsText, type Stats, sumOf, type Weighed } from './facts';
import type { Handover, HandoverPiece } from './handover';
import type { ChocRow, LaserInput } from './laser';
import { useBoxBoard } from './packets';
import type { PolishJob } from './polish';
import { supabase } from './supabase';

/** what a batch holds now: its heights now (else the last result's), and its weight now */
export const batchStats = (b: Batch): Stats => ({ pcs: (b.cells ?? []).length, h: avgOf((b.cells ?? []).map((c) => (b.now_heights ?? b.last_cycle?.final_heights ?? {})[String(c.cell_no)] ?? null)),
  ct: b.weight_now ?? b.last_cycle?.output_weight ?? null });
export const batchFacts = (b: Batch, where?: string | null) => factsText({ ...batchStats(b), where });

/** a laser job: what is still there (pieces inside its chocolates counted, every seed and block one piece), its average height and weight.
 *  `entered` = the ct the job went out with; seeds weighed as one lot have no weight of their own, so it is theirs while all of them are still out */
export function laserStats(inputs: LaserInput[], pcs?: (id: string) => number | null, entered?: number | null): Stats {
  const n = inputs.map((i) => (i.piece_type === 'chocolate' ? i.cells?.length || pcs?.(i.piece_id) || null : 1));
  return { pcs: n.some((x) => x == null) ? null : n.reduce<number>((a, x) => a + x!, 0), h: avgOf(inputs.map((i) => i.height)), ct: Number(entered) > 0 ? Number(entered) : sumOf(inputs.map((i) => i.weight)) };
}
/** a polish job: the pieces not held; the height after polish when it is measured, else before */
export function polishStats(j: PolishJob): Stats {
  const go = j.pieces.filter((p) => !p.held);
  return { pcs: go.length, h: avgOf(go.map((p) => p.after ?? p.pre ?? p.before)), ct: j.weight_out ?? j.weight_in ?? sumOf(go.map((p) => p.weight)) };
}
/** a hand-over: a chocolate counts the pieces inside it, "—" when that is not known; `ps` = its pieces with the heights to show */
export function handStats(h: Pick<Handover, 'count' | 'total_ct'>, ps: HandoverPiece[]): Stats {
  const n = ps.map((p) => (p.type === 'chocolate' ? p.inside || null : 1));
  return { pcs: !n.length ? h.count ?? null : n.some((x) => x == null) ? null : n.reduce<number>((a, x) => a + x!, 0), h: avgOf(ps.map((p) => p.height)), ct: h.total_ct };
}
/** the pieces of a packet, or of any list */
export const listStats = (l: ({ height?: number | null } & Weighed)[]): Stats => ({ pcs: l.length, h: avgOf(l.map((x) => x.height)), ...ctStats(l) });
/** a chocolate of the laser board */
export const chocStats = (c: ChocRow, pcs: (id: string) => number | null): Stats => ({ pcs: pcs(c[0]), h: c[6], ct: c[3] });

const KEY = 'choc_pcs'; const asked = new Map<string, number>();
/** pieces inside chocolates by id: the laser board does not carry it. From the boxes on this phone, else asked once and kept */
export function useChocPcs(ids: string[]): (id: string) => number | null {
  const boxes = useBoxBoard(); const [, redraw] = useState(0); const key = [...new Set(ids)].sort().join(',');
  useEffect(() => {
    if (!key) return; let live = true;
    void (async () => {
      const had = (await memLoad<Record<string, number>>(KEY)) ?? {}; if (live) redraw((n) => n + 1);
      const miss = key.split(',').filter((id) => had[id] == null && Date.now() - (asked.get(id) ?? 0) > 120_000); if (!miss.length || !navigator.onLine) return;
      miss.forEach((id) => asked.set(id, Date.now()));
      for (let k = 0; k < miss.length; k += 100) {
        const { data } = await supabase().from('chocolates').select('id, total_pieces').in('id', miss.slice(k, k + 100)); if (!data) return;
        const next = { ...(memGet<Record<string, number>>(KEY) ?? {}), ...Object.fromEntries((data as { id: string; total_pieces: number | null }[]).filter((x) => x.total_pieces != null).map((x) => [x.id, x.total_pieces!])) };
        memSet(KEY, next); kvSaveSoon({ [KEY]: next });
      }
      if (live) redraw((n) => n + 1);
    })();
    return () => { live = false; };
  }, [key]);
  const boxed = boxes?.flatMap((b) => b.items) ?? [];
  return (id) => (memGet<Record<string, number>>(KEY) ?? {})[id] ?? boxed.find((x) => x.id === id)?.pcs ?? null;
}
