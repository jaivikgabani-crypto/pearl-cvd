'use client';
// Admin → Shutdown reasons (owner 28-12-2026, 0191): add, rename, switch off. Never deleted: old cycles keep their reason.
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Empty, List, Pill } from '@/components/ui';
import { refreshFloor, refusedText } from '@/lib/floor';
import { supabase } from '@/lib/supabase';

type Reason = { id: string; name: string; code: string | null; active: boolean };
type Draft = { id: string | null; name: string; code: string };

export default function ShutdownReasons({ done, setMsg }: { done: (m: string, level?: 'big' | 'small') => Promise<void>; setMsg: (m: string) => void }) {
  const [list, setList] = useState<Reason[] | null>(null); const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase().from('closure_reasons').select('id, name, code, active').is('deleted_at', null).order('name');
    if (error) setMsg('Could not load the reasons. Check the internet and open Admin again.'); else setList((data ?? []) as Reason[]);
  }, [setMsg]);
  useEffect(() => { void load(); }, [load]);
  const save = async (args: { p_id: string | null; p_name?: string; p_code?: string; p_active?: boolean }, said: string) => {
    setBusy(true); setErr(null);
    const { error } = await supabase().rpc('closure_reason_save', args);
    if (error) setErr(refusedText(error.message));
    else { setDraft(null); await load(); void refreshFloor(true); await done(said, 'small'); }   // the Shut down list on this phone is fresh at once
    setBusy(false);
  };
  const form = (d: Draft) => (
    <form className="space-y-3" aria-label={d.id ? 'Edit reason' : 'New reason'} onSubmit={(e) => { e.preventDefault(); if (d.name.trim()) void save({ p_id: d.id, p_name: d.name, p_code: d.code }, d.id ? 'Reason saved.' : `${d.name.trim()} added.`); }}>
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Field label="Reason" value={d.name} maxLength={80} autoFocus onChange={(e) => setDraft({ ...d, name: e.target.value })} />
        <Field label="Short code (optional)" value={d.code} maxLength={20} onChange={(e) => setDraft({ ...d, code: e.target.value })} />
      </div>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy || !d.name.trim()}>{d.id ? 'Save' : 'Add'}</Button><Button kind="ghost" onClick={() => { setDraft(null); setErr(null); }}>Cancel</Button></div>
    </form>);
  if (!list) return <p className="p-3 text-sm text-slate-600">Loading…</p>;
  const sorted = [...list].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  return (
    <section className="space-y-3" aria-label="Shutdown reasons">
      <p className="text-sm text-slate-600">What Shut down offers. A reason switched off is no longer offered; past cycles keep it.</p>
      {draft && draft.id === null ? <div className="surface rounded-2xl p-4">{form(draft)}</div> : <Button kind="secondary" full onClick={() => { setErr(null); setDraft({ id: null, name: '', code: '' }); }}>+ Add reason</Button>}
      {err && !draft && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {!sorted.length ? <Empty>No reasons yet.</Empty> : <List>{sorted.map((r) => (
        <li key={r.id} className="px-4 py-3" data-reason={r.active ? 'active' : 'inactive'}>
          {draft?.id === r.id ? form(draft) : <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="mr-auto min-w-0 basis-full sm:basis-auto"><p className="font-semibold">{r.name}</p>
              <p className="flex items-center gap-2 text-xs text-slate-600">{r.code ?? 'No code'}<Pill tone={r.active ? 'green' : 'neutral'}>{r.active ? 'Active' : 'Inactive'}</Pill></p></div>
            <Button kind="secondary" ariaLabel={`Edit ${r.name}`} onClick={() => { setErr(null); setDraft({ id: r.id, name: r.name, code: r.code ?? '' }); }}>Edit</Button>
            <Button kind="secondary" disabled={busy} ariaLabel={`${r.active ? 'Switch off' : 'Switch on'} ${r.name}`} onClick={() => void save({ p_id: r.id, p_active: !r.active }, `${r.name} is ${r.active ? 'switched off' : 'switched on'}.`)}>{r.active ? 'Switch off' : 'Switch on'}</Button>
          </div>}
        </li>))}</List>}
    </section>);
}
