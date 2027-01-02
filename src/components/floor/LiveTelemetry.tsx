'use client';
// Live telemetry card on a machine page (0187, owner 28-12-2026). Read only. A machine that sends nothing shows nothing at all.
// Four numbers always, the rest folded under "Machine health & utilities". A red banner only while an alarm is firing; past ones
// in the folded "Alarm history", asked for when opened. The detected .rcp and each gas's % from its set point (0198): everyone.
// CH4 / N2 / CO2 / Ar numbers and the batch's recipe: an unlocked Owner only (0193; the server sends neither to anyone else).
// Heard from the PLC (collector's passive capture): chamber / plenum set, and the gas inlet pressures, everyone, red when out of
// LabVIEW's limits.
import { useState } from 'react';
import RecipeCheck from '@/components/floor/RecipeCheck';
import { Pill } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { useRecipesHidden } from '@/lib/recipeLock';
import { useSession } from '@/lib/session';
import { CATEGORY_WORD } from '@/lib/alarmRules';
import { agoText, ageMin, type AlarmHistory, GASES, healthAlarm, inlets, isFresh, isOn, type Live, minutesText, useTelemetry, waterNum } from '@/lib/telemetry';
import { supabase } from '@/lib/supabase';

const fmt = (v: number | string | null | undefined, dp = 0) => (v === null || v === undefined || v === '' ? '—' : Number.isNaN(Number(v)) ? String(v) : String(Number(Number(v).toFixed(dp))));
const at = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const lasted = (from: string, to: number) => minutesText(Math.max(0, Math.floor((to - Date.parse(from)) / 60_000)));

export default function LiveTelemetry({ machineId }: { machineId: string }) {
  const { person, boot } = useSession(); const { list, now } = useTelemetry(person?.personId);
  const hidden = useRecipesHidden();
  const l = list.find((x) => x.machine_id === machineId);
  return l ? <LiveCard l={l} now={now} owner={isOwner(person, boot) && !hidden} /> : null;
}

/** one of the four core numbers */
function Core({ label, value, unit, sub, more }: { label: string; value: string; unit: string; sub?: string; more?: string }) {
  return <div className="rounded-xl bg-slate-500/5 px-3 py-2"><dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-2xl font-semibold tabular-nums text-slate-900">{value}{value !== '—' && <span className="ml-1 text-xs font-normal text-slate-500">{unit}</span>}</dd>
    {sub && <dd className="text-xs tabular-nums text-slate-600">{sub}</dd>}
    {more && <dd className="text-xs tabular-nums text-slate-600">{more}</dd>}</div>;
}
const Small = ({ label, value }: { label: string; value: string }) => <div><dt className="text-[11px] leading-tight text-slate-500">{label}</dt><dd className="font-semibold tabular-nums text-slate-900">{value}</dd></div>;
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <div><p className="mb-1 text-xs font-semibold text-slate-500">{title}</p>{children}</div>;
const pair = (a: unknown, b: unknown) => `${fmt(a as number, 1)}° → ${fmt(b as number, 1)}°`;

export function LiveCard({ l, now, owner }: { l: Live; now: number; owner: boolean }) {
  const [history, setHistory] = useState<AlarmHistory | null>(null); const [past, setPast] = useState(false);
  const on = l.alarms_now ?? [];
  const age = ageMin(l, now), live = isFresh(l, now), w = l.water ?? {}, psia = inlets(l), bad = psia.filter((g) => g.flag), sick = healthAlarm(on) || bad.length > 0, pump = isOn(l.rotary_pump);
  const [open, setOpen] = useState<boolean | null>(null); const shown = open ?? sick;
  const openPast = async () => { setPast(!past); if (past) return;
    const { data } = await supabase().rpc('telemetry_alarm_history', { p_machine: l.machine_id, p_limit: 50 });
    if (data) setHistory(data as AlarmHistory); };
  return (
    <section aria-label="Live telemetry" className="surface space-y-3 rounded-2xl p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="sr-only">Live from the machine</h2>
        <Pill tone={live ? 'green' : 'amber'}>{age === null ? 'No readings yet' : `${live ? 'Live' : 'Stale'} · ${agoText(age)}`}</Pill>
      </div>
      {on.length > 0 && <div role="alert" className="rounded-xl bg-red-500/10 px-3 py-2 ring-1 ring-inset ring-red-500/40">
        {on.map((a) => <p key={a.label} className="flex justify-between gap-2 text-sm font-semibold text-red-800"><span>⚠ {a.label}</span><span className="shrink-0 tabular-nums">{lasted(a.since, now)}</span></p>)}
      </div>}
      {/* a stale card stays readable but is dimmed: these are old values */}
      {age !== null && <div className={`space-y-3 ${live ? '' : 'opacity-60'}`}>
        <dl className="grid grid-cols-2 gap-2">
          <Core label="Temp" value={fmt(l.temperature_c)} unit="°C" />
          <Core label="Power" value={fmt(l.fp_w)} unit="W" sub={`RP ${fmt(l.rp_w)} W`} />
          <Core label="Pressure" value={fmt(l.pres_chamber_torr, 2)} unit="Torr" sub={`Plenum ${fmt(l.pres_plenum_torr, 2)} Torr`}
            more={waterNum(l, 'pres_chamber_sp') === null ? undefined : `Set ${fmt(waterNum(l, 'pres_chamber_sp'), 2)} · Plenum set ${fmt(waterNum(l, 'pres_plenum_sp'), 2)}`} />
          <Core label="H2" value={fmt(l.h2, 1)} unit="sccm" sub={`TPR270 ${fmt(l.tpr270_torr, 4)}`} />
        </dl>
        <RecipeCheck l={l} />
        {owner && <dl aria-label="Gases and recipe" className="flex flex-wrap gap-1.5">
          {GASES.map(([k, name]) => { const sp = l[`${k}_sp`];
            return <div key={k} className="flex items-baseline gap-1.5 rounded-full bg-slate-500/10 px-3 py-1"><dt className="text-xs text-slate-500">{name}</dt>
              <dd className="text-sm font-semibold tabular-nums text-slate-900">{fmt(l[k], 2)}{sp !== null && sp !== undefined && <span className="ml-1 text-xs font-normal text-slate-500">set {fmt(sp, 2)}</span>}</dd></div>; })}
          {l.recipe && <div className="flex items-baseline gap-1.5 rounded-full bg-slate-500/10 px-3 py-1"><dt className="text-xs text-slate-500">Batch recipe</dt><dd className="text-sm font-semibold text-slate-900">{l.recipe}</dd></div>}
        </dl>}
        <div className={`rounded-xl ring-1 ring-inset ${sick ? 'bg-red-500/5 ring-red-500/40' : 'ring-slate-500/15'}`}>
          <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className={`flex min-h-11 w-full items-center justify-between px-3 text-left text-sm font-semibold ${sick ? 'text-red-800' : 'text-slate-700'}`}>
            <span>Machine health &amp; utilities{sick ? ' · check' : ''}</span><span aria-hidden>{shown ? '▴' : '▾'}</span></button>
          {shown && <div className="space-y-3 px-3 pb-3">
            {psia.length > 0 && <Group title="Gas inlet pressure (PSIA)"><ul aria-label="Gas inlet pressures" className="flex flex-wrap gap-1.5">
              {psia.map((g) => <li key={g.key} className={`rounded-full px-3 py-1 text-sm font-semibold tabular-nums ${g.flag ? 'bg-red-500/10 text-red-800 ring-1 ring-inset ring-red-500/40' : 'bg-slate-500/10 text-slate-900'}`}>
                <span className={`mr-1 text-xs font-normal ${g.flag ? 'text-red-800' : 'text-slate-500'}`}>{g.name}</span>{fmt(g.value, 1)}{g.flag && ` ${g.flag}`}</li>)}</ul></Group>}
            <Group title="Cooling flows"><dl className="grid grid-cols-3 gap-2">
              <Small label="Chamber water" value={fmt(w.chamber_flow, 1)} /><Small label="Stage water" value={fmt(w.stage_flow, 1)} /><Small label="MW water" value={fmt(w.mw_flow, 1)} /></dl></Group>
            <Group title="Cooling temps"><dl className="grid grid-cols-2 gap-2">
              <Small label="Stage out" value={`${fmt(w.stage_out_c, 1)}°`} /><Small label="MW head" value={`${fmt(w.mw_head_c, 1)}°`} />
              <Small label="MW head in → out" value={pair(w.mw_head_in_c, w.mw_head_out_c)} /><Small label="MW CPU in → out" value={pair(w.cpu_in_c, w.cpu_out_c)} /></dl></Group>
            <Group title="Utilities & valves">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <span className="text-slate-600">CDA air <b className="tabular-nums text-slate-900">{fmt(l.cda_bar, 2)}</b> bar</span>
                <span className="flex items-center gap-1.5 text-slate-600">Rotary pump <Pill tone={pump ? 'green' : 'neutral'}>{pump === null ? fmt(l.rotary_pump) : pump ? 'On' : 'Off'}</Pill></span>
              </div>
              <ul aria-label="Valves: filled is open, hollow is closed" className="mt-2 grid grid-cols-9 gap-1">
                {Array.from({ length: 9 }, (_, i) => `V${i + 1}`).map((k) => { const v = isOn(l.valves?.[k]);
                  return <li key={k} aria-label={`${k} ${v === null ? 'unknown' : v ? 'open' : 'closed'}`} className={`rounded-full py-1 text-center text-[11px] font-semibold ${v ? 'ui-solid' : v === false ? 'text-slate-600 ring-1 ring-inset ring-slate-400' : 'text-slate-500'}`}>{k}</li>; })}
              </ul>
            </Group>
          </div>}
        </div>
      </div>}
      <div>
        <button type="button" aria-expanded={past} onClick={() => void openPast()} className="flex min-h-11 w-full items-center justify-between px-3 text-left text-sm font-semibold text-slate-700">
          <span>Alarm history</span><span aria-hidden>{past ? '▴' : '▾'}</span></button>
        {past && <div className="space-y-2 px-3 text-sm">
          {!history && <p className="text-slate-500">Loading…</p>}
          {history && history.top.length > 0 && <p className="text-slate-700">Top recurring (7d): {history.top.map((t) => `${t.label} ×${t.n}`).join(' · ')}</p>}
          {history && !history.episodes.length && <p className="text-slate-500">No alarms recorded.</p>}
          {history && <ol className="space-y-2 border-l border-slate-500/20 pl-3">{history.episodes.map((e) => <li key={`${e.label}-${e.started_at}`} className="relative">
            <span aria-hidden className={`absolute -left-[15.5px] top-1.5 h-1.5 w-1.5 rounded-full ${e.cleared_at ? 'bg-emerald-500' : e.idle ? 'bg-slate-400' : 'bg-red-500'}`} />
            <span className="block text-xs tabular-nums text-slate-500">{at(e.started_at)} · {CATEGORY_WORD[e.category]}</span>
            <span className="block text-slate-900">{e.label}</span>
            <span className="block text-xs tabular-nums text-slate-600">{e.cleared_at ? `Cleared after ${lasted(e.started_at, Date.parse(e.cleared_at))}` : 'Not cleared'}{e.idle ? ' · machine idle' : ''}</span></li>)}</ol>}
        </div>}
      </div>
    </section>);
}
