'use client';
import { useMemo, useRef, useState } from 'react';
import Num from '@/components/Num';
import PhotoInput from '@/components/PhotoInput';
import { act, type Floor, fmtHours, hoursSince, type Machine } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

// The values operators enter every time come first; the rest sit behind "More".
const MAIN: [key: string, label: string, unit?: string][] = [['power', 'Power', 'kW'], ['m_torr', 'Pressure', 'mTorr'], ['moly_temp', 'Moly temp', '°C'], ['h2', 'H2', 'sccm'], ['ch4', 'CH4', 'sccm']];
const MORE: [key: string, label: string, unit?: string][] = [['ref_power', 'Ref power', 'kW'], ['moly_h', 'Moly H', 'mm'], ['chamber', 'Chamber', '°C'], ['plenum', 'Plenum', '°C'],
  ['temp', 'Temp', '°C'], ['o2', 'O2', 'sccm'], ['n2', 'N2', 'sccm'], ['ar', 'Ar', 'sccm'], ['total_pcs', 'Total pcs'], ['size', 'Size', 'mm']];

export default function ReadingForm({ m, floor, type, done, goEnd, goNext }:
  { m: Machine; floor: Floor; type: 'hourly' | 'pre_process'; done: () => void; goEnd: () => void; goNext: (code: string) => void }) {
  const { person, can } = useSession();
  const start = useMemo(() => { const last: Record<string, unknown> = m.last_reading ?? {};
    return Object.fromEntries([...MAIN, ...MORE].map(([k]) => [k, last[k] != null ? String(last[k]) : ''])); }, [m.last_reading]);
  const [v, setV] = useState<Record<string, string>>(start);
  const [more, setMore] = useState(false); const [remark, setRemark] = useState(''); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [saved, setSaved] = useState(false);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  // next machine in the round: running, not this one, oldest reading first
  const next = useMemo(() => floor.machines.filter((x) => x.state === 'operational' && x.id !== m.id)
    .sort((a, b) => (hoursSince(b.last_reading?.taken_at) ?? 1e9) - (hoursSince(a.last_reading?.taken_at) ?? 1e9))[0], [floor.machines, m.id]);
  if (!person) return null;
  const changed = (k: string) => v[k] !== start[k];
  const fields = more ? [...MAIN, ...MORE] : MAIN;
  const save = async (thenNext: boolean) => {
    const payload: Record<string, unknown> = { reading_id: uuid(), machine_id: m.id, record_type: type, taken_at: new Date().toISOString(), remark: remark.trim() || null, photos };
    for (const [k] of [...MAIN, ...MORE]) payload[k] = v[k] === '' ? null : Number(v[k]);
    await act('reading.add', payload, person.id);
    setSaved(true);
    if (thenNext && next) goNext(next.code); else done();
  };
  const runH = m.cycle ? hoursSince(m.cycle.start_at) : null;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between rounded-2xl bg-white p-3 shadow-sm">
        <div><div className="text-lg font-bold">{type === 'pre_process' ? 'Pre-process data' : 'Reading'}</div>
          <div className="text-sm text-slate-600">{m.cycle ? `C${m.cycle.cycle_no} · running ${fmtHours(runH)}` : 'Not running'} · last reading {m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at))} ago` : 'none'}</div></div>
        {m.state === 'operational' && can('floor.end_cycle') && (
          <button onClick={goEnd} className="min-h-12 rounded-xl border-2 border-red-600 px-3 font-semibold text-red-700">End cycle</button>)}
      </div>
      <p className="text-xs text-slate-500">Last values are filled in. Change only what is different (changed boxes turn blue).</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {fields.map(([k, label, unit], i) => (
          <div key={k} className={changed(k) ? 'rounded-xl ring-2 ring-sky-500' : ''}>
            <Num ref={(el) => { refs.current[i] = el; }} label={label} unit={unit} value={v[k]} onChange={(x) => setV((s) => ({ ...s, [k]: x }))}
                 onEnter={() => refs.current[i + 1]?.focus()} />
          </div>))}
      </div>
      <button onClick={() => setMore((x) => !x)} className="h-11 w-full rounded-xl border border-slate-300 bg-white text-sm">{more ? 'Fewer fields ▲' : `More fields (${MORE.length}) ▼`}</button>
      <PhotoInput label="Photos inside the machine" kind="reading" value={photos} onChange={setPhotos} />
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} />
      {next && type === 'hourly' && (
        <button disabled={saved} onClick={() => void save(true)} className="flex h-16 w-full items-center justify-between rounded-2xl bg-slate-900 px-5 text-lg font-semibold text-white disabled:opacity-50">
          <span>Save &amp; next: {next.code}</span><span aria-hidden>→</span></button>)}
      <button disabled={saved} onClick={() => void save(false)} className={`h-14 w-full rounded-2xl text-lg font-semibold disabled:opacity-50 ${next && type === 'hourly' ? 'border border-slate-300 bg-white' : 'bg-slate-900 text-white'}`}>Save reading</button>
    </div>
  );
}
