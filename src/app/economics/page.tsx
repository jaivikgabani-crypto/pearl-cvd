'use client';
// Yield, Energy & Loss (owner 20-12-2026, Phase 6, no migration): plant economics for the owner and admins, read only, online only.
// Reactor leaderboard (ct/hr, µm/h, deposition utilisation, turnaround, kWh/ct and ₹/ct from the reactor's kW × active deposition hours ×
// the ₹/kWh tariff), saleable yield, DEF vs Brown mix, seed recovery and the CVD → Laser → Polish loss waterfall. Trial (TR) runs are left
// out unless "Include Trial runs" is ticked.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKept } from '@/lib/keep';
import { Empty, Loading, Page, Section, Stat } from '@/components/ui';
import { colourMix, gainCt, leaderboard, reactorKw, useCycles } from '@/lib/command';
import { useFloor } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { useAnswer } from '@/lib/answer';
import { supabase } from '@/lib/supabase';
import { useTrialIds } from '@/lib/trial';

type Extra = { laser: { batch_id: string | null; input_weight: number | null; loss_weight: number | null }[]; final: { weight: number | null; color_id: string | null }[];
  seeds: { weight: number | null; status: string; from_batch_id: string | null }[]; polish: { held: boolean; height_before: number | null; height_after: number | null; batch_id: string | null }[] };
const TARIFF_KEY = 'pearl-tariff';
const f = (v: number | null | undefined, d = 1, u = '') => (v == null || !Number.isFinite(v) ? '—' : `${v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d })}${u}`);

export default function Economics() {
  const { person } = useSession(); const { floor } = useFloor(); const trial = useTrialIds();
  const [days, setDays] = useKept('economics.days', 30); const [withTrial, setWithTrial] = useKept('economics.withTrial', false);
  const [tariff, setTariff] = useState(() => { const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(TARIFF_KEY); return v == null ? 8 : Number(v) || 0; });
  const rate = useRef<HTMLInputElement>(null); const cycles = useCycles(days); const [now] = useState(() => Date.now());
  const { data: x } = useAnswer<Extra>(person ? `economics:${days}:${person.personId}` : null, () => {
    const sb = supabase(); const since = new Date(now - days * 864e5).toISOString();
    return Promise.all([
      sb.from('laser_jobs').select('batch_id, input_weight, loss_weight').gte('received_at', since).is('deleted_at', null).limit(3000),
      sb.from('blocks').select('weight, color_id').gte('final_at', since).is('deleted_at', null).limit(5000),
      sb.from('seeds').select('weight, status, from_batch_id').not('from_batch_id', 'is', null).gte('created_at', since).is('deleted_at', null).limit(5000),
      sb.from('polish_jobs').select('batch_id, polish_job_pieces(held, height_before, height_after)').gte('received_at', since).is('deleted_at', null).limit(2000),
    ]).then(([l, b, s, p]) => {
      const error = l.error ?? b.error ?? s.error ?? p.error; if (error) return { data: null, error };
      const polish = ((p.data ?? []) as { batch_id: string | null; polish_job_pieces: Omit<Extra['polish'][number], 'batch_id'>[] }[]).flatMap((j) => (j.polish_job_pieces ?? []).map((pp) => ({ ...pp, batch_id: j.batch_id })));
      return { error: null, data: { laser: (l.data ?? []) as Extra['laser'], final: (b.data ?? []) as Extra['final'], seeds: (s.data ?? []) as Extra['seeds'], polish } };
    });
  }, days === 30);
  const skip = withTrial ? undefined : trial;
  const code = (id: string) => floor?.machines.find((m) => m.id === id)?.code;
  const board = useMemo(() => (cycles ? leaderboard(cycles, code, { days, tariff, now, skip }) : null), [cycles, floor, days, tariff, now, skip]); // eslint-disable-line react-hooks/exhaustive-deps
  if (person && person.role !== 'admin') return <Page title="Yield, energy & loss" back><Empty>For the owner and admins.</Empty></Page>;
  const keep = (b: string | null) => !b || !skip?.has(b);
  const grown = (cycles ?? []).filter((c) => c.end_at && Date.parse(c.end_at) >= now - days * 864e5 && keep(c.batch_id)).reduce((a, c) => a + (gainCt(c) ?? 0), 0);
  const laserLoss = (x?.laser ?? []).filter((j) => keep(j.batch_id)).reduce((a, j) => a + (Number(j.loss_weight) || 0), 0);
  const pol = (x?.polish ?? []).filter((p) => keep(p.batch_id)); const held = pol.filter((p) => p.held).length;
  const hLoss = pol.filter((p) => p.height_before != null && p.height_after != null); const mm = hLoss.length ? hLoss.reduce((a, p) => a + (Number(p.height_before) - Number(p.height_after)), 0) / hLoss.length : null;
  const finalCt = (x?.final ?? []).reduce((a, p) => a + (Number(p.weight) || 0), 0);
  const mix = colourMix(x?.final ?? [], floor?.colors ?? []); const mixAll = mix.def + mix.brown + mix.other;
  const rec = x?.seeds ?? []; const reused = rec.filter((s) => s.status === 'in_batch' || s.status === 'consumed').length;
  const tot = board?.reduce((a, r) => ({ ct: a.ct + r.ct, depH: a.depH + r.depH, kwh: a.kwh + reactorKw(r.code) * r.depH }), { ct: 0, depH: 0, kwh: 0 });
  const steps = [{ k: 'CVD grown', v: grown, c: 'bg-sky-600' }, { k: 'Laser loss', v: -laserLoss, c: 'bg-red-500' }, { k: 'Final (saleable)', v: finalCt, c: 'bg-emerald-600' }];
  const max = Math.max(1, ...steps.map((s) => Math.abs(s.v)));
  return (
    <Page title="Yield, energy & loss" sub={`Last ${days} days · read only${withTrial ? ' · trial runs included' : ' · trial runs left out'}`} back wide>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-10 rounded-xl border border-slate-300 bg-white px-2">
          {[7, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select>
        <label className="flex h-10 items-center gap-1 rounded-xl border border-slate-300 bg-white px-2">₹/kWh
          <input ref={rate} aria-label="Tariff ₹ per kWh" type="number" inputMode="decimal" step="0.1" min="0" value={tariff} onChange={(e) => { const v = Number(e.target.value) || 0; setTariff(v); localStorage.setItem(TARIFF_KEY, String(v)); }}
            className="w-16 bg-transparent text-right tabular-nums" /></label>
        <label className="flex h-10 items-center gap-2 px-1"><input type="checkbox" checked={withTrial} onChange={(e) => setWithTrial(e.target.checked)} className="h-5 w-5" />Include Trial runs</label>
      </div>
      {/* a zero rate is "not set", never ₹0/ct (22-12-2026) */}
      {!(tariff > 0) && <p role="status" className="flex items-center justify-between gap-2 rounded-xl bg-amber-400/15 px-3 py-2 text-sm text-amber-900"><span><b>Cost rates not set.</b> ₹/ct is hidden until the ₹/kWh tariff is entered.</span>
        <button type="button" onClick={() => { rate.current?.focus(); rate.current?.select(); }} className="min-h-11 shrink-0 px-2 font-semibold underline">Set rate</button></p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Grown" value={f(grown, 2, ' ct')} sub={`${f(tot?.depH, 0, ' h')} deposition`} />
        <Stat label="Saleable yield" value={grown > 0 && x ? f((finalCt / grown) * 100, 1, '%') : '—'} sub={`${f(finalCt, 2, ' ct')} final`} tone="green" />
        <Stat label="Energy" value={tot && tot.ct > 0 ? f(tot.kwh / tot.ct, 1, ' kWh/ct') : '—'} sub={tot && tot.ct > 0 ? (tariff > 0 ? `₹${f((tot.kwh / tot.ct) * tariff, 0)}/ct` : 'Cost rates not set') : undefined} />
        <Stat label="DEF vs Brown" value={mixAll ? `${f((mix.def / mixAll) * 100, 0, '%')} / ${f((mix.brown / mixAll) * 100, 0, '%')}` : '—'} sub={mixAll ? `${f(mix.other / mixAll * 100, 0, '%')} other` : 'no final pieces'} />
      </div>
      <Section title="Reactor leaderboard">
        {!board ? <Loading text="Loading runs…" inline /> : !board.length ? <Empty>No finished run in this period.</Empty> : (
          <div className="surface overflow-x-auto rounded-2xl p-3"><table className="w-full min-w-[640px] text-left text-sm tabular-nums">
            <thead className="text-xs text-slate-600"><tr><th className="py-1">Reactor</th><th>Runs</th><th>ct/hr</th><th>µm/h (median)</th><th>Util.</th><th>Turnaround</th><th>kWh/ct</th><th>₹/ct</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{board.map((r) => <tr key={r.code}><td className="py-1.5 font-semibold">{r.code}</td><td>{r.runs}</td><td>{f(r.ctHr, 3)}</td>
              <td>{f(r.umH, 1)}</td><td>{f(r.util, 0, '%')}</td><td>{f(r.turnH, 1, ' h')}</td><td>{f(r.kwhCt, 1)}</td><td>{tariff > 0 ? f(r.rsCt, 0) : '—'}</td></tr>)}</tbody></table>
            <p className="mt-2 text-xs text-slate-600">kW rating: 6 kW PE01/PE03, 10 kW PE25, 12 kW others × active deposition hours. Utilisation = deposition hours ÷ hours in the period. µm/h = the middle run of the period, runs of 10 h or more, as on the machine page.</p></div>)}
      </Section>
      <Section title="CVD → Laser → Polish loss waterfall">
        {!x ? <Loading text="Loading…" inline /> : <div className="surface space-y-2 rounded-2xl p-3">
          {steps.map((s) => <div key={s.k} className="grid grid-cols-[7.5rem_1fr_5.5rem] items-center gap-2 text-sm">
            <span>{s.k}</span><span className="h-3 rounded-full bg-slate-500/15"><span className={`block h-3 rounded-full ${s.c}`} style={{ width: `${(Math.abs(s.v) / max) * 100}%` }} /></span>
            <span className="text-right tabular-nums">{f(s.v, 2, ' ct')}</span></div>)}
          <p className="text-xs text-slate-600">Polish: {pol.length} pcs received · {held} held / rejected · avg height loss {f(mm, 3, ' mm')} (polish is measured in mm, not weighed). Final = pieces finished in the period.</p>
        </div>}
      </Section>
      <Section title="Seed recovery">
        <div className="grid grid-cols-2 gap-2"><Stat label="Seeds recovered" value={x ? rec.length : '—'} sub={x ? f(rec.reduce((a, s) => a + (Number(s.weight) || 0), 0), 2, ' ct') : undefined} />
          <Stat label="Reused" value={x ? reused : '—'} sub={x && rec.length ? f((reused / rec.length) * 100, 0, '% back in a batch') : undefined} /></div>
      </Section>
    </Page>);
}
