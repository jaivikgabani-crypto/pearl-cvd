'use client';
import { useMemo, useState } from 'react';
import NumPad from '@/components/NumPad';
import PhotoInput from '@/components/PhotoInput';
import { act, type Floor, fmtHours, hhmm, hoursSince, type Machine, sheetTime } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

// Owner (02-12-2026, photo of the Running Sheet): Temp · Power (W) · RP · Chamber Pr. Set / Act. · Plenum Pr. Set / Act. — in that order.
// Set values rarely change: they are prefilled and skipped by "Next" (tap the tile to change one). H2 and the rest are under "More".
type F = { key: string; label: string; unit?: string; set?: boolean };
const MAIN: F[] = [{ key: 'temp', label: 'Temp', unit: '°C' }, { key: 'power', label: 'Power', unit: 'W' }, { key: 'ref_power', label: 'RP' },
  { key: 'chamber_set', label: 'Chamber Set', set: true }, { key: 'chamber', label: 'Chamber Act.' },
  { key: 'plenum_set', label: 'Plenum Set', set: true }, { key: 'plenum', label: 'Plenum Act.' }];
// Owner 02-12-2026: the gas recipe is set in the machine and not shown to operators except H2; nothing else (pieces, size) changes while running.
const H2: F = { key: 'h2', label: 'H2', unit: 'sccm' };
const PRE: F[] = [{ key: 'm_torr', label: 'Pressure', unit: 'mTorr' }, { key: 'moly_temp', label: 'Moly temp', unit: '°C' },
  { key: 'moly_h', label: 'Moly H', unit: 'mm' }, { key: 'total_pcs', label: 'Total pcs' }, { key: 'size', label: 'Size', unit: 'mm' }];
export default function ReadingForm({ m, floor, type, done, goEnd, goNext }:
  { m: Machine; floor: Floor; type: 'hourly' | 'pre_process'; done: () => void; goEnd: () => void; goNext: (code: string) => void }) {
  const { person, can } = useSession();
  const MORE = type === 'pre_process' ? PRE : [];
  const ALL = [...MAIN, H2, ...MORE];
  const start = useMemo(() => { const last: Record<string, unknown> = m.last_reading ?? {};
    return Object.fromEntries([...MAIN, H2, ...PRE].map((f) => [f.key, last[f.key] != null ? String(last[f.key]) : ''])); }, [m.last_reading]);
  const [v, setV] = useState<Record<string, string>>(start);
  const [more, setMore] = useState(false); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [remark, setRemark] = useState('');
  const [editing, setEditing] = useState<string | null>(null); const [when, setWhen] = useState(''); const [askTime, setAskTime] = useState(false); const [confirmSame, setConfirmSame] = useState<null | { thenNext: boolean }>(null); const [saving, setSaving] = useState(false);
  const next = useMemo(() => floor.machines.filter((x) => x.state === 'operational' && x.id !== m.id)
    .sort((a, b) => (hoursSince(b.last_reading?.taken_at) ?? 1e9) - (hoursSince(a.last_reading?.taken_at) ?? 1e9))[0], [floor.machines, m.id]);
  if (!person) return null;
  const fields = more ? ALL : [...MAIN, H2];
  const changedKeys = ALL.filter((f) => v[f.key] !== start[f.key]).map((f) => f.key);
  const save = async (thenNext: boolean, force = false) => {
    if (!changedKeys.length && !force && type === 'hourly') { setConfirmSame({ thenNext }); return; }
    setSaving(true);
    const at = (when && sheetTime(when)) || new Date();
    if (m.cycle && at < new Date(m.cycle.start_at)) { setSaving(false); setAskTime(true); return; }
    const payload: Record<string, unknown> = { reading_id: uuid(), machine_id: m.id, record_type: type, taken_at: at.toISOString(), remark: remark.trim() || null, photos };
    for (const f of ALL) payload[f.key] = v[f.key] === '' ? null : Number(v[f.key]);
    await act('reading.add', payload, person.id);
    if (thenNext && next) goNext(next.code); else done();
  };
  const order = fields.filter((f) => !f.set).map((f) => f.key);
  const withNext = !!next && type === 'hourly';

  const tile = (f: F, small = false) => {
    const changed = v[f.key] !== start[f.key]; const d = changed && v[f.key] !== '' && start[f.key] !== '' ? Number(v[f.key]) - Number(start[f.key]) : null;
    return (
      <button key={f.key} onClick={() => setEditing(f.key)} aria-label={`${f.label} ${v[f.key] || 'empty'}`}
        className={`min-h-24 rounded-2xl border-2 text-left shadow-sm active:scale-[0.98] ${small ? 'p-2.5' : 'p-3'} ${changed ? 'border-sky-500 bg-sky-50' : f.set ? 'border-transparent bg-slate-100' : 'border-transparent bg-white'}`}>
        <span className="block text-sm font-medium text-slate-500">{f.label}</span>
        <span className={`block font-bold tabular-nums text-slate-900 ${small ? 'text-2xl' : 'text-3xl'}`}>{v[f.key] || '—'}<span className="ml-1 text-xs font-normal text-slate-400">{f.unit}</span></span>
        <span className={`text-xs ${changed ? 'font-semibold text-sky-700' : 'text-slate-400'}`}>{changed ? (d != null ? `${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 100) / 100)}` : 'changed') : start[f.key] === '' ? 'not entered yet' : f.set ? 'same' : 'same as last'}</span>
      </button>);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <span>{m.cycle?.run_no && <>Run no <b className="text-slate-900">{m.cycle.run_no}</b> · </>}{m.cycle ? <>Running hrs <b className="tabular-nums text-slate-900">{hhmm(((when && sheetTime(when)) || new Date()).getTime() / 3_600_000 - new Date(m.cycle.start_at).getTime() / 3_600_000)}</b></> : type === 'pre_process' ? 'Before start' : 'Not running'} · last reading {m.last_reading ? `${fmtHours(hoursSince(m.last_reading.taken_at))} ago` : '—'}</span>
        {askTime || when
          ? <label className="flex items-center gap-2 font-medium">Time on sheet
              <input type="time" className="h-11 rounded-xl border border-slate-300 bg-white px-2 text-base" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Reading time" />
              {when && <button className="h-11 px-2 text-slate-500 underline" onClick={() => { setWhen(''); setAskTime(false); }}>now</button>}</label>
          : <button onClick={() => setAskTime(true)} className="h-11 rounded-xl border border-slate-300 bg-white px-3 font-medium">🕒 Now · change time</button>}
      </div>
      {askTime && m.cycle && when && sheetTime(when)! < new Date(m.cycle.start_at) && <p className="text-sm font-medium text-red-600" role="alert">That time is before this cycle started.</p>}

      {/* same layout as the Running Sheet: Temp · Power · RP, then Chamber Set | Act., Plenum Set | Act. */}
      <div className="grid grid-cols-3 gap-2">{MAIN.slice(0, 3).map((f) => tile(f, true))}</div>
      <div className="grid grid-cols-2 gap-2">{[...MAIN.slice(3), H2].map((f) => tile(f))}</div>
      {more && <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{MORE.map((f) => tile(f))}</div>}
      {MORE.length > 0 && <button onClick={() => setMore((x) => !x)} className="text-sm font-medium text-slate-500 underline">{more ? 'Show fewer' : `More values (${MORE.length})`}</button>}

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
        <NumPad key={editing} field={ALL.find((f) => f.key === editing)!} last={start[editing]} value={v[editing]}
          onChange={(x) => setV((s) => ({ ...s, [editing]: x }))} onClose={() => setEditing(null)}
          nextLabel={(() => { const i = order.indexOf(editing); return i >= 0 && i < order.length - 1 ? ALL.find((f) => f.key === order[i + 1])!.label : null; })()}
          onNext={() => { const i = order.indexOf(editing); setEditing(i >= 0 && i < order.length - 1 ? order[i + 1] : null); }} />)}
    </div>
  );
}
