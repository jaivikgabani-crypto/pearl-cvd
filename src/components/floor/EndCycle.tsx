'use client';
import { useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { useState } from 'react';
import Num from '@/components/Num';
import HeightEntry from './HeightEntry';
import PhotoInput from '@/components/PhotoInput';
import SignOff from '@/components/SignOff';
import { act, batchTitle, type Floor, type Machine } from '@/lib/floor';
import { cycleMetrics } from '@/lib/formulas';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { fromLocalInput, toLocalInput } from './time';

const input = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

// owner 14-12-2026: End cycle in two steps. 1 Shut down: the operator decides, power and pressure come down, the plasma goes, the
// chamber reaches ambient; the time, reason and a shut-down photo are saved. 2 Result: the chamber is lifted, the lot taken out, each
// piece's height and the result photos are entered. The growth hours end at the shut-down time.
export default function EndCycle({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  if (m.cycle && !m.cycle.shutdown_at) return <ShutDown m={m} floor={floor} done={done} />;
  return <EndResult m={m} floor={floor} done={done} />;
}

function ReasonSelect({ floor, value, onChange }: { floor: Floor; value: string; onChange: (v: string) => void }) {
  // dropdown: most-used reasons first, then all A–Z
  const all = [...floor.reasons].sort((a, b) => a.name.localeCompare(b.name));
  const top = [...floor.reasons].filter((r) => r.uses > 0).sort((a, b) => b.uses - a.uses).slice(0, 6);
  return <select className={input} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Reason">
    <option value="">Choose the reason…</option>
    {top.length > 0 && <optgroup label="Most used">{top.map((r) => <option key={`t${r.id}`} value={r.id}>{r.name}</option>)}</optgroup>}
    <optgroup label="All reasons">{all.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>
  </select>;
}

const STEPS = ['Power and pressure brought down', 'Plasma is off', 'Chamber pressure is at ambient'];

function ShutDown({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const DK = `shutdown:${m.cycle?.id ?? m.id}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession();
  const [reasonId, setReasonId] = useDraftState(DK, 'reasonId', ''); const [at, setAt] = useDraftState(DK, 'at', toLocalInput(new Date())); const [note, setNote] = useDraftState(DK, 'note', '');
  const [ticks, setTicks] = useDraftState<boolean[]>(DK, 'ticks', STEPS.map(() => false)); const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (!person || !m.cycle) return <p>No running cycle.</p>;
  const atDate = fromLocalInput(at);
  const go = () => {
    setErr(null);
    if (!reasonId) return setErr('Why is it being shut down? Choose the reason.');
    if (atDate.getTime() <= new Date(m.cycle!.start_at).getTime()) return setErr('Shut-down time must be after the start.');
    if (atDate.getTime() > Date.now() + 5 * 60_000) return setErr('Shut-down time is in the future.');
    if (ticks.some((t) => !t)) return setErr('Tick each step once it is done.');
    if (!photos.length) return setErr('Take the shut-down photo first.');
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <div><p className="text-xs font-semibold uppercase tracking-wide text-slate-600">End cycle · step 1 of 2</p>
        <h2 className="text-lg font-bold">Shut down {m.code} · cycle {m.cycle.cycle_no}</h2>
        <p className="text-sm text-slate-600">The result (each piece&apos;s height and photos) is entered after the chamber is opened and the lot is out.</p></div>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">Why shut down?<ReasonSelect floor={floor} value={reasonId} onChange={setReasonId} /></label>
        <label className="block text-sm font-medium">Shut-down time<input type="datetime-local" className={input} value={at} onChange={(e) => setAt(e.target.value)} />
          <span className="mt-0.5 block text-xs font-normal text-slate-600">Growth hours end here: {fmtH((atDate.getTime() - new Date(m.cycle.start_at).getTime()) / 3_600_000)} of growth.</span></label>
      </section>
      <section aria-label="Shut-down steps" className="space-y-1 rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-sm font-medium">Before the chamber is lifted</p>
        {STEPS.map((s, i) => <label key={s} className="flex min-h-12 items-center gap-3 text-base">
          <input type="checkbox" className="h-6 w-6" checked={ticks[i]} onChange={(e) => setTicks((t) => t.map((x, k) => (k === i ? e.target.checked : x)))} />{s}</label>)}
      </section>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <PhotoInput label="Shut-down photo" kind="shutdown" value={photos} onChange={setPhotos} required />
        <textarea className="min-h-20 w-full rounded-xl border border-slate-300 p-3" placeholder="What was seen at shut down (optional)" aria-label="Shut-down note" value={note} onChange={(e) => setNote(e.target.value)} />
      </section>
      {err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-red-700 text-lg font-semibold text-white">Shut down · sign with PIN</button>
      {signing && <SignOff title={`Shut down ${m.code} C${m.cycle.cycle_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        await act('cycle.shutdown', { cycle_id: m.cycle!.id, machine_id: m.id, shutdown_at: atDate.toISOString(), reason_id: reasonId, note: note.trim() || null, photos }, person.id, new Date(), undefined, { draft: DK });
        done();
      }} />}
    </div>);
}
const fmtH = (h: number) => { const t = Math.round(h * 60); return t > 0 ? `${Math.floor(t / 60)} h ${t % 60} min` : '—'; };

function EndResult({ m, floor, done }: { m: Machine; floor: Floor; done: () => void }) {
  const DK = `endcycle:${m.cycle?.id ?? m.id}`;   // form draft on this phone (owner 16-12-2026)
  const { person } = useSession();
  const cells = m.batch?.cells ?? [];
  const [reasonId, setReasonId] = useDraftState(DK, 'reasonId', m.cycle?.shutdown_reason_id ?? '');
  const [end, setEnd] = useDraftState(DK, 'end', toLocalInput(m.cycle?.shutdown_at ? new Date(m.cycle.shutdown_at) : new Date())); const [remark, setRemark] = useDraftState(DK, 'remark', ''); const [leak, setLeak] = useDraftState(DK, 'leak', '');
  const [finals, setFinals] = useDraftState<Record<string, string>>(DK, 'finals', {});
  const [ch, setCh] = useDraftState(DK, 'ch', { weight: '', length: '', width: '' });
  const [color, setColor] = useDraftState(DK, 'color', floor.colors.find((c) => c.code === 'WHITE')?.id ?? '');
  const [stress, setStress] = useDraftState(DK, 'stress', floor.stress.find((s) => s.code === 'T2')?.id ?? '');
  // how it came out (owner 04-12-2026): long cycle → pieces joined into one chocolate; short cycle → separate pieces, each keeps its number
  const [result, setResult] = useDraftState<'chocolate' | 'pieces' | null>(DK, 'result', null); const [piecesW, setPiecesW] = useDraftState(DK, 'piecesW', '');
  const [isFinal, setIsFinal] = useDraftState(DK, 'isFinal', false); const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);
  const [signing, setSigning] = useState(false); const [err, setErr] = useState<string | null>(null);
  if (!person || !m.cycle || !m.batch) return <p>No running cycle.</p>;
  const startH = (n: number) => Number(m.cycle!.start_heights?.[String(n)] ?? cells.find((c) => c.cell_no === n)?.start_height ?? 0);
  const endDate = fromLocalInput(end);

  // live metrics with the same formulas the server uses
  const metrics = cycleMetrics({ startAt: new Date(m.cycle.start_at), endAt: endDate,
    cells: cells.map((c) => ({ start: startH(c.cell_no), final: finals[String(c.cell_no)] ? Number(finals[String(c.cell_no)]) : null })),
    inputWidths: cells.map((c) => Number(c.start_width ?? 0)), weightEntering: Number(m.cycle.weight_entering ?? 0), outputChocolateWeight: Number((result === 'pieces' ? piecesW : ch.weight) || 0) });
  const filled = cells.filter((c) => finals[String(c.cell_no)]).length;
  // chocolate height = average of all the cell heights entered above (owner 05-12-2026), not typed separately
  const hs = cells.map((c) => Number(finals[String(c.cell_no)])).filter((v) => v > 0);
  const avgH = hs.length ? Math.round((hs.reduce((a, v) => a + v, 0) / hs.length) * 100) / 100 : null;

  const go = () => {
    setErr(null);
    if (!reasonId) return setErr('Choose the end reason.');
    if (endDate.getTime() <= new Date(m.cycle!.start_at).getTime()) return setErr('End time must be after the start.');
    if (endDate.getTime() > Date.now() + 5 * 60_000) return setErr('End time is in the future.');
    if (!result) return setErr('Choose how it came out: chocolate or separate pieces.');
    if (result === 'chocolate' && !ch.weight) return setErr('Enter the chocolate weight.');
    // growth rate = (final − start) ÷ hours: every piece's final height is needed, for a chocolate too (owner 11-12-2026)
    if (filled < cells.length) return setErr(`Enter the final height of every ${result === 'pieces' ? 'piece' : 'cell'} (${filled} of ${cells.length} done).`);
    // weight grown = weight out − weight in: separate pieces are weighed together (owner 11-12-2026: required, was "if weighed")
    if (result === 'pieces' && !(Number(piecesW) > 0)) return setErr('Weigh all the pieces together and enter the total weight.');
    if (!photos.length) return setErr('Take the result photo first.');
    setSigning(true);
  };
  return (
    <div className="space-y-4">
      <DraftBar draft={DK} />
      <div>{m.cycle.shutdown_at && <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">End cycle · step 2 of 2</p>}
        <h2 className="text-lg font-bold">{m.cycle.shutdown_at ? 'Result' : 'End cycle'} {m.cycle.cycle_no} · {batchTitle(m.batch, 'new batch')}</h2></div>
      {m.cycle.shutdown_at ? <section className="space-y-1 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
        <p><b>Shut down</b> {new Date(m.cycle.shutdown_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
          {' · '}{floor.reasons.find((r) => r.id === m.cycle!.shutdown_reason_id)?.name ?? 'reason not loaded'}</p>
        {m.cycle.shutdown_note && <p>“{m.cycle.shutdown_note}”</p>}
        <p className="text-xs">The chamber is open and the lot is out: enter each piece&apos;s height and the result photos.</p></section>
      : <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">End reason<ReasonSelect floor={floor} value={reasonId} onChange={setReasonId} /></label>
        <label className="block text-sm font-medium">End time<input type="datetime-local" className={input} value={end} onChange={(e) => setEnd(e.target.value)} /></label>
      </section>}

      <section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Result">
        <div className="mb-2 text-sm font-medium">How did it come out?</div>
        <div className="grid grid-cols-2 gap-2">
          {([['chocolate', 'Chocolate', 'Pieces joined (long cycle)'], ['pieces', 'Separate pieces', 'Not joined (short cycle)']] as const).map(([v, t, sub]) => (
            <button key={v} type="button" onClick={() => setResult(v)} aria-pressed={result === v}
              className={`min-h-16 rounded-xl border px-3 py-2 text-left ${result === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white'}`}>
              <span className="block font-semibold">{t}</span><span className={`block text-xs ${result === v ? 'text-slate-300' : 'text-slate-500'}`}>{sub}</span></button>))}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <HeightEntry cells={cells} start={startH} values={finals} label={result === 'pieces' ? 'piece' : 'cell'}
          onChange={(n, v) => setFinals((f) => ({ ...f, [String(n)]: v }))} />
      </section>

      {result === 'pieces' && (
        <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
          <div className="col-span-2 text-sm font-medium">Separate pieces · each seed becomes a new block (B…)</div>
          <Num label="Total weight of all pieces" unit="ct" value={piecesW} onChange={setPiecesW} />
          <label className="col-span-2 flex min-h-12 items-center gap-3 text-base font-medium"><input type="checkbox" className="h-6 w-6" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
            Final cycle (pieces are finished: final details, then issue to owner)</label>
          <div className="col-span-2"><PhotoInput label="Result photos" kind="result" value={photos} onChange={setPhotos} required many /></div>
          <div className="col-span-2"><Num label="Post leak rate" value={leak} onChange={setLeak} /></div>
        </section>)}
      {result === 'chocolate' && (
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm">
        <div className="col-span-2 text-sm font-medium">Chocolate</div>
        <Num label="Weight" unit="ct" value={ch.weight} onChange={(v) => setCh((s) => ({ ...s, weight: v }))} />
        <div className="block text-sm font-medium" aria-label="Chocolate height">Height
          <div className="mt-1 flex h-12 items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3">
            <b className="text-lg tabular-nums">{avgH != null ? avgH.toFixed(2) : '—'}</b><span className="text-slate-500">mm</span></div>
          <span className="mt-0.5 block text-xs font-normal text-slate-500">{hs.length ? `average of ${hs.length} of ${cells.length} cells` : 'average of the cell heights'}</span></div>
        <Num label="Length" unit="mm" value={ch.length} onChange={(v) => setCh((s) => ({ ...s, length: v }))} />
        <Num label="Width" unit="mm" value={ch.width} onChange={(v) => setCh((s) => ({ ...s, width: v }))} />
        <label className="block text-sm font-medium">Color<select className={input} value={color} onChange={(e) => setColor(e.target.value)}>{floor.colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label className="block text-sm font-medium">Stress<select className={input} value={stress} onChange={(e) => setStress(e.target.value)}>{floor.stress.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        <label className="col-span-2 flex min-h-12 items-center gap-3 text-base font-medium"><input type="checkbox" className="h-6 w-6" checked={isFinal} onChange={(e) => setIsFinal(e.target.checked)} />
          Final chocolate (batch finished: laser separates it, then issue to owner)</label>
        <div className="col-span-2"><PhotoInput label="Result photos" kind="result" value={photos} onChange={setPhotos} required many /></div>
        <details className="col-span-2">
          <summary className="min-h-10 cursor-pointer text-sm font-medium text-slate-600">More details (post leak rate)</summary>
          <div className="mt-2 grid grid-cols-2 gap-3"><Num label="Post leak rate" value={leak} onChange={setLeak} /></div>
        </details>
        <label className="col-span-2 block text-sm font-medium">Remark<input className={input} value={remark} onChange={(e) => setRemark(e.target.value)} /></label>
      </section>)}

      <section className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-900 p-4 text-white" aria-label="Live results">
        {/* height results wait for at least one final height: with none they came out negative */}
        {[['Run hours', metrics.runHours], ['Net height', filled ? `${metrics.netHeight} mm` : '—'], ['Growth', filled ? `${metrics.avgGrowthRate} µm/h` : '—'],
          ['MKB', filled ? `${metrics.mkbPct} %` : '—'], ['Max/Min', filled ? `${metrics.maxGrowthRate}/${metrics.minGrowthRate}` : '—'],
          ['Net weight', (result === 'pieces' ? piecesW : ch.weight) ? `${metrics.netWeight} ct` : '—']].map(([k, v]) => (
          <div key={String(k)}><div className="text-[11px] text-slate-300">{k}</div><div className="text-lg font-bold">{v}</div></div>))}
      </section>
      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-red-700 text-lg font-semibold text-white">{m.cycle.shutdown_at ? 'Save result' : 'End cycle'} · sign with PIN</button>
      {signing && <SignOff title={`End ${m.code} C${m.cycle.cycle_no}`} onCancel={() => setSigning(false)} onSigned={async () => {
        await act('cycle.end', { cycle_id: m.cycle!.id, machine_id: m.id, end_at: endDate.toISOString(), reason_id: reasonId, remark: remark.trim() || null, post_leak_rate: leak ? Number(leak) : null,
          heights: cells.filter((c) => finals[String(c.cell_no)]).map((c) => ({ cell_no: c.cell_no, final: Number(finals[String(c.cell_no)]) })),
          result: result ?? 'chocolate', pieces_weight: result === 'pieces' && piecesW ? Number(piecesW) : null,
          chocolate: result === 'pieces' ? null : { weight: Number(ch.weight), length: ch.length ? Number(ch.length) : null, width: ch.width ? Number(ch.width) : null, height: avgH, color_id: color || null, stress_id: stress || null },
          is_final: isFinal, photos, free_machine: true }, person.id, new Date(),   // machine is freed; the batch waits for its next cycle on any machine
          // guided hand-off (owner 06-12-2026): a chocolate goes to the laser next; separate pieces wait on the batch page
          result !== 'pieces'
            ? { ask: 'Send the chocolate to laser now?', next: [{ label: 'Send to laser now', href: m.batch!.batch_no ? `/laser?batch=${encodeURIComponent(m.batch!.batch_no)}&end=${encodeURIComponent(endDate.toISOString())}` : '/laser' }] }
            : { ask: isFinal ? 'Fill the final details now?' : 'What next for this batch?', next: [{ label: isFinal ? 'Final details' : 'Open the batch', href: isFinal ? '/final' : `/batch?id=${m.batch!.id}` }] }, { draft: DK });
        done();
      }} />}
    </div>
  );
}
