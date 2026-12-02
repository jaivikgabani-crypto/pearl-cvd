'use client';
import { useMemo, useState } from 'react';
import NumPad from '@/components/NumPad';
import PhotoInput from '@/components/PhotoInput';
import { act, type Floor, fmtHours, hoursSince, type Machine } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

// Owner (01-12-2026): normally only Pcs temp, Power, Pressure, Plenum and RP change; H2 sometimes. Everything else stays the same.
type F = { key: string; label: string; unit?: string };
const MAIN: F[] = [{ key: 'temp', label: 'Pcs temp', unit: '°C' }, { key: 'power', label: 'Power', unit: 'kW' }, { key: 'm_torr', label: 'Pressure', unit: 'mTorr' },
  { key: 'plenum', label: 'Plenum' }, { key: 'ref_power', label: 'RP' }, { key: 'h2', label: 'H2', unit: 'sccm' }];
const MORE: F[] = [{ key: 'moly_temp', label: 'Moly temp', unit: '°C' }, { key: 'moly_h', label: 'Moly H', unit: 'mm' }, { key: 'chamber', label: 'Chamber' },
  { key: 'ch4', label: 'CH4', unit: 'sccm' }, { key: 'o2', label: 'O2', unit: 'sccm' }, { key: 'n2', label: 'N2', unit: 'sccm' }, { key: 'ar', label: 'Ar', unit: 'sccm' },
  { key: 'total_pcs', label: 'Total pcs' }, { key: 'size', label: 'Size', unit: 'mm' }];

export default function ReadingForm({ m, floor, type, done, goEnd, goNext }:
  { m: Machine; floor: Floor; type: 'hourly' | 'pre_process'; done: () => void; goEnd: () => void; goNext: (code: string) => void }) {
  const { person, can } = useSession();
  const start = useMemo(() => { const last: Record<string, unknown> = m.last_reading ?? {};
    return Object.fromEntries([...MAIN, ...MORE].map((f) => [f.key, last[f.key] != null ? String(last[f.key]) : ''])); }, [m.last_reading]);
  const [v, setV] = useState<Record<string, string>>(start);
  const [more, setMore] = useState(false); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [remark, setRemark] = useState('');
  const [editing, setEditing] = useState<string | null>(null); const [confirmSame, setConfirmSame] = useState<null | { thenNext: boolean }>(null); const [saving, setSaving] = useState(false);
  const next = useMemo(() => floor.machines.filter((x) => x.state === 'operational' && x.id !== m.id)
    .sort((a, b) => (hoursSince(b.last_reading?.taken_at) ?? 1e9) - (hoursSince(a.last_reading?.taken_at) ?? 1e9))[0], [floor.machines, m.id]);
  if (!person) return null;
  const fields = more ? [...MAIN, ...MORE] : MAIN;
  const changedKeys = [...MAIN, ...MORE].filter((f) => v[f.key] !== start[f.key]).map((f) => f.key);
  const save = async (thenNext: boolean, force = false) => {
    if (!changedKeys.length && !force && type === 'hourly') { setConfirmSame({ thenNext }); return; }
    setSaving(true);
    const payload: Record<string, unknown> = { reading_id: uuid(), machine_id: m.id, record_type: type, taken_at: new Date().toISOString(), remark: remark.trim() || null, photos };
    for (const f of [...MAIN, ...MORE]) payload[f.key] = v[f.key] === '' ? null : Number(v[f.key]);
    await act('reading.add', payload, person.id);
    if (thenNext && next) goNext(next.code); else done();
  };
  const order = fields.map((f) => f.key);
  const withNext = !!next && type === 'hourly';

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {m.cycle ? `Running ${fmtHours(hoursSince(m.cycle.start_at))}` : type === 'pre_process' ? 'Before start' : 'Not running'} · last reading {m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at))} ago` : '—'}
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {fields.map((f) => {
          const changed = v[f.key] !== start[f.key]; const d = changed && v[f.key] !== '' && start[f.key] !== '' ? Number(v[f.key]) - Number(start[f.key]) : null;
          return (
            <button key={f.key} onClick={() => setEditing(f.key)} aria-label={`${f.label} ${v[f.key] || 'empty'}`}
              className={`min-h-24 rounded-2xl border-2 p-3 text-left shadow-sm active:scale-[0.98] ${changed ? 'border-sky-500 bg-sky-50' : 'border-transparent bg-white'}`}>
              <span className="block text-sm font-medium text-slate-500">{f.label}</span>
              <span className="block text-3xl font-bold tabular-nums text-slate-900">{v[f.key] || '—'}<span className="ml-1 text-sm font-normal text-slate-400">{f.unit}</span></span>
              <span className={`text-xs ${changed ? 'font-semibold text-sky-700' : 'text-slate-400'}`}>{changed ? (d != null ? `${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 100) / 100)}` : 'changed') : start[f.key] === '' ? 'not entered yet' : 'same as last'}</span>
            </button>);
        })}
      </div>
      <button onClick={() => setMore((x) => !x)} className="text-sm font-medium text-slate-500 underline">{more ? 'Show fewer' : `More values (${MORE.length})`}</button>

      <details className="rounded-2xl bg-white p-3 shadow-sm">
        <summary className="min-h-10 cursor-pointer text-sm font-medium">📷 Photo inside machine{photos.length ? ` (${photos.length})` : ''} · remark</summary>
        <div className="mt-2 space-y-2">
          <PhotoInput label="Photos inside the machine" kind="reading" value={photos} onChange={setPhotos} />
          <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} />
        </div>
      </details>

      {confirmSame ? (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4" role="alert">
          <p className="mb-3 font-semibold text-amber-900">Nothing changed since the last reading. Save the same values anyway?</p>
          <div className="flex gap-2">
            <button disabled={saving} onClick={() => void save(confirmSame.thenNext, true)} className="h-12 flex-1 rounded-xl bg-amber-600 font-semibold text-white">Save anyway</button>
            <button onClick={() => { setConfirmSame(null); setEditing(MAIN[0].key); }} className="h-12 flex-1 rounded-xl border border-amber-500 bg-white font-semibold">Change values</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <button disabled={saving} onClick={() => void save(withNext)} className="flex h-16 w-full items-center justify-between rounded-2xl bg-slate-900 px-5 text-lg font-semibold text-white disabled:opacity-50">
            <span>{withNext ? `Save & next: ${next!.code}` : 'Save reading'}<span className="block text-xs font-normal text-slate-300">{changedKeys.length ? `${changedKeys.length} changed` : 'nothing changed yet'}</span></span>
            <span aria-hidden>{withNext ? '→' : '✓'}</span></button>
          {withNext && <button disabled={saving} onClick={() => void save(false)} className="h-12 w-full rounded-xl text-sm font-semibold text-slate-600">Save only</button>}
        </div>)}

      {m.state === 'operational' && can('floor.end_cycle') && (
        <button onClick={goEnd} className="w-full py-3 text-center text-sm font-semibold text-red-700 underline">End this cycle →</button>)}

      {editing && (
        <NumPad key={editing} field={[...MAIN, ...MORE].find((f) => f.key === editing)!} last={start[editing]} value={v[editing]}
          onChange={(x) => setV((s) => ({ ...s, [editing]: x }))} onClose={() => setEditing(null)}
          nextLabel={(() => { const i = order.indexOf(editing); return i >= 0 && i < order.length - 1 ? [...MAIN, ...MORE].find((f) => f.key === order[i + 1])!.label : null; })()}
          onNext={() => { const i = order.indexOf(editing); setEditing(i >= 0 && i < order.length - 1 ? order[i + 1] : null); }} />)}
    </div>
  );
}
