'use client';
import { useMemo, useRef, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff from '@/components/SignOff';
import { act, type Floor, type Machine } from '@/lib/floor';
import { cycleMetrics } from '@/lib/formulas';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { fromLocalInput, toLocalInput } from './time';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

export default function EndCycle({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const { person } = useSession();
  const cells = m.batch?.cells ?? [];
  const [reasonId, setReasonId] = useState('');
  const [end, setEnd] = useState(toLocalInput(new Date())); const [remark, setRemark] = useState(''); const [leak, setLeak] = useState('');
  const [finals, setFinals] = useState<Record<string, string>>({});
  const [ch, setCh] = useState({ weight: '', length: '', width: '', height: '' });
  const [color, setColor] = useState(floor.colors.find((c) => c.code === 'WHITE')?.id ?? '');
  const [stress, setStress] = useState(floor.stress.find((s) => s.code === 'T2')?.id ?? '');
  const [isFinal, setIsFinal] = useState(false); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // dropdown: most-used reasons first, then all A–Z
  const allReasons = useMemo(() => [...floor.reasons].sort((a, b) => a.name.localeCompare(b.name)), [floor.reasons]);
  const topReasons = useMemo(() => [...floor.reasons].filter((r) => r.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 6), [floor.reasons]);
  if (!person || !m.cycle || !m.batch) return <p>No running cycle.</p>;
  const startH = (n: number) => Number(m.cycle!.start_heights?.[String(n)] ?? cells.find((c) => c.cell_no === n)?.start_height ?? 0);
  const endDate = fromLocalInput(end);

  // live metrics with the same formulas the server uses
  const metrics = cycleMetrics({ startAt: new Date(m.cycle.start_at), endAt: endDate,
    cells: cells.map((c) => ({ start: startH(c.cell_no), final: finals[String(c.cell_no)] ? Number(finals[String(c.cell_no)]) : null })),
    inputWidths: cells.map((c) => Number(c.start_width ?? 0)), weightEntering: Number(m.cycle.weight_entering ?? 0), outputChocolateWeight: Number(ch.weight || 0) });
  const lower = cells.filter((c) => finals[String(c.cell_no)] && Number(finals[String(c.cell_no)]) > 0 && Number(finals[String(c.cell_no)]) < startH(c.cell_no));
  const filled = cells.filter((c) => finals[String(c.cell_no)]).length;

  const go = () => {
    setErr(null);
    if (!reasonId) return setErr('Choose the end reason.');
    if (endDate.getTime() <= new Date(m.cycle!.start_at).getTime()) return setErr('End time must be after the start.');
    if (endDate.getTime() > Date.now() + 5 * 60_000) return setErr('End time is in the future.');
    if (!ch.weight) return setErr('Enter the chocolate weight.');
    if (!photos.length) return setErr('Take the result photo first.');
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">End cycle {m.cycle.cycle_no} · {m.batch.batch_no ?? 'new batch'}</h2>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">End reason
          <select className={input} value={reasonId} onChange={(e) => setReasonId(e.target.value)} aria-label="End reason">
            <option value="">Choose the reason…</option>
            {topReasons.length > 0 && <optgroup label="Most used">{topReasons.map((r) => <option key={`t${r.id}`} value={r.id}>{r.name}</option>)}</optgroup>}
            <optgroup label="All reasons">{allReasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
          </select>
        </label>
        <label className="block text-sm font-medium">End time<input type="datetime-local" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex justify-between text-sm font-medium"><span>Final height per cell</span><span>{filled}/{cells.length}</span></div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {cells.map((c, i) => (
            <Num key={c.cell_no} ref={(el) => { refs.current[i] = el; }} label={`${c.cell_no} · start ${startH(c.cell_no).toFixed(2)}`} unit="mm"
                 value={finals[String(c.cell_no)] ?? ''} onChange={(v) => setFinals((f) => ({ ...f, [String(c.cell_no)]: v }))}
                 onEnter={() => refs.current[i + 1]?.focus()}
                 className={lower.includes(c) ? 'text-amber-700' : ''} />))}
        </div>
        {lower.length > 0 && <p className="mt-2 text-sm text-amber-700">Lower than start: cell {lower.map((c) => c.cell_no).join(', ')} (allowed, please check).</p>}
      </section>

      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="col-span-2 text-sm font-medium">Chocolate</div>
        <Num label="Weight" unit="ct" value={ch.weight} onChange={(v) => setCh((s) => ({ ...s, weight: v }))} />
        <Num label="Height" unit="mm" value={ch.height} onChange={(v) => setCh((s) => ({ ...s, height: v }))} />
        <Num label="Length" unit="mm" value={ch.length} onChange={(v) => setCh((s) => ({ ...s, length: v }))} />
        <Num label="Width" unit="mm" value={ch.width} onChange={(v) => setCh((s) => ({ ...s, width: v }))} />
        <label className="block text-sm font-medium">Color<select className={input} value={color} onChange={(e) => setColor(e.target.value)}>{floor.colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label className="block text-sm font-medium">Stress<select className={input} value={stress} onChange={(e) => setStress(e.target.value)}>{floor.stress.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label className="col-span-2 flex min-h-12 items-center gap-3 text-base font-medium"><input type="checkbox" className="h-6 w-6" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
          Final chocolate (batch finished, goes to laser cutting)</label>
        <div className="col-span-2"><PhotoInput label="Result photo" kind="result" value={photos} onChange={setPhotos} required /></div>
        <details className="col-span-2">
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-slate-600">More details (post leak rate)</summary>
          <div className="mt-2 grid grid-cols-2 gap-3"><Num label="Post leak rate" value={leak} onChange={setLeak} /></div>
        </details>
        <label className="col-span-2 block text-sm font-medium">Remark<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
      </section>

      <section className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 p-4 text-white" aria-label="Live results">
        {[['Run hours', metrics.runHours], ['Net height', `${metrics.netHeight} mm`], ['Growth', `${metrics.avgGrowthRate} µm/h`],
          ['MKB', `${metrics.mkbPct} %`], ['Max/Min', `${metrics.maxGrowthRate}/${metrics.minGrowthRate}`], ['Net weight', ch.weight ? `${metrics.netWeight} ct` : '—']].map(([k, v]) => (
          <div key={String(k)}><div className="text-[11px] uppercase text-slate-400">{k}</div><div className="text-lg font-bold">{v}</div></div>))}
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-red-700 text-lg font-semibold text-white">End cycle · sign with PIN</button>
      {signing && <SignOff title={`End ${m.code} C${m.cycle.cycle_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        await act('cycle.end', { cycle_id: m.cycle!.id, machine_id: m.id, end_at: endDate.toISOString(), reason_id: reasonId, remark: remark.trim() || null, post_leak_rate: leak ? Number(leak) : null,
          heights: cells.filter((c) => finals[String(c.cell_no)]).map((c) => ({ cell_no: c.cell_no, final: Number(finals[String(c.cell_no)]) })),
          chocolate: { weight: Number(ch.weight), length: ch.length ? Number(ch.length) : null, width: ch.width ? Number(ch.width) : null, height: ch.height ? Number(ch.height) : null, color_id: color || null, stress_id: stress || null },
          is_final: isFinal, photos, free_machine: true }, person.id);   // machine is freed; the batch waits for its next cycle on any machine
        done();
      }} />}
    </div>
  );
}
