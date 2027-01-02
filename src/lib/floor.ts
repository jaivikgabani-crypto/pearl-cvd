'use client';
import { madeGroups } from './newNumbers';
import { batchName, batchTag, nameMatch } from './batchName';
import { poll, sharedRefresh } from './shared';
import { type Ack, ackFor, announce } from './saved';
import { leftNote } from './partialPick';
// Machine floor data on the phone: the last server snapshot (cached for offline) + every not-yet-synced
// action applied on top (same rules as the server), so the screen is always up to date, online or not.
import { useEffect, useMemo, useState } from 'react';
import { useRecipesHidden } from './recipeLock';
import { kvGet, kvSaveSoon, type OutboxItem } from './db';
import { announceNumbers, entityKeys, itemsSince, resultNumbers, subscribe, uuid } from './outbox';
import { db } from './db';
import { ensurePhotosUploaded } from './photos';
import { refreshLaser } from './laser';
import { refreshPolish } from './polish';
import { refreshUtility } from './utility';
import { clearDraft } from './drafts';
import { supabase } from './supabase';
import type { FinalRequest } from './finalCheck';
import type { Handover } from './shiftHandover';
import { type DefectClear, type DefectRow, type Layout, activeSlots, numberCells, type Slot } from './layout';

export type MState = 'prep_needed' | 'cleaning' | 'available' | 'loaded' | 'operational' | 'down';
export interface Cell { cell_no: number; row: number; col: number; piece_type: 'seed' | 'block'; piece_no: string; piece_id?: string; barcode?: string | null;
  start_weight: number | null; start_width: number | null; start_height: number | null;
  /** 0153: the piece's own id on the holder (its number may change, this never does), its place in mm from the holder's centre, its length */ id?: string; x?: number | null; y?: number | null; start_length?: number | null }
export type FormerNo = { no: string; from_cycle: number; to_cycle: number };
/** an imported batch has them as plain texts ("PE26/NOV01-26"), without cycles */
export const formerList = (v: readonly (FormerNo | string)[] | null | undefined): (Pick<FormerNo, 'no'> & Partial<FormerNo>)[] => (v ?? []).map((f) => (typeof f === 'string' ? { no: f } : f));
export interface Batch { id: string; batch_no: string | null; /** completed, its final chocolate still in work (0130): shown with a Final badge, never started again */ final?: boolean;
  /** the batch's name for life (owner 10-12-2026): machine it first ran on + that run, e.g. PE01 + MAY01-26 */ ident_machine?: string | null; ident_run?: string | null; /** earlier numbers: the pieces changed (owner 06-12-2026) */ former_nos?: FormerNo[]; seed_size: number; holder_size: number; recipe: string | null; moly_stacking_text: string | null;
  /** current recipe id and this cycle's recipe changes (owner 10-12-2026: change the recipe while running) */ recipe_id?: string | null; recipe_changes?: { at: string; from: string | null; to: string | null; by: string | null; note: string | null }[] | null;
  status: string; total_pieces: number; total_weight: number; cells: Cell[]; cycles_done: number; /** 0170: last cycle no. of the linked earlier batches (Kodllin) */ history_last?: number | null;
  /** 0153: the real rows on the moly (null = the old square grid), and how many times the piece numbers changed: a form sends it back */ layout?: Layout | null; layout_version?: number;
  /** what the batch weighs now (server batch_weight_now): loaded weight, else the last cycle's weight less laser losses since */ weight_now?: number | null;
  /** molies on the batch, top first (owner 10-12-2026: shown by kind and size) */ molies?: { /** 0146 */ id?: string; position: number; moly_no: string; kind: string | null; diameter: number | null; thickness: number | null; button: string | null; code: string | null }[] | null;
  last_cycle: null | { /** 0149 */ cycle_id?: string; /** marked Final by someone who is not an Admin: waits for the Admin's PIN (0149) */ final_pending?: boolean; avg_final?: number | null; cycle_no: number; run_no?: string | null; is_final: boolean; end_at: string; chocolate: null | { id?: string; chocolate_no: string | null; weight: number; length: number; width: number; height: number; status?: string; faced?: boolean };
    final_heights: Record<string, number | null> | null; machine?: string | null;
    /** how the cycle came out (owner 04-12-2026): joined into one chocolate, or separate pieces (short cycle) */
    output?: 'chocolate' | 'pieces'; output_weight?: number | null };
  /** movable batches (owner 03-12-2026): machine it first started on (in its number), when made, and the machine still holding it after a cycle (old flow) */
  machine?: string | null; loaded_at?: string; held_by?: string | null;
  /** after a cycle (owner 05-12-2026): where the batch is (laser / polish / lab) and what was done since the last cycle */
  route?: Route | null;
  /** latest height per piece (cell_no → mm): after polish, else after laser separation, else the last final height */
  now_heights?: Record<string, number> | null;
  /** same-batch continuation (0131): the pieces go back in as they are, with this weight, heights (in now_heights) and plotting photo */
  continued?: { at: string; weight: number; held: number } | null;
  /** pieces held / added since the last cycle (0166): the calculated weight does not know them */ changed?: { held: number; added: number } | null }
export interface RouteStep { dept: 'laser' | 'polish'; what: string; job_no?: string | null; out_at: string; back_at: string | null; mode?: string | null }
export interface Route { after_cycle: number; at: 'laser' | 'polish' | 'lab'; steps: RouteStep[]; /** polished, not boiled in acid yet: nothing else may happen to it (0173) */ acid?: boolean;
  polish_job: null | { id: string; sides: number; issued_at: string; to: string | null; cells: { cell_no: number; piece_no: string | null; before: number | null }[] } }
export interface Cycle { id: string; cycle_no: number; run_no: string | null; start_at: string; input_type: 'batch' | 'chocolate';
  start_heights: Record<string, number | null> | null; weight_entering: number | null;
  // owner 14-12-2026: End cycle in two steps; set at Shut down, the result comes after the chamber is opened
  shutdown_at?: string | null; shutdown_reason_id?: string | null; /** the reason's name, also when it was switched off since (0191) */ shutdown_reason?: string | null; shutdown_note?: string | null;
  /** 0189: an Admin corrected the time above */ shutdown_edit?: { at: string; by: string | null } | null;
  /** 0195: Admin corrections of pause / resume times, oldest first; field 'pause:<seq>' or 'resume:<seq>' */ segment_edits?: { field: string; at: string; by: string | null }[];
  // 0130 (owner 19-12-2026): active methane segments (stop / resume), deposition hours, SOP steps, leak tests, latest defect
  deposition_hours?: number | null; segments?: Segment[]; stages?: StageRow[]; leak_tests?: LeakRow[];
  latest_defect?: { at: string; defects: Record<string, number>; events: string[]; note: string | null } | null;
  /** 0153: every defect report of this cycle by piece, and what was marked "not there" */ defect_log?: DefectRow[]; defect_clears?: DefectClear[];
  /** defect remarks of the whole cycle, one per kind (0149): a newer clean reading does not erase an older Crack */ defect_remarks?: { at: string; remark: string }[] }
export interface Segment { seq: number; start_at: string; end_at: string | null; end_reason: 'stop' | 'shutdown' | null; note: string | null }
export interface StageRow { id: string; stage: string; result: 'pass' | 'fail' | 'done' | null; data: Record<string, unknown>; at: string; batch_id?: string | null; /** who signed */ by?: string | null }
export interface LeakRow { id: string; phase: 'pre' | 'post'; result: 'pass' | 'fail'; start_torr: number; laps: number[]; at: string; /** 0186 */ end_torr?: number | null; total_s?: number | null; by?: string | null; /** 0147: prep before a cycle */ batch_id?: string | null }
export interface Reading { id: string; taken_at: string; record_type: string; [k: string]: unknown }
export interface Machine { id: string; code: string; site_id: string; capacity_kw: number | null; area: string | null; area_sort: number | null;
  state: MState; since: string; down_reason: string | null; checklist_run_id: string | null; checklist_done: number[]; checklist_complete: boolean | null;
  /** who signed the cleaning checklist, newest first (0149) */ checklist_signed?: { step_no: number; at: string; by: string | null }[];
  batch: Batch | null; cycle: Cycle | null; runs_this_month: number; last_reading: Reading | null; pending?: number;
  /** pre-growth SOP steps and pre-leak tests done since the last cycle ended (no cycle yet, 0130) */ prep?: { stages: StageRow[]; leak_tests: LeakRow[] } | null;
  /** open plans, the last thing seen and who read it (0167); null when nothing grows */ handover?: Handover | null;
  /** in maintenance: what it waits for, when it is ready, the last work (0168) */ maintenance?: { id: string; mt_no: string; started_at: string; reason: string; note: string | null; blocker: string | null; expected_at: string | null; last: { at: string; by: string | null; work: string } | null } | null }
export interface Floor { server_time: string; machines: Machine[]; /** batches not running now: new, or between cycles */ batches?: Batch[]; /** Final marks waiting for an Admin (0149) */ final_requests?: FinalRequest[]; recipes: { id: string; name: string }[];
  reasons: { id: string; name: string; code: string | null; uses: number }[]; checklist_steps: { step_no: number; title: string }[];
  colors: { id: string; code: string }[]; stress: { id: string; code: string }[];
  molies: { id: string; moly_no: string; kind: string | null; diameter: number | null; thickness: number | null; button: string | null; code: string | null; /** marked in use but on no live batch (0165): can be picked, with a small tag */ was_used?: boolean | null }[] }
/** origin (seeds only): set when the seed came from the lab — sliced or seed removed (owner 06-12-2026); purchased seeds have none */
export type PieceRow = [id: string, no: string, barcode: string | null, weight: number | null, length: number | null, width: number | null, height: number | null, origin?: string | null,
  /** the batch it grew in (0123): machine code + run name, both may be null */ machine?: string | null, run?: string | null, /** colour code (0166) */ colour?: string | null];
export interface Pieces { seeds: PieceRow[]; blocks: PieceRow[]; /** REJECT because they came out of a trial run (0209) */ trial_reject?: string[]; /** finished blocks (batch ended, not issued): may go to the laser, e.g. to be cut (owner 09-12-2026) */ finished?: PieceRow[] }

/** What a batch weighs before its first cycle: the total entered when it was made, else the sum of its pieces; null = not known (server: batch_weight_now, 0160). */
export const loadedWeight = (b: Pick<Batch, 'weight_now' | 'total_weight' | 'cells'>): number | null =>
  Number(b.weight_now) || Number(b.total_weight) || (b.cells ?? []).reduce((s, c) => s + Number(c.start_weight ?? 0), 0) || null;

/** Apply queued (unsynced) actions on top of the server snapshot. Mirrors the server rules closely enough for display. */
export function project(base: Floor, items: OutboxItem[]): Floor {
  const f: Floor = structuredClone(base);
  for (const m of f.machines) if (m.batch && !Array.isArray(m.batch.cells)) m.batch.cells = [];   // batches mirrored from Kodllin may have no cell list
  f.batches ??= [];   // snapshots saved by an older app have no batches list
  const byId = new Map(f.machines.map((m) => [m.id, m]));
  const newBatch = (p: Record<string, any>, at: string): Batch => ({ id: p.batch_id, batch_no: null, seed_size: p.seed_size, holder_size: p.holder_size, // eslint-disable-line @typescript-eslint/no-explicit-any
    recipe: f.recipes.find((r) => r.id === p.recipe_id)?.name ?? null, moly_stacking_text: p.moly_stacking_text ?? null, status: 'loaded', total_pieces: (p.cells ?? []).length,
    total_weight: p.total_weight ?? (p.cells ?? []).reduce((s: number, c: Cell) => s + (c.start_weight ?? 0), 0), cells: p.cells ?? [], layout: p.layout ?? null, layout_version: 0, cycles_done: 0, history_last: p.history_last ?? null, last_cycle: null, machine: null, loaded_at: at, held_by: null,
    ident_machine: p.ident_run ? f.machines.find((x) => x.id === (p.machine_id ?? p.ident_machine_id))?.code ?? null : null, ident_run: p.ident_run ? String(p.ident_run).trim().toUpperCase() : null });
  const usedMolies = new Set<string>();
  for (const it of items) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload shapes differ per action kind
    const p = it.payload as Record<string, any>;
    // loose pieces of a waiting batch sent to the laser (owner 06-12-2026): the batch is at the laser until they are back
    if (it.kind === 'laser.issue' && p.batch_id) {
      const b = f.batches.find((x) => x.id === p.batch_id); if (!b) continue;
      const route: Route = b.route ?? { after_cycle: b.last_cycle?.cycle_no ?? b.cycles_done, at: 'lab', steps: [], polish_job: null };
      if (!route.steps.some((x) => x.dept === 'laser' && Date.parse(x.out_at) === Date.parse(it.device_time)))
        route.steps = [...route.steps, { dept: 'laser', what: `${(p.processes ?? []).join(', ') || 'Laser'} · ${(p.pieces ?? []).length} pcs`, out_at: it.device_time, back_at: null }];
      route.at = 'laser'; b.route = route; continue;
    }
    // after a cycle: laser separation and polish change a waiting batch (owner 05-12-2026)
    // laser.send (0157) of a separated chocolate changes the batch the same way as the old receive; straight to polish = at polish
    const sep = it.kind === 'laser.send' ? (p.work ?? []).find((x: { kind: string; rows?: { cell_no?: number }[] }) => x.kind === 'separate' || (x.kind === 'lot' && x.rows?.[0]?.cell_no != null)) : it.kind === 'laser.receive_separate' ? p : null;
    if (sep || it.kind === 'polish.issue' || it.kind === 'polish.receive' || it.kind === 'polish.send' || it.kind === 'polish.cancel') {
      const b = f.batches.find((x) => x.id === p.batch_id || (p.job_id && x.route?.polish_job?.id === p.job_id)); if (!b) continue;
      const lc = b.last_cycle; const now = { ...(b.now_heights ?? lc?.final_heights ?? {}) } as Record<string, number>;
      const route: Route = b.route ?? { after_cycle: lc?.cycle_no ?? b.cycles_done, at: 'lab', steps: [], polish_job: null };
      const heldNow = new Set<number>();
      // the height table (0179): a block cut into seeds only is gone from the batch; when a part was sent the rest is still at the laser
      if (sep?.kind === 'lot') { for (const r of sep.rows) { if (!r.hold && r.height == null) heldNow.add(r.cell_no); } }
      if (sep) {
        for (const r of sep.rows ?? []) { if (r.hold) heldNow.add(r.cell_no); else if (r.height != null) now[String(r.cell_no)] = r.height; }
        if (sep.kind === 'lot' && lc) { lc.output = 'pieces'; lc.output_weight = sep.part ? null : sep.blocks_total; if (lc.chocolate) lc.chocolate.status = 'consumed'; }
        else if (lc) { lc.output = 'pieces'; lc.output_weight = p.continuing_weight ?? (it.kind === 'laser.send' ? sep.total_weight - (sep.rows ?? []).reduce((a: number, r: { hold?: boolean; weight?: number; seed?: { weight: number }; slices?: { weight: number }[] }) => a + (r.hold ? r.weight ?? 0 : (r.seed?.weight ?? 0) + (r.slices ?? []).reduce((t, x) => t + x.weight, 0)), 0) : p.total_weight) ?? (p.rows ?? []).reduce((a: number, r: { weight?: number }) => a + (r.weight ?? 0), 0); if (lc.chocolate) lc.chocolate.status = 'consumed'; }
        route.at = sep.kind === 'lot' ? (sep.part ? 'laser' : 'lab') : p.dest === 'polish' ? 'polish' : 'lab';   // 0179: polish has it only after the approval
        // the laser step is marked back (keeping its processes); added only if the board has none yet, so it never shows twice
        if (sep.part) { /* still there */ } else if (route.steps.some((x) => x.dept === 'laser')) route.steps = route.steps.map((x) => (x.dept === 'laser' && !x.back_at ? { ...x, back_at: it.device_time, mode: 'separate' } : x));
        else route.steps = [...route.steps, { dept: 'laser', what: 'Separate', out_at: it.device_time, back_at: it.device_time, mode: 'separate' }];
      } else if (it.kind === 'polish.issue') {
        // already in the server copy (sync finished while the snapshot loaded): the job has the device time as its issue time
        if (route.steps.some((x) => x.dept === 'polish' && Date.parse(x.out_at) === Date.parse(it.device_time))) continue;
        const pick = new Set<number>(p.cells ?? []);
        route.at = 'polish'; route.steps = [...route.steps, { dept: 'polish', what: p.summary ?? `${p.sides} side${p.sides > 1 ? 's' : ''}`, out_at: it.device_time, back_at: null }];
        route.polish_job = { id: p.job_id, sides: p.sides, issued_at: it.device_time, to: null,
          cells: (b.cells ?? []).filter((c) => !pick.size || pick.has(c.cell_no)).map((c) => ({ cell_no: c.cell_no, piece_no: c.piece_no, before: now[String(c.cell_no)] ?? null })) };
      } else if (it.kind === 'polish.cancel') {
        route.at = 'lab'; route.polish_job = null; route.steps = route.steps.filter((x) => !(x.dept === 'polish' && !x.back_at));   // cancelled: not a polish step
      } else {
        for (const r of p.rows ?? []) { if (r.hold) heldNow.add(r.cell_no); else now[String(r.cell_no)] = r.after; }
        // only some pieces went back (0173): the others are still at polish
        const left = Array.isArray(p.cells) && (p.cells ?? []).length ? (route.polish_job?.cells ?? []).filter((c) => !(p.cells ?? []).includes(c.cell_no)) : [];
        if (left.length) route.polish_job = { ...route.polish_job!, cells: left };
        else { route.at = 'lab'; route.polish_job = null; route.steps = route.steps.map((x) => (x.dept === 'polish' && !x.back_at ? { ...x, back_at: it.device_time } : x)); }
      }
      b.cells = (b.cells ?? []).filter((c) => !heldNow.has(c.cell_no)); b.total_pieces = (b.cells ?? []).length;
      for (const n of heldNow) delete now[String(n)];
      b.now_heights = now; b.route = route; continue;
    }
    // 0206: pieces of a waiting batch taken into another one leave it
    if (it.kind === 'batch.load' && Array.isArray(p.take)) for (const b of f.batches) { b.cells = (b.cells ?? []).filter((c) => !p.take.includes(c.piece_id)); b.total_pieces = (b.cells ?? []).length; }
    // the next cycle of a waiting batch (0206): held pieces leave it, added ones join it, heights and weight are in
    if (it.kind === 'batch.next') {
      const b = f.batches.find((x) => x.id === p.batch_id); if (!b) continue;
      const out = new Set((p.hold ?? []).map((h: { piece_id: string }) => h.piece_id)); const h: Record<string, number> = p.heights ?? {};
      const at = new Map(((p.cells ?? []) as { piece_id: string; row: number; col: number; x: number; y: number }[]).map((c) => [c.piece_id, c])); let no = Math.max(0, ...(b.cells ?? []).map((c) => c.cell_no));
      b.cells = [...(b.cells ?? []).filter((c) => !out.has(c.piece_id)), ...((p.add ?? []) as { piece_type: 'seed' | 'block'; piece_id: string; piece_no: string }[]).filter((a) => !(b.cells ?? []).some((c) => c.piece_id === a.piece_id))
        .map((a) => ({ cell_no: ++no, row: 0, col: 0, piece_type: a.piece_type, piece_id: a.piece_id, piece_no: a.piece_no, start_weight: null, start_width: null, start_height: h[a.piece_id] ?? null }))]
        .map((c) => { const to = c.piece_id ? at.get(c.piece_id) : null; return to ? { ...c, row: to.row, col: to.col, x: to.x, y: to.y } : c; });
      if (p.layout) b.layout = p.layout as Layout; if (!(Number(b.holder_size) > 0) && Number(p.holder_size) > 0) b.holder_size = Number(p.holder_size); b.total_pieces = (b.cells ?? []).length;
      b.now_heights = Object.fromEntries((b.cells ?? []).flatMap((c) => (c.piece_id && h[c.piece_id] != null ? [[String(c.cell_no), h[c.piece_id]]] : [])));
      b.continued = { at: it.device_time, weight: p.total_weight, held: out.size }; b.weight_now = p.total_weight; continue;
    }
    if (it.kind === 'batch.load' && !p.machine_id) {   // made in the Batches area: waits for a machine
      { const im = byId.get(p.ident_machine_id); const sq = im ? runSeq(im.code, p.ident_run) : null; if (im && sq) im.runs_this_month = Math.max(im.runs_this_month, sq); }
      f.batches.unshift(newBatch(p, it.device_time)); (p.moly_ids ?? []).forEach((id: string) => usedMolies.add(id)); continue;
    }
    const m = byId.get(p.machine_id) ?? f.machines.find((x) => x.checklist_run_id === p.run_id || x.cycle?.id === p.cycle_id);
    if (!m) continue;
    if (it.status !== 'sent') m.pending = (m.pending ?? 0) + 1;   // a sent entry is replayed only until the next snapshot: it is not "waiting"
    switch (it.kind) {
      case 'checklist.start': m.state = 'cleaning'; m.checklist_run_id = p.run_id; m.checklist_done = []; m.checklist_complete = false; m.since = it.device_time; break;
      case 'checklist.step':
        if (!m.checklist_done.includes(p.step_no)) m.checklist_done = [...m.checklist_done, p.step_no];
        if (m.checklist_done.length >= f.checklist_steps.length) { m.state = 'available'; m.checklist_complete = true; m.since = it.device_time; }
        break;
      case 'batch.load':
        m.state = 'loaded'; m.since = it.device_time;
        m.batch = newBatch(p, it.device_time);
        (p.moly_ids ?? []).forEach((id: string) => usedMolies.add(id));
        break;
      case 'cycle.start': {
        // the picked batch: a waiting one, or one still held by another (cleaned) machine — it moves to this machine
        if (p.batch_id && m.batch?.id !== p.batch_id) {
          const k = f.batches.findIndex((b) => b.id === p.batch_id);
          const other = f.machines.find((x) => x !== m && x.batch?.id === p.batch_id && x.state !== 'operational');
          const b = k >= 0 ? f.batches[k] : other?.batch ?? null;
          if (b) m.batch = b;
          if (other) other.batch = null;
        }
        f.batches = f.batches.filter((b) => b.id !== m.batch?.id);
        if (m.batch) { m.batch.held_by = null; if (!m.batch.machine) m.batch.machine = m.code; }   // the batch keeps its simple number P + n (owner 05-12-2026)
        let prevFinal = m.batch?.now_heights ?? m.batch?.last_cycle?.final_heights ?? null;
        const faced = m.batch?.last_cycle?.chocolate?.faced ? m.batch.last_cycle.chocolate.height : null;
        const given = Object.fromEntries((p.start_heights ?? []).map((h: { cell_no: number; start: number }) => [String(h.cell_no), h.start]));
        const sh: Record<string, number | null> = {};
        if (m.batch) {   // hold / add pcs at a re-growth (owner 02-12-2026)
          const held = new Set((p.hold ?? []).map((h: { cell_no: number }) => h.cell_no));
          const keep = (m.batch.cells ?? []).filter((c) => !held.has(c.cell_no)); const adds = (p.add ?? []) as { row: number; col: number; x?: number; y?: number; piece_type: 'seed' | 'block'; piece_no: string; start: number | null; weight: number | null; width: number | null }[];
          if (adds.length) {   // an added piece takes its place in the order, as on the server (0153)
            const old = { ...given }; for (const k of Object.keys(given)) delete given[k]; const next = Math.max(0, ...(m.batch.cells ?? []).map((c) => c.cell_no));
            const all = numberCells([...keep.map((c) => ({ ...c, was: c.cell_no })), ...adds.map((a, i) => ({ cell_no: 0, was: next + i + 1, row: a.row, col: a.col, x: a.x, y: a.y, piece_type: a.piece_type, piece_no: a.piece_no, start_weight: a.weight, start_width: a.width, start_height: a.start }))]);
            const moved = Object.fromEntries(all.map((c) => [String(c.was), String(c.cell_no)]));
            for (const [k, v] of Object.entries(old)) if (moved[k]) given[moved[k]] = v;
            if (prevFinal) { const pf = prevFinal; prevFinal = Object.fromEntries(all.filter((c) => c.was <= next).map((c) => [String(c.cell_no), pf[String(c.was)] ?? null])) as typeof pf; }
            m.batch.cells = all.map(({ was, ...c }) => (void was, c));
          } else m.batch.cells = keep;
          if (Array.isArray(p.cells) && p.layout) {   // re-packed at the start (0162): new places, same numbers
            const to = new Map((p.cells as { cell_id: string; row: number; col: number; x: number; y: number }[]).map((c) => [c.cell_id, c]));
            m.batch.cells = (m.batch.cells ?? []).map((c) => { const t = c.id ? to.get(c.id) : null; return t ? { ...c, row: t.row, col: t.col, x: t.x, y: t.y } : c; }); m.batch.layout = p.layout as Layout; }
          for (const a of p.add ?? []) given[String((m.batch.cells ?? []).find((c) => c.row === a.row && c.col === a.col)!.cell_no)] = a.start;
        }
        for (const c of m.batch?.cells ?? []) sh[String(c.cell_no)] = given[String(c.cell_no)] ?? faced ?? prevFinal?.[String(c.cell_no)] ?? c.start_height;
        const cycNo = nextCycleNo(m.batch); const first = lastCycleNo(m.batch) === 0;   // first here, also when it is cycle 4 of a linked run (0170)
        const fromPieces = !first && m.batch?.last_cycle?.output === 'pieces';   // separate pieces go back in as they are
        m.cycle = { id: p.cycle_id, cycle_no: cycNo, run_no: p.run_no ?? null, start_at: p.start_at, input_type: first || fromPieces ? 'batch' : 'chocolate', start_heights: sh,
          weight_entering: Number(p.start_weight) > 0 ? Number(p.start_weight) : first ? (m.batch ? loadedWeight(m.batch) : null)   // typed at the start (0160), else as the server works it out
            : fromPieces ? m.batch?.weight_now ?? m.batch?.last_cycle?.output_weight ?? null : m.batch?.last_cycle?.chocolate?.weight ?? null };
        m.state = 'operational'; m.since = p.start_at;
        { const sq = runSeq(m.code, p.run_no); if (sq) m.runs_this_month = Math.max(m.runs_this_month, sq); }   // max + 1 rule (0146)
        if (m.batch) {
          m.batch.status = 'growing';
          // molies confirmed at Start cycle (0146): the start label shows them at once
          if (p.moly_stacking_text) m.batch.moly_stacking_text = p.moly_stacking_text;
          if (Array.isArray(p.moly_ids)) {
            const known = [...f.molies, ...(m.batch.molies ?? [])];
            const ids = p.moly_ids as string[];
            m.batch.molies = ids.map((id, i) => ({ ...known.find((x) => x.id === id)!, id, position: i + 1 })).filter((x) => x.moly_no).reverse();
            ids.forEach((id) => usedMolies.add(id));
          }
          if (Number(p.holder_size) > 0) m.batch.holder_size = Number(p.holder_size);
        }
        break;
      }
      case 'reading.add': m.last_reading = { ...p, id: p.reading_id, taken_at: p.taken_at ?? it.device_time, record_type: p.record_type }; break;
      case 'cycle.end': {
        const fin = !!p.is_final && !!p.final_approved_by;   // without an Admin's PIN a Final is only a request (0149): the batch stays
        if (m.batch && m.cycle) {
          m.batch.cycles_done += 1;
          const pieces = p.result === 'pieces';
          m.batch.last_cycle = { cycle_id: m.cycle.id, cycle_no: m.cycle.cycle_no, is_final: fin, final_pending: !!p.is_final && !fin, end_at: p.end_at, output: pieces ? 'pieces' : 'chocolate',
            output_weight: pieces ? p.pieces_weight ?? null : p.chocolate?.weight ?? null,
            chocolate: pieces ? null : { chocolate_no: null, weight: p.chocolate?.weight, length: p.chocolate?.length, width: p.chocolate?.width, height: p.chocolate?.height },
            final_heights: Object.fromEntries((p.heights ?? []).map((h: { cell_no: number; final: number }) => [String(h.cell_no), h.final])) };
          m.batch.weight_now = m.batch.last_cycle.output_weight ?? null;
        }
        m.cycle = null; m.state = 'prep_needed'; m.since = p.end_at; m.checklist_run_id = null; m.checklist_done = []; m.checklist_complete = false;
        if (m.batch && m.batch.last_cycle) m.batch.last_cycle.machine = m.code;
        // the machine is freed: the batch waits for its next cycle on any machine
        if (p.free_machine && !fin && m.batch) f.batches.unshift({ ...m.batch, held_by: null });
        if (fin || p.free_machine) m.batch = null;
        break;
      }
      // a report still on this phone (older app) shows on the holder at once, on the piece its number means here
      case 'defect.report': if (m.cycle && !m.cycle.defect_log?.some((r) => r.id === p.report_id)) {
        const idOf = (n: number) => (m.batch?.cells ?? []).find((c) => c.cell_no === n)?.id; const ids = (l: unknown) => (Array.isArray(l) ? l : []).map((n) => idOf(Number(n))).filter((x): x is string => !!x);
        const cells: Record<string, string[]> = Object.fromEntries(Object.entries(p.defect_cells ?? {}).map(([k, l]) => [k, ids(l)]));
        const named = new Set(Object.values(cells).flat()); const any = ids(p.cells).filter((x) => !named.has(x)); if (any.length) cells.any = any;
        m.cycle.defect_log = [...(m.cycle.defect_log ?? []), { id: String(p.report_id), at: it.device_time, by: null, defects: p.defects ?? {}, cells, note: p.note ?? null, waiting: it.status !== 'sent' }]; } break;
      case 'admin.override': if (p.kind === 'shutdown_at' && m.cycle?.shutdown_at) { const at = String(p.value); m.cycle.shutdown_at = at;   // 0189: the frozen hours follow at once
        m.cycle.segments = m.cycle.segments?.map((g) => (g.end_reason === 'shutdown' ? { ...g, end_at: at } : g)); m.cycle.shutdown_edit = { at: it.device_time, by: null }; }
        else if ((p.kind === 'pause_at' || p.kind === 'resume_at') && m.cycle) { const at = String(p.value), seq = Number(p.segment);   // 0195
          m.cycle.segments = withMoved(m.cycle, seq, p.kind, at).segments;
          m.cycle.segment_edits = [...(m.cycle.segment_edits ?? []), { field: `${p.kind === 'pause_at' ? 'pause' : 'resume'}:${seq}`, at, by: null }]; } break;
      case 'machine.down': m.state = 'down'; m.down_reason = p.reason; m.since = it.device_time; break;
      case 'machine.up': m.state = 'prep_needed'; m.down_reason = null; m.since = it.device_time; break;
      case 'maintenance.start': m.state = 'down'; m.down_reason = String(p.down_text ?? p.reason ?? 'Maintenance'); m.since = it.device_time; break;
      case 'maintenance.end': if (m.state === 'down') { m.state = 'prep_needed'; m.down_reason = null; m.since = it.device_time; } break;
      case 'recipe.change': if (m.batch) { const to = f.recipes.find((r) => r.id === p.recipe_id)?.name ?? null;
        if (m.batch.recipe_id !== p.recipe_id) m.batch.recipe_changes = [...(m.batch.recipe_changes ?? []), { at: it.device_time, from: m.batch.recipe, to, by: null, note: p.note ?? null }];
        m.batch.recipe = to; m.batch.recipe_id = p.recipe_id; } break;
      case 'cycle.shutdown': if (m.cycle && !m.cycle.shutdown_at) { m.cycle.shutdown_at = String(p.shutdown_at ?? it.device_time); m.cycle.shutdown_reason_id = p.reason_id ?? null; m.cycle.shutdown_note = p.note ?? null; } break;
      // an early shut down resumed as the same cycle (0134, owner 20-12-2026): the shut-down segment becomes a stop; Resume methane opens the next
      case 'cycle.reopen': if (m.cycle?.shutdown_at) { const at = m.cycle.shutdown_at;
        const segs = m.cycle.segments?.length ? m.cycle.segments : [{ seq: 1, start_at: m.cycle.start_at, end_at: null, end_reason: null, note: null }];
        m.cycle.segments = segs.map((g, i) => (i === segs.length - 1 ? { ...g, end_at: g.end_at ?? at, end_reason: 'stop' as const, note: 'Shut down · resumed same cycle (no result)' } : g));
        m.cycle.shutdown_at = null; m.cycle.shutdown_reason_id = null; m.cycle.shutdown_note = null; } break;
      case 'cycle.start_time': if (m.cycle && p.start_at) { if (m.since === m.cycle.start_at) m.since = String(p.start_at); m.cycle.start_at = String(p.start_at); } break;
    }
  }
  f.molies = f.molies.filter((x) => !usedMolies.has(x.id));
  return f;
}

/** Deposition area (owner 04-12-2026): the growth area of the layout = the top area (length × width) of every piece,
 *  as a % of the moly's round area (π·d²/4). More area → more carats from the same power and gas. A piece with no length counts as square. */
export function depositionArea(pieces: { length?: number | null; width?: number | null }[], diameter: number, fallbackSize?: number) {
  // Make a batch (owner 16-12-2026): Σ L × W of the pieces; a piece without L or W counts as the seed size squared (`fallbackSize`)
  const fb = Number(fallbackSize) > 0 ? Number(fallbackSize) : 0; let estimated = 0;
  const area = pieces.reduce((s, p) => {
    const w = Number(p.width ?? 0), l0 = Number(p.length ?? 0);
    if (fb) { if (l0 > 0 && w > 0) return s + l0 * w; estimated++; return s + fb * fb; }
    const l = l0 || w; return s + (w > 0 ? l * w : 0);
  }, 0);
  const total = diameter > 0 ? (Math.PI * diameter * diameter) / 4 : 0;
  return { area, total, pct: total ? (area / total) * 100 : 0, missing: fb ? 0 : pieces.filter((p) => !(Number(p.width) > 0)).length, estimated };
}

/** Remove pieces already used by queued batch loads (or sent to polish) from the local "available" list. */
export function availablePieces(pieces: Pieces | null, items: OutboxItem[]): Pieces | null {
  if (!pieces) return null;
  const used = new Set<string>();
  for (const it of items) if (it.kind === 'batch.load') for (const c of ((it.payload as { cells: { piece_id: string }[] }).cells ?? [])) used.add(c.piece_id);
  for (const it of items) if (it.kind === 'batch.next') for (const c of (it.payload as { add?: { piece_id: string }[] }).add ?? []) used.add(c.piece_id);
  for (const it of items) if (it.kind === 'laser.issue') for (const c of (it.payload as { pieces?: { piece_id: string }[] }).pieces ?? []) used.add(c.piece_id);   // at the laser (seeds for repair)
  for (const it of items) if (it.kind === 'polish.issue') for (const c of (it.payload as { pieces?: { piece_id: string }[] }).pieces ?? []) used.add(c.piece_id);   // at polish
  return { ...pieces, seeds: pieces.seeds.filter((r) => !used.has(r[0])), blocks: pieces.blocks.filter((r) => !used.has(r[0])), finished: (pieces.finished ?? []).filter((r) => !used.has(r[0])) };
}

// the list of every seed / block in stock is big (thousands of rows): fetched after a save (force) or when older than 3 minutes,
// not with every floor refresh (owner 09-12-2026: fast app, little load on the server)
const PIECES_MS = 3 * 60_000; let piecesAt = 0;
/** The server sends `cells: null` for a batch with no loose pieces (a grown chocolate, PEARL-CVD-F/H 21-12-2026: /batches crashed).
 *  Screens read b.cells everywhere, so make it [] once, here, for the fresh and the saved copy.
 *  Same for an issued polish job with no piece rows (route.polish_job.cells null, PEARL-CVD-V 01-01-2027: /batches crashed). */
export function normFloor(f: Floor): Floor {
  for (const b of f.batches ?? []) { b.cells ??= []; if (b.route?.polish_job) b.route.polish_job.cells ??= []; }
  for (const m of f.machines ?? []) if (m.batch) m.batch.cells ??= [];
  return f;
}
// the saved copies, also kept in memory: opening a screen does not read and unpack them from the phone storage again
const mem: { floor?: Floor; pieces?: Pieces; asked?: number } = {};
export const refreshFloor = sharedRefresh(async (force): Promise<boolean> => {
  if (!navigator.onLine) return false;
  const asked = Date.now() - 2000;   // entries the server accepted after this may be missing from the snapshot
  const wantPieces = force || Date.now() - piecesAt > PIECES_MS;
  // the machines/batches snapshot shows as soon as it arrives; it does not wait for the big stock list (owner 10-12-2026: phones slow)
  const snapDone = supabase().rpc('floor_snapshot').then(async ({ data: snap, error: e1 }) => {
    if (!e1 && snap) { mem.floor = normFloor(snap as Floor); mem.asked = asked; fetched = true; await notifyFloor(); kvSaveSoon({ floor: snap, floor_asked: asked }); }
    return e1;
  });
  const piecesDone = wantPieces ? supabase().rpc('floor_pieces').then(async (pr) => {
    if (!pr.error && pr.data) { mem.pieces = pr.data as Pieces; piecesAt = Date.now(); kvSaveSoon({ pieces: pr.data }); }
  }) : Promise.resolve();
  const [e1] = await Promise.all([snapDone, piecesDone]);
  await notifyFloor();   // lists re-read before the refresh counts as done
  return !e1;
});

// What the screens show: the server copy + the entries still on the phone. Worked out once for every screen and kept in memory, also while
// no floor screen is open, so opening one draws at once and already holds the entries made elsewhere (owner 22-12-2026).
let view: { floor: Floor | null; pieces: Pieces | null } = { floor: null, pieces: null };
let fetched = false, saved: Promise<void> | null = null, latest: Promise<void> = Promise.resolve(), turn = 0, watching = false;
const listeners = new Set<() => void>();
const readSaved = () => (saved ??= Promise.all([kvGet<Floor>('floor'), kvGet<Pieces>('pieces'), kvGet<number>('floor_asked')]).then(([f, p, a]) => {
  if (!mem.floor && f) { mem.floor = normFloor(f); mem.asked = a; }   // the server may have answered first: its copy and time stay
  mem.pieces ??= p;
}).catch((e) => { saved = null; throw e; }));
function notifyFloor(): Promise<void> {
  if (!watching) { watching = true; subscribe(() => { void notifyFloor(); }); }
  const mine = ++turn;
  return (latest = (async () => {
    if (!mem.floor || !mem.pieces) await readSaved();
    const base = mem.floor ?? null, pcs = mem.pieces ?? null;
    const items = await itemsSince(mem.asked ?? Date.now());
    if (mine !== turn) return latest;   // asked again meanwhile: that newer answer is the one to show
    // online-only (owner 16-12-2026): the screens show the server copy as it is; old entries still on the phone are replayed over it
    view = { floor: base && items.length ? project(base, items) : base, pieces: items.length ? availablePieces(pcs, items) : pcs };
    listeners.forEach((f) => f());
  })());
}
/** get the floor ready in memory before its screen is opened; asks the server only if nobody has since the app was opened */
export const warmFloor = async () => { await notifyFloor(); if (!fetched) await refreshFloor(); };

/** what the machine screens show now, without a hook */
export const floorNow = () => view.floor;
export const piecesNow = () => view.pieces;

export function useFloor() {
  const [{ floor, pieces }, setView] = useState(() => view);   // drawn from memory at once
  const [cached, setCached] = useState(false);
  const [fresh, setFresh] = useState(false);   // the first server refresh has finished (ok or offline)
  useEffect(() => {
    const show = () => setView(view);
    listeners.add(show); void notifyFloor();
    void refreshFloor().then((ok) => setCached(!ok)).finally(() => setFresh(true));
    let t2: ReturnType<typeof setTimeout> | undefined;
    // after anything is queued/sent, re-read the floor + pieces so lists don't go stale
    const un1 = subscribe(() => {
      clearTimeout(t2);
      // 2.5 s: past the 2 s margin in refreshFloor, so the just-sent entry is read from the server, not replayed (it showed no batch no.)
      t2 = setTimeout(() => { void refreshFloor().then((ok) => setCached(!ok)); }, 2500);   // a sent save already forces a fresh copy (session sync)
    });
    const stop = poll(() => { void refreshFloor().then((ok) => setCached(!ok)); }, 60_000);
    return () => { un1(); listeners.delete(show); stop(); clearTimeout(t2); };
  }, []);
  // 0193: an Owner who has not unlocked gets no recipe name from any screen that reads the floor
  const hidden = useRecipesHidden();
  const shown = useMemo(() => (hidden && floor ? withoutRecipes(floor) : floor), [floor, hidden]);
  return { floor: shown, pieces, cached, fresh, refresh: refreshFloor };
}
export function withoutRecipes(f: Floor): Floor {
  const bare = <T extends Batch | null | undefined>(b: T): T => (b ? { ...b, recipe: null, recipe_changes: null } : b);
  return { ...f, recipes: [], machines: f.machines.map((m) => (m.batch ? { ...m, batch: bare(m.batch) } : m)), ...(f.batches ? { batches: f.batches.map((b) => bare(b)) } : {}) };
}

/** The server said no (or could not be reached): the screen keeps its form (the caller's `done()` is not reached). */
export class SaveRefused extends Error { constructor(message: string, readonly reason: string) { super(message); this.name = 'SaveRefused'; } }
export const SIGN_IN_ENDED = 'Your sign-in has ended. Enter your PIN again to sign in, then save.';
export const NO_INTERNET = 'No internet — not saved. Your form is still here; reconnect and tap Save again.';
export const CONNECTION_LOST = 'Connection lost — not saved. Your entries are still here; tap Save again.';
export const PHOTO_NOT_UPLOADED = "Photo couldn't upload — check Wi-Fi and tap Save again.";
export const SAVE_TIMEOUT_MS = 20_000;
/** plain words for a server refusal, with the server's own reason kept for support */
export function refusedText(reason: string): string {
  if (/NO_VALID_PERSON_SESSION/.test(reason)) return SIGN_IN_ENDED;
  if (/duplicate key/i.test(reason)) return `The server could not give this a new number (${reason}). Tell the supervisor.`;
  // CODE (plain words): the words are for the person, the code stays in the outbox entry (0149)
  const said = /^(?:BOX_ALREADY_SENT|BOX_EMPTY|BOX_BLOCKED|BOX_CHANGED|BOX_IN_RUN|WEIGHT_PER_LOT|CYCLE_RUNNING|BOX_RULE|REASON_NAME_REQUIRED|REASON_NAME_TOO_LONG|REASON_CODE_TOO_LONG|REASON_NAME_TAKEN|UNKNOWN_REASON|CHIP_[A-Z_]+|UNKNOWN_CHIP|SIZE_REQUIRED|FINAL_SIZE_MISSING|NOTHING_TO_PLACE|NOT_RECEIVED_YET|APPROVER_REQUIRED|NOT_YOUR_OWN|SIDE_REQUIRED|APPROVAL_NEEDED|APPROVE_IT|NOT_APPROVED|KERF|UNIT_MISTAKE|TARGET_HEIGHT|ONE_LOT_PER_SEND|HOLD_ONLY_IN_BATCH|SLICE_NOT_ISSUED|AT_LEAST_ONE_SLICE_REQUIRED|UNKNOWN_CELL|ADMIN_ONLY|REASON_REQUIRED|FINAL_LOCKED|OUTPUT_LOCKED|WEIGHT_LOCKED|ALREADY_DECIDED|NEXT_CYCLE_STARTED|END_AFTER_NEXT_START|END_BEFORE_LAST_RESUME|OWNER_READ_ONLY|CUT_BLOCK_NEEDS_PIECES|OUTSIDE_LASER_JOB|LASER_JOB_CLOSED|NOT_ACCEPTED_YET|LOT_IN_VAULT|LAYOUT_CHANGED|PACKET_FIRST|TOO_MANY_LOTS|LAYOUT_INCOMPLETE|HOLDER_SIZE_REQUIRED|HOLDER_IS_NOT_THE_MOLY|MOLY_NO_DIAMETER|MOLY_WRONG_SIZE|NO_WHOLE_CHOCOLATE|JOB_CLOSED|LASER_ALREADY_ISSUED|LASER_PLAN_ROLE|POLISH_SIDE|PROCESS_REQUIRED|SR_TARGET|NUMBERS_MUST_STAY|HOLD_NEEDS_SEPARATE_PIECES|HOLD_REASON_REQUIRED|ALREADY_ON_HOLD|NOT_ON_HOLD|BATCH_IS_GROWING|AT_LASER|ALREADY_AT_POLISH|FINAL_BATCH|NO_PIECES|PLACE_REQUIRED|ADD_ONLY_IN_MAKE_A_BATCH|PLACE_GONE|FIX_[A-Z_]+|PIECE_BUSY|UNKNOWN_MOLY|MOLY_ON_A_BATCH|MOLY_NOT_AVAILABLE|RUN_NAME_TAKEN|START_HAS_RESULT|START_TOO_OLD|BATCH_HAS_GROWN|BATCH_NOT_WAITING|NO_CYCLE_YET|CYCLE_NOT_FOUND|HISTORY_LOOP|HISTORY_EMPTY|HISTORY_LATER|SHEET_[A-Z_]+|ARCHIVE_[A-Z]+|BATCH_FINISHED|DEFECT_NOT_REPORTED|ROLE_LOCKED|LASER_ONLY|POLISH_ONLY|CORRECT_AND_RESEND|NOT_IN_THIS_LOT|WEIGHT_TOO_HIGH|POLISH_JOB_IS_[A-Z]+|NO_LAB_OFFICE_ADMIN|FACED_ONLY|SEPARATE_FIRST|GROUP_PHOTO_REQUIRED|HEIGHT_REQUIRED|HEIGHT_CANNOT_GROW|WEIGHT_REQUIRED|TOTAL_WEIGHT_REQUIRED|TOTAL_WEIGHT_TOO_SMALL|SEED_REQUIRED|POLISH_PERSON_REQUIRED|WHERE_TO_REQUIRED|ONE_CHOCOLATE_PER_SEND|PLAN_NEEDS_TIME|CYCLE_NOT_RUNNING|NOT_IN_MAINTENANCE|NOTHING_TO_SAVE|DONOR_REQUIRED|PART_REQUIRED|PART_NOT_FOUND|PART_ALREADY_HERE|PART_NOT_THERE|PART_ON_OTHER_MACHINE|PART_AT_REPAIR|ALREADY_AT_REPAIR|CHALLAN_NO_WRONG|CHALLAN_NO_TAKEN|NO_PARTS|ACID_BOILING_PENDING|TOO_NEW_FOR_BACKLOG|ON_A_LASER_JOB|CHOCOLATE_[A-Z_]+|UNKNOWN_CHOCOLATE|ALREADY_RECONCILED|NO_FINISHED_CYCLE|GROWN_AGAIN|NO_PIECES_RECORDED|CHOOSE_WHAT_WAS_DONE|SEED_COUNT_REQUIRED|CHECK_THE_WEIGHT|CHECK_THE_HEIGHT|BACKLOG_CHANGED) \(([\s\S]+)\)$/.exec(reason.trim());
  if (said) return `${said[1][0].toUpperCase()}${said[1].slice(1)}.`;
  const plain = /^(UNKNOWN_BATCH|AT_LASER|ALREADY_AT_POLISH|UNKNOWN_PIECE)$/.exec(reason.trim());
  if (plain) return { UNKNOWN_BATCH: 'This batch is not there any more. Go back and pick it again.', AT_LASER: 'Receive the pieces from the laser first.', ALREADY_AT_POLISH: 'Receive the pieces from polish first.', UNKNOWN_PIECE: 'This piece is not there any more. Go back and pick it again.' }[plain[1]]!;
  if (/^NOTHING_CHANGED/.test(reason)) return 'Nothing was changed: the saved result already says this.';
  if (/^NOTHING_TO_CONFIRM/.test(reason)) return `Nothing to confirm any more. ${reason.replace(/^\w+\s*\(?|\)$/g, '')}`;
  if (/^UNKNOWN_KIND/.test(reason)) return 'The server does not know this action. Update the app, then try again.';
  return reason.replace(/_/g, ' ');
}
/** every photo attached anywhere in a save (top level, rows, slices…) */
export function photoIdsOf(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => photoIdsOf(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    if (k === 'photos' && Array.isArray(x)) x.forEach((p) => { if (p && typeof (p as { id?: unknown }).id === 'string') out.push((p as { id: string }).id); });
    else if (typeof x === 'object') photoIdsOf(x, out);
  }
  return out;
}
/** One id per form submission (owner 16-12-2026): tapping Save again after a timeout or a dropped connection sends the SAME id, and the
 *  server (sync_push) answers it from its inbox instead of saving twice. A new id only after an answer (saved or refused: a refused id
 *  would always be refused again) or when the form says so (`attempt`). */
const attempts = new Map<string, string>();
export const attemptKey = (kind: string, payload: unknown, attempt?: string) => attempt ?? `${kind}|${entityKeys(payload).sort().join(',')}`;
/** a box that reads as no number ("2..5") becomes NaN, which JSON would send as "nothing": the save is refused instead (01-01-2027) */
export const badNumber = (v: unknown): boolean => (typeof v === 'number' ? !Number.isFinite(v) : !!v && typeof v === 'object' && Object.values(v).some(badNumber));
export const BAD_NUMBER = 'One of the numbers cannot be read (for example two dots). Correct it and save again.';
const fail = (text: string, reason: string): never => { announce({ level: 'fail', title: 'Not saved', sub: text }); throw new SaveRefused(text, reason); };
const saving = (on: boolean) => window.dispatchEvent(new CustomEvent('pearl-saving', { detail: on }));

/** Save straight to the server (online-only, owner 16-12-2026): nothing is queued on the phone. Checks first (internet, sign-in, photos in
 *  the store), then sync_push with a 20 s limit. Applied → green "Saved ✓", the form's draft is cleared and the live lists reload.
 *  Refused / no answer → red card and SaveRefused is thrown, so the form stays as it is. */
export async function act(kind: string, payload: Record<string, unknown>, personSessionId: string, at = new Date(),
                          then?: Pick<Ack, 'ask' | 'next'> | null, opts: { draft?: string | null; attempt?: string; /** the server's own answer to this save */ onResult?: (r: unknown) => void } = {}) {
  if (badNumber(payload)) fail(BAD_NUMBER, 'BAD_NUMBER');
  if (!navigator.onLine) fail(NO_INTERNET, 'OFFLINE');
  // a sign-in that has ended (or ends within a minute) would be refused by the server: ask for the PIN first
  const ps = await kvGet<{ id: string; expiresAt: string }>('person_session');
  if (!ps || Date.parse(ps.expiresAt) - Date.now() < 60_000) { window.dispatchEvent(new Event('pearl-pin-needed')); fail(SIGN_IN_ENDED, 'NO_VALID_PERSON_SESSION'); }
  const sid = ps!.id !== personSessionId ? ps!.id : personSessionId;   // the PIN gate may have just renewed the sign-in
  saving(true);
  try {
    if (!(await ensurePhotosUploaded(photoIdsOf(payload)))) fail(PHOTO_NOT_UPLOADED, 'PHOTO_NOT_UPLOADED');
    const key = attemptKey(kind, payload, opts.attempt);
    const id = attempts.get(key) ?? uuid(); attempts.set(key, id);
    // an offline sign-in made on this phone earlier goes first, in the same call, so the server knows the person
    const opens = (await db().outbox.where('status').equals('pending').toArray()).filter((i) => i.kind === 'person_session.open_offline' && i.person_session_id === sid);
    const items = [...opens.map(({ client_id, kind: k, payload: p, device_time, person_session_id }) => ({ client_id, kind: k, payload: p, device_time, person_session_id })),
      { client_id: id, kind, payload, device_time: at.toISOString(), person_session_id: sid }];
    let res: { client_id: string; status: string; error?: string | null; result?: unknown }[] | null = null;
    try {
      const { data, error } = await supabase().rpc('sync_push', { p_items: items }).abortSignal(AbortSignal.timeout(SAVE_TIMEOUT_MS));
      if (error) throw error;
      res = data as typeof res;
    } catch { fail(CONNECTION_LOST, 'NETWORK'); }   // same id next time: if it did reach the server, it is not saved twice
    for (const o of opens) { const r = res!.find((x) => x.client_id === o.client_id); if (r) await db().outbox.put({ ...o, status: r.status === 'applied' ? 'sent' : 'conflict', error: r.error ?? null, sent_at: Date.now() }); }
    const r = res!.find((x) => x.client_id === id);
    if (!r) fail(CONNECTION_LOST, 'NO_ANSWER');
    attempts.delete(key);
    if (r!.status !== 'applied') fail(refusedText(r!.error ?? r!.status), r!.error ?? r!.status);
    if (opts.draft) clearDraft(opts.draft);
    opts.onResult?.(r!.result);
    const a = then === null ? null : ackFor(kind, payload); const left = a && kind === 'batch.load' ? leftNote(r!.result) : null; if (a && left) a.sub = [a.sub, left].filter(Boolean).join(' · ');
    const made = madeGroups(r!.result);   // every new number on the same card (CLAUDE.md "Green tick")
    if (a) announce({ ...(then?.next?.length ? { ...a, ...then } : a), ...(made.length ? { level: 'big' as const, made } : {}), state: 'confirmed' });
    const n = resultNumbers(r!.result); const shown = !!a && made.length > 0;   // a second card would cover the first
    announceNumbers(shown ? [] : n.made, shown ? [] : n.seeds, n.renamed, kind === 'laser.send' ? String(payload.to_name ?? '') : undefined);
    void Promise.all([refreshFloor(true), refreshLaser(true), refreshUtility(true), (kind.startsWith('polish.') || (kind === 'vault.send' && payload.dest === 'polish')) && refreshPolish(true)]);   // live data straight away
    return id;
  } finally { saving(false); }
}

const once = new Map<string, { id: string; at: number; job?: Promise<string> }>();
export const RETRY_MS = 15 * 60_000;
/** `act` for a form whose record has no number yet (utility, cylinders, maintenance, repair). `act` names a retry by the ids in the payload;
 *  these forms had none that stayed, so after a lost connection the next, different save could be answered with the first one's
 *  "applied" and never stored, and a repair challan could be stored twice. Here a retry is the same VALUES: they keep their ids (saved once),
 *  changed values are a new save, and a second tap while one is on its way waits for that one. Returns the record id (`idField`). */
export function actOnce(kind: string, payload: Record<string, unknown>, personSessionId: string, opts: { idField?: string; /** sent, but not part of "the same values": the time */ stamp?: () => Record<string, unknown> } = {}): Promise<string> {
  const sig = `${kind}|${JSON.stringify({ ...payload, signed_by: undefined })}`;
  let o = once.get(sig);
  if (o?.job) return o.job;
  if (!o || Date.now() - o.at > RETRY_MS) once.set(sig, (o = { id: uuid(), at: Date.now() }));
  const mine = o;
  const job = (async () => {
    await act(kind, { ...payload, ...(opts.idField ? { [opts.idField]: mine.id } : {}), ...opts.stamp?.() }, personSessionId, new Date(), undefined, { attempt: `${sig}|${mine.id}` });
    once.delete(sig); return mine.id;
  })().finally(() => { mine.job = undefined; });
  mine.job = job;
  return job;
}

/** Batch-sign (owner 19-12-2026): several items saved in ONE sync_push under one PIN. Each item keeps its own id across retries, and
 *  device times are 1 ms apart so the server keeps their order. Any refusal → red card + SaveRefused (the applied ones stay saved). */
export async function actMany(list: { kind: string; payload: Record<string, unknown> }[], personSessionId: string, title = `${list.length} signed`) {
  if (list.some((x) => badNumber(x.payload))) fail(BAD_NUMBER, 'BAD_NUMBER');
  if (!navigator.onLine) fail(NO_INTERNET, 'OFFLINE');
  const ps = await kvGet<{ id: string; expiresAt: string }>('person_session');
  if (!ps || Date.parse(ps.expiresAt) - Date.now() < 60_000) { window.dispatchEvent(new Event('pearl-pin-needed')); fail(SIGN_IN_ENDED, 'NO_VALID_PERSON_SESSION'); }
  const sid = ps!.id !== personSessionId ? ps!.id : personSessionId;
  saving(true);
  try {
    if (!(await ensurePhotosUploaded(list.flatMap((x) => photoIdsOf(x.payload))))) fail(PHOTO_NOT_UPLOADED, 'PHOTO_NOT_UPLOADED');
    const t0 = Date.now();
    // the item's place in the list is part of its retry key: two items of one kind about the same machine / cycle / run (cleaning steps,
    // chamber open + back-side cleaning) shared one id, so the server kept only the first and answered the rest as duplicates (20-12-2026)
    const items = list.map((x, i) => { const key = `${attemptKey(x.kind, x.payload)}#${i}`; const id = attempts.get(key) ?? uuid(); attempts.set(key, id);
      return { key, item: { client_id: id, kind: x.kind, payload: x.payload, device_time: new Date(t0 + i).toISOString(), person_session_id: sid } }; });
    let res: { client_id: string; status: string; error?: string | null }[] | null = null;
    try {
      const { data, error } = await supabase().rpc('sync_push', { p_items: items.map((x) => x.item) }).abortSignal(AbortSignal.timeout(SAVE_TIMEOUT_MS));
      if (error) throw error; res = data as typeof res;
    } catch { fail(CONNECTION_LOST, 'NETWORK'); }
    for (const x of items) if (res!.some((r) => r.client_id === x.item.client_id)) attempts.delete(x.key);
    void Promise.all([refreshFloor(true), refreshLaser(true), refreshUtility(true)]);
    const bad = items.map((x) => res!.find((r) => r.client_id === x.item.client_id)).find((r) => !r || r.status !== 'applied');
    if (bad !== undefined) fail(bad ? refusedText(bad.error ?? bad.status) : CONNECTION_LOST, bad?.error ?? 'NO_ANSWER');
    // a failed leak test says so on the card, not "1 task signed" (owner 28-12-2026)
    const leak = list.find((x) => x.kind === 'leak.test' && x.payload.result === 'fail');
    announce({ ...(leak ? ackFor(leak.kind, leak.payload)! : { level: 'big' as const, title }), state: 'confirmed' });
  } finally { saving(false); }
}

// ───── display helpers ─────
/** Where a waiting batch is and what comes next (owner 05-12-2026). `blocked` = it cannot start a cycle yet. */
export function batchWhere(b: Batch): { text: string; tone: 'violet' | 'amber' | 'blue' | 'green'; blocked?: string } {
  if (!b.cycles_done) return { text: 'New', tone: 'violet' };
  const r = b.route; const next = `Cycle ${nextCycleNo(b)}`;
  if (r?.at === 'polish') return { text: 'At polish', tone: 'amber', blocked: 'The pieces are at polish. Receive them from polish first.' };
  const choc = b.last_cycle?.output !== 'pieces' ? b.last_cycle?.chocolate : null;
  if (r?.at === 'laser' || choc?.status === 'at_laser') return { text: 'At laser', tone: 'amber', blocked: 'The chocolate is at the laser. Receive it from the laser first.' };
  // marked Final by someone who is not an Admin (0149): the Admin approves it or gives it back for the next cycle
  if (b.last_cycle?.final_pending) return { text: 'Final · waits for Admin', tone: 'amber', blocked: 'It is marked Final and waits for the Admin: approve it, or keep it for the next cycle.' };
  if (choc?.status && choc.status !== 'available') return { text: `Chocolate ${choc.status.replace('_', ' ')}`, tone: 'amber', blocked: `The chocolate is ${choc.status.replace('_', ' ')}.` };
  if (r?.acid) return { text: 'Polished · acid boiling', tone: 'amber', blocked: 'The polished pieces are not boiled in acid yet. Do that first, on the Polish page.' };
  const done = (r?.steps ?? []).filter((x) => x.back_at);
  const last = done[done.length - 1];
  if (last) return { text: `In lab · ${last.dept === 'polish' ? 'polished' : last.mode === 'separate' ? 'separated' : 'lasered'} · ${next} next`, tone: 'green' };
  return { text: `${next} next${b.last_cycle?.output === 'pieces' ? ' · pieces' : ''}`, tone: 'blue' };
}
export const STATE_LABEL: Record<MState, string> = { prep_needed: 'Prep needed', cleaning: 'Cleaning', available: 'Available', loaded: 'Loaded', operational: 'Running', down: 'Maintenance' };
/** ONE status per machine for every screen (audit P1-6, 21-12-2026): board headline + filters, tile, machine page, dashboard, maintenance.
 *  down → 'down'; operational with a shut-down cycle → 'shut' (waiting for the result, not growing); operational with a cycle → 'running';
 *  operational with no cycle (snapshot lag / ended) → 'available'; anything else (prep, cleaning, ready, loaded) → 'idle'. */
export type MachineStatus = 'running' | 'shut' | 'available' | 'idle' | 'down';
export function machineStatus(m: Pick<Machine, 'state' | 'cycle'>): MachineStatus {
  if (m.state === 'down') return 'down';
  if (m.state === 'operational') return m.cycle ? (m.cycle.shutdown_at ? 'shut' : 'running') : 'available';
  return 'idle';
}
/** the words for a machine's status: the canonical buckets, with the finer prep state (Cleaning, Loaded …) kept for idle machines */
export function machineStatusLabel(m: Pick<Machine, 'state' | 'cycle'>): string {
  const s = machineStatus(m);
  return s === 'running' ? (stoppedSince(m.cycle) ? 'Stopped · methane off' : 'Running') : s === 'shut' ? 'Shut down · result due' : s === 'available' ? 'Available' : STATE_LABEL[m.state];
}
export const STATE_COLOR: Record<MState, string> = {
  prep_needed: 'bg-amber-100 text-amber-900 border-amber-300', cleaning: 'bg-sky-100 text-sky-900 border-sky-300',
  available: 'bg-emerald-100 text-emerald-900 border-emerald-300', loaded: 'bg-violet-100 text-violet-900 border-violet-300',
  operational: 'bg-green-600 text-white border-green-700', down: 'bg-red-600 text-white border-red-700' };
export const hoursSince = (iso: string | null | undefined, now = Date.now()) => (iso ? (now - new Date(iso).getTime()) / 3_600_000 : null);
/** Hours without a reading in the running cycle: from the last reading, or from the cycle start when this cycle has none yet
 *  (a reading from an earlier cycle does not count; it showed "Reading 4512 h" on a 40 h cycle, owner 12-12-2026). */
export function readingAge(m: Pick<Machine, 'last_reading' | 'cycle' | 'since'>, now = Date.now()): { h: number | null; none: boolean } {
  const start = m.cycle?.start_at ?? m.since; const last = m.last_reading?.taken_at;
  const inCycle = !!last && (!start || new Date(last).getTime() >= new Date(start).getTime());
  return { h: hoursSince(inCycle ? last : start, now), none: !inCycle };
}
/** Deposition hours (owner 19-12-2026): Σ active methane segments; frozen at shut down. A cycle without segments counts start → shut down / now. */
export function depositionHours(c: Pick<Cycle, 'start_at' | 'shutdown_at' | 'segments'> | null | undefined, now = Date.now()): number | null {
  if (!c) return null; const stop = c.shutdown_at ? Date.parse(c.shutdown_at) : now;
  const segs = c.segments?.length ? c.segments : [{ start_at: c.start_at, end_at: null }];
  return segs.reduce((h, g) => h + Math.max(0, Math.min(g.end_at ? Date.parse(g.end_at) : stop, stop) - Date.parse(g.start_at)), 0) / 3_600_000;
}
/** 0195: the run with one pause (end of segment `seq`) or its resume (start of the next) moved to `iso` */
export function withMoved<T extends Pick<Cycle, 'segments'>>(c: T, seq: number, kind: 'pause_at' | 'resume_at', iso: string): T {
  const i = c.segments?.findIndex((g) => g.seq === seq) ?? -1;
  if (i < 0) return c;
  return { ...c, segments: c.segments!.map((g, k) => (kind === 'pause_at' && k === i ? { ...g, end_at: iso } : kind === 'resume_at' && k === i + 1 ? { ...g, start_at: iso } : g)) };
}
/** an accidental stop is open: the last methane segment ended by 'stop' and no resume yet */
export const stoppedSince = (c: Pick<Cycle, 'segments' | 'shutdown_at'> | null | undefined) => {
  const g = c?.segments?.[c.segments.length - 1]; return !c?.shutdown_at && g?.end_reason === 'stop' && g.end_at ? g.end_at : null;
};
/** same person by name: case and spaces ignored (owner 20-12-2026: an operator's own jobs must never be hidden by a spelling difference) */
export const sameName = (a?: string | null, b?: string | null) => !!a && !!b && a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();
export const fmtHours = (h: number | null) => (h == null ? '—' : h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(h < 10 ? 1 : 0)} h`);
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
type Named = { batch_no?: string | null; ident_machine?: string | null; ident_run?: string | null; former_nos?: FormerNo[] | null; last_cycle?: { machine?: string | null } | null };
/** A batch's name as text (owner 25-12-2026): the machine it is on (`here`) or was last on + its run, "PE25/PE26 · OCT 01"; the batch no.
 *  when it has no name. */
/** Same-batch continuation list: back in the lab after a cycle, not final. A batch without a cell list (mirrored from Kodllin) is
 *  not offered: nothing to put back in (Sentry PEARL-CVD-H, 20-12-2026: its null cells crashed the picker on /batches). */
export const canContinue = (b: Batch) => !whyNotContinue(b);
/** why a batch is not offered for its next cycle, in plain words; null = it is (owner 27-12-2026: a batch on a machine or with no finished cycle never is) */
export const whyNotContinue = (b: Batch): string | null => b.held_by ? `It is on ${b.held_by} now: it can be continued after that run ends.`
  : !(b.cycles_done > 0) || !b.last_cycle ? 'No cycle of it is finished yet, so there is nothing to continue.'
  : b.final || b.last_cycle.is_final ? 'Its final cycle is done.'
  : (b.route?.at ?? 'lab') !== 'lab' ? `It is at the ${b.route?.at}: receive it back first.`
  : !Array.isArray(b.cells) || !(b.cells ?? []).length ? 'It has no pieces on record.' : null;
export const batchTitle = (b: Named | null | undefined, fallback = 'New batch', here?: string | null) => {
  const t = batchTag(b, here ?? b?.last_cycle?.machine);
  return t ? batchName(t.machine, t.run) : b?.batch_no ? batchName(null, b.batch_no) : fallback;
};
/** Search a batch by its name ("pe01 may01", "P01 may 0126"), batch no. or an earlier no. */
export const batchMatches = (b: Named | null | undefined, q: string, ...extra: (string | null | undefined)[]) =>
  !q.trim() || nameMatch(q, batchTitle(b, ''), b?.batch_no, b?.ident_run, ...formerList(b?.former_nos).map((f) => f.no), ...extra);
/** Run name for a batch's first cycle on machine `code`: the batch's own run, with its first machine in front when it starts elsewhere ("PE14/NOV01-26" on PE17). */
export const firstRunNo = (b: Named | null | undefined, code: string) =>
  b?.ident_run ? `${b.ident_machine ?? code}/${b.ident_run}` : null;
/** what this phone's board knows of a batch's name, for <PeCode no={b.batch_no} hint={batchHint(b)} now />: its first machine + run, the last (or
 *  running) cycle and the machine it is on now */
export const batchHint = (b: Batch, m?: Pick<Machine, 'code' | 'cycle'> | null) => ({ kind: 'batch' as const, machine: b.ident_machine ?? (b.ident_run ? null : b.last_cycle?.machine ?? m?.code),
  run: b.ident_run ?? b.last_cycle?.run_no ?? m?.cycle?.run_no ?? b.batch_no, cycle: m?.cycle?.cycle_no ?? (lastCycleNo(b) || null), on: m?.code ?? b.last_cycle?.machine ?? null });
/** Next cycle number (owner 21-12-2026): backlog batches can have fewer cycle rows than their last cycle no. (P1084: one row, cycle 5). */
export const nextCycleNo = (b: Pick<Batch, 'cycles_done' | 'last_cycle' | 'history_last'> | null | undefined) =>
  (lastCycleNo(b) || (b?.history_last ?? 0)) + 1;   // 0170: a batch that goes on from linked Kodllin cycles 1–3 starts with cycle 4
/** The last cycle a batch finished, by its own number (23-12-2026): what "after cycle N" says; cycles_done only counts the rows (P1080: one row, cycle 6). */
export const lastCycleNo = (b: Pick<Batch, 'cycles_done' | 'last_cycle'> | null | undefined) =>
  Math.max(b?.cycles_done ?? 0, b?.last_cycle?.cycle_no ?? 0);
/** Run no. of a run name on machine `code` in d's month (IST), e.g. DEC02-26 → 2; null for another month or a run named after another machine. */
export function runSeq(code: string, run: string | null | undefined, d = new Date()): number | null {
  const s = (run ?? '').trim().toUpperCase(); if (!s) return null;
  const i = s.lastIndexOf('/'); if (i >= 0 && s.slice(0, i).trim() !== code.toUpperCase()) return null;
  const ist = new Date(d.getTime() + 5.5 * 3_600_000); const yy = String(ist.getUTCFullYear()).slice(2);
  const mt = s.slice(i + 1).trim().match(new RegExp(`^${MON[ist.getUTCMonth()]}\\s*-?\\s*(\\d{1,2})\\s*[-/ ]\\s*(20)?${yy}$`));
  return mt ? Number(mt[1]) : null;
}
/** Another live batch with the same machine + run name (0146 guard; spaces / dashes ignored), from this phone's floor copy. */
export function runTaken(f: Pick<Floor, 'batches' | 'machines'> | null | undefined, code: string, run: string | null | undefined, self?: string | null): Batch | null {
  const key = (mc: string | null | undefined, r: string | null | undefined) => {
    const t = (r ?? '').trim().toUpperCase(); if (!t) return null; const i = t.lastIndexOf('/');
    return `${(i >= 0 ? t.slice(0, i).trim() : mc ?? '').toUpperCase()}|${t.slice(i + 1).replace(/[^A-Z0-9]/g, '')}`;
  };
  const want = key(code, run); if (!want) return null;
  const all = [...(f?.batches ?? []), ...(f?.machines ?? []).flatMap((x) => (x.batch ? [x.batch] : []))];
  return all.find((b) => b.id !== self && !!b.ident_run && key(b.ident_machine, b.ident_run) === want) ?? null;
}
/** Standard run number, e.g. PE01/SEP01-26: run no. = the highest run no. used on that machine this month + 1 (0146; was a count). */
export function suggestRunNo(code: string, runsThisMonth: number, d = new Date()) {
  const ist = new Date(d.getTime() + 5.5 * 3_600_000);
  return `${code}/${MON[ist.getUTCMonth()]}${String(runsThisMonth + 1).padStart(2, '0')}-${String(ist.getUTCFullYear()).slice(2)}`;
}
/** Circle grid cells (1-based row/col) that fall inside the round holder, as on the server. */
/** The grid as the server checks it (0110 batch.load): an n × n grid of seed-size cells, a cell counts if its centre is inside the
 *  holder circle. Old batches were laid out this way: screens that show a saved batch (StartCycle) keep using it. */
export function serverGridCells(seedSize: number, holderSize: number) {
  const n = Math.floor(holderSize / seedSize); const out: { row: number; col: number }[] = [];
  if (!(seedSize >= 1 && holderSize <= 200 && seedSize < holderSize)) return { n: 0, cells: out };
  for (let r = 1; r <= n; r++) for (let c = 1; c <= n; c++) {
    const x = (c - 0.5) * seedSize - holderSize / 2, y = (r - 0.5) * seedSize - holderSize / 2;
    if (Math.sqrt(x * x + y * y) <= holderSize / 2) out.push({ row: r, col: c });
  }
  return { n, cells: out };
}
export interface GridCell { row: number; col: number; /** centre on the moly, mm from its centre (y grows to the front) */ x: number; y: number }
/** Make-a-batch layout (owner 16-12-2026): square seeds of `seedSize` mm on a moly of `diameterMm`, `gapMm` between seeds and
 *  `edgeMarginMm` kept free at the rim. A seed fits only if its farthest corner is inside the circle. Both grid alignments are tried
 *  (a seed on the centre, or four seeds around it) and the one that holds more seeds wins. Rows / cols are given in the server's
 *  grid (serverGridCells: n = floor(diameter / seed), rows and cols 1..n) so batch.load accepts every cell. */
export function gridCells(seedSize: number, diameterMm: number, gapMm = 0.5, edgeMarginMm = 1): { n: number; cells: GridCell[]; pitch: number; radius: number } {
  const s = seedSize, D = diameterMm;
  if (!(s >= 1 && D <= 200 && s < D)) return { n: 0, cells: [], pitch: 0, radius: 0 };
  const R = D / 2 - edgeMarginMm, p = s + gapMm;
  const fits = (x: number, y: number) => Math.hypot(Math.abs(x) + s / 2, Math.abs(y) + s / 2) <= R + 1e-9;
  const K = Math.ceil(R / p) + 1;
  const axis = (even: boolean) => (even ? Array.from({ length: 2 * K }, (_, i) => (i - K + 0.5) * p) : Array.from({ length: 2 * K + 1 }, (_, i) => (i - K) * p));
  const layout = (even: boolean) => { const a = axis(even); const out: { ix: number; iy: number; x: number; y: number }[] = [];
    a.forEach((y, iy) => a.forEach((x, ix) => { if (fits(x, y)) out.push({ ix, iy, x, y }); })); return out; };
  const odd = layout(false), even = layout(true); const best = even.length > odd.length ? even : odd;
  const g = Math.floor(D / s);
  if (!best.length) return { n: g, cells: [], pitch: p, radius: R };
  const lo = Math.min(...best.map((c) => Math.min(c.ix, c.iy))), hi = Math.max(...best.map((c) => Math.max(c.ix, c.iy))); const m = hi - lo + 1;
  // the server's rule for a cell: rows / cols 1..g and the centre of a seed-size cell inside the holder circle
  const serverOk = (r: number, c: number) => r >= 1 && r <= g && c >= 1 && c <= g && Math.hypot((c - 0.5) * s - D / 2, (r - 0.5) * s - D / 2) <= D / 2;
  const offsets = Array.from({ length: Math.max(0, g - m) + 1 }, (_, o) => o).sort((a, b) => Math.abs(a - (g - m) / 2) - Math.abs(b - (g - m) / 2));
  const at = (o: number) => best.map((c) => ({ row: c.iy - lo + 1 + o, col: c.ix - lo + 1 + o, x: c.x, y: c.y }));
  const o = offsets.find((k) => at(k).every((c) => serverOk(c.row, c.col))) ?? offsets[0];
  const cells = at(o).filter((c) => serverOk(c.row, c.col)).sort((a, b) => a.row - b.row || a.col - b.col);
  return { n: g, cells, pitch: p, radius: R };
}
/** Keep placed pieces where they were when the layout changes (seed size, moly): each goes to the same spot if the new grid has it,
 *  else to the nearest free cell. null = no room left for that piece. */
export function fitToGrid(placed: { x: number; y: number }[], cells: GridCell[]): (GridCell | null)[] {
  const free = new Set(cells.map((_, i) => i)); const out: (GridCell | null)[] = placed.map(() => null);
  placed.forEach((p, i) => { const k = cells.findIndex((c, j) => free.has(j) && Math.abs(c.x - p.x) < 0.01 && Math.abs(c.y - p.y) < 0.01);
    if (k >= 0) { out[i] = cells[k]; free.delete(k); } });
  placed.forEach((p, i) => { if (out[i]) return; let best = -1, d = Infinity;
    for (const j of free) { const dj = Math.hypot(cells[j].x - p.x, cells[j].y - p.y); if (dj < d) { d = dj; best = j; } }
    if (best >= 0) { out[i] = cells[best]; free.delete(best); } });
  return out;
}
/** the holder while it is being filled (Make a batch, Correct layout): the places in use with their numbers, each piece on its place with the
 *  number of that place, and the pieces that have no place left */
export function fillHolder<T extends { row: number; col: number; x: number; y: number }>(cells: T[], l: Layout): { slots: (Slot & { cell_no: number })[]; placed: (T & { cell_no: number })[]; overflow: T[] } {
  const slots = numberCells(activeSlots(l)); const fit = fitToGrid(cells, slots) as ((Slot & { cell_no: number }) | null)[];
  return { slots, placed: cells.flatMap((c, i) => (fit[i] ? [{ ...c, ...fit[i]! }] : [])).sort((a, b) => a.cell_no - b.cell_no), overflow: cells.filter((_, i) => !fit[i]) };
}
/** "80*4(F) & 64*4*0.5(G45)" from the picked molies (editable afterwards). */
export function stackingText(ms: Floor['molies']): string {
  return ms.map((m) => {
    const d = Number(m.diameter), t = Number(m.thickness);
    if ((m.kind ?? '').toLowerCase().startsWith('f')) return `${d}*${t}(F)`;
    const g = m.moly_no.match(/\((G\d+)\)/)?.[1] ?? 'G';
    return `${d}*${t}*${m.button ?? ''}(${g})`;
  }).join(' & ');
}

/** Auto layout for a batch: lowest pieces in the centre, highest at the edge (physical gridCells layout). Cells are then numbered
 *  top to bottom, left to right (row, then column; 1..n, no gaps), so height entry walks the moly row by row (owner 21-12-2026; was
 *  centre-out). `within`: the places in use (0153: the rows set by hand); without it, the best fit. Returns null if there are more pieces than cells. */
export function autoArrange<P extends { height: number | null }>(pieces: P[], seedSize: number, diameterMm: number, within?: GridCell[]): (P & GridCell & { cell_no: number })[] | null {
  const cells = within ?? gridCells(seedSize, diameterMm).cells;
  if (!cells.length || pieces.length > cells.length) return null;
  const order = [...cells].sort((a, b) => (a.x ** 2 + a.y ** 2) - (b.x ** 2 + b.y ** 2) || a.row - b.row || a.col - b.col);   // true distance from the centre (mm)
  const byHeight = [...pieces].sort((a, b) => (a.height ?? 0) - (b.height ?? 0));
  return byHeight.map((p, i) => ({ ...p, row: order[i].row, col: order[i].col, x: order[i].x, y: order[i].y }))
    .sort((a, b) => a.row - b.row || a.col - b.col).map((c, idx) => ({ ...c, cell_no: idx + 1 }));
}

/** Running hours like the sheet: 244:32 */
export const hhmm = (h: number | null | undefined) => {
  if (h == null || !Number.isFinite(h)) return '—';
  const mins = Math.max(0, Math.round(h * 60));   // 7.7 h → 7:42 (never a minute lost to float rounding)
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
};
/** Sheet time "03:56" → the latest moment at or before now with that clock time (today, or yesterday if it would be in the future). */
export function sheetTime(hm: string, now = new Date()): Date | null {
  const m = hm.match(/^(\d{1,2}):(\d{2})$/); if (!m) return null;
  const d = new Date(now); d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() > now.getTime() + 60_000) d.setDate(d.getDate() - 1);
  return d;
}
