'use client';
// Heat treatment (owner 19-12-2026): after the result, PE15 heat treatment + stressmeter check, round after round (1, 2, 3 …) until
// "Pass — Stress Removed"; then submit to the Lab Office Vault (Deenanath), or in a rare urgent case straight to the laser.
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { batchName } from '@/lib/batchName';
import { Card, Empty, Loading, Page, Pill, Swap } from '@/components/ui';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { supabase } from '@/lib/supabase';

type Status = { cycle_id: string; cycle_no: number; status: string; machine: string; batch_id: string | null; batch_no: string | null; run_no: string | null;
  rounds: { round: number; furnace: string; result: 'pass' | 'fail'; note: string | null; at: string; by: string | null }[];
  submitted: { stage: string; at: string } | null; post_leak: { result: 'pass' | 'fail'; at: string } | null };
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

function HeatInner() {
  const cid = useSearchParams().get('cycle') ?? ''; const router = useRouter();
  const { person, boot, can } = useSession(); const { gate, pinEl } = usePinGate({ allowOther: true });   // any operator signs a round with their own PIN (21-12-2026)
  const [d, setD] = useState<Status | null | undefined>(() => memGet<Status>(`heat:${cid}`)); const [furnace, setFurnace] = useState('PE15'); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => supabase().rpc('heat_status', { p_cycle: cid }).then(({ data }) => { if (data) memItem(`heat:${cid}`, data); setD((data as Status) ?? null); }), [cid]);
  useEffect(() => { if (cid) void load(); }, [cid, load]);
  if (!cid) return <Page title="Heat treatment" back><Empty>Open it from a cycle result.</Empty></Page>;
  if (d === undefined) return <Loading text="Loading…" />;
  if (!d) return <Page title="Heat treatment" back><Empty>Cycle not found.</Empty></Page>;
  const passed = d.rounds.some((r) => r.result === 'pass'); const canAct = !!person && can('floor.end_cycle') && !isOwner(person, boot);
  const round = (result: 'pass' | 'fail') => gate(`Round ${d.rounds.length + 1} · ${result === 'pass' ? 'Stress removed' : 'Stress remaining'}`, async (who) => {
    setBusy(true); try { await act('heat.round', { round_id: uuid(), cycle_id: d.cycle_id, furnace: furnace.trim() || 'PE15', result, note: note.trim() || null, signed_by: who.id }, person!.id); setNote(''); await load(); } finally { setBusy(false); }
  });
  const submit = (stage: 'submit_vault' | 'submit_laser') => gate(stage === 'submit_vault' ? 'Submit to Lab Office Vault' : 'Direct to laser', async (who) => {
    await act('cycle.stage', { stage_id: uuid(), cycle_id: d.cycle_id, stage, result: 'done', signed_by: who.id }, person!.id);
    if (stage === 'submit_laser') router.push(d.batch_no ? `/laser?batch=${encodeURIComponent(d.batch_no)}` : '/laser'); else await load();
  });
  return (
    <Page title="Heat treatment" sub={`${d.run_no ? '' : `${d.machine} · `}${d.run_no ? batchName(d.machine, d.run_no) : d.batch_no ?? ''} · cycle ${d.cycle_no}`} back>
      <div className="space-y-4">
        {d.post_leak?.result === 'fail' && <p className="rounded-xl bg-red-500/10 p-3 text-sm font-semibold text-red-800" role="alert">⚠ Leak rate failed · post-leak on this cycle · check for brown / NVH</p>}
        <Card><h2 className="mb-2 font-semibold">Rounds</h2>
          {d.rounds.length === 0 ? <p className="text-sm text-slate-600">No round yet.</p> : <ol className="divide-y divide-slate-100">{d.rounds.map((r) => (
            <li key={r.round} className="flex items-center gap-2 py-2 text-sm"><b className="w-16">Round {r.round}</b>
              <Pill tone={r.result === 'pass' ? 'green' : 'red'}>{r.result === 'pass' ? 'Pass — Stress Removed' : 'Fail — Stress Remaining'}</Pill>
              <span className="ml-auto text-xs text-emerald-800">{r.furnace} · Done by {r.by ?? '—'} · {when(r.at)}</span></li>))}</ol>}
        </Card>
        {d.status !== 'completed' && <p className="text-sm text-amber-800">Enter the cycle result first.</p>}
        {canAct && d.status === 'completed' && !passed && <Card>
          <h2 className="mb-2 font-semibold">Round {d.rounds.length + 1} · stressmeter check</h2>
          <label className="block text-sm font-medium">Furnace<input className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" value={furnace} onChange={(e) => setFurnace(e.target.value)} aria-label="Furnace" /></label>
          <input className="mt-2 h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="Note (optional)" aria-label="Round note" value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button disabled={busy} onClick={() => round('pass')} className="press h-16 rounded-xl bg-emerald-700 px-2 font-semibold text-white disabled:opacity-50"><Swap on={busy} busy="Saving…">Pass — Stress Removed</Swap></button>
            <button disabled={busy} onClick={() => round('fail')} className="press h-16 rounded-xl bg-red-700 px-2 font-semibold text-white disabled:opacity-50">Fail — Stress Remaining</button></div>
        </Card>}
        {passed && (d.submitted ? <p className="rounded-xl bg-emerald-500/10 p-3 text-sm text-emerald-900">{d.submitted.stage === 'submit_vault' ? 'Submitted to Lab Office Vault (Deenanath)' : 'Sent direct to laser'} · {when(d.submitted.at)}</p>
          : canAct && <div className="space-y-2">
            <button onClick={() => submit('submit_vault')} className="press flex min-h-16 w-full items-center justify-center rounded-2xl btn-liquid text-lg font-semibold">Submit to Lab Office Vault (Deenanath)</button>
            <button onClick={() => submit('submit_laser')} className="press h-12 w-full rounded-xl text-sm font-semibold text-slate-700 ring-1 ring-slate-300">Urgent: direct to laser</button></div>)}
      </div>
      {pinEl}
    </Page>);
}
export default function HeatPage() { return <Suspense fallback={<Loading text="Loading…" />}><HeatInner /></Suspense>; }
