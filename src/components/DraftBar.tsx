'use client';
import { useDraftBar } from '@/lib/drafts';

/** "Unsaved draft restored · Discard" (owner 16-12-2026): shown at the top of a form that came back from this phone's draft. */
export default function DraftBar({ draft }: { draft: string | null }) {
  const { restored, discard } = useDraftBar(draft);
  if (!restored) return null;
  return (
    <div role="status" aria-label="Draft restored" className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-amber-400/15 px-3 py-1.5 text-sm font-medium text-amber-900 ring-1 ring-amber-300">
      <span>Unsaved draft restored</span>
      <button type="button" onClick={discard} className="min-h-9 rounded-lg px-2 font-semibold underline">Discard</button>
    </div>);
}
