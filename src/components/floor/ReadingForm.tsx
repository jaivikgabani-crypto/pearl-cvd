'use client';
import { useRef, useState } from 'react';
import Num from '@/components/Num';
import { act, type Machine } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const FIELDS: [key: string, label: string, unit?: string][] = [
  ['power', 'Power', 'kW'], ['ref_power', 'Ref power', 'kW'], ['m_torr', 'Pressure', 'mTorr'], ['moly_temp', 'Moly temp', '°C'],
  ['moly_h', 'Moly H', 'mm'], ['chamber', 'Chamber', '°C'], ['plenum', 'Plenum', '°C'], ['temp', 'Temp', '°C'],
  ['h2', 'H2', 'sccm'], ['ch4', 'CH4', 'sccm'], ['o2', 'O2', 'sccm'], ['n2', 'N2', 'sccm'], ['ar', 'Ar', 'sccm'],
  ['total_pcs', 'Total pcs'], ['size', 'Size', 'mm'],
];

export default function ReadingForm({ m, type, done }: { m: Machine; type: 'hourly' | 'pre_process'; done: () => void }) {
  const { person } = useSession();
  const last: Record<string, unknown> = m.last_reading ?? {};
  // pre-filled with the previous values so a reading takes ~15 seconds
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, last[k] != null ? String(last[k]) : ''])));
  const [remark, setRemark] = useState('');
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  if (!person) return null;
  const save = async () => {
    const payload: Record<string, unknown> = { reading_id: uuid(), machine_id: m.id, record_type: type, taken_at: new Date().toISOString(), remark: remark.trim() || null };
    for (const [k] of FIELDS) payload[k] = v[k] === '' ? null : Number(v[k]);
    await act('reading.add', payload, person.id);
    done();
  };
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">{type === 'pre_process' ? 'Pre-process data' : 'Reading'} · {m.code}</h2>
      <p className="text-xs text-slate-500">Filled with the last values. Change only what is different.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FIELDS.map(([k, label, unit], i) => (
          <Num key={k} ref={(el) => { refs.current[i] = el; }} label={label} unit={unit} value={v[k]} onChange={(x) => setV((s) => ({ ...s, [k]: x }))}
               onEnter={() => refs.current[i + 1]?.focus()} />))}
      </div>
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark" value={remark} onChange={(e) => setRemark(e.target.value)} />
      <button onClick={() => void save()} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Save reading</button>
    </div>
  );
}
