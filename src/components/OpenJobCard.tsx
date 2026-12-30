'use client';
// A lot that is at the laser or at polish now (owner 25-12-2026): machine, processes, target seed height, remark, who issued it and how long ago, and
// one button to its job. Shown wherever its label is scanned: Issue, Scan, the piece and batch page.
import type { ReactNode } from 'react';
import StickyBar from '@/components/ui/StickyBar';
import { useEffect, useState } from 'react';
import { useSeedStarts } from '@/components/SeedStart';
import { Button } from '@/components/ui';
import { fmtHours, hoursSince } from '@/lib/floor';
import { fetchOpenJob, mayOpenJob, type OpenJob } from '@/lib/openJob';
import { sideLabel } from '@/lib/polish';
import { type AimedJob, aimsOf, FACE_WORD, inOrder, SEED_WORD, SLICES_WORD } from '@/lib/laserRules';
import { seedStartText, targetText } from '@/lib/seedHeight';
import { useSession } from '@/lib/session';

/** asked again when the id changes; undefined = still asking */
export function useOpenJob(type: 'packet' | 'piece' | 'batch', id: string | null | undefined): OpenJob | null | undefined {
  const [got, setGot] = useState<{ id: string; j: OpenJob | null } | null>(null);
  useEffect(() => { if (!id) return; let live = true; void fetchOpenJob(type, id).then((j) => { if (live) setGot({ id, j }); }); return () => { live = false; }; }, [type, id]);
  return !id ? null : got?.id === id ? got.j : undefined;
}
/** the target height, large: the first thing the laser must read */
export const SrBig = ({ um }: { um: number }) => <p className="rounded-xl bg-slate-500/10 px-3 py-2 text-slate-900 ring-1 ring-inset ring-slate-500/25"><span className="block text-xs font-semibold uppercase tracking-wide">Seed Remove · target seed height</span><b className="text-xl tabular-nums">{targetText(um)}</b></p>;
/** the same in one or two lines, on top of the screen while a long table is filled (owner 27-12-2026) */
export function WorkBar({ job, children }: { job: AimedJob; /** a second row that stays with it */ children?: ReactNode }) {
  const { face, seed, slices } = aimsOf(job); const aims = ([['To', face && `${face} µm`], ['Seed', seed && `${seed} µm`], ['Slices', slices]] as const).filter(([, v]) => v);
  return (
    <StickyBar label="Required work"><p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <b>{inOrder(job.processes ?? []).join(' + ')}</b>{aims.length > 0 && <span className="flex flex-wrap gap-x-3 tabular-nums">{aims.map(([t, v]) => <span key={t}>{t} <b>{v}</b></span>)}</span>}
    </p>{children}</StickyBar>);
}
/** what was issued, in the biggest letters of the page (owner 27-12-2026): every process, the height after the laser, how many slices per block */
export function IssuedWork({ job }: { job: AimedJob }) {
  const { face, seed, slices } = aimsOf(job); const processes = inOrder(job.processes ?? []); const aims = ([[SLICES_WORD, slices], [FACE_WORD, face && targetText(face)], [SEED_WORD, seed && targetText(seed)]] as const).filter(([, v]) => v);
  return (
    <section aria-label="Issued work" className="space-y-2 rounded-2xl bg-slate-500/10 p-4 text-slate-900 ring-1 ring-inset ring-slate-500/25">
      <p className="text-xs font-semibold uppercase tracking-wide">Issued for</p>
      <p className="flex flex-wrap gap-2">{processes.map((p) => <b key={p} className="rounded-xl bg-white px-3 py-1 text-xl ring-1 ring-inset ring-slate-500/25">{p}</b>)}</p>
      {aims.length > 0 && <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-slate-500/25 pt-2">{aims.map(([t, v]) => <span key={t} className="text-sm">{t} <b className="text-xl tabular-nums">{v}</b></span>)}</p>}
    </section>);
}
const PILL = 'inline-block rounded-full px-2.5 py-1 text-[13px] font-semibold';
/** `rows` only: on the job's own page, where the button would lead to itself. `seed`: the chocolate, block or batch, for the height of its mother seed */
export default function OpenJobCard({ j, rows, seed }: { j: OpenJob; rows?: boolean; seed?: string | null }) {
  const { person, can } = useSession(); const laser = j.dept === 'laser'; const h = hoursSince(j.issued_at); const by = j.accepted?.by; const start = useSeedStarts([laser ? seed : null]);
  const row = (k: string, v: React.ReactNode) => <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-x-2"><dt className="text-slate-600">{k}</dt><dd className="flex min-w-0 flex-wrap items-center gap-1.5 break-words font-semibold text-slate-900">{v}</dd></div>;
  const none = (t: string) => <span className="font-normal text-slate-600">{t}</span>;
  return (
    <section aria-label={laser ? 'Open laser job' : 'Open polish job'} className="space-y-3 rounded-2xl bg-white p-4 text-sm text-slate-900 shadow-sm ring-1 ring-slate-900/5">
      {!rows && <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">At {laser ? 'the laser' : 'polish'} now{j.outside ? ' (outside party)' : ''}</h2>{j.job_no && <span className="rounded-full bg-slate-500/10 px-2.5 py-1 text-xs tabular-nums text-slate-700">{j.job_no}</span>}</div>}
      {!rows && laser && (j.target_um || j.slices_per) ? <IssuedWork job={j} /> : !!j.sr_target_um && !rows && <SrBig um={j.sr_target_um} />}
      <dl className="space-y-2">
        {/* the name once when the person it went to accepted it; two names when somebody else did */}
        {row(j.outside ? 'Party' : 'With', j.outside ? j.to ?? '—' : <>{(!by || by !== j.to) && (j.to ?? '—')}<span className={`${PILL} ${by ? 'bg-emerald-500/15 text-emerald-800' : 'bg-amber-400/20 text-amber-900'}`}>{by ? `Accepted · ${by}` : 'Waiting to accept'}</span></>)}
        {row(laser ? 'Machine' : 'Ghanti', j.machines?.length ? j.machines.map((m) => <span key={m.code} className={`${PILL} bg-slate-500/10 text-slate-900`}>{m.name && m.name !== m.code ? `${m.code} ${m.name}` : m.code}</span>) : none(j.outside ? 'outside' : 'not chosen yet'))}
        {laser ? row('Work', j.processes?.length ? j.processes.map((p) => <span key={p} className={`${PILL} bg-slate-500/10 text-slate-800`}>{p}</span>) : none('—')) : row('Side', j.side ? <span className={`${PILL} bg-slate-500/10 text-slate-800`}>{sideLabel(j.side)}</span> : none('—'))}
        {laser && seed && start[seed] !== undefined && row('Seed C1', seedStartText(start[seed]))}
        {(j.pcs != null || j.ct != null) && !rows && row('In the job', [j.pcs != null && `${j.pcs} ${j.pcs === 1 ? 'lot' : 'lots'}`, j.ct != null && `${Number(j.ct).toFixed(2)} ct`].filter(Boolean).join(' · '))}
        {j.notes && row('Remarks', <span className="font-normal">{j.notes}</span>)}
      </dl>
      <p className="border-t border-slate-500/15 pt-2 text-xs text-slate-600">Issued {new Date(j.issued_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}{h != null ? ` · ${fmtHours(h)} ago` : ''}{j.by ? ` · by ${j.by}` : ''}</p>
      {!rows && mayOpenJob(j, person?.role, can) && <Button full href={`/${j.dept}?job=${j.id}`}>Open {j.job_no ?? `${j.dept} job`} →</Button>}
    </section>);
}
