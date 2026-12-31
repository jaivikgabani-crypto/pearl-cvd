'use client';
// "+ Add defect type" under the picker (0208): for an Admin or the Owner only (checked again by the server). The new type is offered at once.
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { refusedText } from '@/lib/floor';
import { supabase } from '@/lib/supabase';
import { refreshDefectTypes } from '@/lib/useDefectTypes';

export default function AddDefectType() {
  const [open, setOpen] = useState(false); const [label, setLabel] = useState(''); const [serious, setSerious] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="press min-h-11 text-sm font-semibold text-slate-700 underline">+ Add defect type</button>;
  const add = async () => {
    if (!label.trim()) return; setBusy(true); setErr('');
    try {
      const { error } = await supabase().rpc('defect_type_save', { p_label: label, p_serious: serious });
      if (error) setErr(refusedText(error.message));
      else { await refreshDefectTypes(); setOpen(false); setLabel(''); setSerious(false); }
    } finally { setBusy(false); }
  };
  return (
    <div role="group" aria-label="New defect type" data-keep-kb className="space-y-2 rounded-xl bg-slate-500/5 p-2">
      <Field label="Name of the defect" value={label} maxLength={30} autoFocus onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }} />
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={serious} onChange={(e) => setSerious(e.target.checked)} />Serious (shown red)</label>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex gap-2"><Button kind="secondary" disabled={busy || !label.trim()} onClick={() => void add()}>Add</Button><Button kind="ghost" onClick={() => setOpen(false)}>Cancel</Button></div>
    </div>);
}
