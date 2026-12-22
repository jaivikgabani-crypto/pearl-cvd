'use client';
// Shift Activity (owner 21-12-2026): for the Shift Incharge, Admin and Owner, who signed what in the 8-to-8 shift running now, by operator.
// The SOP steps and leak tests come from the floor snapshot already on the phone (each carries its signer); the cleaning steps are the
// one extra read (checklist_run_steps since the shift began). Read only.
import { useEffect, useState } from 'react';
import { Section } from '@/components/ui';
import { useFloor } from '@/lib/floor';
import { type ActivityItem, byOperator, shiftStart, snapshotActivity } from '@/lib/prepFlow';
import { useSession } from '@/lib/session';
import { staffName } from '@/lib/staff';
import { currentShift, SHIFT_HOURS, SHIFT_LABEL } from '@/lib/shift';
import { supabase } from '@/lib/supabase';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

/** compact (operators): one folded line "This shift · 14 tasks by 4 people" that opens the same list */
export default function ShiftActivity({ now, compact = false }: { now: number; compact?: boolean }) {
  const { floor } = useFloor(); const { boot } = useSession();
  const since = shiftStart(now); const [clean, setClean] = useState<{ since: number; items: ActivityItem[] } | null>(null); const [open, setOpen] = useState<string | null>(null); const [unfold, setUnfold] = useState(false);
  useEffect(() => {
    let stop = false; const sb = supabase();
    void (async () => {
      const { data } = await sb.from('checklist_run_steps').select('run_id, done_by, done_at').gte('done_at', new Date(since).toISOString()).is('deleted_at', null).limit(500);
      const rows = (data ?? []) as { run_id: string; done_by: string | null; done_at: string }[];
      const runs = [...new Set(rows.map((r) => r.run_id))];
      const { data: rs } = runs.length ? await sb.from('checklist_runs').select('id, machine_id').in('id', runs) : { data: [] as { id: string; machine_id: string }[] };
      if (stop) return;
      const mOf = Object.fromEntries((rs ?? []).map((r) => [r.id, r.machine_id]));
      // one line per person and cleaning run (code = the machine id until render): "PE03 · Cleaning · 5 steps"
      const g = new Map<string, { by: string; at: string; code: string; n: number }>();
      for (const r of rows) { const by = staffName(boot, r.done_by); if (!by) continue;
        const code = mOf[r.run_id] ?? ''; const k = `${by}|${r.run_id}`; const x = g.get(k);
        g.set(k, { by, code, at: x && x.at > r.done_at ? x.at : r.done_at, n: (x?.n ?? 0) + 1 }); }
      setClean({ since, items: [...g.values()].map((x) => ({ by: x.by, at: x.at, code: x.code, what: `Cleaning · ${x.n} step${x.n > 1 ? 's' : ''}` })) });
    })().catch(() => undefined);
    return () => { stop = true; };
  }, [since, boot]);   // the machine codes are put in at render: a floor refresh does not read again
  if (!floor) return null;
  const rows = byOperator([...snapshotActivity(floor.machines, since), ...(clean?.since === since ? clean.items.map((x) => ({ ...x, code: floor.machines.find((m) => m.id === x.code)?.code ?? '—' })) : [])]);
  const s = currentShift(now); const total = rows.reduce((n, r) => n + r.items.length, 0);
  if (compact && !unfold) return rows.length ? <button type="button" onClick={() => setUnfold(true)} aria-expanded={false}
    className="press surface flex min-h-12 w-full items-center gap-2 rounded-2xl px-3 text-left text-sm">
    <span className="min-w-0 flex-1"><b>This shift</b> · {total} task{total > 1 ? 's' : ''} signed by {rows.length} {rows.length > 1 ? 'people' : 'person'}</span><span aria-hidden className="text-slate-500">▾</span></button> : null;
  return <Section title="Shift activity" action={<span className="text-xs text-slate-600">{SHIFT_LABEL[s]} · {SHIFT_HOURS[s]}</span>}>
    {!rows.length ? <p className="surface p-3 text-sm text-slate-600">No floor task signed in this shift yet.</p>
      : <ul className="surface divide-y divide-slate-500/10">{rows.map((r) => <li key={r.by}>
        <button type="button" aria-expanded={open === r.by} onClick={() => setOpen((x) => (x === r.by ? null : r.by))} className="flex min-h-12 w-full items-center gap-2 px-3 text-left">
          <span className="min-w-0 flex-1 truncate font-semibold">{r.by}</span>
          <span className="text-sm tabular-nums text-slate-600">{r.items.length} task{r.items.length > 1 ? 's' : ''} · last {clock(r.last)}</span>
          <span aria-hidden className="text-slate-500">{open === r.by ? '▴' : '▾'}</span></button>
        {open === r.by && <ul className="space-y-1 px-3 pb-3 text-sm">{r.items.map((x, i) => <li key={i} className="flex gap-2">
          <span className="w-16 shrink-0 tabular-nums text-slate-600">{clock(x.at)}</span><span className="w-12 shrink-0 font-medium">{x.code}</span><span className="min-w-0 flex-1 text-slate-800">{x.what}</span></li>)}</ul>}
      </li>)}</ul>}
  </Section>;
}
