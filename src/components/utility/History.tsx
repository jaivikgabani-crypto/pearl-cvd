'use client';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { fmtVal, type UForm } from '@/lib/utility';
import { Loading } from '@/components/ui';

interface Row { id: string; taken_at: string; shift: string | null; unit: string | null; vals: Record<string, unknown>; remark: string | null; by: string | null }
const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Last N days of one utility form as a table (online), with CSV download. */
export default function History({ form, back }: { form: UForm; back: () => void }) {
  const { online } = useSession();
  const [days, setDays] = useState(7); const [unit, setUnit] = useState<string>(''); const [rows, setRows] = useState<Row[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!online) return; setRows(null);
    void supabase().rpc('utility_history', { p_form: form.id, p_unit: unit || null, p_days: days }).then(({ data, error }) => { if (error) setErr(error.message); else setRows(data as Row[]); });
  }, [form.id, unit, days, online]);
  const csv = () => {
    const head = ['Date time', 'Shift', ...(form.unit_label ? [form.unit_label] : []), ...form.fields.map((f) => f.label + (f.unit ? ` (${f.unit})` : '')), 'Remark', 'By'];
    const lines = (rows ?? []).map((r) => [t(r.taken_at), r.shift ?? '', ...(form.unit_label ? [r.unit ?? ''] : []), ...form.fields.map((f) => String(r.vals[f.key] ?? '')), r.remark ?? '', r.by ?? '']);
    return 'data:text/csv;charset=utf-8,' + encodeURIComponent([head, ...lines].map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
  };
  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 px-4 pb-6 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={back} className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100" aria-label="Back">←</button>
        <h1 className="mr-auto text-2xl font-bold tracking-tight">{form.icon ? `${form.icon} ` : ''}{form.name} · history</h1>
        {form.unit_label && <select className="h-11 rounded-xl border border-slate-300 bg-white px-3" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={form.unit_label}>
          <option value="">All</option>{form.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>}
        <select className="h-11 rounded-xl border border-slate-300 bg-white px-3" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          {[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d === 1 ? 'Today' : `${d} days`}</option>)}</select>
        {rows && rows.length > 0 && <a className="flex h-11 items-center rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium" href={csv()} download={`${form.code}_${days}d.csv`}>CSV</a>}
      </div>
      {!online && <p className="text-slate-600">History needs internet.</p>}
      {err && <p className="text-red-600">{err}</p>}
      {online && !rows && !err && <Loading text="Loading…" inline />}
      {rows && rows.length === 0 && <p className="text-slate-500">No readings in this period.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-100 text-left text-xs text-slate-600"><tr>
              <th className="sticky left-0 bg-slate-100 px-2 py-2">When</th>{form.unit_label && <th className="px-2">{form.unit_label}</th>}
              {form.fields.map((f) => <th key={f.key} className="whitespace-nowrap px-2">{f.label}{f.unit ? ` ${f.unit}` : ''}</th>)}<th className="px-2">Remark</th><th className="px-2">By</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map((r) => (
              <tr key={r.id}><td className="sticky left-0 whitespace-nowrap bg-white px-2 py-2 font-medium">{t(r.taken_at)}<span className="block text-[10px] text-slate-500">{r.shift}</span></td>
                {form.unit_label && <td className="whitespace-nowrap px-2">{r.unit}</td>}
                {form.fields.map((f) => <td key={f.key} className={`whitespace-nowrap px-2 tabular-nums ${f.type === 'yesno' && r.vals[f.key] === 'YES' ? 'font-bold text-red-700' : ''}`}>{fmtVal({ ...f, unit: undefined }, r.vals[f.key])}</td>)}
                <td className="px-2 text-slate-500">{r.remark}</td><td className="whitespace-nowrap px-2 text-slate-500">{r.by}</td></tr>))}</tbody>
          </table>
        </div>)}
    </main>
  );
}
