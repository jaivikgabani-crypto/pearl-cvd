'use client';
// Laser machinery L01–L14 (0131 roster): what each machine can do and which jobs at the laser were given to it.
// The machine of a job is guidance only (0131); a job with no machine shows under "No machine given".
import { useEffect, useState } from 'react';
import type { Laser as LaserData } from '@/lib/laser';
import { capTags } from '@/lib/peCode';
import { supabase } from '@/lib/supabase';
import { BatchNames, Empty, List, Row } from '@/components/ui';

export default function Machines({ laser, open }: { laser: LaserData; open?: (jobId: string) => void }) {
  const roster = laser.machines ?? [];
  const [of, setOf] = useState<Record<string, string | null> | null>(null);
  const ids = laser.pending.map((j) => j.id).join(',');
  useEffect(() => {
    let live = true;
    void (async () => {
      if (!ids) { if (live) setOf({}); return; }
      try {
        const { data } = await supabase().from('laser_jobs').select('id, machine_id').in('id', ids.split(','));
        if (live) setOf(Object.fromEntries((data ?? []).map((r: { id: string; machine_id: string | null }) => [r.id, r.machine_id])));
      } catch { if (live) setOf({}); }
    })();
    return () => { live = false; };
  }, [ids]);
  if (!roster.length) return <Empty>No laser machines set up.</Empty>;
  const jobsOf = (mid: string | null) => laser.pending.filter((j) => (of?.[j.id] ?? null) === mid);
  const none = of ? jobsOf(null) : [];
  const jobRow = (j: LaserData['pending'][number]) => {
    const left = j.inputs.filter((i) => i.status === 'pending');
    return <Row key={j.id} onClick={open ? () => open(j.id) : undefined} tone="blue"
      title={<BatchNames names={left} fallback={j.job_no ?? 'Job'} />}
      sub={`${j.processes?.length ? j.processes.join(' + ') : j.operation === 'pkt' ? 'Cutting / PKT' : 'Facing'} · ${left.length} pc${left.length === 1 ? '' : 's'}${j.job_no ? ` · ${j.job_no}` : ''}`} />;
  };
  return (
    <section aria-label="Laser machines" className="space-y-3">
      {roster.map((m) => {
        const jobs = of ? jobsOf(m.id) : [];
        return (
          <div key={m.id} className="surface rounded-2xl p-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">{m.code}{m.name && m.name !== m.code ? ` · ${m.name}` : ''}</h3>
              <span className={`text-sm font-semibold ${jobs.length ? 'text-sky-700' : 'text-slate-500'}`}>{of ? (jobs.length ? `${jobs.length} job${jobs.length === 1 ? '' : 's'}` : 'Free') : '…'}</span>
            </div>
            {capTags(m).length > 0 && <p className="mt-1 text-xs text-slate-600">{capTags(m).join(' · ')}</p>}
            {m.note && <p className="mt-1 text-xs text-slate-500">{m.note}</p>}
            {jobs.length > 0 && <div className="mt-2"><List>{jobs.map(jobRow)}</List></div>}
          </div>);
      })}
      {none.length > 0 && (
        <div className="surface rounded-2xl p-3">
          <h3 className="text-base font-semibold text-slate-900">No machine given ({none.length})</h3>
          <div className="mt-2"><List>{none.map(jobRow)}</List></div>
        </div>)}
    </section>);
}
