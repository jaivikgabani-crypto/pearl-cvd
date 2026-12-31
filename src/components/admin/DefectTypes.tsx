'use client';
// Admin → Defect types (0208): the "What do you see?" list of the Defect report. An Admin or the Owner adds, renames, orders and hides
// them (checked again by the server). Never deleted: a saved report keeps the type it named.
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, NumField } from '@/components/ui/Field';
import { List, Pill } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { refusedText } from '@/lib/floor';
import type { Issue } from '@/lib/runInsight';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { refreshDefectTypes, useDefectTypes } from '@/lib/useDefectTypes';

type Draft = { key: string | null; label: string; serious: boolean; order: string };
type Save = { p_key?: string | null; p_label?: string; p_serious?: boolean; p_sort?: number; p_active?: boolean };

export default function DefectTypes({ done }: { done: (m: string, level?: 'big' | 'small') => Promise<void> }) {
  const { person, boot } = useSession(); const may = person?.role === 'admin' || isOwner(person, boot);
  const types = useDefectTypes().list.filter((t) => !t.replaced_by);
  const [draft, setDraft] = useState<Draft | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const save = async (args: Save, said: string) => {
    setBusy(true); setErr(null);
    try {
      const { error } = await supabase().rpc('defect_type_save', args);
      if (error) setErr(refusedText(error.message));
      else { setDraft(null); await refreshDefectTypes(); await done(said, 'small'); }
    } finally { setBusy(false); }
  };
  const open = (d: Draft | null) => { setErr(null); setDraft(d); };
  const form = (d: Draft) => (
    <form className="space-y-3" aria-label={d.key ? 'Edit defect type' : 'New defect type'} onSubmit={(e) => { e.preventDefault(); if (d.label.trim()) void save(
      { p_key: d.key, p_label: d.label, p_serious: d.serious, ...(d.order.trim() ? { p_sort: Math.round(Number(d.order)) } : {}) }, d.key ? 'Defect type saved.' : `${d.label.trim()} added.`); }}>
      <Field label="Name of the defect" value={d.label} maxLength={30} autoFocus onChange={(e) => setDraft({ ...d, label: e.target.value })} />
      <div className="grid grid-cols-2 items-end gap-3">
        <label className="flex h-12 items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5" checked={d.serious} onChange={(e) => setDraft({ ...d, serious: e.target.checked })} />Serious (shown red)</label>
        <NumField label="Order" value={d.order} placeholder="last" onChange={(v) => setDraft({ ...d, order: v.replace(/[^0-9]/g, '').slice(0, 4) })} />
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !d.label.trim()}>{d.key ? 'Save' : 'Add'}</Button><Button kind="ghost" onClick={() => open(null)}>Cancel</Button></div>
    </form>);
  const row = (t: Issue) => (
    <li key={t.key} className="px-4 py-3" data-type={t.active ? 'active' : 'hidden'}>
      {draft?.key === t.key ? form(draft) : <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0 basis-full sm:basis-auto"><p className="break-words font-semibold">{t.label}</p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600"><Pill tone={!t.active ? 'neutral' : t.serious ? 'red' : 'amber'}>{t.serious ? 'Serious' : 'Watch'}</Pill>Order {t.sort_order}{t.active ? '' : ' · hidden'}</p></div>
        {may && <><Button kind="secondary" ariaLabel={`Edit ${t.label}`} onClick={() => open({ key: t.key, label: t.label, serious: t.serious, order: String(t.sort_order) })}>Edit</Button>
          <Button kind="secondary" disabled={busy} ariaLabel={`${t.active ? 'Hide' : 'Show'} ${t.label}`} onClick={() => void save({ p_key: t.key, p_active: !t.active }, `${t.label} is ${t.active ? 'hidden' : 'shown again'}.`)}>{t.active ? 'Hide' : 'Show'}</Button></>}
      </div>}
    </li>);
  return (
    <section className="space-y-4" aria-label="Defect types">
      <p className="text-sm text-slate-600">The defects offered in a Defect report, in this order. A hidden one is no longer offered; saved reports keep their words.</p>
      {may && (draft && draft.key === null ? <div className="surface rounded-2xl p-4">{form(draft)}</div> : <Button kind="secondary" full onClick={() => open({ key: null, label: '', serious: false, order: '' })}>+ Add defect type</Button>)}
      {err && !draft && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <List>{types.filter((t) => t.active).map(row)}{types.filter((t) => !t.active).map(row)}</List>
    </section>);
}
