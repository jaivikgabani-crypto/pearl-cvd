'use client';
// Live telemetry on the phone (0187, owner 28-12-2026). One small rpc for every machine that sends data; a site without the
// pilot gets [] and no screen changes. Rules here are pure (tests/telemetry.test.ts).
import { useEffect, useState } from 'react';
import { useReload } from './answer';
import { supabase } from './supabase';

export interface TelAlarm { at: string; message: string; cleared: boolean }
export interface Live {
  machine_id: string; code: string; sample_at: string | null; received_at: string; server_now?: string;
  temperature_c: number | null; fp_w: number | null; rp_w: number | null; pres_chamber_torr: number | null; pres_plenum_torr: number | null; tpr270_torr: number | null;
  h2: number | null; ch4: number | null; n2: number | null; co2: number | null; ar: number | null; rotary_pump: string | null;
  valves: Record<string, unknown> | null; water: Record<string, number | string> | null; cda_bar: number | null;
  active_alarm: string | null; alarm_at: string | null; alarms: TelAlarm[];
}

export const FRESH_MIN = 10;
/** minutes since the reading was taken on the machine (never negative); null = only alarms have come so far */
export const ageMin = (l: Pick<Live, 'sample_at'> | null | undefined, now: number) => (l?.sample_at ? Math.max(0, Math.floor((now - Date.parse(l.sample_at)) / 60_000)) : null);
export const isFresh = (l: Live | null | undefined, now: number) => { const a = ageMin(l, now); return a !== null && a < FRESH_MIN; };
export const agoText = (min: number) => (min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 2880 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} days ago`);

const round = (v: number | null, dp: number) => (v === null || v === undefined ? null : Number(Number(v).toFixed(dp)));
/** Reading-form boxes the live values can fill, by field key. Power is the form's own unit, W (never kW). Set points and moly
 *  values are not in the machine's log. Empty when the data is not fresh. */
export function autofill(l: Live | null | undefined, now: number, type: 'hourly' | 'pre_process'): Record<string, string> {
  if (!l || !isFresh(l, now)) return {};
  const v: Record<string, number | null> = { temp: round(l.temperature_c, 0), power: round(l.fp_w, 0), ref_power: round(l.rp_w, 0),
    chamber: round(l.pres_chamber_torr, 2), plenum: round(l.pres_plenum_torr, 2), h2: round(l.h2, 0) };
  // the vacuum before a start: only a gauge value that is plainly a vacuum (under 1 Torr)
  if (type === 'pre_process' && l.tpr270_torr !== null && l.tpr270_torr > 0 && l.tpr270_torr < 1) v.m_torr = round(l.tpr270_torr * 1000, 1);
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && Number.isFinite(x)).map(([k, x]) => [k, String(x)]));
}

/** an alarm about cooling, temperatures or compressed air: the health section opens and is marked */
export const healthAlarm = (message: string | null | undefined) => !!message && /water|flow|temp|chiller|\bcda\b|\bair\b/i.test(message);
/** a valve / pump value as on (true), off (false) or unknown (null) */
export function isOn(v: unknown): boolean | null {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '') return null;
  if (/^(on|open|true|run|running)$/.test(s) || Number(s) > 0) return true;
  return /^(off|close|closed|false|stop|stopped)$/.test(s) || Number(s) === 0 ? false : null;
}

/** alarms still on, for the desk alerts: only from a PC heard in the last day */
export const activeAlarms = (list: Live[] | null | undefined, now: number) =>
  (list ?? []).filter((l) => l.active_alarm && l.alarm_at && now - Date.parse(l.received_at) < 864e5)
    .map((l) => ({ code: l.code, message: l.active_alarm!, at: l.alarm_at!, heard: l.received_at }));

/** all live rows, asked again every minute while the screen is on; `now` follows the server's clock (a phone's clock can be wrong).
 *  `who` = the person signed in: what the server sends depends on them (gases: Owner only) and phones are shared, so the kept copy is theirs. */
export function useTelemetry(who: string | null | undefined): { list: Live[]; now: number } {
  const on = !!who;
  const { data, reload } = useReload<Live[]>(on ? `telemetry_live:${who}` : null, () => supabase().rpc('telemetry_live'));
  const [tick, setTick] = useState(() => Date.now()); const [skew, setSkew] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (document.visibilityState !== 'visible') return; setTick(Date.now()); void reload(); }, 60_000);
    return () => clearInterval(t);
  }, [on, reload]);
  // a kept copy says an old time: only a fresh answer (under 10 min apart from this phone) is a clock correction
  const server = data?.[0]?.server_now;
  useEffect(() => { if (!server) return; const d = Date.parse(server) - Date.now(); setSkew(Math.abs(d) < 600_000 ? d : 0); }, [server]);
  return { list: on && Array.isArray(data) ? data : [], now: tick + skew };
}
