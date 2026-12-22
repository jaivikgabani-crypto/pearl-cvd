'use client';
// Hand-over confirmation (owner 11-12-2026): every issue / return / transfer waits until the person who takes the stock
// confirms with their own PIN on their own phone (or says "Not received" with a reason). Server: 0111_handover_confirm.sql.
// Two-stage (owner 19-12-2026, 0132): pending_receipt → accepted / rejected; issuer can Recall; returns (laser/polish → lab) and the
// Lab Office Vault (laser busy) are handovers too; a plain admin can accept for a missing receiver (Admin PIN + reason).
import { useCallback, useEffect, useState } from 'react';
import { kvGet, kvSet } from './db';
import { itemsSince, subscribe } from './outbox';
import { poll, sharedRefresh } from './shared';
import { supabase } from './supabase';
import { useSession } from './session';
import { isOwner } from './desk';

export type HandoverKind = 'laser' | 'polish' | 'transfer' | 'owner' | 'laser_return' | 'polish_return' | 'vault';
/** one piece as the receiver checks it (owner 11-12-2026): number, code, carats, size, machine + run it grew in */
export interface HandoverPiece { no: string; type: 'seed' | 'block' | 'chocolate'; code?: string | null; weight?: number | null; length?: number | null; width?: number | null; height?: number | null;
  machine?: string | null; run?: string | null; batch_no?: string | null; inside?: number | null; cell_no?: number | null }
export interface Handover { id: string; kind: HandoverKind; ref_no: string | null; sent_at: string; from: string | null; to: string | null; to_id: string; /** I may accept it: sent to me, or a laser issue when I am a laser person (0149) */ mine: boolean; /** sent to me by name */ to_me?: boolean; what: string | null;
  pieces: HandoverPiece[] | null; count: number; total_ct: number | null;
  status?: 'pending_receipt' | 'rejected'; reason?: string | null; from_id?: string | null }
export interface Handovers { me: string | null; pending: Handover[]; people: { id: string; name: string; role: string }[] }

export const KIND_LABEL: Record<HandoverKind, string> = { laser: 'Laser issue', polish: 'Polish issue', transfer: 'Transfer', owner: 'Owner issue',
  laser_return: 'Back from laser', polish_return: 'Back from polish', vault: 'To Lab Office Vault' };
/** handovers per department page (21-12-2026): /laser shows only laser hand-overs, /polish only polish ones; Today and /receive show all */
export const DEPT_KINDS: Record<'laser' | 'polish', HandoverKind[]> = { laser: ['laser', 'laser_return', 'vault'], polish: ['polish', 'polish_return'] };
export const ofKinds = <T extends { kind: HandoverKind }>(list: T[], kinds?: readonly HandoverKind[]) => (kinds ? list.filter((h) => kinds.includes(h.kind)) : list);
/** whose approval it waits for: a laser issue is accepted by whoever is at the laser (0149), everything else by the person named */
export const waitsFor = (h: Pick<Handover, 'kind' | 'to'>) => (h.kind === 'laser' ? 'Laser' : h.to ?? 'receiver');
/** the sender of these can take them back while they wait (returns are accepted or rejected only) */
export const recallable = (h: Handover) => h.status !== 'rejected' && h.kind !== 'laser_return' && h.kind !== 'polish_return';

const key = (pid: string) => `handovers:${pid}`;
const askedKey = (pid: string) => `handovers_asked:${pid}`;
const listeners = new Set<() => void>();
const refreshers = new Map<string, (force?: boolean) => Promise<boolean>>();

export function refreshHandovers(personId: string, force = false) {
  let r = refreshers.get(personId);
  if (!r) {
    r = sharedRefresh(async () => {
      if (!navigator.onLine) return false;
      const asked = Date.now() - 2000;
      const { data, error } = await supabase().rpc('my_handovers', { p_person: personId });
      if (!error && data) { await kvSet(key(personId), data); await kvSet(askedKey(personId), asked); listeners.forEach((f) => f()); }
      return !error;
    }, 10_000);
    refreshers.set(personId, r);
  }
  return r(force);
}

/** Pending hand-overs seen by the signed-in person; confirmations still waiting in the outbox are already hidden. */
export function useHandovers() {
  const { person, boot } = useSession(); const pid = person?.personId ?? null; const owner = isOwner(person, boot);
  const [h, setH] = useState<Handovers | null>(null);
  const recompute = useCallback(() => Promise.all([kvGet<Handovers>(key(pid ?? '-')), kvGet<number>(askedKey(pid ?? '-'))]).then(async ([base, asked]) => {
    if (!base || !pid) { setH(null); return; }
    const done = new Set((await itemsSince(asked ?? Date.now())).filter((i) => i.kind.startsWith('handover.'))
      .map((i) => (i.payload as { id: string }).id));
    setH({ ...base, pending: base.pending.filter((x) => !done.has(x.id)) });
  }), [pid]);
  useEffect(() => {
    if (!pid) return;
    void recompute(); void refreshHandovers(pid);
    let t: ReturnType<typeof setTimeout> | undefined;
    // a save on this phone (an issue, a confirm) → ask again a moment later, once it has synced
    const un = subscribe(() => { void recompute(); clearTimeout(t); t = setTimeout(() => { void refreshHandovers(pid, true); }, 2500); });
    listeners.add(recompute);
    const stop = poll(() => { void refreshHandovers(pid); }, 60_000);
    return () => { un(); listeners.delete(recompute); stop(); clearTimeout(t); };
  }, [pid, recompute]);
  // mine = waiting for MY accept; sent = what I sent that waits (Recall) or came back rejected (Resend); others = the rest of the site
  // owner 20-12-2026: the owner (is_owner) is read-only here: only Final / Hold issues sent by an Admin to the owner wait for his PIN;
  // no Sent by me / Recall, no Lab / Laser / Polish issue or receive cards (the Owner desk still counts every pending handover from `handovers`)
  const byAdmin = (x: Handover) => x.from_id !== pid && h?.people.find((p) => p.id === x.from_id)?.role === 'admin';
  const mine = h?.pending.filter((x) => x.mine && x.status !== 'rejected' && (!owner || (x.kind === 'owner' && byAdmin(x)))) ?? [];
  const sent = owner ? [] : h?.pending.filter((x) => !x.mine && x.from_id === pid) ?? [];
  const others = owner ? [] : h?.pending.filter((x) => !x.mine && x.from_id !== pid) ?? [];
  const byId = new Map((h?.pending ?? []).map((x) => [x.id, x]));
  return { handovers: h, mine, sent, others, reload: () => (pid ? refreshHandovers(pid, true) : Promise.resolve(false)), waiting: (id: string) => byId.get(id) ?? null };
}
