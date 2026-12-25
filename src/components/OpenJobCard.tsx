'use client';
// A lot that is at the laser or at polish now (owner 25-12-2026): machine, processes, target seed height, remark, who issued it and how long ago, and
// one button to its job. Shown wherever its label is scanned: Issue, Scan, the piece and batch page.
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { fmtHours, hoursSince } from '@/lib/floor';
import { fetchOpenJob, mayOpenJob, type OpenJob } from '@/lib/openJob';
import { sideLabel } from '@/lib/polish';
import { targetText } from '@/lib/seedHeight';
import { useSession } from '@/lib/session';

/** asked again when the id changes; undefined = still asking */
export function useOpenJob(type: 'packet' | 'piece' | 'batch', id: string | null | undefined): OpenJob | null | undefined {
  const [got, setGot] = useState<{ id: string; j: OpenJob | null } | null>(null);
  useEffect(() => { if (!id) return; let live = true; void fetchOpenJob(type, id).then((j) => { if (live) setGot({ id, j }); }); return () => { live = false; }; }, [type, id]);
  return !id ? null : got?.id === id ? got.j : undefined;
}
/** the target height, large: the first thing the laser must read */
export const SrBig = ({ um }: { um: number }) => <p className="rounded-xl bg-violet-600 px-3 py-2 text-white"><span className="block text-xs font-semibold uppercase tracking-wide">Seed Remove · target seed height</span><b className="text-xl tabular-nums">{targetText(um)}</b></p>;
/** `rows` only: on the job's own page, where the button would lead to itself */
export default function OpenJobCard({ j, rows }: { j: OpenJob; rows?: boolean }) {
  const { person, can } = useSession(); const laser = j.dept === 'laser'; const at = laser ? 'the laser' : 'polish'; const h = hoursSince(j.issued_at);
  const machines = j.machines?.map((m) => (m.name && m.name !== m.code ? `${m.code} ${m.name}` : m.code)).join(' + ');
  const row = (k: string, v: React.ReactNode) => <div className="flex justify-between gap-3 py-1"><dt className="shrink-0 text-slate-600">{k}</dt><dd className="min-w-0 break-words text-right font-semibold text-slate-900">{v}</dd></div>;
  return (
    <section aria-label={laser ? 'Open laser job' : 'Open polish job'} className="space-y-2 rounded-2xl bg-white p-4 text-sm text-slate-900 shadow-sm ring-1 ring-slate-900/5">
      {!rows && <h2 className="font-semibold">At {at} now{j.outside ? ' (outside party)' : ''}</h2>}
      {!!j.sr_target_um && <SrBig um={j.sr_target_um} />}
      <dl className="divide-y divide-slate-100">
        {row(laser ? 'Machine' : 'Ghanti', machines || (j.outside ? 'outside' : 'not chosen yet'))}
        {laser ? row('Processes', j.processes?.length ? j.processes.join(' + ') : '—') : row('Side', j.side ? sideLabel(j.side) : '—')}
        {row('Remarks', j.notes || '—')}
        {row('Issued by', [j.by ?? '—', j.to && `to ${j.to}`].filter(Boolean).join(' '))}
        {row('Issued', `${new Date(j.issued_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}${h != null ? ` · ${fmtHours(h)} ago` : ''}`)}
        {!j.outside && row('Accepted', j.accepted?.by ? `by ${j.accepted.by}` : 'not yet')}
        {(j.pcs != null || j.ct != null) && !rows && row('In the job', [j.pcs != null && `${j.pcs} ${j.pcs === 1 ? 'lot' : 'lots'}`, j.ct != null && `${Number(j.ct).toFixed(2)} ct`, j.job_no].filter(Boolean).join(' · '))}
      </dl>
      {!rows && mayOpenJob(j, person?.role, can) && <Button full href={`/${j.dept}?job=${j.id}`}>Open {j.dept} job</Button>}
    </section>);
}
