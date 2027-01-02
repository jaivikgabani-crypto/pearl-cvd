'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import PhotoInput from '@/components/PhotoInput';
import { usePinGate } from '@/components/SignOff';
import ValueTile from '@/components/ValueTile';
import { actOnce, fmtHours } from '@/lib/floor';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { ageHours, isDue, type UField, type UForm } from '@/lib/utility';
import { Spinner, Swap } from '@/components/ui';

/** One utility reading: big tiles + number pad (like machine readings), chips for yes/no and choices; warns when nothing changed. */
export default function Entry({ form, unitId, onDone }: { form: UForm; unitId: string | null; onDone: (nextUnitId?: string) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const last = form.last.find((l) => l.unit_id === unitId);
  const repeat = Number(form.every_hours) > 0;   // periodic readings start from the last values; one-off entries start empty
  const start = useMemo(() => Object.fromEntries(form.fields.map((f) => [f.key, repeat && last?.vals[f.key] != null ? String(last.vals[f.key]) : ''])), [form.fields, last, repeat]);
  const [v, setV] = useState<Record<string, string>>(start);
  // newer last values arrived (sync / refresh) while nothing has been typed yet → show them
  const prevStart = useRef(start);
  useEffect(() => { setV((cur) => (Object.keys(cur).every((k) => cur[k] === prevStart.current[k]) ? start : cur)); prevStart.current = start; }, [start]);
  const [more, setMore] = useState(false); const refs = useRef<Record<string, HTMLInputElement | null>>({});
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
    const filled = (k: string) => (v[k] ?? '').trim() !== '';   // spaces alone are no value: the server would refuse them
    if (form.unit_label && !unit) return setErr(`Choose the ${form.unit_label.toLowerCase()}.`);
    if (!form.fields.some((f) => filled(f.key))) return setErr('Enter at least one value.');
    const bad = form.fields.find((f) => f.type === 'number' && v[f.key] !== '' && !/^-?\d+(\.\d+)?$/.test(v[f.key]));
    if (bad) return setErr(`${bad.label}: "${v[bad.key]}" is not a number.`);
    if (repeat && last && !changed.length && !force) return setConfirm({ next: thenNext });
    gate(`Save ${form.name}${unit ? ` · ${unit.name}` : ''}`, async () => {
    setSaving(true); try {
    await actOnce('utility.add', { form_id: form.id, unit_id: unitId, remark: remark.trim() || null, photos,
      vals: Object.fromEntries(form.fields.filter((f) => filled(f.key)).map((f) => [f.key, v[f.key]])) }, person.id, { idField: 'reading_id', stamp: () => ({ taken_at: new Date().toISOString() }) });
    onDone(thenNext ? nextUnit?.id : undefined);
    } finally { setSaving(false); }
    }, () => setConfirm(null));
  };
  const tile = (f: UField) => {
    const ch = v[f.key] !== start[f.key];
    if (f.type === 'number' || f.type === 'pair') {
      const i = padOrder.indexOf(f.key); const nk = i >= 0 ? padOrder[i + 1] : undefined;
      return <ValueTile key={f.key} ref={(el) => { refs.current[f.key] = el; }} label={f.label} unit={f.unit} value={v[f.key]} last={start[f.key]} text={f.type === 'pair'} signed={f.type === 'number' && !f.unit}
        lastField={!nk} onChange={(x) => setV((s) => ({ ...s, [f.key]: x }))} onEnter={() => (nk ? refs.current[nk]?.focus() : refs.current[f.key]?.blur())} />;
    }
    if (f.type === 'text') return (
      <label key={f.key} className="col-span-2 block rounded-2xl bg-white p-3 text-sm font-medium text-slate-500 shadow-sm sm:col-span-3">{f.label}
        <input className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 text-base text-slate-900" value={v[f.key]} onChange={(e) => setV((s) => ({ ...s, [f.key]: e.target.value }))} /></label>);
    const opts = f.type === 'yesno' ? ['NO', 'YES'] : f.options ?? [];
    return (
      <div key={f.key} className={`col-span-2 rounded-2xl border-2 bg-white p-3 shadow-sm sm:col-span-3 ${ch ? 'border-slate-900' : 'border-transparent'}`} role="group" aria-label={f.label}>
        <span className="mb-2 block text-sm font-medium text-slate-500">{f.label}</span>
        <div data-keep-kb className="flex flex-wrap gap-2">{opts.map((o) => (
          <button key={o} onClick={() => setV((s) => ({ ...s, [f.key]: s[f.key] === o ? '' : o }))} aria-pressed={v[f.key] === o}
            className={`h-12 min-w-16 rounded-xl px-4 font-semibold ${v[f.key] === o ? (f.type === 'yesno' && o === 'YES' ? 'bg-red-600 text-white' : 'ui-picked') : 'bg-slate-100'}`}>{o}</button>))}</div>
      </div>);
  };

  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4">
      <div className="flex items-center gap-3">
        <button onClick={() => onDone()} className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100" aria-label="Back">←</button>
        <div><h1 className="text-2xl font-bold tracking-tight">{form.icon ? `${form.icon} ` : ''}{form.name}{unit ? ` · ${unit.name}` : ''}</h1>
          <p className="text-sm text-slate-500">{last ? `Last ${fmtHours(ageHours(last))} ago${last.by ? ` by ${last.by}` : ''}` : 'No reading yet'}</p></div>
      </div>
      {units.length > 1 && <div className="flex gap-1.5 overflow-x-auto" aria-label={form.unit_label ?? 'Unit'}>{units.map((u) => (
        <button key={u.id} onClick={() => onDone(u.id)} aria-current={u.id === unitId}
          className={`h-10 shrink-0 rounded-full px-3 text-sm font-semibold ${u.id === unitId ? 'ui-picked' : isDue(form, form.last.find((l) => l.unit_id === u.id)) ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-900'}`}>{u.name}</button>))}</div>}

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
            <button disabled={saving} onClick={() => void save(confirm.next, true)} className="h-12 flex-1 rounded-xl bg-amber-700 font-semibold text-white"><Swap on={saving} busy="Saving…">Save anyway</Swap></button>
            <button onClick={() => { setConfirm(null); if (padOrder[0]) setTimeout(() => refs.current[padOrder[0]]?.focus(), 0); }} className="h-12 flex-1 rounded-xl border border-amber-500 bg-white font-semibold">Change values</button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <button disabled={saving} onClick={() => void save(!!nextUnit)} className="flex h-16 w-full items-center justify-between rounded-2xl btn-liquid px-5 text-left text-lg font-semibold disabled:opacity-50">
            <span>{nextUnit ? `Save & next: ${nextUnit.name}` : 'Save'}<span className="block text-xs font-normal text-slate-300">{changed.length ? `${changed.length} changed` : repeat && last ? 'nothing changed yet' : ''}</span></span>
            {saving ? <Spinner size={22} current /> : <span aria-hidden>{nextUnit ? '→' : '✓'}</span>}</button>
          {nextUnit && <button disabled={saving} onClick={() => void save(false)} className="h-12 w-full rounded-xl text-sm font-semibold text-slate-600"><Swap on={saving} busy="Saving…">Save only</Swap></button>}
        </div>)}

      {pinEl}
    </main>
  );
}
