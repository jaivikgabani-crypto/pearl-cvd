'use client';
// "To put in box" (owner 25-12-2026, 0177): new chocolates, new packets and held pieces wait here until an Admin has pasted the label, put the lot in its
// box and confirmed it with their PIN. The laser issue never waits for it: an issued lot leaves the list by itself.
import { useEffect, useMemo } from 'react';
import { useReload } from './answer';
import { type BoxRole, mayHold, rememberBoxes } from './boxRole';
import type { HoldTag } from './hold';
import type { PeHint } from './peNames';
import { supabase } from './supabase';

export type WaitLot = { key: string; kind: 'chocolate' | 'packet' | 'pieces' | 'held'; id: string; no: string; batch_id: string | null; batch_no: string | null; cycle_id: string | null; machine: string | null; run: string | null;
  pcs: number | null; ct: number | null; /** a share of a lot weighed together (0178) */ about?: boolean; /** '?' = held, not marked OK / REJECT yet */ hold: HoldTag | '?' | null; at: string; box_id: string | null; packet_id: string | null; packet_no: string | null; /** the box it is meant for */ to_box: string | null; /** "PE12 AUG01-26": names a new packet */ ident?: string | null;
  cells: string[] | null; blocks: string[] | null; seeds: string[] | null; /** planned laser processes of its cycle (0181) */ plan?: string[] | null };
export type WaitBox = { id: string; box_no: string; name: string | null; purpose: 'laser' | 'final' | 'any'; role?: BoxRole | null };
export type Waiting = { lots: WaitLot[]; boxes: WaitBox[] };
export type Confirmed = { confirmed: number; already: boolean; lots: { key: string; no: string; box_no: string; packet_id?: string; packet_no?: string }[]; skipped: { no: string; why: string }[] };

/** read again after every save, so a lot that was just issued or confirmed is gone from the list */
export function useBoxWaiting(): { data: Waiting | null; reload: () => Promise<void> } {
  const { data, reload } = useReload<Waiting>('box_waiting', () => supabase().rpc('box_waiting'));
  useEffect(() => { const f = () => void reload(); window.addEventListener('pearl-saved', f); return () => window.removeEventListener('pearl-saved', f); }, [reload]);
  useMemo(() => rememberBoxes(data?.boxes), [data]);
  return { data, reload };
}
/** what a person has to do first: choose OK / REJECT, or make the packet of the held pieces. Held pieces in no packet go in no Vault box, even when
 *  they are already recorded in one (owner 31-12-2026): packet and label first */
export const firstStep = (l: WaitLot): 'decide' | 'packet' | null => (l.hold === '?' ? 'decide' : l.kind === 'held' && !l.packet_id ? 'packet' : null);
/** only the boxes the rules allow (0190): a chocolate waits for the laser; separate pieces are not lasered; a held lot goes by its OK / REJECT */
export const boxesFor = (l: WaitLot, boxes: WaitBox[]) => boxes.filter((b) => mayHold(b, l.kind === 'chocolate' ? { chocolate: true }
  : { states: [l.hold === 'REJECT' ? 'reject' : l.hold === 'OK' ? 'ok' : l.kind === 'pieces' ? 'needs_laser' : null] }) && !(b.role === 'reject' && l.kind !== 'chocolate' && l.hold !== 'REJECT'));
/** where its label is printed */
export const labelHref = (l: WaitLot): string | null => (l.packet_id ? `/packet?id=${l.packet_id}&print=label` : l.cycle_id ? `/labels/packet?cycle=${l.cycle_id}` : null);
/** ids of the chocolates and packets that lie in no box yet: the "Not in the box yet" tag */
export const waitingIds = (w: Waiting | null) => new Set((w?.lots ?? []).flatMap((l) => (l.kind === 'chocolate' ? [l.id] : l.packet_id ? [l.packet_id] : [])));
export const lotHint = (l: WaitLot): PeHint => (l.kind === 'pieces' || l.kind === 'held' ? { kind: 'batch', machine: l.machine, run: l.run, on: l.machine } : { machine: l.machine, run: l.run });
export const NOT_IN_BOX = 'Not in the box yet';
/** "Ended 28 Dec, 8:50 pm" for what came out of a cycle, the time alone for a packet or held pieces; factory time */
export function waitTime(l: Pick<WaitLot, 'kind' | 'at'>): string | null {
  const t = new Date(l.at); if (!l.at || Number.isNaN(t.getTime())) return null;
  const s = t.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
  return l.kind === 'chocolate' || l.kind === 'pieces' ? `Ended ${s}` : s;
}
