'use client';
// Owner Command Center (owner 20-12-2026, Phase 6, no migration): 30-sec exception triage, reactor heat grid, plant economics.
// Pure rules here (unit-tested in tests/command.test.ts); screens only draw. Online-only reads, Owner strictly read-only.
import { useEffect, useState } from 'react';
import { type Machine, hoursSince, readingAge } from './floor';
import { rpPct } from './runInsight';
import { supabase } from './supabase';

/** alert limits (owner 20-12-2026) */
export const LIMIT = { readingGapH: 6, idleH: 4, stationH: 48, handoverH: 3, rpAmber: 2, rpRed: 5 } as const;
/** reactor rating: 6 kW PE01/PE03, 10 kW PE25, 12 kW all others (owner 20-12-2026) */
export const reactorKw = (code: string) => (code === 'PE01' || code === 'PE03' ? 6 : code === 'PE25' ? 10 : 12);

export type Level = 'red' | 'amber';
export interface Alert { level: Level; key: string; title: string; sub: string; href: string }
type Job = { id: string; issued_at: string; name: string };
type Hand = { id: string; sent_at: string; ref_no: string | null; to: string | null; kind: string };

const h0 = (h: number) => `${Math.round(h)} h`;
/** every Red / Amber exception on the floor, Red first */
export function reactorAlerts(ms: Machine[], now: number, o: { laser?: Job[]; polish?: Job[]; handovers?: Hand[] } = {}): Alert[] {
  const out: Alert[] = [];
  for (const m of ms) {
    const href = `/machine?code=${m.code}`;
    if (m.state === 'down') { out.push({ level: 'red', key: `${m.code}-down`, title: `${m.code} down`, sub: m.down_reason ?? 'In maintenance', href }); continue; }
    if (m.state === 'operational' && !m.cycle?.shutdown_at) {
      const { h } = readingAge(m, now);
      if (h == null || h > LIMIT.readingGapH) out.push({ level: h != null && h > 2 * LIMIT.readingGapH ? 'red' : 'amber', key: `${m.code}-gap`, title: `${m.code} no reading ${h == null ? 'yet' : `for ${h0(h)}`}`, sub: `Limit ${LIMIT.readingGapH} h`, href });
      const rp = rpPct(m.last_reading as never);
      if (rp != null && rp > LIMIT.rpAmber) out.push({ level: rp > LIMIT.rpRed ? 'red' : 'amber', key: `${m.code}-rp`, title: `${m.code} reflected power ${rp.toFixed(1)}%`, sub: 'RP% of forward power', href });
    }
    const def = m.cycle?.latest_defect; const n = def ? Object.values(def.defects ?? {}).reduce((a, b) => a + (Number(b) || 0), 0) : 0;
    if (m.state === 'operational' && (n > 0 || def?.events?.length))
      out.push({ level: 'red', key: `${m.code}-def`, title: `${m.code} ⚠ active defect`, sub: Object.entries(def!.defects ?? {}).filter(([, v]) => Number(v) > 0).map(([k, v]) => `${k} ${v}`).concat(def!.events ?? []).join(' · ') || 'Defect reported', href });
    if (m.state !== 'operational') { const idle = hoursSince(m.since, now) ?? 0;
      if (idle > LIMIT.idleH) out.push({ level: 'amber', key: `${m.code}-idle`, title: `${m.code} idle ${h0(idle)}`, sub: `Turnaround over ${LIMIT.idleH} h`, href }); }
  }
  for (const [st, list] of [['Laser', o.laser], ['Polish', o.polish]] as const)
    for (const j of list ?? []) { const h = hoursSince(j.issued_at, now) ?? 0;
      if (h > LIMIT.stationH) out.push({ level: 'red', key: `${st}-${j.id}`, title: `${st} overdue ${h0(h)}`, sub: j.name, href: `/${st.toLowerCase()}` }); }
  for (const x of o.handovers ?? []) { const h = hoursSince(x.sent_at, now) ?? 0;
    if (h > LIMIT.handoverH) out.push({ level: 'amber', key: `h-${x.id}`, title: `Handover waiting ${h0(h)}`, sub: `${x.ref_no ?? x.kind} · for ${x.to ?? 'receiver'} PIN`, href: `/receive?h=${x.id}` }); }
  return out.sort((a, b) => Number(a.level === 'amber') - Number(b.level === 'amber'));
}

/** heat grid tile colour: red (down / red alert) → amber → idle → green (growing fine) */
export type Heat = 'red' | 'amber' | 'idle' | 'green';
export const HEAT_ORDER: Heat[] = ['red', 'amber', 'idle', 'green'];
export function heatOf(m: Machine, alerts: Alert[]): Heat {
  const mine = alerts.filter((a) => a.key.startsWith(`${m.code}-`));
  return mine.some((a) => a.level === 'red') ? 'red' : mine.length ? 'amber' : m.state === 'operational' ? 'green' : 'idle';
}

/** a finished cycle as the economics and baselines read it */
export interface CycleRow { id: string; machine_id: string; batch_id: string; cycle_no?: number; run_no?: string | null; start_at: string | null; end_at: string | null;
  run_hours: number | null; avg_growth_rate: number | null; net_weight: number | null; weight_entering: number | null; output_weight: number | null }
const n = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
/** active deposition hours: run_hours (= Σ methane segments since 0130), else end − start */
export const depHours = (c: CycleRow) => n(c.run_hours) ?? (c.start_at && c.end_at ? (Date.parse(c.end_at) - Date.parse(c.start_at)) / 3_600_000 : null);
/** carats grown in the cycle */
export const gainCt = (c: CycleRow) => n(c.net_weight) ?? (n(c.output_weight) != null && n(c.weight_entering) != null ? n(c.output_weight)! - n(c.weight_entering)! : null);
const mean = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
/** a machine's last-10-run growth baseline (µm/h), the run itself left out */
export const baseline = (rows: CycleRow[], machineId: string, skip?: string) =>
  mean(rows.filter((c) => c.machine_id === machineId && c.id !== skip && n(c.avg_growth_rate)).slice(0, 10).map((c) => n(c.avg_growth_rate)));

export interface Board { code: string; runs: number; ctHr: number | null; umH: number | null; util: number | null; turnH: number | null; kwhCt: number | null; rsCt: number | null; ct: number; depH: number }
/** reactor leaderboard over `days` (rows newest first; may start before the window for turnaround), best ct/hr first */
export function leaderboard(rows: CycleRow[], codeOf: (id: string) => string | undefined, o: { days: number; tariff: number; now: number; skip?: Set<string> }): Board[] {
  const since = o.now - o.days * 864e5; const by = new Map<string, CycleRow[]>();
  for (const c of rows) if (!o.skip?.has(c.batch_id)) by.set(c.machine_id, [...(by.get(c.machine_id) ?? []), c]);
  const out: Board[] = [];
  for (const [mid, list] of by) {
    const code = codeOf(mid); if (!code) continue;
    const asc = [...list].sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));
    const inWin = asc.filter((c) => c.end_at && Date.parse(c.end_at) >= since); if (!inWin.length) continue;
    const depH = inWin.reduce((a, c) => a + (depHours(c) ?? 0), 0); const ct = inWin.reduce((a, c) => a + (gainCt(c) ?? 0), 0);
    const gaps = inWin.map((c) => { const k = asc.indexOf(c); const p = asc[k - 1]; return p?.end_at && c.start_at ? (Date.parse(c.start_at) - Date.parse(p.end_at)) / 3_600_000 : null; }).filter((g) => g != null && g >= 0);
    const kwh = reactorKw(code) * depH;
    out.push({ code, runs: inWin.length, ct, depH, ctHr: depH ? ct / depH : null, umH: mean(inWin.map((c) => n(c.avg_growth_rate))), util: (depH / (o.days * 24)) * 100,
      turnH: mean(gaps), kwhCt: ct > 0 ? kwh / ct : null, rsCt: ct > 0 ? (kwh / ct) * o.tariff : null });
  }
  return out.sort((a, b) => (b.ctHr ?? -1) - (a.ctHr ?? -1));
}

/** DEF (white) vs Brown vs other colour mix of finished pieces, by carats */
export function colourMix(pieces: { weight: number | null; color_id: string | null }[], colors: { id: string; code: string }[]) {
  const code = new Map(colors.map((c) => [c.id, c.code.toUpperCase()])); const t = { def: 0, brown: 0, other: 0 };
  for (const p of pieces) { const c = code.get(p.color_id ?? '') ?? ''; const w = n(p.weight) ?? 0; if (c === 'WHITE' || c === 'DEF') t.def += w; else if (c === 'BROWN') t.brown += w; else t.other += w; }
  return t;
}

/** run summary for WhatsApp (plain text, one fact a line) */
export function whatsappText(r: { machine: string; run: string | null; cycle: number; hours: number | null; umH: number | null; base: number | null; ctHr: number | null; gain: number | null; spread: number | null; pieces: number | null }) {
  const f = (v: number | null, d: number, u: string) => (v == null ? '—' : `${v.toFixed(d)}${u}`);
  return [`*${r.machine}${r.run ? ` · ${r.run}` : ''}* · cycle ${r.cycle}`,
    `Growth: ${f(r.umH, 1, ' µm/h')}${r.base != null ? ` (last 10 avg ${r.base.toFixed(1)})` : ''}`,
    `Carats: ${f(r.gain, 2, ' ct')} · ${f(r.ctHr, 3, ' ct/hr')}`,
    `Deposition: ${f(r.hours, 1, ' h')}`, `Height spread: ${f(r.spread, 2, ' mm')} (max − min)`, r.pieces != null ? `Pieces: ${r.pieces}` : null].filter(Boolean).join('\n');
}

const COLS = 'id, machine_id, batch_id, cycle_no, run_no, start_at, end_at, run_hours, avg_growth_rate, net_weight, weight_entering, output_weight';
let memo: { at: number; days: number; rows: CycleRow[] } | null = null;
/** finished cycles of the last `days` (+ a week for turnaround), newest first; one shared read a minute (online only) */
export function useCycles(days = 30): CycleRow[] | null {
  const [rows, setRows] = useState<CycleRow[] | null>(memo && memo.days >= days ? memo.rows : null);
  useEffect(() => {
    if (memo && memo.days >= days && Date.now() - memo.at < 60_000) return; let live = true;
    void supabase().from('cycles').select(COLS).eq('status', 'completed').is('deleted_at', null)
      .gte('end_at', new Date(Date.now() - (days + 7) * 864e5).toISOString()).order('end_at', { ascending: false }).limit(2000)
      .then(({ data }) => { if (!live || !data) return; memo = { at: Date.now(), days, rows: data as CycleRow[] }; setRows(memo.rows); });
    return () => { live = false; };
  }, [days]);
  return rows;
}
