'use client';
// Polish section (owner 05-12-2026): jobs at polish and the last received ones. Server copy cached for offline,
// with not-yet-synced issues / receives applied on top so the list is right at once.
import { useEffect, useState } from 'react';
import { kvGet, kvSaveSoon, type OutboxItem } from './db';
import type { Batch } from './floor';
import type { Laser } from './laser';
import { itemsSince, subscribe } from './outbox';
import { shareOf } from './passes';
import type { LotSource, Wave } from './polishWaves';
import { poll, sharedRefresh } from './shared';
import { supabase } from './supabase';
import type { Roster } from './peCode';

/** which side is polished: growth side (usual, after every cycle) · seed side (sometimes, dull seed side) · both (thin seed plates before cycle 1) */
export type Side = 'growth' | 'seed' | 'both';
export const SIDES: { v: Side; label: string; hint: string }[] = [
  { v: 'growth', label: 'Growth side', hint: 'usual, after a cycle' },
  { v: 'seed', label: 'Seed side', hint: 'dull / rough seed side' },
  { v: 'both', label: 'Both sides', hint: 'thin plates before cycle 1' },
];
export const sideLabel = (s: Side) => (s === 'both' ? 'both sides' : s === 'seed' ? 'seed side' : 'growth side');
/** "Growth side" or "9 × growth side, 1 × both sides" */
export function sidesText(sides: Side[]) {
  const order: Side[] = ['growth', 'seed', 'both'];
  const n = order.map((s) => [s, sides.filter((x) => x === s).length] as const).filter(([, c]) => c > 0);
  if (n.length === 1) { const t = sideLabel(n[0][0]); return t[0].toUpperCase() + t.slice(1); }
  return n.map(([s, c]) => `${c} × ${sideLabel(s)}`).join(', ');
}

export interface PolishPiece { cell_no: number; type: 'seed' | 'block'; piece_id: string | null; no: string | null; code: string | null; side: Side;
  before: number | null; /** Initial H as polish measured it, once sent (0159) */ pre?: number | null; after: number | null; /** ct of the piece, when it has one (open jobs, 0159) */ weight?: number | null; held: boolean; reason: string | null }
export interface PolishJob { id: string; job_no: string | null; batch_id: string | null; batch_no: string | null; layout_version?: number; after_cycle: number | null; side: Side; sides_text: string;
  status: string; issued_at: string; received_at: string | null; to: string | null; by: string | null; notes: string | null; pieces: PolishPiece[]; pending?: boolean;
  /** ct that went to polish, when it is known; ct polish sent back (0159) */ weight_in?: number | null; weight_out?: number | null;
  /** a part of this job no. (some pieces came back earlier), and why it went again (0173) */ part_of?: string | null; rework?: { no?: string | null; why: string } | null;
  /** machine + run of the batch, or of each stock piece (0123) */ names?: { machine: string | null; run: string | null }[];
  /** what the laser sent, wave by wave; the card of this batch that had gone back before it, and the one that came after; the card a lot not yet accepted will join (0203) */ waves?: Wave[]; follows?: string; followed_by?: string; joins?: string; /** received of the lot, on an open accepted card (0203) */ source?: LotSource; /** which wave of its packet this job is, and what is still in it (0216) */ packet_waves?: { id: string; no: string; wave: number; left: number }[] }
export interface AcidJob { id: string; job_no: string | null; batch_id: string | null; received_at: string; notes: string | null; pieces: number }
export interface PolishBoard { server_time: string; open: PolishJob[]; recent: PolishJob[];
  /** 0131: ghanti roster, polished jobs waiting for acid boiling, ghanti / acid per job */
  ghantis?: Roster[]; acid_pending?: AcidJob[]; extra?: Record<string, { ghanti: string | null; acid: 'pending' | 'done' | null; laser_output: boolean }> }

/** jobs on the phone: server copy + queued issues (added) and receives (moved to received) */
export function projectPolish(base: PolishBoard | null, items: OutboxItem[]): PolishBoard {
  const b: PolishBoard = base ? structuredClone(base) : { server_time: new Date().toISOString(), open: [], recent: [] };
  for (const it of items) {
    const p = it.payload as Record<string, any>;   // eslint-disable-line @typescript-eslint/no-explicit-any
    if (it.kind === 'polish.issue' && p.view && !b.open.some((j) => j.id === p.job_id) && !b.recent.some((j) => j.id === p.job_id)) {
      b.open.push({ id: p.job_id, job_no: null, batch_id: p.batch_id ?? null, batch_no: p.view.batch_no ?? null, after_cycle: null, side: p.side, sides_text: p.summary ?? '',
        status: 'issued', issued_at: it.device_time, received_at: null, to: p.view.to ?? null, by: null, notes: p.notes ?? null, pieces: p.view.pieces ?? [], weight_in: p.total_ct ?? null, pending: true });
    } else if (it.kind === 'polish.ghanti') {
      b.extra = { ...b.extra, [p.job_id]: { acid: null, laser_output: false, ...b.extra?.[p.job_id], ghanti: p.code ?? null } };
    } else if (it.kind === 'polish.cancel') {
      if (!p.wave) b.open = b.open.filter((j) => j.id !== p.job_id);   // one wave taken off (0203): the card stays
    } else if (it.kind === 'polish.receive' || it.kind === 'polish.send') {
      const k = b.open.findIndex((j) => j.id === p.job_id);
      if (k >= 0) { const cells = Array.isArray(p.cells) && (p.cells ?? []).length ? p.cells as number[] : null; const whole = b.open[k]; const some = !!cells && whole.pieces.some((x) => !cells.includes(x.cell_no));
        // only some pieces went back (0173): the rest stays on the job, the part is a lot of its own
        const j = some ? { ...whole, id: `${whole.id}:${p.send_id}`, job_no: null, part_of: whole.job_no, pieces: whole.pieces.filter((x) => cells!.includes(x.cell_no)), weight_in: null } : b.open.splice(k, 1)[0];
        if (some) b.open[k] = { ...whole, pieces: whole.pieces.filter((x) => !cells!.includes(x.cell_no)), weight_in: null };
        b.recent.unshift({ ...j, status: 'received', received_at: it.device_time, pending: true, ...(p.total_weight ? { weight_out: p.total_weight } : {}),
        pieces: j.pieces.map((x) => { const r = (p.rows ?? []).find((y: { cell_no: number }) => y.cell_no === x.cell_no); return r ? { ...x, pre: r.before ?? r.pre_polish_h ?? x.before, after: r.hold ? null : r.after, held: !!r.hold, reason: r.reason ?? null } : x; }) }); }
    }
  }
  return b;
}

export const refreshPolish = sharedRefresh(async (): Promise<boolean> => {
  if (!navigator.onLine) return false;
  if ((await kvGet<{ role?: string }>('person_session'))?.role === 'laser') return false;   // the same for the laser station
  const asked = Date.now() - 2000;
  const { data, error } = await supabase().rpc('polish_board');
  boardError = error ? error.message : null;   // shown on the polish page, so a refused read is not mistaken for "nothing at polish"
  if (!error && data) { mem = { base: data as PolishBoard, asked }; fetched = true; }
  await notifyPolish();
  if (!error && data) kvSaveSoon({ polish: data, polish_asked: asked });
  return !error;
});
let boardError: string | null = null;
const listeners = new Set<() => void>();
const reread = new Set<string>();

// the last projected board, kept in memory: switching Laser ⇄ Polish draws at once instead of flashing "Loading…"
let memBoard: PolishBoard | undefined;
let mem: { base: PolishBoard; asked?: number } | null = null;   // the server copy, as in the phone storage
let fetched = false, watching = false, turn = 0, latest: Promise<void> = Promise.resolve();
// the board every screen shows (server copy + entries still on the phone), kept up to date also while no polish screen is open (see floor.ts)
function notifyPolish(): Promise<void> {
  if (!watching) { watching = true; subscribe(() => { void notifyPolish(); }); }
  const mine = ++turn;
  return (latest = (async () => {
    if (!mem) { const [base, asked] = await Promise.all([kvGet<PolishBoard>('polish'), kvGet<number>('polish_asked')]); if (!mem && base) mem = { base, asked }; }
    const now = mem; const items = await itemsSince(now?.asked ?? Date.now());
    if (mine !== turn) return latest;
    memBoard = projectPolish(now?.base ?? null, items);
    listeners.forEach((f) => f());
    // a job already sent to the server but missing from the saved copy: read the server now (once per job), so it is never
    // stuck as "still being sent" (the earlier 1.5 s re-read is lost when the screen is left)
    const has = (it: OutboxItem) => [...(now?.base.open ?? []), ...(now?.base.recent ?? [])].some((j) => j.id === (it.payload as { job_id?: string }).job_id);
    const missing = items.filter((it) => it.status === 'sent' && it.kind === 'polish.issue' && !reread.has(it.client_id) && !has(it));
    if (missing.length) { missing.forEach((it) => reread.add(it.client_id)); void refreshPolish(true); }
  })());
}
/** get the polish board ready in memory before its screen is opened (see warmFloor) */
export const warmPolish = async () => { await notifyPolish(); if (!fetched) await refreshPolish(); };
export function usePolish() {
  const [board, setBoard] = useState<PolishBoard | null>(() => memBoard ?? null); const [loaded, setLoaded] = useState(memBoard !== undefined); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const show = () => { setError(boardError); setBoard(memBoard ?? null); setLoaded(memBoard !== undefined); };
    listeners.add(show); void notifyPolish(); void refreshPolish();
    let t2: ReturnType<typeof setTimeout> | undefined;
    const un = subscribe(() => { clearTimeout(t2); t2 = setTimeout(() => void refreshPolish(true), 1500); });   // force: a just-synced job must not stay "still being sent" for the 15 s fresh window
    const stop = poll(() => void refreshPolish(), 60_000);
    return () => { un(); listeners.delete(show); stop(); clearTimeout(t2); };
  }, []);
  return { board, loaded, error, refresh: refreshPolish };
}

/** a batch of which some pieces are at polish or polished already (0178): `cells` = only those still to go, `polished` = back in the Lab, may go once more */
export type PolishBatch = Batch & { rest?: { of: number; polished: Batch['cells'] }; /** pieces of it still at the laser: not in `cells` */ laser?: number };
/** the pieces at the laser now, by the laser board (with what this phone has not sent yet) */
export const piecesAtLaser = (l: Pick<Laser, 'pending'> | null): ReadonlySet<string> => new Set((l?.pending ?? []).flatMap((j) => j.inputs.filter((i) => i.status === 'pending').map((i) => i.piece_id)));
/** a batch of separate pieces the laser gave back in part (PKT-53-A, 31-12-2026: 21 of 30 back, the whole batch was hidden): those in the Lab may go on, the others are only
 *  counted. As it was when the laser board does not name them (never guessed) or every piece is there. The server checks each picked piece too (polish_issue: AT_LASER) */
export function labPart(b: Batch, atLaser: ReadonlySet<string>): PolishBatch {
  if (!atLaser.size || b.last_cycle?.output !== 'pieces') return b;
  const cells = (b.cells ?? []).filter((c) => !c.piece_id || !atLaser.has(c.piece_id)); if (!cells.length || cells.length === (b.cells ?? []).length) return b;
  return { ...b, cells, laser: (b.cells ?? []).length - cells.length, weight_now: shareOf(b.weight_now ?? b.last_cycle.output_weight, heights(b, b.cells), heights(b, cells)), route: b.route?.at === 'laser' ? { ...b.route, at: 'lab' } : b.route };
}
const heights = (b: Batch, cs: Batch['cells']) => (cs ?? []).map((c) => ({ before: (b.now_heights ?? b.last_cycle?.final_heights ?? {})[String(c.cell_no)] ?? null }));
/** "21 pcs ready · 9 still at laser" / "3 of 4 left"; null = the whole batch is here */
export const partText = (b: PolishBatch): string | null => [b.rest ? `${(b.cells ?? []).length} of ${b.rest.of} left` : b.laser ? `${(b.cells ?? []).length} pcs ready` : null, b.laser && `${b.laser} still at laser`].filter(Boolean).join(' · ') || null;
/** the pieces of a batch that did not go to polish yet, when others did. null: none left, or not certain (a job of this round is not on this phone's list) */
export function polishRest(b: PolishBatch, jobs: PolishJob[]): PolishBatch | null {
  if (!(b.cycles_done > 0) || b.last_cycle?.output !== 'pieces' || b.last_cycle.is_final || b.route?.at === 'laser') return null;
  const mine = jobs.filter((j) => j.batch_id === b.id && (j.after_cycle == null || j.after_cycle === b.last_cycle!.cycle_no));
  if (!mine.length || (b.route?.steps ?? []).filter((s) => s.dept === 'polish').length > mine.length) return null;
  const seen = (status: string) => new Set(mine.filter((j) => (j.status === 'issued') === (status === 'issued')).flatMap((j) => j.pieces.map((p) => p.piece_id ?? `#${p.cell_no}`)));
  const out = seen('issued'), back = seen('received'); const on = (s: Set<string>, c: Batch['cells'][number]) => (!!c.piece_id && s.has(c.piece_id)) || s.has(`#${c.cell_no}`);
  const left = (b.cells ?? []).filter((c) => !on(out, c) && !on(back, c)); if (!left.length || (left.length === (b.cells ?? []).length && !b.laser)) return null;
  return { ...b, cells: left, weight_now: shareOf(b.weight_now ?? b.last_cycle.output_weight, heights(b, b.cells), heights(b, left)), rest: { of: (b.cells ?? []).length + (b.laser ?? 0), polished: (b.cells ?? []).filter((c) => on(back, c) && !on(out, c)) } };
}
/** batches after their cycle, separated into pieces, in the lab, not polished since, and what is left of those that went in part → waiting for polish (at the laser in part: labPart first) */
export const waitingForPolish = (batches: PolishBatch[], jobs: PolishJob[] = []): PolishBatch[] => batches.flatMap((b) => (canSendToPolish(b) ? [b] : polishRest(b, jobs) ?? []));

// separate pieces after the cycle (loose, or the laser separated the chocolate); not at laser / polish, not polished yet.
// Same rule as the server (polish_issue: SEPARATE_FIRST): a chocolate back from the laser WHOLE (side DLC, facing) is not separated
// (owner 09-12-2026: P00270 was listed here and every issue was refused)
export function canSendToPolish(b: Batch) {
  const steps = b.route?.steps ?? [];
  return b.cycles_done > 0 && b.last_cycle?.output === 'pieces' && !b.last_cycle?.is_final && b.route?.at !== 'polish' && b.route?.at !== 'laser'
    && !steps.some((s) => s.dept === 'polish') && (b.cells ?? []).length > 0;
}

/** back from the laser but still one chocolate (not separated): it must go to the laser for "Separate" before polish */
export function needsSeparating(b: Batch) {
  const steps = b.route?.steps ?? [];
  return b.cycles_done > 0 && b.last_cycle?.output !== 'pieces' && !b.last_cycle?.is_final && (b.route?.at ?? 'lab') === 'lab'
    && steps.some((s) => s.dept === 'laser' && s.back_at) && !steps.some((s) => s.dept === 'polish') && b.last_cycle?.chocolate?.status === 'available';
}

