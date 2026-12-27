'use client';
// Where a laser job stands, the same on the Laser desk and on /laser (22-12-2026, 0149): the laser is one shared station for the day and
// the night person, so both see every job and either may accept it; the card says who did. What to do (processes, SR, remark) is the card's `task` row.
import type { Handover } from '@/lib/handover';
import { jobStand, machineLabel, type Laser, type LaserJob } from '@/lib/laser';
import { aimText } from '@/lib/seedHeight';
import { OutsideBadge } from './Outside';

// the pills sit in the footer line of LotCard, so they wrap with the rest of it
const PILL = 'inline-block rounded-full px-2 py-0.5 text-xs font-semibold';
const TONE = { wait: 'bg-amber-400/20 text-amber-900', ok: 'bg-emerald-500/15 text-emerald-800', no: 'bg-red-500/10 text-red-700' } as const;
export default function JobWho({ job, laser, hand }: { job: LaserJob; laser: Laser; hand: Handover | null }) {
  const st = jobStand(job, hand, laser.accepted?.[job.id]); const v = laser.vault?.[job.id]; const on = machineLabel(laser.job_machines?.[job.id]);
  return <span className="contents">
    {job.outside && <OutsideBadge party={job.to} />}
    {st && <span className={`${PILL} ${TONE[st.tone]}`}>{st.text}</span>}
    {job.draft && <span className={`${PILL} bg-violet-500/10 text-violet-800`}>Work started{job.draft.by ? ` · ${job.draft.by}` : ''}</span>}
    {on && <span className={`${PILL} bg-slate-500/10 text-slate-900`}>On {on}</span>}
    {v && <span className={`${PILL} bg-slate-500/10 text-slate-900`}>{v.in_vault ? 'Reserved in Lab Office Vault' : 'Waiting for Lab Office approval'}</span>}
  </span>;
}
/** the row that says what to do */
export const jobTask = (j: LaserJob, or: string) => ({ work: j.processes?.length ? j.processes : [or], sr: aimText(j.processes, j.target_um ?? j.sr_target_um, j.slices_per, j.sr_target_um), note: j.notes });
