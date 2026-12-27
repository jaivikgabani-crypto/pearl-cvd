'use client';
// Laser data on the phone: last server snapshot (cached offline) + not-yet-synced laser actions applied on top.
import { poll, sharedRefresh } from './shared';
import { useEffect, useMemo, useState } from 'react';
import { type BoxRole, rememberBoxes, roleOf } from './boxRole';
import { kvGet, kvSaveSoon, type OutboxItem } from './db';
import { itemsSince, subscribe } from './outbox';
import { supabase } from './supabase';
import type { Batch } from './floor';
import type { Roster } from './peCode';

export interface LaserCell { cell_no: number; piece_type: 'seed' | 'block'; piece_no: string; width: number | null; /** final height of the cycle that made the chocolate */ height?: number | null; /** the mother seed still sits on it (0157) */ seed_on?: boolean }
export interface LaserInput { id: string; piece_type: 'chocolate' | 'block'; piece_id: string; piece_no: string; code: string | null; status: string;
  weight: number | null; length: number | null; width: number | null; height: number | null; has_seed: boolean | null;
  seed: null | { seed_no: string; weight: number; length: number; width: number; height: number }; batch_no: string | null; layout_version?: number | null; cells: LaserCell[] | null; machine?: string | null; run?: string | null;
  /** 0179: a piece of a chocolate that was sent in parts (its input), the ct the whole came with, its place, the packet it is in */ part_of?: string | null; full_weight?: number | null; cell_no?: number | null; packet?: string | null }
export interface LaserJob { id: string; job_no: string | null; operation: 'facing' | 'pkt'; status: string; issued_at: string; to: string; outside: boolean;
  challan_no: string | null; input_weight: number | null; inputs: LaserInput[]; pending?: boolean; processes?: string[] | null;
  /** 0175: the remark, the target seed height of Seed Remove in µm, who issued it */ notes?: string | null; sr_target_um?: number | null; by?: string | null;
  /** 0179: the height after the laser in µm, slices expected per block, a draft that is open */ target_um?: number | null; slices_per?: number | null; draft?: { by: string | null; at: string | null } | null }
export type ChocRow = [id: string, no: string, barcode: string | null, weight: number | null, length: number | null, width: number | null, height: number | null, final: boolean, batch_no: string | null, code: string | null, end_at?: string | null, machine?: string | null, box?: string | null, laser_pending?: boolean, run?: string | null, /** what that box is for (0180) */ box_role?: BoxRole | null];
/** what the laser can be asked to do. Slice (owner 06-12-2026): a block cut into slices → new seeds */
export const LASER_PROCESSES = ['Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove', 'Slice'];
// Laser issue order (owner 20-12-2026, by role since 27-12-2026): the Laser Box goes out FIRST (put ready ahead of time, half-lasered or recalled lots),
// before the fresh lots of Hold for Laser.
export const LASER_ROLES = ['laser', 'hold_laser'] as const;
export const inLaserBox = (box: string | null | undefined, role?: (typeof LASER_ROLES)[number]) => { const r = roleOf(box); return role ? r === role : r === 'laser' || r === 'hold_laser'; };
/** 0 = Laser Box (issue first), 1 = Hold for Laser, 2 = anything else */
export const issueRank = (box: string | null | undefined) => (inLaserBox(box, 'laser') ? 0 : inLaserBox(box, 'hold_laser') ? 1 : 2);
export interface Band { id: string; label: string; length: number; width: number; min: number | null; max: number | null }
export interface Laser { server_time: string; pending: LaserJob[]; operators: { id: string; name: string; /** 0148 */ shift?: import('./shift').Shift | null }[]; parties: { id: string; name: string }[];
  chocolates: ChocRow[]; locations: { id: string; name: string }[]; alert_hours: number; bands: Band[]; colors: { id: string; code: string }[]; stress: { id: string; code: string }[]; /** laser machine roster (0131) */ machines?: Roster[];
  /** Lab Office Vault (0132): per open job, pieces waiting for the admin / reserved there; admins who receive it */
  vault?: Record<string, { pending: number; in_vault: number }>; vault_admins?: { id: string; name: string }[];
  /** who took each open job with their PIN (handovers.done_by, 0149) */ accepted?: Record<string, { by: string | null; at: string | null }>;
  /** the machines an in-house job is on now, put there by the laser (0150); a job on none is not in it */ job_machines?: Record<string, JobMachine[]> }
export interface JobMachine { id: string; code: string; name: string; by?: string | null; at?: string | null }
/** "L03 Gravitas" · "L02 + L05": the same label as the stock zones */
export const machineLabel = (m: JobMachine[] | undefined) => (!m?.length ? null : m.length === 1 ? `${m[0].code} ${m[0].name}` : m.map((x) => x.code).join(' + '));
/** what one person changed on the machine sheet, against what was on when it opened: only the changes are sent, so another phone's stay */
export const machineDelta = (was: string[], now: string[]) => ({ add: now.filter((x) => !was.includes(x)), remove: was.filter((x) => !now.includes(x)) });
/** open jobs on each machine, for "also on LJ/…" and the Machines tab (never outside jobs) */
export function jobsOnMachine(l: Pick<Laser, 'pending' | 'job_machines'>, machineId: string): LaserJob[] {
  return l.pending.filter((j) => !j.outside && l.job_machines?.[j.id]?.some((m) => m.id === machineId));
}
/** who brings the lot back: whoever accepted it when that is a laser person, else the person named at issue */
export function returnerOf(l: Pick<Laser, 'accepted' | 'operators'>, j: Pick<LaserJob, 'id' | 'to'>): string {
  const by = l.accepted?.[j.id]?.by; return by && l.operators.some((o) => o.name === by) ? by : j.to;
}
/** every open piece is in the Lab Office Vault: nothing of the lot is at the laser */
export const allInVault = (l: Pick<Laser, 'vault'>, j: LaserJob) => (l.vault?.[j.id]?.in_vault ?? 0) >= j.inputs.filter((i) => i.status === 'pending').length;

/** the one status line of a laser job: waiting for the laser (any laser person may accept), turned back, or accepted and by whom; an outside
 *  party signs no PIN, and a job from before hand-overs says nothing */
export function jobStand(j: Pick<LaserJob, 'outside'>, hand: { status?: string; to?: string | null } | null | undefined, acc: { by: string | null } | undefined): { text: string; tone: 'wait' | 'ok' | 'no' } | null {
  if (hand?.status === 'rejected') return { text: 'Not accepted: sent back', tone: 'no' };
  if (hand) return { text: j.outside ? `Waiting for ${hand.to ?? 'receiver'} approval` : 'Waiting for Laser approval', tone: 'wait' };
  return acc?.by ? { text: `Accepted · ${acc.by}`, tone: 'ok' } : null;
}
/** the person it was issued to, when the status line does not say that name already (owner 26-12-2026: one name once); another person's accept keeps both */
export const jobFor = (j: Pick<LaserJob, 'outside' | 'to'>, acc: { by: string | null } | undefined) => (j.outside || acc?.by === j.to ? null : j.to);

/** the lines of a job that are gone with one piece of work. A chocolate sent in part stays until the server says which pieces are left (0179) */
const sentInputs = (w: { kind?: string; input_id?: string; rows?: { input_id?: string }[]; part?: boolean }): string[] => (w.kind !== 'lot' ? [w.input_id!] : w.input_id ? (w.part ? [] : [w.input_id]) : (w.rows ?? []).map((r) => r.input_id!));

export function projectLaser(base: Laser, items: OutboxItem[]): Laser {
  const l: Laser = structuredClone(base);
  const issued = new Set<string>();
  for (const it of items) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload shape depends on kind
    const p = it.payload as Record<string, any>;
    if (it.kind === 'laser.issue') {
      for (const pc of p.pieces) issued.add(pc.piece_id);
      if (l.pending.some((j) => j.id === p.job_id)) continue;   // the snapshot already has it
      l.pending.push({ id: p.job_id, job_no: null, operation: p.operation, processes: p.processes ?? null, notes: p.notes ?? null, sr_target_um: p.sr_target_um ?? null, target_um: p.target_um ?? null, slices_per: p.slices_per ?? null, status: 'issued', issued_at: it.device_time, pending: true,
        to: l.operators.find((o) => o.id === p.person_id)?.name ?? l.parties.find((o) => o.id === p.party_id)?.name ?? '?', outside: !!p.party_id,
        challan_no: p.challan_no ?? null, input_weight: p.pieces.reduce((s: number, x: { weight?: number }) => s + (x.weight ?? 0), 0),
        inputs: p.pieces.map((x: Record<string, unknown>) => ({ id: x.input_id as string, piece_type: x.piece_type, piece_id: x.piece_id, piece_no: x.piece_no,
          code: x.code ?? null, status: 'pending', weight: x.weight ?? null, length: x.length ?? null, width: x.width ?? null, height: x.height ?? null,
          has_seed: null, seed: null, batch_no: x.batch_no ?? null, cells: null })) });
    } else if (it.kind.startsWith('laser.receive') || it.kind === 'laser.output' || it.kind === 'laser.send') {
      const job = l.pending.find((j) => j.id === p.job_id); if (!job) continue;
      const ids: string[] = it.kind === 'laser.send' ? (p.work ?? []).flatMap(sentInputs) : it.kind === 'laser.receive_facing' ? p.rows.map((r: { input_id: string }) => r.input_id) : [p.input_id];
      for (const inp of job.inputs) if (ids.includes(inp.id)) inp.status = 'received';
      job.pending = true;
    } else if (it.kind === 'laser.machines') {
      const on = (l.job_machines?.[p.job_id] ?? []).filter((m) => !(p.remove ?? []).includes(m.id));
      const add = (l.machines ?? []).filter((m) => (p.add ?? []).includes(m.id) && !on.some((x) => x.id === m.id)).map(({ id, code, name }) => ({ id, code, name }));
      l.job_machines = { ...l.job_machines, [p.job_id]: [...on, ...add].sort((a, b) => a.code.localeCompare(b.code)) };
    } else if (it.kind === 'laser.cancel') {
      const job = l.pending.find((j) => j.id === p.job_id); if (job) job.inputs.forEach((i) => { if (i.status === 'pending') i.status = 'cancelled'; });
    }
  }
  l.pending = l.pending.filter((j) => j.inputs.some((i) => i.status === 'pending'));
  l.chocolates = l.chocolates.filter((c) => !issued.has(c[0]));
  return l;
}

export const refreshLaser = sharedRefresh(async () => {
  if (!navigator.onLine) return false;
  if ((await kvGet<{ role?: string }>('person_session'))?.role === 'polish') return false;   // the server gives this board to everyone but the polish station: no refused call every minute
  const asked = Date.now() - 2000;
  const { data, error } = await supabase().rpc('laser_snapshot');
  if (!error && data) { mem = { base: data as Laser, asked }; fetched = true; await notifyLaser(); kvSaveSoon({ laser: data, laser_asked: asked }); }
  return !error;
});
const listeners = new Set<() => void>();
let mem: { base: Laser; asked?: number } | null = null;   // the server copy, as in the phone storage
let fetched = false, watching = false, turn = 0, latest: Promise<void> = Promise.resolve();
// the board every screen shows (server copy + entries still on the phone), kept up to date also while no laser screen is open (see floor.ts)
function notifyLaser(): Promise<void> {
  if (!watching) { watching = true; subscribe(() => { void notifyLaser(); }); }
  const mine = ++turn;
  return (latest = (async () => {
    if (!mem) { const [base, asked] = await Promise.all([kvGet<Laser>('laser'), kvGet<number>('laser_asked')]); if (!mem && base) mem = { base, asked }; }
    const now = mem; const items = await itemsSince(now?.asked ?? Date.now());
    if (mine !== turn) return latest;
    const issued = new Set(items.filter((i) => i.kind === 'laser.issue').flatMap((i) => (i.payload as { pieces: { piece_id: string }[] }).pieces.map((x) => x.piece_id)));
    memLaser = { laser: now ? projectLaser(now.base, items) : null, issued };
    listeners.forEach((f) => f());
  })());
}
/** get the laser board ready in memory before its screen is opened (see warmFloor) */
export const warmLaser = async () => { await notifyLaser(); if (!fetched) await refreshLaser(); };

// the last projected board, kept in memory: switching Laser ⇄ Polish draws at once instead of flashing "Loading…"
let memLaser: { laser: Laser | null; issued: Set<string> } = { laser: null, issued: new Set() };
export function useLaser() {
  const [{ laser, issued: issuedIds }, setView] = useState(() => memLaser);
  useMemo(() => rememberBoxes([...new Map((laser?.chocolates ?? []).filter((c) => c[12] && c[15]).map((c) => [c[12], { box_no: c[12]!, role: c[15] }])).values()]), [laser]);
  useEffect(() => {
    const show = () => setView(memLaser);
    listeners.add(show); void notifyLaser(); void refreshLaser();
    const stop = poll(() => { void refreshLaser(); }, 60_000);
    return () => { listeners.delete(show); stop(); };
  }, []);
  return { laser, issuedIds };
}

/** Size band from height, preferring the 10/10 family (same rule as the server's band_for_height). */
export function bandFor(h: number | null | undefined, bands: Band[], len = 10): Band | undefined {
  if (h == null || Number.isNaN(h)) return undefined;
  const fits = bands.filter((b) => b.min != null && b.max != null && Number(b.min) < Number(b.max) && h >= Number(b.min) && h <= Number(b.max));
  return fits.find((b) => Number(b.length) === len) ?? fits.sort((a, b) => Number(a.length) - Number(b.length))[0];
}
/** Match photo files named like "B (3).jpg", "b3.jpg", "S (1).jpeg" to row numbers. */
export function photoNumber(name: string, letter: 'B' | 'S'): number | null {
  const m = name.match(new RegExp(`(?:^|[^a-z])${letter}\\s*\\(?\\s*(\\d+)\\s*\\)?`, 'i'));
  return m ? Number(m[1]) : null;
}
/** Parse rows pasted from Excel (tab/semicolon separated): ct, L, W, H. */
export function parsePasted(text: string): { weight: string; length: string; width: string; height: string }[] {
  return text.trim().split(/\r?\n/).map((l) => l.split(/\t|;/).map((x) => x.trim().replace(',', '.')))
    .filter((c) => c[0] && !Number.isNaN(Number(c[0]))).map((c) => ({ weight: c[0] ?? '', length: c[1] ?? '', width: c[2] ?? '', height: c[3] ?? '' }));
}
/** batches whose cycle ended in loose pieces in the last 30 days and that have not been to the laser or polish since: part of "Hold for laser" */
export const looseResults = (batches: Batch[], now: number) => batches.filter((b) => b.cycles_done > 0 && !b.last_cycle?.is_final && b.last_cycle?.output === 'pieces' && (b.route?.at ?? 'lab') === 'lab' && !b.route?.steps.length
  && now - Date.parse(b.last_cycle.end_at) < 30 * 86_400_000 && b.cells.some((c) => c.piece_type === 'block' && c.piece_id)).sort((x, y) => y.last_cycle!.end_at.localeCompare(x.last_cycle!.end_at));
/** what is in a lot, with the pieces inside a chocolate (owner 23-12-2026): "1 choc (32 pcs)" · "3 pcs" · "1 choc (32 pcs) + 2 pcs" */
export function piecesText(list: { piece_type?: string; type?: string; cells?: unknown[] | null; inside?: number | null }[]): string {
  const choc = list.filter((x) => (x.piece_type ?? x.type) === 'chocolate'), rest = list.length - choc.length; const pc = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;
  const inside = choc.reduce((a, x) => a + (x.cells?.length ?? x.inside ?? 0), 0);
  return [choc.length ? `${choc.length} choc${inside ? ` (${pc(inside)})` : ''}` : null, rest || !choc.length ? pc(rest) : null].filter(Boolean).join(' + ');
}
export const lossText = (inW: number, outW: number) => `${(inW - outW).toFixed(3)} ct (${inW > 0 ? (((inW - outW) * 100) / inW).toFixed(2) : '0.00'} %)`;
