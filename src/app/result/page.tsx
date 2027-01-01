'use client';
import { fromTorrMin } from '@/lib/leakRules';
import { peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { ResultState } from '@/components/EditResult';
import { endedAs } from '@/lib/resultEdit';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import PhotoView from '@/components/PhotoView';
import { PhotoStrip } from '@/components/Thumb';
import { Button, Card, Empty, Loading, Page, Pill, Stat, Tabs } from '@/components/ui';
import { useGallery } from '@/lib/thumbs';
import { hhmm } from '@/lib/floor';
import { halfCols } from '@/lib/layout';
import { usePlotUrls } from '@/lib/plots';
import { memGet, memSet } from '@/lib/db';
import { useSession } from '@/lib/session';
import { useRecipesHidden } from '@/lib/recipeLock';
import { RecipeLockCard } from '@/components/RecipeLock';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';

/* eslint-disable @typescript-eslint/no-explicit-any -- batch_result returns a nested report */
const d = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const t = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase() : '');
const n2 = (v: unknown, unit = '') => (v == null || v === '' ? '' : `${Number(v).toFixed(2)}${unit}`);

/** a cancelled start (an Admin's fix leaves it as cycle −1 or 0): a column of its own, never counted as a run (audit 25-12-2026) */
const failed = (c: any) => c?.status === 'cancelled' || Number(c?.cycle_no) < 0;
const rh = (r: any) => { const l = (r?.cycles ?? []).filter((c: any) => !failed(c)).pop(); return { kind: 'batch' as const, machine: r.ident_machine ?? r.machine, run: r.ident_run ?? l?.run_no ?? null, cycle: l?.cycle_no ?? null }; };
const lastRun = (r: any) => { const cs: any[] = r?.cycles ?? []; for (let i = cs.length - 1; i > 0; i--) if (!failed(cs[i])) return i; return 0; };

/** every photo of the batch above its sheet: growth side, seed side, sheet, plotting (owner 23-12-2026) */
function SheetPhotos({ batchNo, label }: { batchNo: string; label: string }) {
  const [id, setId] = useState<string | null>(null); const photos = useGallery('batch', id);
  useEffect(() => {
    let stop = false; void supabase().from('batches').select('id').eq('batch_no', batchNo).is('deleted_at', null).maybeSingle().then(({ data }) => { if (!stop) setId((data as { id: string } | null)?.id ?? null); });
    return () => { stop = true; };
  }, [batchNo]);
  return photos?.length ? <PhotoStrip photos={photos.map((g) => ({ src: g.src, full: g.full, caption: g.caption, taken_at: g.taken_at }))} label={label} /> : null;
}

/** Result Data sheet (owner 02-12-2026): one column per run, worked out from the app — plus the final-height drawing. Printable. */
function ResultInner() {
  const q = useSearchParams().get('q') ?? ''; const { online, person } = useSession(); const recipeHidden = useRecipesHidden();
  // the sheet seen before opens at once and is refreshed behind it; kept per person, because the server decides who may read it
  const key = `result:${person?.personId}:${q}`;
  const [r, setR] = useState<any>(() => memGet(key));
  const plots = usePlotUrls(((r as any)?.cycles ?? []).map((c: any) => c.cycle_id)); const [err, setErr] = useState<string | null>(null); const [sel, setSel] = useState(() => lastRun(memGet(key))); const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!online || !q) return;
    void supabase().rpc('batch_result', { p_q: q }).then(({ data, error }) => { if (error) setErr(error.message); else { const was = memGet<any>(key); memSet(key, data); setR(data); if (!again && was?.cycles?.length !== (data as any)?.cycles?.length) setSel(lastRun(data)); } });   // after an Admin edit the same run stays open
  }, [q, online, again, key]);
  if (!q) return <Page back title="Result sheet"><Empty>No batch chosen. Open a batch and tap Result sheet.</Empty></Page>;
  if (!online) return <p className="p-6">The result sheet needs internet.</p>;
  if (err) return <p className="p-6 text-red-600">{err}</p>;
  if (r === undefined) return <Loading text={`Loading ${q}…`} />;
  if (r === null) return <p className="p-6">No batch found for <b>{q}</b>.</p>;
  const cyc: any[] = r.cycles;
  if (!cyc.length) return <NewLayout r={r} />;   // a layout just made: no cycle yet, nothing to tabulate (was a blank page)
  // Kodllin's stored rate kept as is; flagged when it differs from the heights (owner 11-12-2026)
  const differs = (c: any) => c.kodllin && c.growth_rate != null && c.rate_from_heights != null && Math.abs(Number(c.growth_rate) - Number(c.rate_from_heights)) > 0.5;
  const runs = cyc.filter((c) => !failed(c)).length, bad = cyc.length - runs; const cols = cyc.map((c, i) => { if (failed(c)) return 'Failed'; const k = cyc.slice(0, i).filter((x) => !failed(x)).length; return k === 0 ? 'Main run' : `Re growth ${k}`; });
  const runText = `${runs} run${runs === 1 ? '' : 's'}${bad ? ` · ${bad} failed start${bad === 1 ? '' : 's'}` : ''}`;
  const rows: [string, (c: any) => string][] = [
    ['Start date', (c) => d(c.start_at)], ['Start time', (c) => t(c.start_at)], ['Approved by', (c) => c.started_by ?? ''],
    ['Close date', (c) => d(c.end_at)], ['Close time', (c) => t(c.end_at)], ['Approved by', (c) => c.ended_by ?? ''],
    ['Top moly', () => r.moly_stacking_text ?? ''], ['Moly dia', () => r.moly_dia ?? ''], ['Moly height', () => r.moly_height ?? ''],
    ['Initial wt.', (c) => n2(c.initial_wt, ' ct')], ['Avg initial Hg', (c) => n2(c.avg_initial_hg)], ['Avg final Hg', (c) => n2(c.avg_final_hg)],
    ['Avg growth Hg', (c) => n2(c.avg_growth_hg)], ['Total run hrs', (c) => (c.run_hours != null ? hhmm(Number(c.run_hours)) : '')],
    ['Growth rate', (c) => n2(c.growth_rate) + (differs(c) ? ` (Kodllin; heights give ${n2(c.rate_from_heights)})` : '')], ['Final wt.', (c) => n2(c.final_wt, ' ct')], ['Total pcs', () => String(r.total_pieces ?? '')], ['Hold pcs', (c) => (c.hold_pcs ? String(c.hold_pcs) : '—')], ['Add pcs', (c) => (c.add_pcs ? String(c.add_pcs) : '—')],
    ['Run pcs', (c) => (c.run_pcs ? String(c.run_pcs) : '')], ['Result', (c) => [c.end_reason, endedAs(c) ?? c.chocolate_no, c.is_final && 'Final'].filter(Boolean).join(' · ')],
  ];
  const c = cyc[sel]; const cells: any[] = r.cells ?? [];
  // one cell per place: a piece measured in this cycle before one that was held (both once sat on the same place)
  const spots = [...new Map([...cells].sort((a, b) => Number(!!c?.heights?.[a.id]) - Number(!!c?.heights?.[b.id])).map((x) => [`${x.row}-${x.col}`, x])).values()].sort((a, b) => a.cell_no - b.cell_no); const map = halfCols(spots);
  const fin = (id: string) => c?.heights?.[id]?.[1];
  const finals = cells.map((x) => fin(x.id)).filter((v) => v != null).map(Number);
  const lo = Math.min(...finals), hi = Math.max(...finals);
  return (
    <Page back title={<PeCode no={r.batch_no} hint={rh(r)} serial={false} />} sub={`${r.batch_no} · ${r.machine} · ${r.total_pieces} pcs · ${runText}`}
      action={<span className="no-print"><Button kind="secondary" onClick={() => void printDoc({ name: `Result ${r.batch_no}`, w: 297, h: 210, margin: 8 })}>Print</Button></span>}>
      <style>{'@media print { header, nav, .no-print { display: none !important } @page { size: A4 landscape; margin: 8mm } .result-print td, .result-print th { padding-top: 0.25rem; padding-bottom: 0.25rem; font-size: 11px; break-inside: avoid; } .result-print tr { break-inside: avoid; } }'}</style>
      {/* screen: one run at a time, key numbers only */}
      <div className="no-print space-y-3">
        <RecipeLockCard />
        <SheetPhotos batchNo={r.batch_no} label={peShown(r.batch_no, rh(r)).code} />
        {cols.length > 1 && <Tabs value={String(sel)} onChange={(v) => setSel(Number(v))} items={cols.map((h, i) => [String(i), h] as [string, string])} />}
        {c && <>
          <div className="grid grid-cols-2 gap-2">
            {/* the height it ended with is what everybody asks first (owner 26-12-2026); the server's figure, the same as over the piece map */}
            {c.avg_final_hg != null && <div className="surface col-span-2 flex items-end justify-between gap-3 p-4" aria-label="Avg height"><div><p className="text-sm text-slate-600">Avg height</p><p className="text-4xl font-bold leading-tight tabular-nums">{n2(c.avg_final_hg)} <span className="text-xl font-semibold">mm</span></p></div>
              {finals.length > 1 && hi > lo && <p className="pb-1 text-right text-sm tabular-nums text-slate-600">lowest <b className="text-slate-900">{n2(lo)}</b><br />highest <b className="text-slate-900">{n2(hi)}</b></p>}</div>}
            <Stat label="Growth rate" value={n2(c.growth_rate) || '—'} sub={differs(c) ? `µm/h · Kodllin figure, differs from heights (${n2(c.rate_from_heights)})` : 'µm/h'} />
            <Stat label="Growth" value={c.avg_growth_hg != null ? `+${n2(c.avg_growth_hg)}` : '—'} sub={c.avg_initial_hg != null ? `mm · started at ${n2(c.avg_initial_hg)}` : 'mm'} />
            <Stat label="Run time" value={c.run_hours != null ? hhmm(Number(c.run_hours)) : '—'} sub="hours" />
            <Stat label="Weight" value={n2(c.final_wt) || '—'} sub={c.initial_wt != null ? `in ${n2(c.initial_wt)} ct` : 'ct'} />
          </div>
          <Card className="text-sm">
            <p>{d(c.start_at)} {t(c.start_at)} → {c.end_at ? `${d(c.end_at)} ${t(c.end_at)}` : <b className="text-green-700">growing</b>}</p>
            {c.started_by && <p className="text-slate-500">started by {c.started_by}</p>}
            {(c.end_reason || c.chocolate_no) && <p className="mt-1"><b>{c.end_reason ?? ''}</b>{c.chocolate_no && !endedAs(c) ? <> · <PeCode no={c.chocolate_no} /></> : ''}</p>}
            <p className="text-slate-500">{c.run_pcs || r.total_pieces} pcs{c.hold_pcs ? ` · held ${c.hold_pcs}` : ''}{c.add_pcs ? ` · added ${c.add_pcs}` : ''}</p>
            {plots[c.cycle_id] && <div className="mt-2 flex items-center gap-2"><PhotoView src={plots[c.cycle_id]} alt={`Plotting photo ${cols[sel]}`} className="h-16 w-16" /><span className="text-xs text-slate-500">Plotting photo</span></div>}
            {c.status !== 'running' && <div className="mt-2"><ResultState key={c.cycle_id} c={c} cells={cells} ver={r.layout_version} onSaved={() => setAgain((n) => n + 1)} /></div>}
          </Card>
        </>}
      </div>
      {c && finals.length > 0 && (
        <section className="min-w-0 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 print:hidden">
          <h2 className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-sm font-semibold text-slate-600"><span>Final height of each piece · {cols[sel]}</span>{c.avg_final_hg != null && <span className="text-base font-bold tabular-nums text-slate-900">Avg {n2(c.avg_final_hg)} mm</span>}</h2>
          {/* owner 19-12-2026: a wide moly scrolls inside the card instead of running off the phone */}
          <div className="w-full min-w-0 overflow-x-auto">
            <div className="min-w-0"><p className="text-center text-[11px] font-bold text-slate-500">(L) LOWER</p>
            <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${map.cols}, minmax(1rem, 1fr))` }} aria-label="Final heights">
              {spots.map((cell) => { const v = fin(cell.id);
                const tone = v == null || hi <= lo ? 0.5 : (Number(v) - lo) / (hi - lo);
                return <div key={cell.id} title={`Cell ${cell.cell_no}`} className="flex h-10 flex-col items-center leading-tight justify-center rounded border border-slate-300 text-[11px] font-semibold tabular-nums text-slate-900 sm:text-xs"
                  style={{ ...map.at(cell), background: v == null ? 'var(--color-slate-100)' : `color-mix(in oklab, var(--color-sky-500) ${Math.round(14 + tone * 50)}%, var(--color-white))` }}>{/* theme colours so it reads in dark mode too (owner 12-12-2026) */}<span className="text-[9px] font-normal">{cell.cell_no}</span>{v != null ? Number(v).toFixed(2) : '—'}</div>;
              })}
            </div>
            <p className="text-center text-[11px] font-bold text-slate-500">(F) FRONT</p></div>
          </div>
        </section>)}
      <details className="no-print rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-900/5">
        <summary className="min-h-10 cursor-pointer font-medium">More details</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-slate-500">Moly</dt><dd>{[r.moly_stacking_text, r.moly_dia && `Ø ${r.moly_dia}`, r.moly_height && `height ${r.moly_height}`].filter(Boolean).join(' · ') || '—'}</dd>
          <dt className="text-slate-500">Seed</dt><dd>{[r.seed_size && `${r.seed_size} mm`, r.seed_make].filter(Boolean).join(' · ') || '—'}</dd>
          <dt className="text-slate-500">Recipe</dt><dd>{recipeHidden ? 'Locked' : r.recipe ?? '—'}</dd>
          {c?.microscope_by && <><dt className="text-slate-500">Microscope</dt><dd>{c.microscope_by}</dd></>}
          {c?.post_leak_rate != null && <><dt className="text-slate-500">Post leak rate</dt><dd>{fromTorrMin(c.post_leak_rate)}</dd></>}
          {c?.max_rate != null && <><dt className="text-slate-500">Max / min rate</dt><dd>{n2(c.max_rate)} / {n2(c.min_rate)} µm/h</dd></>}
        </dl>
      </details>
      {/* paper copy: the full table only when printing */}
      <div className="mb-2 hidden items-center gap-3 border-b border-slate-300 pb-2 print:flex">
        <img src="/logo.svg" alt="Pearl Exim" width={1340} height={1230} className="h-14 w-auto" />
        <div><p className="text-base font-bold">Growth result · <PeCode no={r.batch_no} hint={rh(r)} /></p><p className="text-xs">{r.machine} · {r.total_pieces} pcs · {runText}</p></div>
      </div>
      <table className="result-print hidden w-full border-collapse text-[11px] print:table">
        <thead><tr><th className="border px-1 text-left">Description</th>{cols.map((h, i) => <th key={i} className="border px-1 text-left">{h}</th>)}</tr></thead>
        <tbody>{rows.map(([label, f], i) => <tr key={i}><td className="border px-1">{label}</td>{cyc.map((cc, j) => <td key={j} className="border px-1">{f(cc)}</td>)}</tr>)}</tbody>
      </table>
    </Page>
  );
}
/** A batch with no cycle yet (owner 16-12-2026, e.g. P1113): say so, and show what is known — the layout photo, pieces, height,
 *  weight and colour — with the way back to the batch. */
function NewLayout({ r }: { r: any }) {
  const [id, setId] = useState<string | null | undefined>(undefined); const [pcs, setPcs] = useState<any[] | null>(null);
  useEffect(() => {
    let stop = false;
    void supabase().from('batches').select('id').eq('batch_no', r.batch_no).is('deleted_at', null).maybeSingle().then(async ({ data }) => {
      const bid = (data as { id: string } | null)?.id ?? null; if (stop) return; setId(bid);
      if (bid) { const { data: d } = await supabase().rpc('batch_detail', { p_batch_id: bid }); if (!stop) setPcs(((d as any)?.pieces ?? []) as any[]); }
    });
    return () => { stop = true; };
  }, [r.batch_no]);
  const photos = useGallery('batch', id ?? null);
  const list = (pcs ?? []).filter((p) => !p.held);
  const hs = list.map((p) => p.height ?? p.start_height).filter((x) => x != null).map(Number);
  const wt = list.reduce((s, p) => s + (p.weight != null ? Number(p.weight) : 0), 0);
  const colours = [...list.reduce((m, p) => m.set(p.color ?? 'Not set', (m.get(p.color ?? 'Not set') ?? 0) + 1), new Map<string, number>())].filter(([c]) => c !== 'Not set');
  const name = <PeCode no={r.batch_no} hint={rh(r)} serial={false} />;
  return (
    <Page back title={name} sub={[r.batch_no, r.machine].filter(Boolean).join(' · ') || undefined}
      meta={<div className="mt-1"><Pill tone="violet">New · not started</Pill></div>}>
      <PhotoStrip photos={id === undefined ? undefined : photos?.map((g) => ({ src: g.src, full: g.full, caption: g.caption, taken_at: g.taken_at }))} label={peShown(r.batch_no, rh(r)).code} />
      <Card className="space-y-3">
        <div role="status"><p className="text-lg font-semibold text-slate-900">Newly made layout — no cycle results yet</p>
          <p className="text-sm text-slate-600">The result sheet fills in once cycle 1 starts and ends on a machine.</p></div>
        <div className="flex justify-around gap-2 border-t border-slate-100 pt-3 text-center" aria-label="Batch summary">
          {[['Pieces', String(list.length || r.total_pieces || '—'), 'pcs'], ['Height', hs.length ? (hs.reduce((a, b) => a + b, 0) / hs.length).toFixed(2) : '—', 'mm avg'],
            ['Weight', wt > 0 ? wt.toFixed(2) : '—', 'ct loaded']].map(([l, v, u]) => (
            <div key={l} className="min-w-0"><div className="text-[11px] font-medium text-slate-600">{l}</div><div className="text-xl font-bold tabular-nums text-slate-900">{v}</div><div className="text-[11px] text-slate-500">{u}</div></div>))}
        </div>
        {colours.length > 0 && <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"><span className="mr-1 text-xs font-medium text-slate-600">Colour</span>
          {colours.map(([c, n]) => <Pill key={c} tone="blue">{c} · {n}</Pill>)}</div>}
        {id && <Button full href={`/batch?id=${id}`}>Open batch {name}</Button>}
      </Card>
    </Page>);
}
export default function ResultPage() { return <Suspense fallback={<Loading text="Loading…" />}><ResultInner /></Suspense>; }
