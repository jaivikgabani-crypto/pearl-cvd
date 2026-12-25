'use client';
// Where a laser job stands, the same on the Laser desk and on /laser (22-12-2026, 0149): the laser is one shared station for the day and
// the night person, so both see every job and either may accept it; the card says who did.
import type { Handover } from '@/lib/handover';
import { jobStand, machineLabel, type Laser, type LaserJob } from '@/lib/laser';
import { srText } from '@/lib/seedHeight';
import { OutsideBadge } from './Outside';

// the pills sit in the footer line of LotCard, so they wrap with the rest of it
const PILL = 'inline-block rounded-full px-2 py-0.5 text-xs font-semibold';
const TONE = { wait: 'bg-amber-400/20 text-amber-900', ok: 'bg-emerald-500/15 text-emerald-800', no: 'bg-red-500/10 text-red-700' } as const;
export default function JobWho({ job, laser, hand }: { job: LaserJob; laser: Laser; hand: Handover | null }) {
  const st = jobStand(job, hand, laser.accepted?.[job.id]); const v = laser.vault?.[job.id]; const on = machineLabel(laser.job_machines?.[job.id]);
  return <span className="contents">
    {!!job.sr_target_um && <span className="inline-block rounded-full bg-violet-600 px-2.5 py-0.5 text-sm font-bold tabular-nums text-white">{srText(job.sr_target_um)}</span>}
    {job.outside && <OutsideBadge party={job.to} />}
    {st && <span className={`${PILL} ${TONE[st.tone]}`}>{st.text}</span>}
    {on && <span className={`${PILL} bg-sky-500/10 text-sky-900`}>On {on}</span>}
    {v && <span className={`${PILL} bg-sky-500/10 text-sky-900`}>{v.in_vault ? 'Reserved in Lab Office Vault' : 'Waiting for Lab Office approval'}</span>}
    {job.notes && <span className="min-w-0 basis-full break-words text-sm font-medium text-slate-900">Remarks: {job.notes}</span>}
  </span>;
}
