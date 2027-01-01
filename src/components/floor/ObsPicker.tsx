'use client';
// What was seen, one tap each (owner 24-12-2026): "Okay" is one tap for the three usual answers; everything else is handed over to the next shift.
import { chipWords, GROUPS, type ObsChip } from '@/lib/obsChips';
import { okTags, toggleTag } from '@/lib/shiftHandover';
import { useObsChips } from '@/lib/useObsChips';

const ON = { ok: 'bg-emerald-700 text-white ring-emerald-700', amber: 'bg-amber-700 text-white ring-amber-700', red: 'bg-red-700 text-white ring-red-700' } as const;
/** "pieces clean, plasma stable" (the machine's fine tick is part of Okay but not spelled out, as before) */
const okWords = (ok: ObsChip[]) => { const said = ok.filter((c) => c.grp !== 'machine'); return (said.length ? said : ok).map((c) => chipWords(c).toLowerCase()).join(', '); };

export default function ObsPicker({ value, onChange }: { value: string[]; /** key: the tick that was tapped, null for Okay */ onChange: (tags: string[], key: string | null) => void }) {
  // a chip switched off while it is ticked here stays until it is taken off
  const shown = useObsChips().filter((c) => c.active || value.includes(c.key)); const OK_TAGS = okTags();
  const okay = OK_TAGS.length > 0 && value.length === OK_TAGS.length && OK_TAGS.every((k) => value.includes(k));
  return (
    <div className="space-y-2.5">
      {OK_TAGS.length > 0 && <button type="button" aria-pressed={okay} onClick={() => onChange(okay ? [] : OK_TAGS, null)} className={`flex min-h-12 w-full flex-wrap items-center justify-center gap-x-2 rounded-xl px-3 text-base font-semibold ring-1 ring-inset ${okay ? 'bg-emerald-700 text-white ring-emerald-700' : 'bg-white text-emerald-800 ring-emerald-600/50'}`}>
        {okay ? '✓ ' : ''}Okay <span className="text-sm font-normal">· {okWords(shown.filter((c) => c.active && c.tone === 'ok'))}</span></button>}
      {GROUPS.map((g) => { const items = shown.filter((c) => c.grp === g.grp); return items.length > 0 && <div key={g.grp} role="group" aria-label={g.name}><p className="mb-1 text-xs font-semibold text-slate-600">{g.name}</p>
        <div className="flex flex-wrap gap-1.5">{items.map((t) => { const on = value.includes(t.key); return <button key={t.key} type="button" aria-pressed={on} onClick={() => onChange(toggleTag(value, t.key), t.key)}
          className={`min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ring-inset ${on ? ON[t.tone] : 'bg-white text-slate-800 ring-slate-300'}`}>{on ? '✓ ' : ''}{t.label}</button>; })}</div></div>; })}
    </div>);
}
