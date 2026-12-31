'use client';
// Hand-over confirmation (owner 11-12-2026): every issue / return / transfer waits until the person who takes the stock
// confirms with their own PIN on their own phone (or says "Not received" with a reason). Server: 0111_handover_confirm.sql.
// Two-stage (owner 19-12-2026, 0132): pending_receipt → accepted / rejected; issuer can Recall; returns (laser/polish → lab) and the
// Lab Office Vault (laser busy) are handovers too; a plain admin can accept for a missing receiver (Admin PIN + reason).
import { useEffect, useState } from 'react';
import { kvSaveSoon, memGet, memLoad, memSet } from './db';
import { itemsSince, subscribe } from './outbox';
import { poll, sharedRefresh } from './shared';
import { supabase } from './supabase';
import { useSession } from './session';
import { isOwner } from './desk';
import type { PacketBrief } from './packetCard';
import type { Side } from './polish';

export type HandoverKind = 'laser' | 'polish' | 'transfer' | 'owner' | 'laser_return' | 'polish_return' | 'vault';
/** one piece as the receiver checks it (owner 11-12-2026): number, code, carats, size, machine + run it grew in */
export interface HandoverPiece { /** 0207: on a lot sent back, to mark it OK / REJECT */ id?: string; no: string; type: 'seed' | 'block' | 'chocolate'; code?: string | null; weight?: number | null; length?: number | null; width?: number | null; height?: number | null;
  machine?: string | null; run?: string | null; batch_no?: string | null; inside?: number | null; cell_no?: number | null; /** height before the laser (0157) */ before?: number | null }
/** one piece (or `rest`: the pieces weighed together) of a lot the laser sent; id = the output row a correction names */
export interface SendItem { id: string; no: string; type: 'seed' | 'block' | 'chocolate'; role: string; cell_no?: number | null; weight?: number | null; before?: number | null; after?: number | null; rest?: boolean; /** 0179: the piece itself, and which total it is weighed in */ piece_id?: string | null; lot?: 'blocks' | 'seeds' | null }
/** what the laser entered with its lot (0157): shown to the receiver before the PIN. weight = this lot, weight_in / weight_out = the whole send */
export interface LaserSend { id: string; job_id: string; by: string | null; outside?: boolean; processes: string[] | null; weight: number | null; weight_in: number | null; weight_out: number | null; photos: string[]; items: SendItem[] }
/** what polish entered with its lot (0159): the Lab Office checks it before the PIN. weight_in = ct that went to polish, null when not known; dia_no only for the polish role */
export interface PolishItem { id: string; no: string; type: 'seed' | 'block' | 'chocolate'; cell_no?: number | null; before?: number | null; after?: number | null; held?: boolean | null; reason?: string | null; dia_no?: string | null }
export interface PolishSent { id: string; job_id: string; by: string | null; admin_entry?: boolean; weight: number; weight_in: number | null; photos: string[]; items: PolishItem[] }
export interface Handover { id: string; kind: HandoverKind; ref_no: string | null; sent_at: string; from: string | null; to: string | null; to_id: string; /** I may accept it: sent to me, or a laser issue when I am a laser person (0149) */ mine: boolean; /** sent to me by name */ to_me?: boolean; what: string | null;
  pieces: HandoverPiece[] | null; count: number; total_ct: number | null;
  status?: 'pending_receipt' | 'rejected'; reason?: string | null; from_id?: string | null; /** who turned it down */ by?: string | null; send?: LaserSend; polish_send?: PolishSent; /** 0175: the remark of the issue, the target seed height in µm */ note?: string | null; sr_target_um?: number | null;
  /** 0179: 'polish' = laser work that waits for the approval of a Shift Incharge or an Admin; its packets, the target of a laser issue, the side and who takes it */
  gate?: 'polish' | null; packets?: PacketBrief[] | null; job_id?: string | null; target_um?: number | null; slices_per?: number | null; side?: Side | null; polish_to?: string | null }
export interface Handovers { me: string | null; pending: Handover[]; people: { id: string; name: string; role: string }[] }

export const KIND_LABEL: Record<HandoverKind, string> = { laser: 'Laser issue', polish: 'Polish issue', transfer: 'Transfer', owner: 'Owner issue',
  laser_return: 'Back from laser', polish_return: 'Back from polish', vault: 'To Lab Office Vault' };
/** handovers per department page (21-12-2026): /laser shows only laser hand-overs, /polish only polish ones; Today and /receive show all */
export const DEPT_KINDS: Record<'laser' | 'polish', HandoverKind[]> = { laser: ['laser', 'laser_return', 'vault'], polish: ['polish', 'polish_return'] };
export const ofKinds = <T extends { kind: HandoverKind; send?: unknown; gate?: string | null }>(list: T[], kinds?: readonly HandoverKind[]) => (kinds ? list.filter((h) => kinds.includes(h.kind) || (!!h.send && kinds.includes('laser_return')) || (h.gate === 'polish' && kinds.includes('polish'))) : list);   // a lot the laser sent to polish is the laser's to follow too (0157)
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
      if (!error && data) { memSet(key(personId), data); memSet(askedKey(personId), asked); await notifyHandovers(personId); kvSaveSoon({ [key(personId)]: data, [askedKey(personId)]: asked }); }
      return !error;
    }, 10_000);
    refreshers.set(personId, r);
  }
  return r(force);
}

// what each person sees (server copy without the ones already confirmed on this phone), kept in memory so every screen draws it at once
const views = new Map<string, Handovers>(); let turn = 0, latest: Promise<void> = Promise.resolve();
function notifyHandovers(pid: string): Promise<void> {
  const mine = ++turn;
  return (latest = (async () => {
    const [base, asked] = await Promise.all([memLoad<Handovers>(key(pid)), memLoad<number>(askedKey(pid))]);
    const done = new Set((await itemsSince(asked ?? Date.now())).filter((i) => i.kind.startsWith('handover.')).map((i) => (i.payload as { id: string }).id));
    if (mine !== turn) return latest;
    if (base) views.set(pid, { ...base, pending: base.pending.filter((x) => !done.has(x.id)) });
    listeners.forEach((f) => f());
  })());
}

/** Pending hand-overs seen by the signed-in person; confirmations still waiting in the outbox are already hidden. */
export function useHandovers() {
  const { person, boot } = useSession(); const pid = person?.personId ?? null; const owner = isOwner(person, boot);
  const [, redraw] = useState(0); const h = (pid && views.get(pid)) || null;   // from memory, and never the last person's list
  useEffect(() => {
    if (!pid) return;
    const show = () => redraw((n) => n + 1);
    listeners.add(show); void notifyHandovers(pid); void refreshHandovers(pid);
    let t: ReturnType<typeof setTimeout> | undefined;
    // a save on this phone (an issue, a confirm) → ask again a moment later, once it has synced
    const un = subscribe(() => { void notifyHandovers(pid); clearTimeout(t); t = setTimeout(() => { void refreshHandovers(pid, true); }, 2500); });
    const stop = poll(() => { void refreshHandovers(pid); }, 60_000);
    return () => { un(); listeners.delete(show); stop(); clearTimeout(t); };
  }, [pid]);
  // mine = waiting for MY accept; sent = what I sent that waits (Recall) or came back rejected (Resend); others = the rest of the site
  // owner 20-12-2026: the owner (is_owner) is read-only here: only Final / Hold issues sent by an Admin to the owner wait for his PIN;
  // no Sent by me / Recall, no Lab / Laser / Polish issue or receive cards (the Owner desk still counts every pending handover from `handovers`)
  const byAdmin = (x: Handover) => x.from_id !== pid && h?.people.find((p) => p.id === x.from_id)?.role === 'admin';
  const mine = h?.pending.filter((x) => x.mine && x.status !== 'rejected' && (!owner || (x.kind === 'owner' && byAdmin(x)))) ?? [];
  // one shared laser: a lot of the laser that was turned back is there for whoever is at the laser now, not only for who sent it (0157)
  const forLaser = (x: Handover) => person?.role === 'laser' && x.status === 'rejected' && !!x.send && !x.send.outside;
  // the same for polish: a lot the Lab Office turned back is there for the polish operator; a plain admin can correct it for them (0159)
  const isBack = (x: Handover) => x.status === 'rejected' && !!x.polish_send;
  const back = !owner && (person?.role === 'polish' || person?.role === 'admin') ? h?.pending.filter(isBack) ?? [] : [];
  const sent = owner ? [] : h?.pending.filter((x) => !isBack(x) && ((!x.mine && x.from_id === pid) || forLaser(x))) ?? [];
  const others = owner ? [] : h?.pending.filter((x) => !x.mine && x.from_id !== pid && !forLaser(x) && !isBack(x)) ?? [];
  const byId = new Map((h?.pending ?? []).map((x) => [x.id, x]));
  return { handovers: h, mine, back, sent, others, reload: () => (pid ? refreshHandovers(pid, true) : Promise.resolve(false)), waiting: (id: string) => byId.get(id) ?? null };
}
