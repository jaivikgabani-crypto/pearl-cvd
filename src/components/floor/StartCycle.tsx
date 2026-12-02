'use client';
import { useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import SignOff from '@/components/SignOff';
import { act, type Machine, suggestRunNo } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fromLocalInput, toLocalInput } from './time';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

export default function StartCycle({ m, done }: { m: Machine; done: () => void }) {
  const { person, boot } = useSession();
  const cycleNo = (m.batch?.cycles_done ?? 0) + 1;
  const isChoc = cycleNo > 1;
  const [runNo, setRunNo] = useState(suggestRunNo(m.code, m.runs_this_month));
  const [start, setStart] = useState(toLocalInput(new Date()));
  const [late, setLate] = useState('Entered late'); const [remark, setRemark] = useState('');
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const prev = m.batch?.last_cycle?.final_heights ?? {};
  const [heights, setHeights] = useState<Record<string, string>>(() => Object.fromEntries((m.batch?.cells ?? []).map((c) =>
    [String(c.cell_no), String(isChoc ? (prev[String(c.cell_no)] ?? c.start_height ?? '') : (c.start_height ?? ''))])));
  const [showH, setShowH] = useState(false); const [micro, setMicro] = useState(''); const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (!person || !m.batch) return <p>No batch on this machine.</p>;
  const startDate = fromLocalInput(start);
  const lateMin = (Date.now() - startDate.getTime()) / 60_000;
  const needsLate = lateMin > 15;
  // Main sheet: Initial Hg / SW (first cycle) or Re-growth Hg / R.SW — worked out, not typed
  const hs = Object.values(heights).map(Number).filter((x) => x > 0);
  const avgH = hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null;
  const sw = isChoc ? Number(m.batch.last_cycle?.chocolate?.weight ?? 0) || null : m.batch.cells.reduce((a, c) => a + Number(c.start_weight ?? 0), 0) || null;

  const go = () => {
    setErr(null);
    if (startDate.getTime() > Date.now() + 5 * 60_000) return setErr('Start time is in the future.');
    if (!photos.length) return setErr('Take the plotting/layout photo first.');
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Start cycle {cycleNo} · {isChoc ? `chocolate ${m.batch.last_cycle?.chocolate?.chocolate_no ?? ''}` : 'batch'}</h2>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">Run no<input className={input} value={runNo} onChange={(e) => setRunNo(e.target.value)} /></label>
        <label className="block text-sm font-medium">Start time<input type="datetime-local" className={input} value={start} onChange={(e) => setStart(e.target.value)} /></label>
        {needsLate && <label className="block text-sm font-medium text-amber-800">Entered {Math.round(lateMin)} min after start: reason
          <input className={input} value={late} onChange={(e) => setLate(e.target.value)} /></label>}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-sm" aria-label="Main sheet">
          <span><span className="block text-xs text-slate-500">{isChoc ? 'Re-growth Hg' : 'Initial Hg'}</span><b>{avgH != null ? `${avgH.toFixed(2)} mm` : '—'}</b>{hs.length > 1 && <span className="block text-[11px] text-slate-500">{Math.min(...hs).toFixed(2)}–{Math.max(...hs).toFixed(2)}</span>}</span>
          <span><span className="block text-xs text-slate-500">{isChoc ? 'R.SW' : 'Initial SW'}</span><b>{sw != null ? `${sw.toFixed(2)} ct` : '—'}</b></span>
          <span><span className="block text-xs text-slate-500">Total pcs</span><b>{m.batch.cells.length}</b></span>
        </div>
        <label className="block text-sm font-medium">Microscope checked by
          <select className={input} value={micro} onChange={(e) => setMicro(e.target.value)} aria-label="Microscope checked by">
            <option value="">—</option>{(boot?.people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="block text-sm font-medium">Remark (from the sheet)<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
        <PhotoInput label="Plotting / layout photo" kind="plotting" value={photos} onChange={setPhotos} required />
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <button onClick={() => setShowH((s) => !s)} className="flex min-h-12 w-full items-center justify-between text-left text-sm font-medium">
          <span>Start heights per cell ({m.batch.cells.length}) {isChoc ? '· from last cycle' : '· from loading'}</span><span>{showH ? '▲' : '▼'}</span></button>
        {showH && <div className="mt-2 grid grid-cols-3 gap-2">
          {m.batch.cells.map((c) => <Num key={c.cell_no} label={`Cell ${c.cell_no}`} unit="mm" value={heights[String(c.cell_no)] ?? ''} onChange={(v) => setHeights((h) => ({ ...h, [String(c.cell_no)]: v }))} />)}
        </div>}
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-green-700 text-lg font-semibold text-white">Start cycle · sign with PIN</button>
      {signing && <SignOff title={`Start ${m.code} C${cycleNo}`} onCancel={() => setSigning(false)} onSigned={async () => {
        await act('cycle.start', { cycle_id: uuid(), machine_id: m.id, batch_id: m.batch!.id, start_at: startDate.toISOString(), run_no: runNo.trim() || null,
          late_start_reason: needsLate ? (late.trim() || 'Entered late') : null, remark: remark.trim() || null, photos, microscope_by: micro || null,
          start_heights: Object.entries(heights).filter(([, v]) => v !== '').map(([k, v]) => ({ cell_no: Number(k), start: Number(v) })) }, person.id);
        done();
      }} />}
    </div>
  );
}
