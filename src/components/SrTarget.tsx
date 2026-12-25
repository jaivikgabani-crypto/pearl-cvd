'use client';
// Target seed height for Seed Remove (owner 25-12-2026): µm or mm, both shown. Optional; shown only while Seed Remove is ticked.
import { parseTarget, SR_MAX, SR_MIN, targetText } from '@/lib/seedHeight';

/** a typed target that is no height: the form is not saved with it */
export const badTarget = (on: boolean, text: string) => (on && !!text.trim() && parseTarget(text) == null ? `Target seed height: type µm like 500, or mm like 0.50 (${SR_MIN} to ${SR_MAX} µm).` : null);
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
