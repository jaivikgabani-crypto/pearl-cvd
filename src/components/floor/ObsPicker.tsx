'use client';
// What was seen, one tap each (owner 24-12-2026): "Okay" is one tap for the three usual answers; everything else is handed over to the next shift.
import { OBS, OK_TAGS, toggleTag } from '@/lib/shiftHandover';

export default function ObsPicker({ value, onChange }: { value: string[]; /** key: the tick that was tapped, null for Okay */ onChange: (tags: string[], key: string | null) => void }) {
  const okay = value.length === OK_TAGS.length && OK_TAGS.every((k) => value.includes(k));
  return (
    <div className="space-y-2.5">
      <button type="button" aria-pressed={okay} onClick={() => onChange(okay ? [] : OK_TAGS, null)} className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold ring-1 ring-inset ${okay ? 'bg-emerald-700 text-white ring-emerald-700' : 'bg-white text-emerald-800 ring-emerald-600/50'}`}>
        {okay ? '✓ ' : ''}Okay <span className="text-sm font-normal">· pieces clean, plasma stable</span></button>
      {OBS.map((g) => <div key={g.group} role="group" aria-label={g.group}><p className="mb-1 text-xs font-semibold text-slate-600">{g.group}</p>
        <div className="flex flex-wrap gap-1.5">{g.items.map((t) => { const on = value.includes(t.key); return <button key={t.key} type="button" aria-pressed={on} onClick={() => onChange(toggleTag(value, t.key), t.key)}
          className={`min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ring-inset ${on ? (t.ok ? 'bg-emerald-700 text-white ring-emerald-700' : t.serious ? 'bg-red-700 text-white ring-red-700' : 'bg-amber-700 text-white ring-amber-700') : 'bg-white text-slate-800 ring-slate-300'}`}>{on ? '✓ ' : ''}{t.label}</button>; })}</div></div>)}
    </div>);
}
