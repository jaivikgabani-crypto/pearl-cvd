'use client';
// OK or REJECT: the choice for a piece put on hold (owner 24-12-2026). Nothing is picked beforehand.
import type { HoldTag } from '@/lib/hold';

export default function HoldPick({ value, onChange, label = 'Held piece is' }: { value: HoldTag | null; onChange: (v: HoldTag) => void; label?: string }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      {(['OK', 'REJECT'] as const).map((t) => (
        <button key={t} type="button" aria-pressed={value === t} onClick={() => onChange(t)}
          className={`h-12 min-w-0 rounded-xl px-3 font-semibold ${value === t ? (t === 'OK' ? 'bg-emerald-700 text-white' : 'bg-red-600 text-white') : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{t}</button>))}
    </div>);
}
