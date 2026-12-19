'use client';
// Laser machine / polish ghanti picker (owner 19-12-2026, PR #3): guidance only. Recommended ones first with their capability tags;
// a mismatch shows a soft amber note and is never refused.
import { capTags, type Roster, type SizeKey, sortRoster } from '@/lib/peCode';

export default function RosterPicker({ label, list, procs, sizes, value, onChange }:
  { label: string; list: Roster[]; procs: string[]; sizes: (SizeKey | null)[]; value: string; onChange: (id: string) => void }) {
  if (!list.length) return null;
  const sorted = sortRoster(list, procs, sizes); const cur = sorted.find((x) => x.r.id === value);
  return (
    <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" aria-label={label}>
      <h3 className="font-semibold">{label} <span className="text-sm font-normal text-slate-500">(optional · best match first)</span></h3>
      <ul className="max-h-60 space-y-1.5 overflow-y-auto">{sorted.map(({ r, fit }) => (
        <li key={r.id}><button type="button" onClick={() => onChange(value === r.id ? '' : r.id)} aria-pressed={value === r.id}
          className={`w-full rounded-xl px-3 py-2 text-left ${value === r.id ? 'bg-sky-700 text-white' : 'border border-slate-200 bg-white'}`}>
          <span className="font-semibold">{r.code} · {r.name}</span>
          {fit === 'fit' && procs.length > 0 && <span className={`ml-2 text-xs font-semibold ${value === r.id ? 'text-white' : 'text-emerald-700'}`}>Recommended</span>}
          <span className="mt-1 flex flex-wrap gap-1">{capTags(r).map((t) => <span key={t} className={`rounded-full px-2 text-[11px] ${value === r.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>{t}</span>)}</span>
        </button></li>))}</ul>
      {cur?.why && <p role="status" className="rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900">Note: {cur.why}. You can still use it.</p>}
    </section>);
}
