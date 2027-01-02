'use client';
// Run Timeline (owner 31-12-2026): the run from hour 0 to now on one sheet, for cause and drift. Phase bar and uptime, one pill per date,
// charts a finger can scrub with the events marked on them, the numbers of the range, and every event and photo group in time order.
// The machine's own curve where it sends a log; the readings written by hand otherwise. A gas's own flow only for an unlocked Owner.
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import FilterBar from '@/components/ui/FilterBar';
import Sheet from '@/components/ui/Sheet';
import ScrubChart, { nearest, type ScrubLine, type ScrubMark, type ScrubPoint } from './ScrubChart';
import { type Entry, EntryCard } from './RunFeed';
import { isOpen } from '@/lib/recipeLock';
import { fmtN, num, type Reading } from '@/lib/runInsight';
import { isAlert } from '@/lib/runFeed';
import { PLC_PARAMS, pointsOf, type Series } from '@/lib/plcSeries';
import { hm } from '@/lib/runEstimate';
import { hourZero, PHASE_WORD, type PhaseKind, phases, runDays, type Segment, stats, uptime } from '@/lib/runTimeline';
import { type RunSignal, useLive, useShownSeries } from '@/lib/runSignal';
import { supabase } from '@/lib/supabase';
import type { Photo } from '@/lib/runData';
import type { PhotoInfo } from '@/lib/photoInfo';

const TZ = 'Asia/Kolkata';
const when = (t: number) => new Date(t).toLocaleString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dayLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { timeZone: TZ, day: 'numeric', month: 'short' });
const FILL: Record<PhaseKind, string> = { pumpdown: 'bg-slate-400', treatment: 'bg-violet-500', growth: 'bg-emerald-600', idle: 'bg-amber-500' };
const MIN = 60_000;

type Signal3 = { t: string; unit: string; key: string; /** the reading form's key */ manual?: string };
const MAIN: Signal3[] = [{ t: 'Temp', unit: '°C', key: 'temperature_c', manual: 'temp' }, { t: 'Power', unit: 'W', key: 'fp_w', manual: 'power' }, { t: 'Pressure', unit: 'Torr', key: 'pres_chamber_torr', manual: 'chamber' }, { t: 'Plenum', unit: 'Torr', key: 'pres_plenum_torr', manual: 'plenum' }];
const gases = (raw: boolean): Signal3[] => [{ t: 'H2', unit: 'sccm', key: 'h2', manual: 'h2' },
  ...(raw ? ['ch4', 'n2', 'co2', 'ar'].map((g) => ({ t: g === 'ar' ? 'Ar' : g.toUpperCase(), unit: 'sccm', key: g, manual: g })) : []),
  ...PLC_PARAMS.filter((p) => p.key.endsWith('_drift')).map((p) => ({ t: p.label, unit: '%', key: p.key }))];

export default function RunTimeline({ entries, readings, signal, segments, startAt, endAt, now, machineId, who, label, unit, urls, full, code, infoOf, height, hoursNow, treatmentNow, close }: {
  /** the feed, oldest first */ entries: Entry[]; /** the hand-written readings */ readings: Reading[]; signal: RunSignal | null; segments: Segment[];
  startAt: string; endAt: string | null; now: number; machineId: string; who: string | null;
  label: (k: string) => string; unit: (k: string) => string; urls: Record<string, string>; full: Record<string, string>; code: string; infoOf: (e: Entry, p: Photo) => PhotoInfo;
  /** start height, the rate of the estimate */ height: { startMm: number; rate: number | null } | null; /** growth hours of the vital strip */ hoursNow: number | null; /** and its treatment hours, where the machine counted them */ treatmentNow: number | null; close: () => void }) {
  const end = endAt ? Date.parse(endAt) : now;
  const zero = hourZero(startAt, signal?.events ?? []);
  const all = useMemo(() => phases({ from: zero, to: end, events: signal?.events ?? [], segments, startAt }), [zero, end, signal, segments, startAt]);
  const days = runDays(zero, end);
  const [pick, setPick] = useState('full'); const [gas, setGas] = useState(false); const [cursor, setCursor] = useState<number | null>(null);
  const day = days.find((d) => d.key === pick); const from = day?.from ?? zero, to = day?.to ?? end;
  const raw = isOpen(who); const connected = !!signal?.connected;
  const series = useShownSeries(useLive<Series>(connected && who ? `timeline:${who}:${machineId}:${startAt}:${endAt ?? ''}${raw ? ':open' : ''}` : null,
    () => supabase().rpc('telemetry_series', { p_machine: machineId, p_from: new Date(zero - 30 * MIN).toISOString(), p_to: endAt ? new Date(end + 30 * MIN).toISOString() : null }), endAt ? 0 : 60_000));

  // the machine's curve where there is one, else the readings as points
  const pointsFor = (s: Signal3): { pts: ScrubPoint[]; log: boolean } => {
    const log = pointsOf(series, s.key).map((x) => ({ t: Date.parse(x.at), v: x.avg, min: x.min, max: x.max, hour: x.hour }));
    if (log.length) return { pts: log, log: true };
    return { log: false, pts: s.manual ? readings.flatMap((r) => { const v = num(r[s.manual!]); return v === null ? [] : [{ t: Date.parse(r.taken_at), v }]; }) : [] };
  };
  const charts = [...MAIN, ...(gas ? gases(raw) : [])].flatMap((s) => { const { pts, log } = pointsFor(s); const inside = pts.filter((p) => p.t >= from && p.t <= to); return inside.length ? [{ ...s, pts: inside, log }] : []; });
  const marks: ScrubMark[] = entries.flatMap((e) => { const cls = isAlert(e) ? 'text-red-600' : e.type === 'recipe' ? 'text-sky-600' : e.type === 'reading' ? 'text-emerald-600' : null; return cls ? [{ t: Date.parse(e.at), cls, faint: e.type === 'reading' && !isAlert(e) }] : []; });
  const step = Math.max(6, series?.step ?? 6) * MIN;

  const inRange = entries.filter((e) => { const t = Date.parse(e.at); return !day ? true : t >= from && t < day.from + 86_400_000; });
  const seen = uptime(day ? phases({ from, to, events: signal?.events ?? [], segments, startAt }) : all);
  // over the whole run the hours said are the ones the vital strip says, not the bar's own count
  const part = day ? seen : { ...seen, growth: hoursNow ?? seen.growth, treatment: treatmentNow ?? seen.treatment };
  const grownTo = day && to < end ? uptime(all.filter((p) => p.from < to).map((p) => ({ ...p, to: Math.min(p.to, to) }))).growth : hoursNow;
  const of = (key: string, manual?: string) => stats(pointsFor({ t: '', unit: '', key, manual }).pts.filter((p) => p.t >= from && p.t <= to).map((p) => p.v));
  const temp = of('temperature_c', 'temp'), power = of('fp_w', 'power'), rp = of('rp_w', 'ref_power'), pres = of('pres_chamber_torr', 'chamber');
  const est = height && height.rate !== null && grownTo !== null ? height.startMm + (grownTo * height.rate) / 1000 : null;
  const read = (pts: ScrubPoint[]) => (cursor === null ? null : nearest(pts, cursor, step)?.v ?? null);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <Sheet label="Run Timeline" title="Run Timeline" sub={`${code} · from ${when(zero)}${endAt ? ` to ${when(end)}` : ''}`} close={close} width="max-w-2xl">
      <section aria-label="Phases and uptime" className="space-y-1.5">
        <div className="flex h-4 overflow-hidden rounded-full bg-slate-500/10">{all.map((p) => <span key={p.from} data-phase={p.kind} title={`${PHASE_WORD[p.kind]} ${hm((p.to - p.from) / 3_600_000)}`} className={FILL[p.kind]} style={{ width: `${((p.to - p.from) / Math.max(1, end - zero)) * 100}%` }} />)}</div>
        <p className="flex justify-between text-[11px] tabular-nums text-slate-600"><span>Hour 0</span><span>{endAt ? 'End' : 'Now'} · {hm((end - zero) / 3_600_000)}</span></p>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-slate-700">{(Object.keys(PHASE_WORD) as PhaseKind[]).filter((k) => part[k] > 0).map((k) => <span key={k} className="inline-flex items-center gap-1"><span aria-hidden className={`h-2 w-2 rounded-full ${FILL[k]}`} />{PHASE_WORD[k]} {hm(part[k])}</span>)}<b className="text-slate-900">Uptime {part.pct}%</b></p>
      </section>

      <FilterBar label="Date range" value={pick} onChange={(k) => { setPick(k); setCursor(null); }} items={[['full', 'Full Run'], ...days.map((d): [string, string] => [d.key, dayLabel(d.from)])]} />

      <section aria-label="Signals" className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p data-readout className="min-w-0 flex-1 rounded-full bg-slate-500/10 px-3 py-1.5 text-xs font-semibold tabular-nums text-slate-900">{cursor === null ? <span className="font-normal text-slate-600">Drag across a chart to read any moment</span>
            : [when(cursor), ...MAIN.map((s) => { const c = charts.find((x) => x.key === s.key); const v = c ? read(c.pts) : null;
              if (s.key !== 'pres_plenum_torr') return v === null ? null : `${fmtN(v)} ${s.unit}`;
              return `Plenum ${v === null ? '—' : `${fmtN(v)} ${s.unit}`}`; })].filter(Boolean).join(' · ')}</p>
          <button type="button" aria-pressed={gas} onClick={() => setGas((x) => !x)} className={`press ui-chip h-11 shrink-0 rounded-xl px-3.5 text-sm font-medium ${gas ? 'ui-on' : ''}`}>Gas</button>
        </div>
        {!charts.length && <p className="surface p-3 text-sm text-slate-700">{connected && !series ? 'Loading the machine log…' : 'No values in this range.'}</p>}
        {charts.map((c) => { const lo = Math.min(...c.pts.map((p) => p.v)), hi = Math.max(...c.pts.map((p) => p.v)), room = (hi - lo) * 0.1 || 1; const v = read(c.pts);
          const lines: ScrubLine[] = [{ key: c.key, cls: 'text-slate-900', pts: c.pts, log: c.log }];
          return <figure key={c.key} data-chart={c.t} className="rounded-xl bg-slate-500/5 p-2">
            <figcaption className="flex min-h-6 items-center justify-between gap-2 text-xs text-slate-600"><b className="text-sm font-semibold text-slate-900">{c.t}{c.log ? '' : ' · readings'}</b>
              <span className="tabular-nums">{cursor === null ? `${fmtN(lo)}${lo !== hi ? ` – ${fmtN(hi)}` : ''}` : v === null ? '—' : fmtN(v)} {c.unit}</span></figcaption>
            <ScrubChart label={`${c.t}: drag to read a moment`} from={from} to={to} lines={lines} lo={lo - room} hi={hi + room} cursor={cursor} onCursor={setCursor} reach={step} marks={marks} />
          </figure>; })}
        <p className="flex justify-between text-[11px] tabular-nums text-slate-600" aria-hidden><span>{when(from)}</span><span>{when(to)}</span></p>
        <p className="flex flex-wrap gap-x-3 text-[11px] text-slate-600"><span><b className="text-red-600">|</b> alert or defect</span><span><b className="text-sky-600">|</b> recipe change</span><span><b className="text-emerald-600">|</b> reading</span></p>
      </section>

      <section aria-label="Stability and growth" className="space-y-1">
        <h3 className="text-sm font-semibold text-slate-700">Stability and growth{day ? ` · ${dayLabel(day.from)}` : ''}</h3>
        <dl className="surface grid grid-cols-2 gap-x-3 gap-y-2 p-3 text-sm tabular-nums">
          <Fact k="Start → Est. height">{height ? `${height.startMm.toFixed(2)} → ${est !== null ? `${est.toFixed(2)} mm` : 'no rate yet'}` : '—'}</Fact>
          <Fact k="Growth in range">{hm(part.growth)}</Fact>
          <Fact k="Temp avg · range">{temp ? `${fmtN(Math.round(temp.avg))} °C · ${fmtN(temp.lo)}–${fmtN(temp.hi)}` : '—'}</Fact>
          <Fact k="Power avg · max RP">{power ? `${fmtN(Math.round(power.avg))} W` : '—'}{rp ? ` · RP ${fmtN(rp.hi)} W` : ''}</Fact>
          <Fact k="Pressure stability">{pres ? `${fmtN(Math.round(pres.avg * 10) / 10)} Torr ± ${pres.spread.toFixed(1)}%` : '—'}</Fact>
        </dl>
      </section>

      <section aria-label="Events and photos" className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-700">Events and photos · oldest first</h3>
        {inRange.length ? <ol className="space-y-2.5 pl-9">{inRange.map((e) => <EntryCard key={e.id} e={e} dated label={label} unit={unit} urls={urls} full={full} code={code} infoOf={infoOf} />)}</ol>
          : <p className="surface p-3 text-sm text-slate-700">Nothing happened on this date.</p>}
      </section>
    </Sheet>, document.body);
}
function Fact({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-slate-600">{k}</dt><dd className="font-semibold text-slate-900">{children}</dd></div>;
}
