'use client';
// Outside laser jobs (owner 20-12-2026): an "OUTSIDE · <party>" badge, a violet left edge, and an All / In-house / Outside filter
// (shown only when outside jobs exist) in At the laser, the Register and the owner efficiency view.
export type Who = 'all' | 'in' | 'out';
export const OUTSIDE_EDGE = 'border-l-4 border-purple-500';
export const whoKeeps = (who: Who, outside: boolean | null | undefined) => who === 'all' || (who === 'out') === !!outside;

export function OutsideBadge({ party }: { party?: string | null }) {
  return <span className="inline-block whitespace-nowrap rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">OUTSIDE{party ? ` · ${party}` : ''}</span>;
}

export function WhoChips({ value, onChange }: { value: Who; onChange: (w: Who) => void }) {
  return (
    <div role="group" aria-label="In-house or outside" className="flex flex-wrap gap-2 py-1">{([['all', 'All'], ['in', 'In-house'], ['out', 'Outside']] as const).map(([k, l]) => (
      <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
        className={`min-h-9 rounded-full px-3 text-sm font-medium ${value === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}`}>{l}</button>))}</div>);
}
