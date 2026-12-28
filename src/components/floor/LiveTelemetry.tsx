'use client';
// Live telemetry card on a machine page (0187, owner 28-12-2026). Read only. A machine that sends nothing shows nothing at all.
// Four numbers always, the rest folded under "Machine health & utilities". Gases and recipe: Owner only (the server sends no gas
// to anyone else; this screen does not draw the strip for them either).
import { useState } from 'react';
import { Pill } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { agoText, ageMin, healthAlarm, isFresh, isOn, type Live, type TelAlarm, useTelemetry } from '@/lib/telemetry';
import { supabase } from '@/lib/supabase';

const fmt = (v: number | string | null | undefined, dp = 0) => (v === null || v === undefined || v === '' ? '—' : Number.isNaN(Number(v)) ? String(v) : String(Number(Number(v).toFixed(dp))));
const at = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
const conditions = (m: string) => m.split(',').map((x) => x.trim()).filter(Boolean);

export default function LiveTelemetry({ machineId, recipe }: { machineId: string; recipe?: string | null }) {
  const { person, boot } = useSession(); const { list, now } = useTelemetry(person?.personId);
  const l = list.find((x) => x.machine_id === machineId);
  return l ? <LiveCard l={l} now={now} owner={isOwner(person, boot)} recipe={recipe} /> : null;
}

/** one of the four core numbers */
function Core({ label, value, unit, sub }: { label: string; value: string; unit: string; sub?: string }) {
  return <div className="rounded-xl bg-slate-500/5 px-3 py-2"><dt className="text-xs text-slate-500">{label}</dt>
    <dd className="text-2xl font-semibold tabular-nums text-slate-900">{value}{value !== '—' && <span className="ml-1 text-xs font-normal text-slate-500">{unit}</span>}</dd>
    {sub && <dd className="text-xs tabular-nums text-slate-600">{sub}</dd>}</div>;
}
const Small = ({ label, value }: { label: string; value: string }) => <div><dt className="text-[11px] leading-tight text-slate-500">{label}</dt><dd className="font-semibold tabular-nums text-slate-900">{value}</dd></div>;
const Group = ({ title, children }: { title: string; children: React.ReactNode }) => <div><p className="mb-1 text-xs font-semibold text-slate-500">{title}</p>{children}</div>;
const pair = (a: unknown, b: unknown) => `${fmt(a as number, 1)}° → ${fmt(b as number, 1)}°`;

export function LiveCard({ l, now, owner, recipe }: { l: Live; now: number; owner: boolean; recipe?: string | null }) {
  const [all, setAll] = useState<TelAlarm[] | null>(null); const [asking, setAsking] = useState(false);
  const age = ageMin(l, now), live = isFresh(l, now), w = l.water ?? {}, sick = healthAlarm(l.active_alarm), pump = isOn(l.rotary_pump);
  const on = l.active_alarm ? conditions(l.active_alarm) : [];
  const [open, setOpen] = useState<boolean | null>(null); const shown = open ?? sick;
  const more = async () => { setAsking(true); const { data } = await supabase().rpc('telemetry_alarm_history', { p_machine: l.machine_id, p_limit: 100 });
    if (Array.isArray(data)) setAll(data as TelAlarm[]); setAsking(false); };
  const alarms = all ?? l.alarms;
  return (
    <section aria-label="Live telemetry" className="surface space-y-3 rounded-2xl p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="sr-only">Live from the machine</h2>
        <Pill tone={live ? 'green' : 'amber'}>{age === null ? 'No readings yet' : `${live ? 'Live' : 'Stale'} · ${agoText(age)}`}</Pill>
        {on.length > 0 && <Pill tone="red">⚠ {on[0]}{on.length > 1 ? ` +${on.length - 1}` : ''}</Pill>}
      </div>
      {/* a stale card stays readable but is dimmed: these are old values */}
      {age !== null && <div className={`space-y-3 ${live ? '' : 'opacity-60'}`}>
        <dl className="grid grid-cols-2 gap-2">
          <Core label="Temp" value={fmt(l.temperature_c)} unit="°C" />
          <Core label="Power" value={fmt(l.fp_w)} unit="W" sub={`RP ${fmt(l.rp_w)} W`} />
          <Core label="Pressure" value={fmt(l.pres_chamber_torr, 2)} unit="Torr" sub={`Plenum ${fmt(l.pres_plenum_torr, 2)} Torr`} />
          <Core label="H2" value={fmt(l.h2, 1)} unit="sccm" sub={`TPR270 ${fmt(l.tpr270_torr, 4)}`} />
        </dl>
        {owner && <dl aria-label="Gases and recipe" className="flex flex-wrap gap-1.5">
          {([['CH4', l.ch4], ['N2', l.n2], ['CO2', l.co2], ['Ar', l.ar]] as const).map(([k, v]) =>
            <div key={k} className="flex items-baseline gap-1.5 rounded-full bg-slate-500/10 px-3 py-1"><dt className="text-xs text-slate-500">{k}</dt><dd className="text-sm font-semibold tabular-nums text-slate-900">{fmt(v, 2)}</dd></div>)}
          {recipe && <div className="flex items-baseline gap-1.5 rounded-full bg-slate-500/10 px-3 py-1"><dt className="text-xs text-slate-500">Recipe</dt><dd className="text-sm font-semibold text-slate-900">{recipe}</dd></div>}
        </dl>}
        <div className={`rounded-xl ring-1 ring-inset ${sick ? 'bg-red-500/5 ring-red-500/40' : 'ring-slate-500/15'}`}>
          <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className={`flex min-h-11 w-full items-center justify-between px-3 text-left text-sm font-semibold ${sick ? 'text-red-800' : 'text-slate-700'}`}>
            <span>Machine health &amp; utilities{sick ? ' · check' : ''}</span><span aria-hidden>{shown ? '▴' : '▾'}</span></button>
          {shown && <div className="space-y-3 px-3 pb-3">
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
                  return <li key={k} aria-label={`${k} ${v === null ? 'unknown' : v ? 'open' : 'closed'}`} className={`rounded-full py-1 text-center text-[11px] font-semibold ${v ? 'ui-solid' : v === false ? 'text-slate-600 ring-1 ring-inset ring-slate-400' : 'text-slate-400'}`}>{k}</li>; })}
              </ul>
            </Group>
          </div>}
        </div>
      </div>}
      {alarms.length > 0 && <div>
        <h3 className="mb-1 text-xs font-semibold text-slate-500">Recent alarms</h3>
        <ol className="space-y-2 border-l border-slate-500/20 pl-3 text-sm">{alarms.map((a, i) => <li key={`${a.at}-${i}`} className="relative">
          <span aria-hidden className={`absolute -left-[15.5px] top-1.5 h-1.5 w-1.5 rounded-full ${a.cleared ? 'bg-emerald-500' : 'bg-red-500'}`} />
          <span className="block text-xs tabular-nums text-slate-500">{at(a.at)}</span>
          <span className={a.cleared ? 'text-slate-600' : 'font-medium text-red-700'}>{a.cleared ? 'Cleared' : conditions(a.message).join(', ')}</span></li>)}</ol>
        {!all && l.alarms.length >= 5 && <button type="button" disabled={asking} onClick={() => void more()} className="min-h-11 text-sm font-semibold text-slate-700 underline">{asking ? 'Loading…' : 'Show more alarms'}</button>}
      </div>}
    </section>);
}
