'use client';
// Laser machinery L01–L14 (0131 roster): what each machine can do and which lots it runs now. A lot on two machines shows under both (0150).
// "No machine yet" = in-house lots the laser has accepted; outside lots never run on ours, and one not accepted or in the vault is not here.
import { allInVault, jobsOnMachine, type Laser as LaserData, type LaserJob, machineLabel } from '@/lib/laser';
import { laserStats, useChocPcs } from '@/lib/lotFacts';
import { capTags } from '@/lib/peCode';
import LotCard, { CardPill, LotList } from '@/components/LotCard';
import { laserLot } from '@/components/LotTitle';
import { srText } from '@/lib/seedHeight';
import { Button, Empty } from '@/components/ui';

export default function Machines({ laser, open, waiting, load }: { laser: LaserData; open?: (jobId: string) => void; waiting: (jobId: string) => boolean;
  /** opens the machine sheet, when this person may */ load: (j: LaserJob) => (() => void) | undefined }) {
  const roster = laser.machines ?? []; const pcs = useChocPcs(laser.pending.flatMap((j) => j.inputs.filter((i) => i.piece_type === 'chocolate' && !i.cells?.length).map((i) => i.piece_id)));
  if (!roster.length) return <Empty>No laser machines set up.</Empty>;
  const none = laser.pending.filter((j) => !j.outside && !laser.job_machines?.[j.id]?.length && !waiting(j.id) && !allInVault(laser, j));
  const jobRow = (j: LaserData['pending'][number]) => {
    const all = laser.job_machines?.[j.id]; const put = load(j);
    const left = j.inputs.filter((i) => i.status === 'pending');
    return <LotCard key={j.id} onClick={open ? () => open(j.id) : undefined} lot={laserLot(j)} stats={laserStats(left, pcs)} work={j.processes?.length ? j.processes : [j.operation === 'pkt' ? 'Cutting / PKT' : 'Facing']}
      who={j.to} pills={<>{!!j.sr_target_um && <CardPill tone="calm"><b>{srText(j.sr_target_um)}</b></CardPill>}{all && all.length > 1 && <CardPill tone="calm">On {machineLabel(all)}</CardPill>}</>} refNo={j.job_no}
      foot={put && <div className="px-4 pb-3"><Button kind="secondary" full onClick={put}>{all?.length ? 'Machines' : '+ Machine'}</Button></div>} />;
  };
  return (
    <section aria-label="Laser machines" className="space-y-3">
      {none.length > 0 && (
        <div className="surface rounded-2xl p-3">
          <h3 className="text-base font-semibold text-slate-900">No machine yet ({none.length})</h3>
          <div className="mt-2"><LotList>{none.map(jobRow)}</LotList></div>
        </div>)}
      {roster.map((m) => {
        const jobs = jobsOnMachine(laser, m.id);
        return (
          <div key={m.id} className="surface rounded-2xl p-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">{m.code}{m.name && m.name !== m.code ? ` · ${m.name}` : ''}</h3>
              <span className={`text-sm font-semibold ${jobs.length ? 'text-sky-700' : 'text-slate-500'}`}>{jobs.length ? `${jobs.length} job${jobs.length === 1 ? '' : 's'}` : 'Free'}</span>
            </div>
            {capTags(m).length > 0 && <p className="mt-1 text-xs text-slate-600">{capTags(m).join(' · ')}</p>}
            {m.note && <p className="mt-1 text-xs text-slate-500">{m.note}</p>}
            {jobs.length > 0 && <div className="mt-2"><LotList>{jobs.map(jobRow)}</LotList></div>}
          </div>);
      })}
    </section>);
}
