'use client';
import { announce } from '@/lib/saved';
import { useNumKeys } from '@/lib/numkeys';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { refreshUtility, type FieldType, type UField, type UForm, useUtility } from '@/lib/utility';
import { Busy, Loading } from '@/components/ui';

const input = 'h-11 w-full rounded-xl border border-slate-300 bg-white px-3';
const TYPES: [FieldType, string][] = [['number', 'Number'], ['pair', 'Two numbers (200/6.8)'], ['yesno', 'Yes / No'], ['select', 'Choice'], ['text', 'Text']];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'field';
type Draft = { id?: string; name: string; icon: string; unit_label: string; units: string; every_hours: string; fields: (UField & { optionsText?: string })[] };
const blankField = (): Draft['fields'][number] => ({ key: '', label: '', unit: '', type: 'number', main: true, optionsText: '' });

/** Admin → Utilities: add a new reading form (e.g. Compressor, UPS, DG set) or change fields / units of an existing one. */
export default function UtilityForms({ setMsg }: { setMsg: (m: string | null) => void }) {
  const nk = useNumKeys();
  const util = useUtility(); const [d, setD] = useState<Draft | null>(null); const [busy, setBusy] = useState(false);
  const edit = (f?: UForm) => setD(f ? { id: f.id, name: f.name, icon: f.icon ?? '', unit_label: f.unit_label ?? '', units: f.units.map((u) => u.name).join('\n'), every_hours: String(f.every_hours),
    fields: f.fields.map((x) => ({ ...x, optionsText: (x.options ?? []).join(', ') })) } : { name: '', icon: '', unit_label: '', units: '', every_hours: '12', fields: [blankField()] });
  const setF = (i: number, p: Partial<Draft['fields'][number]>) => setD((s) => s && ({ ...s, fields: s.fields.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const move = (i: number, by: number) => setD((s) => { if (!s) return s; const f = [...s.fields]; const j = i + by; if (j < 0 || j >= f.length) return s; [f[i], f[j]] = [f[j], f[i]]; return { ...s, fields: f }; });
  const save = async () => {
    if (!d) return; setMsg(null);
    const used = new Set<string>();
    const fields = d.fields.filter((f) => f.label.trim()).map((f) => {
      let key = f.key || slug(f.label); while (used.has(key)) key += '_2'; used.add(key);
      return { key, label: f.label.trim(), ...(f.unit?.trim() ? { unit: f.unit.trim() } : {}), type: f.type, ...(f.main ? { main: true } : {}),
        ...(f.type === 'select' ? { options: (f.optionsText ?? '').split(',').map((o) => o.trim()).filter(Boolean) } : {}) };
    });
    if (fields.some((f) => f.type === 'select' && !f.options?.length)) return setMsg('A "Choice" field needs its choices, separated by commas.');
    setBusy(true);
    const { error } = await supabase().rpc('utility_form_save', { p: { id: d.id, name: d.name, icon: d.icon, unit_label: d.unit_label, every_hours: Number(d.every_hours) || 0, fields,
      ...(d.unit_label.trim() ? { units: d.units.split(/\n|,/).map((u) => u.trim()).filter(Boolean) } : {}) } });
    setBusy(false);
    if (error) return setMsg(error.message.replace('ADD_AT_LEAST_ONE_FIELD', 'Add at least one field.').replace('NAME_REQUIRED', 'Give the form a name.'));
    await refreshUtility(true); setD(null); setMsg('Saved. Phones get it at their next sync.'); announce({ level: 'big', title: 'Form saved', sub: 'Phones get it at their next sync' });
  };
  if (!util) return <Loading text="Loading…" />;
  if (!d) return (
    <div className="space-y-2">
      <button onClick={() => edit()} className="h-12 w-full rounded-xl bg-slate-900 font-semibold text-white">+ New reading form</button>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">{util.forms.map((f) => (
        <li key={f.id}><button onClick={() => edit(f)} className="flex min-h-14 w-full items-center justify-between px-3 text-left">
          <span><b>{f.icon} {f.name}</b><span className="block text-xs text-slate-500">{f.fields.length} fields{f.unit_label ? ` · ${f.units.length} ${f.unit_label.toLowerCase()}s` : ''} · {Number(f.every_hours) ? `every ${f.every_hours} h` : 'no reminder'}</span></span>
          <span className="text-sm text-slate-500">Edit</span></button></li>))}</ul>
    </div>);
  return (
    <div className="space-y-3">
      <section className="space-y-2 rounded-2xl bg-white p-3 shadow-sm">
        <div className="grid grid-cols-[4rem_1fr] gap-2">
          <input className={input} placeholder="🔧" value={d.icon} onChange={(e) => setD({ ...d, icon: e.target.value })} aria-label="Icon" />
          <input className={input} placeholder="Form name, e.g. Compressor" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} aria-label="Form name" />
        </div>
        <label className="block text-sm font-medium">Reminder: due again after (hours, 0 = no reminder)
          <input className={input} {...nk} value={d.every_hours} onChange={(e) => setD({ ...d, every_hours: e.target.value.replace(/[^0-9.]/g, '') })} /></label>
        <label className="block text-sm font-medium">Several machines of this kind? Name them (e.g. Compressor) — leave empty if there is only one
          <input className={input} placeholder="e.g. Compressor" value={d.unit_label} onChange={(e) => setD({ ...d, unit_label: e.target.value })} aria-label="Unit name" /></label>
        {d.unit_label.trim() && <label className="block text-sm font-medium">Their names, one per line
          <textarea className="mt-1 w-full rounded-xl border border-slate-300 p-2" rows={3} placeholder={'COMP-1\nCOMP-2'} value={d.units} onChange={(e) => setD({ ...d, units: e.target.value })} aria-label="Units" /></label>}
      </section>
      <h3 className="font-semibold">Fields (in entry order)</h3>
      {d.fields.map((f, i) => (
        <section key={i} className="space-y-2 rounded-2xl bg-white p-3 shadow-sm">
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <input className={input} placeholder="Field name, e.g. Pressure" value={f.label} onChange={(e) => setF(i, { label: e.target.value })} aria-label={`Field ${i + 1} name`} />
            <input className={input} placeholder="unit" value={f.unit ?? ''} onChange={(e) => setF(i, { unit: e.target.value })} aria-label={`Field ${i + 1} unit`} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="h-11 rounded-xl border border-slate-300 bg-white px-2" value={f.type} onChange={(e) => setF(i, { type: e.target.value as FieldType })} aria-label={`Field ${i + 1} type`}>
              {TYPES.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select>
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" className="h-5 w-5" checked={!!f.main} onChange={(e) => setF(i, { main: e.target.checked })} />show first</label>
            <span className="ml-auto flex gap-1">
              <button className="h-10 w-10 rounded-lg border" onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button className="h-10 w-10 rounded-lg border" onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button className="h-10 w-10 rounded-lg border border-red-300 text-red-600" onClick={() => setD({ ...d, fields: d.fields.filter((_, j) => j !== i) })} aria-label="Remove field">✕</button></span>
          </div>
          {f.type === 'select' && <input className={input} placeholder="Choices, separated by commas: OK, Low, Leak" value={f.optionsText ?? ''} onChange={(e) => setF(i, { optionsText: e.target.value })} aria-label={`Field ${i + 1} choices`} />}
        </section>))}
      <button onClick={() => setD({ ...d, fields: [...d.fields, blankField()] })} className="h-11 w-full rounded-xl border border-dashed border-slate-400">+ Add field</button>
      <div className="flex gap-2">
        <button onClick={() => setD(null)} className="h-12 flex-1 rounded-xl border border-slate-300 bg-white font-semibold">Cancel</button>
        <button disabled={busy} onClick={() => void save()} className="h-12 flex-[2] rounded-xl bg-slate-900 font-semibold text-white disabled:opacity-50">{busy ? <Busy>Saving…</Busy> : 'Save form'}</button>
      </div>
    </div>
  );
}
