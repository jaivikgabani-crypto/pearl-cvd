'use client';
// Target seed height for Seed Remove (owner 25-12-2026): µm or mm, both shown. Optional; shown only while Seed Remove is ticked.
import type { ReactNode } from 'react';
import { aimsFor, FACE_WORD, SEED_WORD, SLICES_WORD } from '@/lib/laserRules';
import { useNumKeys } from '@/lib/numkeys';
import { faceMax, parseTarget, SR_MAX, SR_MIN, targetText } from '@/lib/seedHeight';

/** a typed target that is no height: the form is not saved with it */
export const badTarget = (on: boolean, text: string, max = SR_MAX, name = 'Target seed height') => (on && !!text.trim() && parseTarget(text, max) == null ? `${name}: type µm like 500, or mm like 0.50 (${SR_MIN} to ${max} µm).` : null);
export default function SrTarget({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const um = parseTarget(value); const bad = badTarget(true, value);
  return (
    <label className="block rounded-xl bg-slate-500/10 p-3 text-sm font-medium text-slate-900 ring-1 ring-inset ring-slate-300">Target seed height after Seed Remove
      <span className="mt-1 flex items-center gap-3">
        <input className="h-12 w-32 rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900" inputMode="decimal" placeholder="500 or 0.50" aria-label="Target seed height" value={value} onChange={(e) => onChange(e.target.value)} />
        <b className="text-base tabular-nums" aria-live="polite">{um ? targetText(um) : ''}</b></span>
      {bad ? <span className="mt-1 block font-normal text-red-700" role="alert">{bad}</span> : !value.trim() && <span className="mt-1 block font-normal">In µm or mm. The laser sees it on its card, and it is printed on the packet label.</span>}
    </label>);
}

/** the targets of a laser issue as typed (0179, 0183): the height after facing (of the slices when it is sliced), what is to be left of the seed, slices per block */
export interface AimText { face: string; seed: string; n: string }
export const badAim = (procs: string[], v: AimText): string | null => { const on = aimsFor(procs); return badTarget(on.face, v.face, faceMax(procs), FACE_WORD) ?? badTarget(on.seed, v.seed, SR_MAX, SEED_WORD)
  ?? (on.slices && v.n.trim() && !(Number.isInteger(Number(v.n)) && Number(v.n) >= 1 && Number(v.n) <= 50) ? `${SLICES_WORD}: type a whole number, 1 to 50.` : null); };
export const aimOf = (procs: string[], v: AimText) => { const on = aimsFor(procs); return { face: on.face ? parseTarget(v.face, faceMax(procs)) : null, seed: on.seed ? parseTarget(v.seed) : null, slices: on.slices ? Number(v.n) || null : null }; };
/** as the server keeps them: target_um is the height after facing, or the seed's when nothing is faced (0179) */
export const aimSaved = (procs: string[], a: ReturnType<typeof aimOf>) => ({ target_um: a.face ?? (aimsFor(procs).face ? null : a.seed), sr_target_um: a.seed, slices_per: a.slices });
export function AimFields({ procs, v, set, note }: { procs: string[]; v: AimText; set: (x: Partial<AimText>) => void; /** under the height after facing */ note?: ReactNode }) {
  const nk = useNumKeys(); const on = aimsFor(procs); if (!on.face && !on.seed) return null; const a = aimOf(procs, v); const bad = badAim(procs, v);
  const box = 'mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-900'; const said = [a.face && targetText(a.face), a.seed && `Seed ${targetText(a.seed)}`].filter(Boolean).join(' · ');
  return (
    <div className="space-y-2 rounded-xl bg-slate-500/10 p-3 text-sm text-slate-900 ring-1 ring-inset ring-slate-300">
      <div className="grid gap-3 min-[360px]:grid-cols-2">
        {on.slices && <label className="flex flex-col justify-between font-medium">{SLICES_WORD}<input {...nk} className={box} placeholder="e.g. 4" aria-label={SLICES_WORD} value={v.n} onChange={(e) => set({ n: e.target.value })} /></label>}
        {on.face && <label className={`flex flex-col justify-between font-medium ${on.slices || on.seed ? '' : 'col-span-full'}`}>{FACE_WORD} (µm)<input {...nk} data-kb-unit="µm" className={box} placeholder={on.slices ? '700 or 0.70' : '4500 or 4.50'} aria-label={FACE_WORD} value={v.face} onChange={(e) => set({ face: e.target.value })} /></label>}
        {on.seed && <label className={`flex flex-col justify-between font-medium ${on.face && !on.slices ? '' : 'col-span-full'}`}>{SEED_WORD} (µm)<input {...nk} data-kb-unit="µm" className={box} placeholder="500 or 0.50" aria-label={SEED_WORD} value={v.seed} onChange={(e) => set({ seed: e.target.value })} /></label>}
      </div>
      {note}
      {bad ? <p className="text-red-700" role="alert">{bad}</p> : said ? <p className="font-semibold tabular-nums" aria-live="polite">{said}</p> : <p>In µm or mm. The laser sees it large on its job.</p>}
    </div>);
}
