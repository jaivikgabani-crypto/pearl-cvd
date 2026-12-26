'use client';
// Daily maintenance report (owner 24-12-2026): one factory day (midnight to midnight) on A4: every machine that was down, what was done, parts and where they
// came from, repairs. Print / PDF, or share it as text (WhatsApp). ?day=YYYY-MM-DD
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import LogPhotos from '@/components/maintenance/LogPhotos';
import { Button, Empty, Loading, Page } from '@/components/ui';
import { challanName, goodsLine, type DayReport, dayTitle, mday, partLine, reportText, todayIst } from '@/lib/maintenance';
import { printDoc } from '@/lib/print';
import { announce } from '@/lib/saved';
import { supabase } from '@/lib/supabase';

const shift = (day: string, n: number) => new Date(+new Date(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const hrs = (h: number) => (h < 48 ? `${h} h` : `${(h / 24).toFixed(1)} days`);

function Report() {
  const sp = useSearchParams(); const router = useRouter(); const [today] = useState(() => todayIst()); const q = sp.get('day'); const day = q && /^\d{4}-\d\d-\d\d$/.test(q) ? q : today;
  const [got, setGot] = useState<{ day: string; r: DayReport | null; err?: string } | null>(null); const r = got?.day === day ? got.r : null; const err = got?.day === day ? got.err : undefined;
  useEffect(() => { let on = true; void supabase().rpc('maintenance_report', { p_day: day }).then(({ data, error }) => { if (on) setGot({ day, r: error ? null : data as DayReport, err: error ? 'Could not load the report. Check the internet and try again.' : undefined }); }); return () => { on = false; }; }, [day]);
  const go = (d: string) => router.replace(`/maintenance/report?day=${d}`);
  const share = async () => { if (!r) return; const text = reportText(r);
    try { if (navigator.share) { await navigator.share({ title: `Maintenance ${r.day}`, text }); return; } await navigator.clipboard.writeText(text); announce({ level: 'small', title: 'Copied', sub: 'Paste it in WhatsApp or mail' }); }
    catch (e) { if ((e as Error).name !== 'AbortError') announce({ level: 'fail', title: 'Could not share', sub: 'Use Print / PDF instead' }); } };
  const down = r?.machines.filter((m) => !m.ended_at) ?? []; const back = r?.machines.filter((m) => m.ended_at) ?? []; const replaced = r?.parts.filter((p) => p.kind === 'replaced') ?? [];
  const loose = r?.parts.filter((p) => !r.machines.some((m) => m.code === p.machine)) ?? [];
  return (
    <Page back="/maintenance" title="Daily report" sub={dayTitle(day)}>
      <style>{'@media print { header, nav, .no-print { display: none !important } @page { size: A4; margin: 12mm } .report { box-shadow: none !important; padding: 0 !important; background: #fff !important } .job, .signs, .report tr, .report li, .report header { break-inside: avoid; page-break-inside: avoid } .report h2 { break-after: avoid } .report :is(.text-slate-500, .text-slate-600, .text-slate-700) { color: #0f172a !important } .report :is(.border-slate-100, .border-slate-200, .border-slate-300) { border-color: #64748b !important } }'}</style>
      <div className="no-print space-y-2">
        <div className="grid grid-cols-[3rem_1fr_3rem] gap-2"><Button kind="secondary" ariaLabel="Day before" onClick={() => go(shift(day, -1))}>‹</Button>
          <input type="date" className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-center font-semibold" value={day} max={today} onChange={(e) => e.target.value && go(e.target.value)} aria-label="Day of the report" />
          <Button kind="secondary" ariaLabel="Day after" disabled={day >= today} onClick={() => go(shift(day, 1))}>›</Button></div>
        <div className="grid grid-cols-2 gap-2"><Button full disabled={!r} onClick={() => void printDoc({ name: `Maintenance ${day}`, w: 210, h: 297, margin: 12, pages: '.report' })}>Print / PDF</Button><Button full kind="secondary" disabled={!r} onClick={() => void share()}>Share as text</Button></div>
      </div>
      {err ? <p className="text-red-700" role="alert">{err}</p> : !r ? <Loading text="Loading…" /> : (
        <article className="report surface space-y-4 rounded-2xl p-4 text-sm print:rounded-none">
          <header className="flex! items-start gap-3 border-b border-slate-300 pb-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- prints on every device */}
            <img src="/logo.svg" alt="Pearl Exim" width={1340} height={1230} className="h-14 w-auto shrink-0" />
            <div className="min-w-0 flex-1"><p className="text-lg font-bold">Daily maintenance report</p><p className="text-slate-700">{[r.site?.company, r.site?.name].filter(Boolean).join(' · ')}</p></div><p className="text-right font-semibold">{dayTitle(r.day)}</p></header>
          <dl className="grid grid-cols-4 gap-2 text-center">{([[down.length, 'Still down'], [back.length, 'Back in work'], [replaced.length, 'Parts changed'], [r.out, 'Repairs out']] as const).map(([n, t]) => (
            <div key={t} className="rounded-xl bg-slate-500/5 py-2 print:border print:border-slate-300"><dd className="text-xl font-bold tabular-nums">{n}</dd><dt className="text-xs text-slate-600">{t}</dt></div>))}</dl>
          {r.machines.length === 0 && <Empty>No machine was in maintenance on this day.</Empty>}
          {[...down, ...back].map((m) => { const parts = r.parts.filter((p) => p.machine === m.code); return (
            <section key={m.mt_no} className="job border-t border-slate-200 pt-3" aria-label={`${m.code} on this day`}>
              <div className="flex items-baseline justify-between gap-2"><h2 className="text-base font-bold">{m.code} · {m.reason}</h2><span className={`shrink-0 font-semibold ${m.ended_at ? 'text-emerald-800' : 'text-red-700'}`}>{m.ended_at ? `Back ${time(m.ended_at)}` : 'Down'}</span></div>
              {m.note && <p>{m.note}</p>}
              <p className="text-xs text-slate-600">{m.mt_no} · since {mday(m.started_at)}{m.started_by ? ` · ${m.started_by}` : ''} · {hrs(m.hours_day)} on this day, {hrs(m.hours_all)} in all</p>
              {(m.logs.length > 0 || parts.length > 0) && <table className="mt-2 w-full border-collapse"><tbody>
                {[...m.logs.map((l) => ({ id: l.id, at: l.at, by: l.by, t: l.work ?? (l.blocker ? `Waiting for: ${l.blocker}` : l.expected_at ? `Ready ${mday(l.expected_at)}` : l.photos.length ? 'Photos' : ''), s: '', ph: l.photos })), ...parts.map((p) => ({ id: p.id, at: p.at, by: p.by, t: partLine(p).title, s: partLine(p).sub, ph: [] as string[] }))]
                  .sort((a, z) => a.at.localeCompare(z.at)).filter((x) => x.t).map((x) => <tr key={x.id} className="border-b border-slate-100 align-top"><td className="w-12 py-1 pr-2 tabular-nums text-slate-600">{time(x.at)}</td><td className="py-1 pr-2">{x.t}{x.s && <span className="block text-xs text-slate-600">{x.s}</span>}<LogPhotos paths={x.ph} alt={`${m.code} work`} max={4} /></td><td className="w-24 py-1 text-right text-xs text-slate-600">{x.by}</td></tr>)}</tbody></table>}
              {m.logs.length === 0 && parts.length === 0 && <p className="mt-1 text-slate-600">No work was logged on this day.</p>}
              {m.ended_at ? m.end_note && <p className="mt-1 font-medium">{m.end_note}{m.ended_by ? ` (${m.ended_by})` : ''}</p>
                : <p className="mt-1"><span className="text-slate-600">Waiting for </span><b>{m.blocker ? m.blocker.replace(/^Waiting for (a |the )?/i, '') : 'nothing noted'}</b><span className="text-slate-600"> · ready </span><b>{m.expected_at ? mday(m.expected_at) : 'no time yet'}</b></p>}
            </section>); })}
          {loose.length > 0 && <section className="job border-t border-slate-200 pt-3"><h2 className="text-base font-bold">Parts on other machines</h2><ul>{loose.map((p) => <li key={p.id} className="py-1"><b>{p.machine}</b> · {partLine(p).title}<span className="block text-xs text-slate-600">{[partLine(p).sub, time(p.at), p.by].filter(Boolean).join(' · ')}</span></li>)}</ul></section>}
          {r.repairs.length > 0 && <section className="job border-t border-slate-200 pt-3"><h2 className="text-base font-bold">Repairs</h2><ul>{r.repairs.map((x) => <li key={x.repair_no + x.what} className="py-1"><b>{challanName(x)}</b> {x.what === 'sent' ? 'sent to' : 'back from'} {x.party ?? '—'}
            <span className="block text-xs text-slate-600">{(x.lines ?? []).map((l) => [goodsLine(l).head, l.serial, x.what === 'sent' ? l.problem : l.back_ok === false ? 'not repaired' : l.back_to === 'machine' ? `fitted on ${l.back_machine}` : l.back_to === 'spare' ? 'to spare stock' : null].filter(Boolean).join(' ')).join(' · ')}{x.what === 'back' && x.cost != null ? ` · ₹${x.cost}` : ''}</span></li>)}</ul></section>}
          <div className="signs grid grid-cols-2 gap-8 pt-8 text-xs text-slate-600 max-sm:hidden print:grid!"><p className="border-t border-slate-400 pt-1">Prepared by</p><p className="border-t border-slate-400 pt-1">Checked by</p></div>
        </article>)}
    </Page>);
}
export default function Pg() { return <Suspense><Report /></Suspense>; }
