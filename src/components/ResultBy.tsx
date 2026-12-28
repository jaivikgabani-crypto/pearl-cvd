'use client';
// "Result by <name>" on a cycle's result (28-12-2026). Who and when are already stored on the cycle: ended_by (who signed the result),
// ended_by_name (old Kodllin runs) and end_entered_at. Nothing stored = nothing shown.
import { useEffect, useState } from 'react';
import { memGet, memSet } from '@/lib/db';
import { useSession } from '@/lib/session';
import { staffName } from '@/lib/staff';
import { supabase } from '@/lib/supabase';

type By = { id: string | null; name: string | null; at: string | null };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function ResultBy({ cycleId }: { cycleId: string }) {
  const { boot } = useSession(); const key = `result_by:${cycleId}`;
  const [by, setBy] = useState<By | undefined>(() => memGet<By>(key));
  useEffect(() => {
    let stop = false;
    void (async () => {
      const { data } = await supabase().from('cycles').select('ended_by, ended_by_name, end_entered_at').eq('id', cycleId).maybeSingle();
      const c = data as { ended_by: string | null; ended_by_name: string | null; end_entered_at: string | null } | null; if (!c) return;
      let name = c.ended_by_name;
      // someone who left is not on this phone's staff list any more
      if (!name && c.ended_by && !staffName(boot, c.ended_by)) name = ((await supabase().from('people').select('name').eq('id', c.ended_by).maybeSingle()).data as { name: string } | null)?.name ?? null;
      const next = { id: c.ended_by, name, at: c.end_entered_at };
      memSet(key, next); if (!stop) setBy(next);
    })().catch(() => {});
    return () => { stop = true; };
  }, [cycleId, key, boot]);
  const name = by ? by.name ?? staffName(boot, by.id) : null;
  if (!name) return null;
  return <p className="text-sm text-slate-700">Result by <b className="text-slate-900">{name}</b>{by!.at ? <span className="text-slate-600"> · {when(by!.at)}</span> : null}</p>;
}
