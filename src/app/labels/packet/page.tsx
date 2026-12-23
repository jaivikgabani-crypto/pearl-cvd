'use client';
// Packet label after the Result (owner 21-12-2026, pre-launch): the physical slip that travels with the chocolate, as a crisp black-on-white
// bordered grid: QR (CH · PE##-MMMNN), M/C No, SD Date, Run No, Run Hrs (H:MM), Pcs Qty, Avg Ht, Growth Rate, WT, the planned laser
// processes (✓ when chosen, an empty box when not) and Remarks. Brother 62 × 28.9 mm by default; a larger slip and an A4 grid print
// every field without clipping. The laser plan can be changed here until the laser issue (operator / shift incharge / admin, PIN).
import { usePeNames } from '@/lib/peNames';
import { chocolateCode } from '@/lib/peCode';
import QRCode from 'qrcode';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, Loading } from '@/components/ui';
import { act, hhmm } from '@/lib/floor';
import { LASER_PLAN, LASER_PLAN_SHORT, mayPlanLaser, packetQr, slipDate, slipQr } from '@/lib/labels';
import { printDoc } from '@/lib/print';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Size = 'brother' | 'slip' | 'a4';
const SIZES: Record<Size, { label: string; w: number; h: number }> = {
  brother: { label: 'Brother 62 × 28.9 mm', w: 62, h: 28.9 }, slip: { label: 'Slip 100 × 70 mm', w: 100, h: 70 }, a4: { label: 'A4 grid', w: 210, h: 297 } };
type Slip = { cycleId: string; cycle: number | null; machine: string; run: string; sd: string | null; hours: number | null; pcs: number | null; avgH: number | null; rate: number | null; wt: number | null;
  plan: string[]; remark: string; chocolate: string | null; issued: boolean };
const n = (v: unknown) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const f = (v: number | null, d: number) => (v == null ? '—' : v.toFixed(d));

function Qr({ value, mm }: { value: string; mm: number }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className="shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ width: `${mm}mm`, height: `${mm}mm`, shapeRendering: 'crispEdges' }} aria-label={`QR ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}
const Box = ({ on }: { on: boolean }) => <span className="inline-flex h-[1em] w-[1em] shrink-0 items-center justify-center border-[0.25mm] border-[#000] leading-none" aria-label={on ? 'ticked' : 'not ticked'}>{on ? '✓' : ''}</span>;

/** the slip's values from the server (null = no such cycle) */
async function fetchSlip(key: string): Promise<Slip | null> {
  const sb = supabase(); const [kind, id] = key.split(':');
  // ?batch=<id> (batch detail): the batch's last cycle with a result
  const q = sb.from('cycles').select('id, cycle_no, run_no, kodllin_job_no, shutdown_at, end_at, start_at, run_hours, avg_batch_height, avg_growth_rate, output_weight, output_chocolate_id, machine_id, batch_id, laser_plan, laser_remark').is('deleted_at', null);
  const { data: c, error } = await (kind === 'batch' ? q.eq('batch_id', id).not('end_at', 'is', null).order('end_at', { ascending: false }).limit(1) : q.eq('id', id)).maybeSingle();
  if (error) throw error;
  if (!c) return null;
  const [{ data: mc }, { data: ch }, { data: b }, { data: li }] = await Promise.all([
    sb.from('machines').select('code').eq('id', c.machine_id).maybeSingle(),
    c.output_chocolate_id ? sb.from('chocolates').select('chocolate_no, weight, current_weight, total_pieces').eq('id', c.output_chocolate_id).maybeSingle() : Promise.resolve({ data: null }),
    c.batch_id ? sb.from('batches').select('total_pieces, ident_run').eq('id', c.batch_id).maybeSingle() : Promise.resolve({ data: null }),
    c.output_chocolate_id ? sb.from('laser_job_inputs').select('id').eq('piece_id', c.output_chocolate_id).limit(1) : Promise.resolve({ data: [] })]);
  const sd = c.shutdown_at ?? c.end_at;
  const hours = n(c.run_hours) ?? (sd && c.start_at ? (Date.parse(sd) - Date.parse(c.start_at)) / 3_600_000 : null);
  return { cycleId: c.id, cycle: c.cycle_no, machine: mc?.code ?? '', run: b?.ident_run ?? c.run_no ?? c.kodllin_job_no ?? '', sd, hours, pcs: n(ch?.total_pieces) ?? n(b?.total_pieces),
    avgH: n(c.avg_batch_height), rate: n(c.avg_growth_rate), wt: n(ch?.weight ?? ch?.current_weight) ?? n(c.output_weight), plan: c.laser_plan ?? [], remark: c.laser_remark ?? '',
    chocolate: ch?.chocolate_no ?? null, issued: !!(li as unknown[] | null)?.length };
}
function useSlip(cycleId: string) {
  const [s, setS] = useState<Slip | null | undefined>(undefined); const [err, setErr] = useState(''); const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!cycleId) return; let live = true;
    fetchSlip(cycleId).then((x) => { if (live) setS(x); }, () => { if (live) setErr('Could not load the cycle. Check the internet and open this page again.'); });
    return () => { live = false; };
  }, [cycleId, tick]);
  const load = useCallback(async () => { setTick((t) => t + 1); }, []);
  return { s, err, load };
}

function Label({ s, size }: { s: Slip; size: Size }) {
  const pe = usePeNames([s.chocolate])(s.chocolate, { machine: s.machine, run: s.run, cycle: s.cycle }); const code = pe.code; const words = s.chocolate ? code : chocolateCode(s.machine, s.run, { cycle: s.cycle });   // what people read
  const qr = slipQr(pe.info?.machine ?? s.machine, pe.info?.run ?? s.run, pe.info?.cycle ?? s.cycle, s.chocolate);   // the same lot as the words, with the year and the cycle
  const runNo = s.run.replace(/^PE\d{2}\//, '');
  const cells: [string, string][] = [['M/C No', s.machine || '—'], ['SD Date', slipDate(s.sd)], ['Run No', runNo || '—'], ['Run Hrs', hhmm(s.hours)],
    ['Pcs Qty', s.pcs != null ? String(s.pcs) : '—'], ['Avg Ht', `${f(s.avgH, 2)} mm`], ['Growth Rate', `${f(s.rate, 1)} µm/h`], ['WT', `${f(s.wt, 2)} ct`]];
  if (size === 'brother') return (
    <div className="label mx-auto flex h-[28.9mm] w-[62mm] items-stretch gap-[1mm] overflow-hidden border-[0.3mm] border-[#000] bg-[#fff] p-[0.8mm] text-[#000]">
      <div className="flex flex-col items-center justify-center"><Qr value={qr} mm={17} /><div className="mt-[0.3mm] max-w-[17mm] text-center text-[5pt] font-black leading-[1.05]">{words}</div></div>
      <div className="flex min-w-0 flex-1 flex-col justify-between leading-none">
        <div className="grid grid-cols-2 border-l-[0.2mm] border-t-[0.2mm] border-[#000] text-[5.2pt]">{cells.map(([k, v]) => (
          <div key={k} className="flex min-w-0 justify-between gap-[0.5mm] border-b-[0.2mm] border-r-[0.2mm] border-[#000] px-[0.5mm] py-[0.35mm]"><span className="shrink-0">{k === 'Growth Rate' ? 'GR' : k}</span><b className="truncate">{v}</b></div>))}</div>
        <div className="flex gap-[1.2mm] text-[5.5pt] font-bold">{LASER_PLAN.map((k) => <span key={k} className="flex items-center gap-[0.4mm]"><Box on={s.plan.includes(k)} />{LASER_PLAN_SHORT[k]}</span>)}</div>
        <div className="truncate text-[5.5pt]"><b>Rmk:</b> {s.remark || ''}</div>
      </div>
    </div>);
  const big = size === 'a4';
  return (
    <div className={`label mx-auto bg-[#fff] text-[#000] ${big ? 'w-[190mm] text-[13pt]' : 'h-[70mm] w-[100mm] text-[8.5pt]'} overflow-hidden border-[0.4mm] border-[#000]`}>
      <div className={`flex items-center gap-[2mm] border-b-[0.3mm] border-[#000] ${big ? 'p-[3mm]' : 'p-[1.5mm]'}`}>
        <Qr value={qr} mm={big ? 34 : 20} />
        <div className="min-w-0 flex-1"><div className={`${big ? 'text-[20pt]' : 'text-[12pt]'} font-black leading-tight`}>{words}</div>
          <div className="font-bold">Pearl CVD · packet{s.chocolate ? ` · ${s.chocolate}` : ''}</div></div>
      </div>
      <div className="grid grid-cols-4">{cells.map(([k, v]) => (
        <div key={k} className={`border-b-[0.3mm] border-r-[0.3mm] border-[#000] ${big ? 'px-[2mm] py-[2mm]' : 'px-[1mm] py-[0.8mm]'} [&:nth-child(4n)]:border-r-0`}>
          <div className={big ? 'text-[9pt]' : 'text-[6pt]'}>{k}</div><div className="font-black leading-tight">{v}</div></div>))}</div>
      <div className={`flex flex-wrap gap-x-[4mm] gap-y-[1mm] border-b-[0.3mm] border-[#000] ${big ? 'p-[2mm]' : 'p-[1mm]'} font-bold`}>
        <span className="mr-[1mm]">Laser:</span>{LASER_PLAN.map((k) => <span key={k} className="flex items-center gap-[1mm]"><Box on={s.plan.includes(k)} />{k}</span>)}</div>
      <div className={big ? 'min-h-[30mm] p-[2mm]' : 'p-[1mm]'}><b>Remarks:</b> {s.remark}</div>
    </div>);
}

function PlanEditor({ s, reload }: { s: Slip; reload: () => Promise<void> }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true });
  const [plan, setPlan] = useState<string[]>(s.plan); const [rem, setRem] = useState(s.remark); const [msg, setMsg] = useState('');
  if (!person) return null;
  const changed = plan.slice().sort().join() !== s.plan.slice().sort().join() || rem.trim() !== s.remark.trim();
  return (<section className="no-print surface space-y-2 rounded-2xl p-4" aria-label="Laser plan">
    <h2 className="font-semibold">Laser plan <span className="text-sm font-normal text-slate-600">· until the laser issue</span></h2>
    <div className="grid grid-cols-2 gap-2">{LASER_PLAN.map((k) => <label key={k} className="flex min-h-11 items-center gap-2 rounded-xl px-2 ring-1 ring-inset ring-slate-200">
      <input type="checkbox" className="h-5 w-5" checked={plan.includes(k)} onChange={(e) => setPlan((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} /><span className="text-sm font-medium">{k}</span></label>)}</div>
    <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Remarks" aria-label="Laser remarks" value={rem} onChange={(e) => setRem(e.target.value)} />
    {msg && <p className="text-sm text-emerald-800" role="status">{msg}</p>}
    <Button full disabled={!changed} onClick={() => gate('Laser plan', async (who) => {
      if (!mayPlanLaser(who.role, who.owner)) throw new Error('Only an operator, shift incharge or admin sets the laser plan.');
      await act('cycle.laser_plan', { cycle_id: s.cycleId, processes: plan, remark: rem.trim() || null, signed_by: who.id }, person.id, undefined, null);
      setMsg(`Saved · ${who.name}`); await reload(); })}>Save laser plan · PIN</Button>
    {pinEl}
  </section>);
}

function PacketInner() {
  const sp = useSearchParams(); const cycleId = sp.get('cycle') ? `cycle:${sp.get('cycle')}` : sp.get('batch') ? `batch:${sp.get('batch')}` : '';
  const { s, err, load } = useSlip(cycleId);
  const [size, setSize] = useState<Size>('brother'); const { person, boot } = useSession();
  const owner = !!boot?.people.find((p) => p.id === person?.personId)?.owner;
  if (!cycleId) return <main className="mx-auto max-w-3xl p-4"><Empty>Open the packet label from a cycle result.</Empty></main>;
  if (err) return <main className="mx-auto max-w-3xl p-4"><p className="text-amber-800" role="alert">{err}</p></main>;
  if (s === undefined) return <Loading text="Loading packet label…" />;
  if (!s) return <main className="mx-auto max-w-3xl p-4"><Empty>Cycle not found.</Empty></main>;
  const z = SIZES[size];
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important; max-width: none !important }
        .label, .label * { color: #000 !important; background: #fff !important; print-color-adjust: exact; -webkit-print-color-adjust: exact }
        ${size === 'a4' ? '@page { size: A4 portrait; margin: 10mm }' : `@page { size: ${z.w}mm ${z.h}mm; margin: 0 } .label { margin: 0 !important; break-inside: avoid }`} }`}</style>
      <div className="no-print flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Packet label</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        <select className="h-12 rounded-xl border border-slate-300 bg-white px-3" value={size} onChange={(e) => setSize(e.target.value as Size)} aria-label="Label size">
          {(Object.keys(SIZES) as Size[]).map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}</select>
        <button onClick={() => void printDoc({ name: `Packet ${packetQr(s.machine, s.run)}`, w: z.w, h: z.h, margin: size === 'a4' ? 10 : 0, pages: '.label' })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print</button>
      </div>
      <p className="no-print text-xs text-slate-600">{z.label} · margins None · scale 100%</p>
      <Label s={s} size={size} />
      {!s.issued && person && mayPlanLaser(person.role, owner) && <PlanEditor key={`${s.plan.join()}|${s.remark}`} s={s} reload={load} />}
      {s.issued && <p className="no-print text-sm text-slate-600">Issued to the laser: change the processes there.</p>}
    </main>);
}
export default function PacketLabelPage() { return <Suspense fallback={<Loading text="Loading…" />}><PacketInner /></Suspense>; }
