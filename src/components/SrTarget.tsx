'use client';
// Target seed height for Seed Remove (owner 25-12-2026): µm or mm, both shown. Optional; shown only while Seed Remove is ticked.
import { useNumKeys } from '@/lib/numkeys';
import { aimed, aimMax, parseTarget, SR_MAX, SR_MIN, targetText, targetWord } from '@/lib/seedHeight';

/** a typed target that is no height: the form is not saved with it */
export const badTarget = (on: boolean, text: string, max = SR_MAX, name = 'Target seed height') => (on && !!text.trim() && parseTarget(text, max) == null ? `${name}: type µm like 500, or mm like 0.50 (${SR_MIN} to ${max} µm).` : null);
export default function SrTarget({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const um = parseTarget(value); const bad = badTarget(true, value);
  return (
    <label className="block rounded-xl bg-sky-50 p-3 text-sm font-medium text-sky-900 ring-1 ring-inset ring-sky-200">Target seed height after Seed Remove
      <span className="mt-1 flex items-center gap-3">
        <input className="h-12 w-32 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900" inputMode="decimal" placeholder="500 or 0.50" aria-label="Target seed height" value={value} onChange={(e) => onChange(e.target.value)} />
        <b className="text-base tabular-nums" aria-live="polite">{um ? targetText(um) : ''}</b></span>
      {bad ? <span className="mt-1 block font-normal text-red-700" role="alert">{bad}</span> : !value.trim() && <span className="mt-1 block font-normal">In µm or mm. The laser sees it on its card, and it is printed on the packet label.</span>}
    </label>);
}

/** the target height and the slices per block of a laser issue (0179), for Slice, Seed Remove and Same Ht Facing. Both optional */
export interface Aim { um: number | null; slices: number | null }
export const badAim = (procs: string[], h: string, n: string): string | null => badTarget(aimed(procs), h, aimMax(procs), `Target ${targetWord(procs).toLowerCase()}`)
  ?? (procs.includes('Slice') && n.trim() && !(Number.isInteger(Number(n)) && Number(n) >= 1 && Number(n) <= 50) ? 'Slices per block: type a whole number, 1 to 50.' : null);
export const aimOf = (procs: string[], h: string, n: string): Aim => ({ um: aimed(procs) ? parseTarget(h, aimMax(procs)) : null, slices: procs.includes('Slice') ? Number(n) || null : null });
export function AimFields({ procs, h, setH, n, setN }: { procs: string[]; h: string; setH: (v: string) => void; n: string; setN: (v: string) => void }) {
  const nk = useNumKeys(); if (!aimed(procs)) return null; const { um } = aimOf(procs, h, n); const bad = badAim(procs, h, n); const word = `Target ${targetWord(procs).toLowerCase()}`;
  const box = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900';
  return (
    <div className="space-y-1 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-inset ring-sky-200">
      <div className={`grid gap-3 ${procs.includes('Slice') ? 'grid-cols-2' : ''}`}>
        <label className="block font-medium">{word}<input {...nk} data-kb-unit="µm" className={box} placeholder={procs.includes('Slice') ? '700 or 0.70' : '500 or 0.50'} aria-label={word} value={h} onChange={(e) => setH(e.target.value)} /></label>
        {procs.includes('Slice') && <label className="block font-medium">Slices per block<input {...nk} className={box} placeholder="e.g. 4" aria-label="Slices per block" value={n} onChange={(e) => setN(e.target.value)} /></label>}
      </div>
      {bad ? <p className="text-red-700" role="alert">{bad}</p> : um ? <p className="font-semibold tabular-nums" aria-live="polite">{targetText(um)}</p> : <p>In µm or mm. Optional: the laser sees it large on its job.</p>}
    </div>);
}
