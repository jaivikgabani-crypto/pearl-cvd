'use client';
import { useEffect, useState } from 'react';
import Entry from '@/components/utility/Entry';
import History from '@/components/utility/History';
import { fmtHours } from '@/lib/floor';
import { useSession } from '@/lib/session';
import { ageHours, isDue, type UForm, useUtility } from '@/lib/utility';

/** Utilities (owner 02-12-2026): Kodllin's monitoring forms — chiller, H2 generator, gas, water… — one tap per form/unit, overdue ones first. */
export default function UtilitiesPage() {
  const util = useUtility(); const { can } = useSession();
  const [open, setOpen] = useState<null | { form: UForm; unitId: string | null }>(null); const [hist, setHist] = useState<UForm | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!util) return <p className="p-6 text-slate-500">Loading utilities… (first time needs internet)</p>;
  if (open) {
    const form = util.forms.find((f) => f.id === open.form.id) ?? open.form;
    return <Entry key={`${form.id}:${open.unitId}`} form={form} unitId={open.unitId} onDone={(next) => setOpen(next ? { form, unitId: next } : null)} />;
  }
  if (hist) return <History form={hist} back={() => setHist(null)} />;
  const rows = util.forms.flatMap((f): { f: UForm; unitId: string | null }[] => (f.unit_label ? f.units.map((u) => ({ f, unitId: u.id })) : [{ f, unitId: null }]));
  const due = rows.filter((r) => isDue(r.f, r.f.last.find((l) => l.unit_id === r.unitId), now));
  return (
    <main className="mx-auto max-w-3xl space-y-3 p-3 sm:p-4">
      <div className="flex items-baseline justify-between"><h1 className="text-xl font-bold">Utilities</h1>
        <span className={`text-sm font-semibold ${due.length ? 'text-red-700' : 'text-emerald-700'}`}>{due.length ? `${due.length} due` : 'All done ✓'}</span></div>
      {!can('utility.entry') && <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">You can see utilities but not add readings.</p>}
      {util.forms.length === 0 && <p className="text-slate-500">No utility forms yet. Admin adds them under Admin → Utilities.</p>}
      {util.forms.map((f) => (
        <section key={f.id} className="rounded-2xl bg-white p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-bold">{f.icon ? `${f.icon} ` : ''}{f.name}</h2>
            <button onClick={() => setHist(f)} className="h-10 rounded-xl px-3 text-sm font-medium text-slate-600 underline">History</button>
          </div>
          <div className={f.unit_label ? 'grid grid-cols-1 gap-2 sm:grid-cols-2' : ''}>
            {(f.unit_label ? f.units.map((u) => ({ id: u.id as string | null, name: u.name })) : [{ id: null, name: null as string | null }]).map((u) => {
              const last = f.last.find((l) => l.unit_id === u.id); const a = ageHours(last, now); const d = isDue(f, last, now);
              return (
                <button key={u.id ?? 'one'} disabled={!can('utility.entry')} onClick={() => setOpen({ form: f, unitId: u.id })}
                  className={`flex min-h-16 w-full items-center justify-between rounded-xl border-2 px-3 py-2 text-left active:scale-[0.99] ${d ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50'}`}>
                  <span><span className="block font-semibold">{u.name ?? (f.every_hours ? 'Add reading' : 'Add entry')}</span>
                    <span className={`text-xs ${d ? 'font-semibold text-red-700' : 'text-slate-500'}`}>
                      {last ? `${fmtHours(a)} ago${last.by ? ` · ${last.by}` : ''}${last.pending ? ' · waiting to sync' : ''}` : 'never'}{d ? ' · due' : ''}</span></span>
                  <span className="text-xl" aria-hidden>{d ? '⚠' : '+'}</span>
                </button>);
            })}
          </div>
        </section>))}
    </main>
  );
}
