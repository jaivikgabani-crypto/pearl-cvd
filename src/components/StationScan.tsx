'use client';
// Scan first (owner 24-12-2026): one field on top of Laser and Polish. The label decides: a lot that waits for a signature opens its Accept card, a lot
// that is here opens its work, a lot in the Lab opens Issue with it picked, anything else says where it is. A scan never signs: the PIN does.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ScanReply } from '@/components/ScanChoice';
import ScanField from '@/components/ScanField';
import type { Handover } from '@/lib/handover';
import { useHandovers } from '@/lib/handover';
import { usePeNames } from '@/lib/peNames';
import type { Dept } from '@/lib/passes';
import { askScan, infoOf } from '@/lib/scanAsk';
import { findHandovers, readScan } from '@/lib/scanResolve';
import type { ScanHit } from '@/lib/scanRoute';
import { normalizeScan } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';

/** the open jobs of this station with the numbers of their pieces */
export interface StationJob { id: string; no: string | null; pieces: { id: string; no: string; type: 'chocolate' | 'block' | 'seed'; code?: string | null; machine?: string | null; run?: string | null }[] }
export default function StationScan({ dept, jobs, kinds, onHand, onJob, onIssue }: { dept: Dept; jobs: StationJob[]; /** the hand-over cards this page shows */ kinds: (h: Handover) => boolean;
  onHand: (id: string) => void; onJob: (id: string) => void; /** opens Issue with the label picked; left out = this person cannot issue */ onIssue?: (raw: string) => void }) {
  const router = useRouter(); const { mine, back, sent, others } = useHandovers(); usePeNames(jobs.flatMap((j) => j.pieces.map((p) => p.no)));
  const here = dept === 'laser' ? 'the laser' : 'polish'; const there: Dept = dept === 'laser' ? 'polish' : 'laser';
  const scan = async (raw: string): Promise<ScanReply> => {
    const s = readScan(raw); const every = [...mine, ...back, ...sent, ...others]; const wait = findHandovers(s, every, infoOf);
    const card = (id: string): ScanReply => { const h = every.find((x) => x.id === id); if (h && kinds(h) && !others.includes(h)) onHand(id); else router.push(`/receive?h=${id}`); return { ok: true, done: true, text: 'Waiting for a signature: its card is open.' }; };
    if (wait.sure) return card(wait.ids[0]);
    const job = (id: string): ScanReply => { onJob(id); return { ok: true, done: true, text: `At ${here}: opened.` }; };
    if (s.job?.id && jobs.some((j) => j.id === s.job!.id)) return job(s.job.id);
    const byNo = jobs.find((j) => j.no && s.said.toUpperCase() === j.no.toUpperCase()); if (byNo) return job(byNo.id);
    const f = await askScan(raw, { pieces: jobs.flatMap((j) => j.pieces.map((p) => ({ ...p, barcode: null }))) });
    const of = [...new Set(f.hits.map((h) => jobs.find((j) => j.pieces.some((p) => p.id === h.id))!.id))]; if (of.length === 1) return job(of[0]);
    if (navigator.onLine) {
      const { data } = await supabase().rpc('scan_lookup', { p_code: normalizeScan(raw) }); const hit = data as ScanHit | null;
      if (hit?.handover_id) return card(hit.handover_id);
      const mineJob = dept === 'laser' ? hit?.laser_job_id : hit?.polish_job_id, other = dept === 'laser' ? hit?.polish_job_id : hit?.laser_job_id;
      if (mineJob && jobs.some((j) => j.id === mineJob)) return job(mineJob);
      if (other) return { ok: false, text: `${s.said} is at ${there === 'laser' ? 'the laser' : 'polish'} now, not at ${here}.`, ...(f.job ? { job: f.job } : {}) };
    }
    if (onIssue && !s.job) { onIssue(raw); return { ok: true, done: true, text: 'In the Lab: Issue is open.' }; }
    return { ok: false, text: `${s.said} is not at ${here} and not waiting for you.` };
  };
  return (
    <section aria-label="Scan a lot" className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-900/5">
      <ScanField onCode={scan} title="Scan a lot" label="Scan a lot" placeholder="Scan or type a lot" more={(raw) => <Link className="ml-1 underline" href={`/scan?c=${encodeURIComponent(raw)}`}>Open it in Scan</Link>} />
    </section>);
}
