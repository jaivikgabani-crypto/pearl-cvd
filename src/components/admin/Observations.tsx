'use client';
// Admin → Observations (owner 30-12-2026, 0202): the "What do you see?" chips of the hourly reading. An Admin or the Owner adds, edits, orders
// and switches them off (checked again by the server). Never deleted: a saved reading keeps the chip it ticked.
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, NumField } from '@/components/ui/Field';
import { List, Pill } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { refusedText } from '@/lib/floor';
import { type ChipGroup, type ChipTone, GROUPS, type ObsChip, TONES } from '@/lib/obsChips';
import { headKey, ISSUES } from '@/lib/runInsight';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { refreshObsChips, useObsChips } from '@/lib/useObsChips';

type Draft = { key: string | null; grp: ChipGroup; label: string; tone: ChipTone; order: string };
type Save = { p_key: string | null; p_grp?: ChipGroup; p_label?: string; p_tone?: ChipTone; p_sort?: number; p_active?: boolean };
const PILL = { ok: 'green', amber: 'amber', red: 'red' } as const;

export default function Observations({ done }: { done: (m: string, level?: 'big' | 'small') => Promise<void> }) {
  const { person, boot } = useSession(); const may = person?.role === 'admin' || isOwner(person, boot);
  const chips = useObsChips().filter((c) => !c.replaced_by);
  const [draft, setDraft] = useState<Draft | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const save = async (args: Save, said: string) => {
    setBusy(true); setErr(null);
    try {
      const { error } = await supabase().rpc('obs_chip_save', args);
      if (error) setErr(refusedText(error.message));
      else { setDraft(null); await refreshObsChips(); await done(said, 'small'); }
    } finally { setBusy(false); }
  };
  const open = (d: Draft | null) => { setErr(null); setDraft(d); };
  const form = (d: Draft) => (
    <form className="space-y-3" aria-label={d.key ? 'Edit chip' : 'New chip'} onSubmit={(e) => { e.preventDefault(); if (d.label.trim()) void save(
      { p_key: d.key, p_grp: d.grp, p_label: d.label, p_tone: d.tone, ...(d.order.trim() ? { p_sort: Math.round(Number(d.order)) } : {}) }, d.key ? 'Chip saved.' : `${d.label.trim()} added.`); }}>
      <Field label="Words on the chip" value={d.label} maxLength={40} autoFocus onChange={(e) => setDraft({ ...d, label: e.target.value })} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">Group<select className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base" value={d.grp} onChange={(e) => setDraft({ ...d, grp: e.target.value as ChipGroup })}>
          {GROUPS.map((g) => <option key={g.grp} value={g.grp}>{g.name}</option>)}</select></label>
        <label className="block text-sm font-medium">Kind<select className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base" value={d.tone} onChange={(e) => setDraft({ ...d, tone: e.target.value as ChipTone })}>
          {TONES.map((t) => <option key={t.tone} value={t.tone}>{t.name}</option>)}</select></label>
        <NumField label="Order" value={d.order} placeholder="last" onChange={(v) => setDraft({ ...d, order: v.replace(/[^0-9]/g, '').slice(0, 4) })} />
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !d.label.trim()}>{d.key ? 'Save' : 'Add'}</Button><Button kind="ghost" onClick={() => open(null)}>Cancel</Button></div>
    </form>);
  const row = (c: ObsChip) => (
    <li key={c.key} className="px-4 py-3" data-chip={c.active ? 'active' : 'inactive'}>
      {draft?.key === c.key ? form(draft) : <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0 basis-full sm:basis-auto"><p className="break-words font-semibold">{c.label}</p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-slate-600"><Pill tone={c.active ? PILL[c.tone] : 'neutral'}>{TONES.find((t) => t.tone === c.tone)!.name}</Pill>
            Order {c.sort_order}{c.defect ? ` · also marks the defect ${ISSUES.find((i) => i.key === headKey(c.defect!))?.label ?? c.defect}` : ''}{c.active ? '' : ' · switched off'}</p></div>
        {may && <><Button kind="secondary" ariaLabel={`Edit ${c.label}`} onClick={() => open({ key: c.key, grp: c.grp, label: c.label, tone: c.tone, order: String(c.sort_order) })}>Edit</Button>
          <Button kind="secondary" disabled={busy} ariaLabel={`${c.active ? 'Switch off' : 'Switch on'} ${c.label}`} onClick={() => void save({ p_key: c.key, p_active: !c.active }, `${c.label} is ${c.active ? 'switched off' : 'switched on'}.`)}>{c.active ? 'Switch off' : 'Switch on'}</Button></>}
      </div>}
    </li>);
  return (
    <section className="space-y-4" aria-label="Observations">
      <p className="text-sm text-slate-600">The chips under &ldquo;What do you see?&rdquo; on the hourly reading. Fine chips are ticked together by Okay. A chip switched off is no longer offered; saved readings keep their words.</p>
      {may && (draft && draft.key === null ? <div className="surface rounded-2xl p-4">{form(draft)}</div> : <Button kind="secondary" full onClick={() => open({ key: null, grp: 'pieces', label: '', tone: 'amber', order: '' })}>+ Add chip</Button>)}
      {err && !draft && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {GROUPS.map((g) => { const list = chips.filter((c) => c.grp === g.grp); const off = list.filter((c) => !c.active); return (
        <div key={g.grp} role="group" aria-label={g.name} className="space-y-1.5">
          <h2 className="font-semibold">{g.name}</h2>
          <List>{list.filter((c) => c.active).map(row)}{off.map(row)}</List>
        </div>); })}
    </section>);
}
