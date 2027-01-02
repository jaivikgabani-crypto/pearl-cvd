'use client';
// Live telemetry on the phone (0187, owner 28-12-2026). One small rpc for every machine that sends data; a site without the
// pilot gets [] and no screen changes. Rules here are pure (tests/telemetry.test.ts).
import { useEffect, useState } from 'react';
import type { Category } from './alarmRules';
import type { PlcHours } from './runSignal';
import { useReload } from './answer';
import { isOpen, SEALED_GASES, useLockState, useRecipesHidden } from './recipeLock';
import { supabase } from './supabase';

export interface AlarmNow { label: string; category: Category; since: string }
export interface Episode { label: string; category: Category; started_at: string; cleared_at: string | null; idle: boolean }
export interface AlarmHistory { episodes: Episode[]; top: { label: string; n: number }[] }
/** one row of the Admin / Owner desk (telemetry_desk: the rules for getting there are in SQL) */
export interface DeskAlarm { machine_id: string; code: string; category: Category; label: string; more: number; minutes: number | null; count: number | null; window_min: number | null }
export interface Live {
  machine_id: string; code: string; sample_at: string | null; received_at: string; server_now?: string;
  temperature_c: number | null; fp_w: number | null; rp_w: number | null; pres_chamber_torr: number | null; pres_plenum_torr: number | null; tpr270_torr: number | null;
  h2: number | null; ch4: number | null; n2: number | null; co2: number | null; ar: number | null; rotary_pump: string | null;
  valves: Record<string, unknown> | null; water: Record<string, number | string> | null; cda_bar: number | null;
  /** the running cycle's hours from the machine's log (0200); null = not covered, the Start / Stop times count */ run_hours?: (PlcHours & { cycle_id: string }) | null;
  alarms_now: AlarmNow[]; /** the batch's recipe, unlocked Owner only */ recipe: string | null;
  /** the .rcp the reactor PC matched (0198), everyone; null / missing = none */ detected_recipe?: string | null;
  /** set points (sccm): H2 for everyone, the rest null unless an unlocked Owner */ h2_sp?: number | null; ch4_sp?: number | null; n2_sp?: number | null; co2_sp?: number | null; ar_sp?: number | null;
  /** how far each gas is from its set point, worked out in SQL: everyone */ gas_check?: Partial<Record<Gas, GasCheck>> | null;
}
export const GASES = [['h2', 'H2'], ['ch4', 'CH4'], ['n2', 'N2'], ['co2', 'CO2'], ['ar', 'Ar']] as const;
export type Gas = (typeof GASES)[number][0];
export interface GasCheck { diff?: number | null; status: 'ok' | 'drift' | 'alert' | 'off' }
const GAS_WORD = { ok: 'OK', drift: 'Drift', alert: 'Alert', off: 'Off' } as const;
export const GAS_TONE = { ok: 'green', drift: 'amber', alert: 'red', off: 'neutral' } as const;
/** "CH4 Drift +4.2%"; "CO2 Alert, flowing" = gas where the set point is 0 */
export function gasText(name: string, c: GasCheck): string {
  const d = c.diff;
  if (d === null || d === undefined) return `${name} ${GAS_WORD[c.status]}${c.status === 'alert' ? ', flowing' : ''}`;
  return `${name} ${GAS_WORD[c.status]} ${d > 0 ? '+' : ''}${d}%`;
}
/** the gas pills, in H2 · CH4 · N2 · CO2 · Ar order. A gas that is off (set point 0, nothing flowing) never shows. */
export const gasChecks = (l: Pick<Live, 'gas_check'>) => GASES.flatMap(([k, name]) => { const c = l.gas_check?.[k]; return c && c.status !== 'off' ? [{ key: k, status: c.status, text: gasText(name, c), tone: GAS_TONE[c.status] }] : []; });
/** the board tile (owner 29-12-2026): alerts only, so a healthy machine stays clean */
export const gasAlerts = (l: Pick<Live, 'gas_check'>) => gasChecks(l).filter((g) => g.status === 'alert');

/** a live row for a locked Owner (owner 31-12-2026): no recipe name and no CH4 / N2 / CO2 / Ar check; H2 stays. The server sends
 *  both to every role (0198), so the lock takes them off here. */
export const lockedLive = (l: Live): Live => ({ ...l, detected_recipe: null,
  gas_check: l.gas_check && Object.fromEntries(Object.entries(l.gas_check).filter(([g]) => !(SEALED_GASES as readonly string[]).includes(g))) });

/** the PLC hours of this cycle, when the machine's log covers it */
export const plcOf = (list: Pick<Live, 'run_hours'>[], cycleId: string | null | undefined): PlcHours | null => (cycleId && list.find((x) => x.run_hours?.cycle_id === cycleId)?.run_hours) || null;
export const FRESH_MIN = 10;
/** minutes since the reading was taken on the machine (never negative); null = only alarms have come so far */
export const ageMin = (l: Pick<Live, 'sample_at'> | null | undefined, now: number) => (l?.sample_at ? Math.max(0, Math.floor((now - Date.parse(l.sample_at)) / 60_000)) : null);
export const isFresh = (l: Live | null | undefined, now: number) => { const a = ageMin(l, now); return a !== null && a < FRESH_MIN; };
export const agoText = (min: number) => (min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 2880 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} days ago`);

const round = (v: number | null, dp: number) => (v === null || v === undefined ? null : Number(Number(v).toFixed(dp)));
/** Reading-form boxes the live values can fill, by field key. Power is the form's own unit, W (never kW). The chamber and
 *  plenum set points only when the PLC is heard (else they carry on from the last reading); moly values never. Empty when the data is not fresh. */
export function autofill(l: Live | null | undefined, now: number, type: 'hourly' | 'pre_process'): Record<string, string> {
  if (!l || !isFresh(l, now)) return {};
  const v: Record<string, number | null> = { temp: round(l.temperature_c, 0), power: round(l.fp_w, 0), ref_power: round(l.rp_w, 0),
    chamber: round(l.pres_chamber_torr, 2), plenum: round(l.pres_plenum_torr, 2), h2: round(l.h2, 0),
    chamber_set: round(waterNum(l, 'pres_chamber_sp'), 2), plenum_set: round(waterNum(l, 'pres_plenum_sp'), 2) };
  // the vacuum before a start: only a gauge value that is plainly a vacuum (under 1 Torr)
  if (type === 'pre_process' && l.tpr270_torr !== null && l.tpr270_torr > 0 && l.tpr270_torr < 1) v.m_torr = round(l.tpr270_torr * 1000, 1);
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && Number.isFinite(x)).map(([k, x]) => [k, String(x)]));
}

/** a number the PLC gave, kept with the water values; null = not heard */
export const waterNum = (l: Pick<Live, 'water'>, key: string): number | null => { const v = l.water?.[key]; return v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v); };
/** the gas supply at the inlet, PSIA, with LabVIEW's own limits (CH4 at 204 = HI); empty = the PLC is not heard */
export const INLETS = [['h2', 'H2', 20, 75], ['ch4', 'CH4', 20, 75], ['n2', 'N2', 20, 75], ['co2', 'CO2', 20, 75], ['ar', 'Ar', 0, 75]] as const;
export const inlets = (l: Pick<Live, 'water'>) => INLETS.flatMap(([k, name, lo, hi]) => { const v = waterNum(l, `${k}_inlet_psia`);
  return v === null ? [] : [{ key: k, name, value: v, flag: v > hi ? 'HI' as const : v < lo ? 'LO' as const : null }]; });

/** an alarm about cooling or compressed air: the health section opens and is marked */
export const healthAlarm = (on: Pick<AlarmNow, 'label' | 'category'>[]) => on.some((a) => a.category === 'cooling' || a.label === 'CDA Air Low');
export const minutesText = (min: number) => (min < 1 ? 'under 1 min' : min < 60 ? `${min} min` : min < 2880 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${Math.floor(min / 1440)} days`);
/** "Active 18 min · 4x in 45 min" */
export const deskText = (d: DeskAlarm) => [d.minutes !== null ? `Active ${minutesText(d.minutes)}` : null, d.count ? `${d.count}x in ${d.window_min} min` : null, d.more ? `+${d.more} more` : null].filter(Boolean).join(' · ');
/** a valve / pump value as on (true), off (false) or unknown (null) */
export function isOn(v: unknown): boolean | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '') return null;
  if (/^(on|open|true|run|running)$/.test(s) || Number(s) > 0) return true;
  return /^(off|close|closed|false|stop|stopped)$/.test(s) || Number(s) === 0 ? false : null;
}

/** the desk's machine alarms, asked every minute while the screen is on. `who` = an Admin or the Owner; anyone else passes null. */
export function useAlarmDesk(who: string | null | undefined): { rows: DeskAlarm[]; ack: (d: DeskAlarm) => void } {
  const on = !!who;
  const { data, reload } = useReload<DeskAlarm[]>(on ? `telemetry_desk:${who}` : null, () => supabase().rpc('telemetry_desk'));
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void reload(); }, 60_000);
    return () => clearInterval(t);
  }, [on, reload]);
  const ack = (d: DeskAlarm) => { void supabase().rpc('telemetry_alarm_ack', { p_machine: d.machine_id, p_category: d.category }).then(() => reload()); };
  return { rows: on && Array.isArray(data) ? data : [], ack };
}

/** all live rows, asked again every minute while the screen is on; `now` follows the server's clock (a phone's clock can be wrong).
 *  `who` = the person signed in: what the server sends depends on them (gases: Owner only) and phones are shared, so the kept copy is theirs. */
export function useTelemetry(who: string | null | undefined): { list: Live[]; now: number } {
  const on = !!who;
  useLockState(who);   // an unlock or a lock asks again: the server sends more, or less
  const hidden = useRecipesHidden();
  const { data, reload } = useReload<Live[]>(on ? `telemetry_live:${who}${isOpen(who) ? ':open' : ''}` : null, () => supabase().rpc('telemetry_live'));
  const [tick, setTick] = useState(() => Date.now()); const [skew, setSkew] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (document.visibilityState !== 'visible') return; setTick(Date.now()); void reload(); }, 60_000);
    return () => clearInterval(t);
  }, [on, reload]);
  // a kept copy says an old time: only a fresh answer (under 10 min apart from this phone) is a clock correction
  const server = data?.[0]?.server_now;
  useEffect(() => { if (!server) return; const d = Date.parse(server) - Date.now(); setSkew(Math.abs(d) < 600_000 ? d : 0); }, [server]);
  return { list: on && Array.isArray(data) ? (hidden ? data.map(lockedLive) : data) : [], now: tick + skew };
}
