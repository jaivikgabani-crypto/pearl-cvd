'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import NumPad from '@/components/NumPad';
import PhotoInput from '@/components/PhotoInput';
import { act, fmtHours } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { ageHours, isDue, type UField, type UForm } from '@/lib/utility';

/** One utility reading: big tiles + number pad (like machine readings), chips for yes/no and choices; warns when nothing changed. */
export default function Entry({ form, unitId, onDone }: { form: UForm; unitId: string | null; onDone: (nextUnitId?: string) => void }) {
  const { person } = useSession();
  const last = form.last.find((l) => l.unit_id === unitId);
  const repeat = Number(form.every_hours) > 0;   // periodic readings start from the last values; one-off entries start empty
  const start = useMemo(() => Object.fromEntries(form.fields.map((f) => [f.key, repeat && last?.vals[f.key] != null ? String(last.vals[f.key]) : ''])), [form.fields, last, repeat]);
  const [v, setV] = useState<Record<string, string>>(start);
  // newer last values arrived (sync / refresh) while nothing has been typed yet → show them
  const prevStart = useRef(start);
  useEffect(() => { setV((cur) => (Object.keys(cur).every((k) => cur[k] === prevStart.current[k]) ? start : cur)); prevStart.current = start; }, [start]);
  const [more, setMore] = useState(false); const [editing, setEditing] = useState<string | null>(null);
  const [photos, setPhotos] = useState<PhotoRef[]>([]); const [remark, setRemark] = useState('');
  const [confirm, setConfirm] = useState<null | { next: boolean }>(null); const [saving, setSaving] = useState(false); const [err, setErr] = useState<string | null>(null);
  const hasMain = form.fields.some((f) => f.main);
  const main = hasMain ? form.fields.filter((f) => f.main) : form.fields; const extra = hasMain ? form.fields.filter((f) => !f.main) : [];
  const shown = more ? [...main, ...extra] : main;
  const padOrder = shown.filter((f) => f.type === 'number' || f.type === 'pair').map((f) => f.key);
  const changed = form.fields.filter((f) => v[f.key] !== start[f.key]).map((f) => f.key);
  const unit = form.units.find((u) => u.id === unitId);
  const units = form.unit_label ? form.units : [];
  const nextUnit = units.length ? units.slice(units.findIndex((u) => u.id === unitId) + 1).concat(units.slice(0, units.findIndex((u) => u.id === unitId)))
    .find((u) => isDue(form, form.last.find((l) => l.unit_id === u.id))) : undefined;
  if (!person) return null;

  const save = async (thenNext: boolean, force = false) => {
    setErr(null);
    if (!form.fields.some((f) => v[f.key] !== '')) return setErr('Enter at least one value.');
    const bad = form.fields.find((f) => f.type === 'number' && v[f.key] !== '' && !/^-?\d+(\.\d+)?$/.test(v[f.key]));
    if (bad) return setErr(`${bad.label}: "${v[bad.key]}" is not a number.`);
    if (repeat && last && !changed.length && !force) return setConfirm({ next: thenNext });
    setSaving(true);
    await act('utility.add', { reading_id: uuid(), form_id: form.id, unit_id: unitId, taken_at: new Date().toISOString(), remark: remark.trim() || null, photos,
      vals: Object.fromEntries(form.fields.filter((f) => v[f.key] !== '').map((f) => [f.key, v[f.key]])) }, person.id);
    onDone(thenNext ? nextUnit?.id : undefined);
  };
  const tile = (f: UField) => {
    const ch = v[f.key] !== start[f.key];
    if (f.type === 'number' || f.type === 'pair') {
      const d = ch && f.type === 'number' && v[f.key] !== '' && start[f.key] !== '' ? Number(v[f.key]) - Number(start[f.key]) : null;
      return (
        <button key={f.key} onClick={() => setEditing(f.key)} aria-label={`${f.label} ${v[f.key] || 'empty'}`}
          className={`min-h-24 rounded-2xl border-2 p-3 text-left shadow-sm active:scale-[0.98] ${ch ? 'border-sky-500 bg-sky-50' : 'border-transparent bg-white'}`}>
          <span className="block text-sm font-medium text-slate-500">{f.label}</span>
          <span className="block text-3xl font-bold tabular-nums text-slate-900">{v[f.key] || '—'}<span className="ml-1 text-sm font-normal text-slate-400">{f.unit}</span></span>
          <span className={`text-xs ${ch ? 'font-semibold text-sky-700' : 'text-slate-400'}`}>{ch ? (d != null ? `${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 100) / 100)}` : 'changed') : start[f.key] === '' ? 'not entered yet' : 'same as last'}</span>
        </button>);
    }
    if (f.type === 'text') return (
      <label key={f.key} className="col-span-2 block rounded-2xl bg-white p-3 text-sm font-medium text-slate-500 shadow-sm sm:col-span-3">{f.label}
        <input className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 text-base text-slate-900" value={v[f.key]} onChange={(e) => setV((s) => ({ ...s, [f.key]: e.target.value }))} /></label>);
    const opts = f.type === 'yesno' ? ['NO', 'YES'] : f.options ?? [];
    return (
      <div key={f.key} className={`col-span-2 rounded-2xl border-2 bg-white p-3 shadow-sm sm:col-span-3 ${ch ? 'border-sky-500' : 'border-transparent'}`} role="group" aria-label={f.label}>
        <span className="mb-2 block text-sm font-medium text-slate-500">{f.label}</span>
        <div className="flex flex-wrap gap-2">{opts.map((o) => (
          <button key={o} onClick={() => setV((s) => ({ ...s, [f.key]: s[f.key] === o ? '' : o }))} aria-pressed={v[f.key] === o}
            className={`h-12 min-w-16 rounded-xl px-4 font-semibold ${v[f.key] === o ? (f.type === 'yesno' && o === 'YES' ? 'bg-red-600 text-white' : 'bg-slate-900 text-white') : 'bg-slate-100'}`}>{o}</button>))}</div>
      </div>);
  };

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-3 sm:p-4">
      <div className="flex items-center gap-3">
        <button onClick={() => onDone()} className="h-12 rounded-xl bg-white px-4 shadow-sm" aria-label="Back">←</button>
        <div><h1 className="text-lg font-bold">{form.icon ? `${form.icon} ` : ''}{form.name}{unit ? ` · ${unit.name}` : ''}</h1>
          <p className="text-sm text-slate-600">{last ? `Last ${fmtHours(ageHours(last))} ago${last.by ? ` by ${last.by}` : ''}` : 'No reading yet'}</p></div>
      </div>
      {units.length > 1 && <div className="flex gap-1.5 overflow-x-auto" aria-label={form.unit_label ?? 'Unit'}>{units.map((u) => (
        <button key={u.id} onClick={() => onDone(u.id)} aria-current={u.id === unitId}
          className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${u.id === unitId ? 'bg-slate-900 text-white' : isDue(form, form.last.find((l) => l.unit_id === u.id)) ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-900'}`}>{u.name}</button>))}</div>}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{shown.map(tile)}</div>
      {extra.length > 0 && <button onClick={() => setMore((x) => !x)} className="text-sm font-medium text-slate-500 underline">{more ? 'Show fewer' : `More values (${extra.length})`}</button>}

      <details className="rounded-2xl bg-white p-3 shadow-sm">
        <summary className="min-h-10 cursor-pointer text-sm font-medium">📷 Photo{photos.length ? ` (${photos.length})` : ''} · remark</summary>
        <div className="mt-2 space-y-2">
          <PhotoInput label="Photo (display / meter)" kind={form.code} value={photos} onChange={setPhotos} />
          <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Remark (optional)" value={remark} onChange={(e) => setRemark(e.target.value)} />
        </div>
      </details>

      {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      {confirm ? (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4" role="alert">
          <p className="mb-3 font-semibold text-amber-900">Nothing changed since the last reading. Save the same values anyway?</p>
          <div className="flex gap-2">
            <button disabled={saving} onClick={() => void save(confirm.next, true)} className="h-12 flex-1 rounded-xl bg-amber-600 font-semibold text-white">Save anyway</button>
            <button onClick={() => { setConfirm(null); if (padOrder[0]) setEditing(padOrder[0]); }} className="h-12 flex-1 rounded-xl border border-amber-500 bg-white font-semibold">Change values</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <button disabled={saving} onClick={() => void save(!!nextUnit)} className="flex h-16 w-full items-center justify-between rounded-2xl bg-slate-900 px-5 text-lg font-semibold text-white disabled:opacity-50">
            <span>{nextUnit ? `Save & next: ${nextUnit.name}` : 'Save'}<span className="block text-xs font-normal text-slate-300">{changed.length ? `${changed.length} changed` : repeat && last ? 'nothing changed yet' : ''}</span></span>
            <span aria-hidden>{nextUnit ? '→' : '✓'}</span></button>
          {nextUnit && <button disabled={saving} onClick={() => void save(false)} className="h-12 w-full rounded-xl text-sm font-semibold text-slate-600">Save only</button>}
        </div>)}

      {editing && (() => {
        const f = form.fields.find((x) => x.key === editing)!; const i = padOrder.indexOf(editing);
        const nk = i >= 0 && i < padOrder.length - 1 ? padOrder[i + 1] : null;
        return <NumPad key={editing} field={f} slash={f.type === 'pair'} last={start[editing]} value={v[editing]}
          onChange={(x) => setV((s) => ({ ...s, [editing]: x }))} onClose={() => setEditing(null)}
          nextLabel={nk ? form.fields.find((x) => x.key === nk)!.label : null} onNext={() => setEditing(nk)} />;
      })()}
    </main>
  );
}
