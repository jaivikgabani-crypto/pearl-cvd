'use client';
// Pieces check on the reading form (owner 14-12-2026: "work on the information source, how the operator or supervisor reports dots,
// inclusion, high temperature, cloud or any defect in the machine reading"). Before this the floor typed a free remark under a
// closed "Photo · remark" box, so most readings said nothing about the pieces. Now: one tap for "All pieces OK", or tap what is
// seen and how many pieces; machine events (plasma, arcing, trip, chiller, gas) one tap each; a photo when something is wrong.
// It is written into the reading's remark in one fixed form ("5 pcs dots · 1 pcs crack · plasma unstable") that the owner's run
// page reads, so no database change is needed and old remarks read the same way.
import PhotoInput from '@/components/PhotoInput';
import type { PhotoRef } from '@/lib/photos';
import { EVENTS, ISSUES, remarkIssues } from '@/lib/runInsight';

export type Check = { ok: boolean; issues: Record<string, number>; events: string[]; note: string };
export const emptyCheck: Check = { ok: false, issues: {}, events: [], note: '' };

export default function PiecesCheck({ value: c, onChange, lastRemark, photos, setPhotos }:
  { value: Check; onChange: (c: Check) => void; lastRemark?: string | null; photos: PhotoRef[]; setPhotos: (p: PhotoRef[]) => void }) {
  const last = remarkIssues(lastRemark);
  const lastN = (k: string) => last.find((x) => x.key === k)?.pcs ?? null;
  const picked = Object.keys(c.issues).filter((k) => c.issues[k] > 0);
  const serious = ISSUES.some((i) => i.serious && (c.issues[i.key] ?? 0) > 0);
  const toggle = (k: string) => { const has = (c.issues[k] ?? 0) > 0; const issues = { ...c.issues };
    if (has) delete issues[k]; else issues[k] = lastN(k) ?? 1; onChange({ ...c, ok: false, issues }); };
  const step = (k: string, d: number) => onChange({ ...c, issues: { ...c.issues, [k]: Math.max(1, (c.issues[k] ?? 1) + d) } });

  return (
    <section aria-label="Pieces check" className="space-y-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="shrink-0 font-semibold">Pieces check</h3>
        {lastRemark && <span className="truncate text-xs text-slate-600">last: {lastRemark}</span>}
      </div>
      <button type="button" aria-pressed={c.ok} onClick={() => onChange({ ...c, ok: !c.ok, issues: {} })}
        className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold ring-1 ring-inset ${c.ok ? 'bg-emerald-600 text-white ring-emerald-600' : 'text-emerald-800 ring-emerald-500/40'}`}>
        {c.ok ? '✓ ' : ''}All pieces OK</button>
      <p className="text-xs text-slate-600">Or tap what you see and set how many pieces:</p>
      <ul className="grid grid-cols-2 gap-2">
        {ISSUES.map((i) => { const on = (c.issues[i.key] ?? 0) > 0; const was = lastN(i.key);
          return <li key={i.key} className={`rounded-xl ring-1 ring-inset ${on ? (i.serious ? 'bg-red-500/10 ring-red-500/40' : 'bg-amber-400/15 ring-amber-500/40') : 'ring-slate-300'}`}>
            <button type="button" aria-pressed={on} onClick={() => toggle(i.key)} className="flex min-h-11 w-full items-center justify-between gap-1 px-3 text-left text-sm font-semibold">
              <span>{i.label}</span>{!on && was !== null && <span className="text-xs font-normal text-slate-600">was {was}</span>}</button>
            {on && <div className="flex items-center justify-between gap-1 px-1 pb-1">
              <button type="button" aria-label={`Fewer ${i.label}`} onClick={() => step(i.key, -1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">−</button>
              <span className="text-center tabular-nums"><b className="text-lg">{c.issues[i.key]}</b> <span className="text-xs">pcs</span></span>
              <button type="button" aria-label={`More ${i.label}`} onClick={() => step(i.key, 1)} className="h-10 w-10 rounded-lg text-xl font-semibold ring-1 ring-inset ring-slate-300">+</button></div>}
          </li>; })}
      </ul>
      <div>
        <p className="mb-1 text-xs text-slate-600">Machine (only if it happened since the last reading):</p>
        <div className="flex flex-wrap gap-2">{EVENTS.map((e) => { const on = c.events.includes(e.key);
          return <button key={e.key} type="button" aria-pressed={on} onClick={() => onChange({ ...c, events: on ? c.events.filter((x) => x !== e.key) : [...c.events, e.key] })}
            className={`min-h-10 rounded-full px-3 text-sm font-medium ring-1 ring-inset ${on ? 'bg-amber-400/15 text-amber-900 ring-amber-500/40' : 'text-slate-700 ring-slate-300'}`}>{e.label}</button>; })}</div>
      </div>
      <PhotoInput label={picked.length || c.events.length ? (serious ? 'Photo of the problem (please add one)' : 'Photo of the pieces (recommended)') : 'Photo inside the machine'}
        kind="reading" value={photos} onChange={setPhotos} />
      <input className="h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Other remark (optional)" value={c.note} onChange={(e) => onChange({ ...c, note: e.target.value })} />
    </section>);
}
