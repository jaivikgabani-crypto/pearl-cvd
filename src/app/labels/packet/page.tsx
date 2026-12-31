'use client';
// Packet label after the Result (owner 21-12-2026, pre-launch): the physical slip that travels with the chocolate, as a crisp black-on-white
// label: QR, run, pieces, average height, weight, SD date, run hours, growth rate, the planned laser processes (✓ when chosen, an empty box when not)
// and Remarks. Brother 62 × 28.9 mm by default (components/labels/LotLabel.tsx, owner 26-12-2026); a larger slip and an A4 grid print every field in full. The laser plan can be changed here until the laser issue (operator / shift incharge / admin, PIN).
import { usePeNames } from '@/lib/peNames';
import { looseStock } from '@/lib/runNames';
import { packetCode, parseRunCode, runFrom } from '@/lib/peCode';
import Qr from '@/components/Qr';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { SeedStartLine } from '@/components/SeedStart';
import { ConfirmBox } from '@/components/boxes/BoxWaiting';
import { usePinGate } from '@/components/SignOff';
import SrTarget, { badTarget } from '@/components/SrTarget';
import { Button, Empty, Loading } from '@/components/ui';
import { act, hhmm } from '@/lib/floor';
import { LabelPaper, LotLabel, LOT_PRINT_CSS } from '@/components/labels/LotLabel';
import { lotStats, runLine, runTight, runWords } from '@/lib/lotLabel';
import { useOwnCode } from '@/lib/resultLabel';
import Link from 'next/link';
import { PeCode } from '@/components/PeCode';
import { LASER_PLAN, LASER_PLAN_SHORT, mayPlanLaser, packetQr, slipDate, slipQr } from '@/lib/labels';
import { printDoc } from '@/lib/print';
import { parseTarget, SEED_REMOVE, type SeedStart, seedStartText, srText, umToMm } from '@/lib/seedHeight';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Size = 'brother' | 'slip' | 'a4';
const SIZES: Record<Size, { label: string; w: number; h: number }> = {
  brother: { label: 'Brother 62 × 28.9 mm', w: 62, h: 28.9 }, slip: { label: 'Slip 100 × 70 mm', w: 100, h: 70 }, a4: { label: 'A4 grid', w: 210, h: 297 } };
/** server packet_slip (0175): the height the cycle ENDED with, what the lot weighs now, its own number; `issued`: it went to the laser (a cancelled issue is none) */
interface Slip { cycle_id: string; cycle: number | null; kind: 'chocolate' | 'packet'; no: string | null; machine: string | null; first_machine: string | null; run: string | null; trial?: boolean; sd: string | null; start: string | null; hours: number | null; rate: number | null;
  height: number | null; pcs: number | null; ct: number | null; plan: string[]; remark: string | null; sr_target_um: number | null; issued: boolean; seed: SeedStart | null }
const f = (v: number | null, d: number) => (v == null ? '—' : Number(v).toFixed(d));
/** the run without its machine and year: "PE12/NOV01-26" → "NOV01", as in the name above it */
const runShort = (run: string | null) => { const r = parseRunCode(run); return r.key || (run ?? '').replace(/^PE\d{2}[/-]/, '') || '—'; };

const Box = ({ on }: { on: boolean }) => <span className="inline-flex h-[1em] w-[1em] shrink-0 items-center justify-center border-[0.25mm] border-[#000] leading-none" aria-label={on ? 'ticked' : 'not ticked'}>{on ? '✓' : ''}</span>;

/** the slip's values from the server (null = no such cycle) */
async function fetchSlip(key: string): Promise<Slip | null> {
  const [kind, id] = key.split(':');   // ?batch=<id> (batch detail): the batch's last cycle with a result
  const { data, error } = await supabase().rpc('packet_slip', kind === 'batch' ? { p_batch: id } : { p_cycle: id }); if (error) throw error;
  return (data as Slip | null) ?? null;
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

function Label({ s, size, packet = null, batch = null }: { s: Slip; size: Size; packet?: string | null; /** printed beside the thing's own number */ batch?: string | null }) {
  // PE20/PE22 = it came off PE20, its batch started on PE22 (27-12-2026)
  const pe = usePeNames([s.no])(s.no, { machine: s.machine, run: s.run, cycle: s.cycle, trial: s.trial });
  const words = !(s.machine || s.first_machine || s.run) ? looseStock(packet ?? s.no ?? 'packet') : s.kind === 'chocolate' ? pe.code : packetCode(s.machine ?? s.first_machine, runFrom(s.first_machine, s.run), { cycle: s.cycle, trial: s.trial });
  const qr = slipQr(s.machine ?? s.first_machine, s.run, packet ?? s.no); const alsoBatch = batch && batch !== (packet ?? s.no) ? batch : null;
  const hours = s.hours ?? (s.sd && s.start ? (Date.parse(s.sd) - Date.parse(s.start)) / 3_600_000 : null); const sr = s.plan.includes(SEED_REMOVE) ? srText(s.sr_target_um) : null;
  const cells: [string, string][] = [['M/C No', s.machine || '—'], ['SD Date', slipDate(s.sd)], ['Run No', runShort(s.run)], ['Run Hrs', hhmm(hours)],
    ['Pcs Qty', s.pcs != null ? String(s.pcs) : '—'], ['Avg Ht', `${f(s.height, 2)} mm`], ['Growth Rate', `${f(s.rate, 1)} µm/h`], ['WT', `${f(s.ct, 2)} ct`]];
  if (size === 'brother') return (
    <LotLabel kind={s.kind === 'chocolate' ? 'chocolate' : 'blocks'} qr={qr} caption={runTight(words)} run={runWords(words)} own={packet ?? s.no} stats={lotStats(s.kind === 'chocolate' ? 'chocolate' : 'blocks', { pcs: s.pcs }, s.height, s.ct)}
      lead={alsoBatch} spec={runLine(s.sd, hours, s.rate)} plan={LASER_PLAN.map((k) => ({ word: k === SEED_REMOVE && sr ? sr.replace(' µm', 'µm') : LASER_PLAN_SHORT[k], on: s.plan.includes(k) }))}
      foot={<>C1 <b>{s.seed ? umToMm(s.seed.um) : 'not linked'}</b></>} remark={s.remark} />);
  const big = size === 'a4';
  return (
    <div className={`label mx-auto bg-[#fff] text-[#000] ${big ? 'w-[190mm] text-[13pt]' : 'h-[70mm] w-[100mm] text-[8.5pt]'} overflow-hidden border-[0.4mm] border-[#000]`}>
      <div className={`flex items-center gap-[2mm] border-b-[0.3mm] border-[#000] ${big ? 'p-[3mm]' : 'p-[1.5mm]'}`}>
        <Qr value={qr} mm={big ? 34 : 20} />
        <div className="min-w-0 flex-1"><div className={`${big ? 'text-[20pt]' : 'text-[12pt]'} font-black leading-tight`}>{words}</div>
          <div className="font-bold">Pearl CVD · packet{packet ?? s.no ? ` · ${packet ?? s.no}` : ''}{alsoBatch ? ` · ${alsoBatch}` : ''}</div></div>
      </div>
      <div className="grid grid-cols-4">{cells.map(([k, v]) => (
        <div key={k} className={`border-b-[0.3mm] border-r-[0.3mm] border-[#000] ${big ? 'px-[2mm] py-[2mm]' : 'px-[1mm] py-[0.8mm]'} [&:nth-child(4n)]:border-r-0`}>
          <div className={big ? 'text-[9pt]' : 'text-[6pt]'}>{k}</div><div className="font-black leading-tight">{v}</div></div>))}</div>
      <div className={`flex flex-wrap gap-x-[4mm] gap-y-[1mm] border-b-[0.3mm] border-[#000] ${big ? 'p-[2mm]' : 'p-[1mm]'} font-bold`}>
        <span className="mr-[1mm]">Laser:</span>{LASER_PLAN.map((k) => <span key={k} className="flex items-center gap-[1mm]"><Box on={s.plan.includes(k)} />{k === SEED_REMOVE && sr ? `${k} (${sr})` : k}</span>)}<span className="font-normal">Seed start (C1): <b>{seedStartText(s.seed)}</b></span></div>
      <div className={big ? 'min-h-[30mm] p-[2mm]' : 'p-[1mm]'}><b>Remarks:</b> {s.remark}</div>
    </div>);
}

function PlanEditor({ s, reload, saved }: { s: Slip; reload: () => Promise<void>; saved: (who: string) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true }); const was = s.remark ?? '';
  const [plan, setPlan] = useState<string[]>(s.plan); const [rem, setRem] = useState(was); const [sr, setSr] = useState(s.sr_target_um ? String(s.sr_target_um) : '');
  if (!person) return null;
  const on = plan.includes(SEED_REMOVE); const um = on ? parseTarget(sr) : null; const bad = badTarget(on, sr);
  const changed = plan.slice().sort().join() !== s.plan.slice().sort().join() || rem.trim() !== was.trim() || um !== (s.plan.includes(SEED_REMOVE) ? s.sr_target_um ?? null : null);
  return (<section className="no-print surface space-y-2 rounded-2xl p-4" aria-label="Laser plan">
    <h2 className="font-semibold">Laser plan <span className="text-sm font-normal text-slate-600">· until the laser issue</span></h2>
    <SeedStartLine s={s.seed} />
    <div className="grid grid-cols-2 gap-2">{LASER_PLAN.map((k) => <label key={k} className="flex min-h-11 items-center gap-2 rounded-xl px-2 ring-1 ring-inset ring-slate-200">
      <input type="checkbox" className="h-5 w-5" checked={plan.includes(k)} onChange={(e) => setPlan((x) => (e.target.checked ? [...x, k] : x.filter((y) => y !== k)))} /><span className="text-sm font-medium">{k}</span></label>)}</div>
    {on && <SrTarget value={sr} onChange={setSr} />}
    <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Remarks" aria-label="Laser remarks" value={rem} onChange={(e) => setRem(e.target.value)} />
    <Button full disabled={(!changed && !bad) || !!bad} onClick={() => gate('Laser plan', async (who) => {
      if (!mayPlanLaser(who.role, who.owner)) throw new Error('Only an operator, shift incharge or admin sets the laser plan.');
      await act('cycle.laser_plan', { cycle_id: s.cycle_id, processes: plan, remark: rem.trim() || null, ...(on ? { sr_target_um: um } : {}), signed_by: who.id }, person.id, undefined, null);
      saved(who.name); await reload(); })}>{changed || bad ? 'Save laser plan · PIN' : 'Laser plan is saved'}</Button>
    {pinEl}
  </section>);
}

const Paper = ({ size, children }: { size: Size; children: React.ReactNode }) => (size === 'brother' ? <LabelPaper>{children}</LabelPaper> : <>{children}</>);

function PacketInner() {
  const sp = useSearchParams(); const cycleId = sp.get('cycle') ? `cycle:${sp.get('cycle')}` : sp.get('batch') ? `batch:${sp.get('batch')}` : '';
  const { s, err, load } = useSlip(cycleId); const own = useOwnCode(s);
  const [size, setSize] = useState<Size>('brother'); const { person, boot } = useSession();
  const [saved, setSaved] = useState('');   // kept here: the editor below starts anew with the saved plan and lost its own message (audit bug 10)
  const owner = !!boot?.people.find((p) => p.id === person?.personId)?.owner;
  if (!cycleId) return <main className="mx-auto max-w-3xl p-4"><Empty>Open the packet label from a cycle result.</Empty></main>;
  if (err) return <main className="mx-auto max-w-3xl p-4"><p className="text-amber-800" role="alert">{err}</p></main>;
  if (s === undefined) return <Loading text="Loading packet label…" />;
  if (!s) return <main className="mx-auto max-w-3xl p-4"><Empty>Cycle not found.</Empty></main>;
  const z = SIZES[size];
  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 pb-6 pt-4">
      <style>{size === 'brother' ? LOT_PRINT_CSS : `@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important; max-width: none !important }
        .label, .label * { color: #000 !important; background: #fff !important; print-color-adjust: exact; -webkit-print-color-adjust: exact }
        ${size === 'a4' ? '@page { size: A4 portrait; margin: 10mm }' : `@page { size: ${z.w}mm ${z.h}mm; margin: 0 } .label { margin: 0 !important; break-inside: avoid }`} }`}</style>
      <div className="no-print flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">Packet label</h1>
        <Button kind="ghost" onClick={() => history.back()}>Back</Button>
        <select className="h-12 rounded-xl border border-slate-300 bg-white px-3" value={size} onChange={(e) => setSize(e.target.value as Size)} aria-label="Label size">
          {(Object.keys(SIZES) as Size[]).map((k) => <option key={k} value={k}>{SIZES[k].label}</option>)}</select>
        <button onClick={() => void printDoc({ name: `Packet ${packetQr(s.machine ?? s.first_machine, s.run)}`, w: z.w, h: z.h, margin: size === 'a4' ? 10 : 0, pages: '.label' })} disabled={own === undefined} className="h-12 rounded-xl btn-liquid px-5 font-semibold disabled:opacity-40">Print</button>
      </div>
      <p className="no-print text-xs text-slate-600">{z.label} · margins None · scale 100%</p>
      <Paper size={size}><Label s={s} size={size} packet={own?.packet} batch={own?.batch} /></Paper>
      {s.kind !== 'chocolate' && own !== undefined && !own?.packet && <section className="no-print space-y-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900" aria-label="Packet number">
        {own?.packets.length ? <><p>These pieces are in {own.packets.length === 1 ? 'a packet with another count' : `${own.packets.length} packets`}: print each packet’s own label.</p>
          {own.packets.map((l) => <Link key={l.id} href={`/packet?id=${l.id}&print=label`} className="flex min-h-11 items-center font-semibold underline">Print packet label ·&nbsp;<PeCode no={l.no} />&nbsp;· {l.items.length} pcs</Link>)}</>
          : own ? <p>No packet yet: this label carries the batch number {s.no}. {s.issued ? '' : 'Choose the box first, then print: the label then carries the packet’s own number.'}</p>
          : <p>The packet could not be read: this label carries {s.no}. Check the internet and open this page again.</p>}
      </section>}
      {!s.issued && <ConfirmBox match={(l) => l.cycle_id === s.cycle_id} />}
      {saved && <p role="status" className="no-print rounded-2xl bg-emerald-600 p-4 text-lg font-semibold text-white">✓ Laser plan saved · {saved}</p>}
      {!s.issued && person && mayPlanLaser(person.role, owner) && <PlanEditor key={`${s.plan.join()}|${s.remark}|${s.sr_target_um}`} s={s} reload={load} saved={setSaved} />}
      {s.issued && <p className="no-print text-sm text-slate-600">Issued to the laser: change the processes there.</p>}
    </main>);
}
export default function PacketLabelPage() { return <Suspense fallback={<Loading text="Loading…" />}><PacketInner /></Suspense>; }
