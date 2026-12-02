'use client';
import { useEffect, useState } from 'react';
import Issue from '@/components/laser/Issue';
import LossReport from '@/components/laser/LossReport';
import Receive from '@/components/laser/Receive';
import Register from '@/components/laser/Register';
import Transfer from '@/components/laser/Transfer';
import { fmtHours, hoursSince } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { useSession } from '@/lib/session';

type Tab = 'pending' | 'issue' | 'transfer' | 'register' | 'loss';
const OP = { facing: 'Facing', pkt: 'Cutting / PKT' } as const;

export default function LaserPage() {
  const { laser, issuedIds } = useLaser(); const { can } = useSession();
  const [tab, setTab] = useState<Tab>('pending'); const [jobId, setJobId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (!laser) return <p className="p-6 text-slate-500">Loading laser… (first time needs internet)</p>;
  const job = laser.pending.find((j) => j.id === jobId);
  if (job) return <Receive job={job} laser={laser} done={() => setJobId(null)} />;
  return (
    <main className="mx-auto max-w-3xl p-3 sm:p-4">
      <div className="mb-3 flex gap-1 overflow-x-auto">
        {([['pending', `Pending (${laser.pending.length})`], ...(can('laser.issue') ? [['issue', 'Issue']] : []), ...(can('transfer.dept') ? [['transfer', 'Dept transfer']] : []), ['register', 'Register'],
          ...(can('reports.view') ? [['loss', 'Loss report']] : [])] as [Tab, string][]).map(([t, label]) => (
          <button key={t} onClick={() => setTab(t)} className={`h-11 shrink-0 rounded-xl px-4 font-semibold ${tab === t ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>{label}</button>))}
      </div>
      {tab === 'pending' && (
        <ul className="space-y-2">
          {laser.pending.length === 0 && <li className="rounded-2xl bg-white p-4 text-slate-500 shadow-sm">Nothing at the laser.</li>}
          {[...laser.pending].sort((a, b) => a.issued_at.localeCompare(b.issued_at)).map((j) => {
            const age = hoursSince(j.issued_at, now) ?? 0; const late = age > laser.alert_hours;
            const left = j.inputs.filter((i) => i.status === 'pending');
            return (
              <li key={j.id}><button onClick={() => (can('laser.receive') || can('laser.supervise') ? setJobId(j.id) : undefined)} className={`w-full rounded-2xl border p-3 text-left shadow-sm ${late ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-bold">{j.job_no ?? 'New job (no. on sync)'} · {OP[j.operation]}</span>
                  <span className={`text-sm font-semibold ${late ? 'text-red-700' : 'text-slate-600'}`}>{fmtHours(age)}{late ? ' ⚠' : ''}</span>
                </div>
                <div className="text-sm text-slate-600">{j.to}{j.outside ? ` (outside${j.challan_no ? `, challan ${j.challan_no}` : ''})` : ''} · {left.length} pc{left.length === 1 ? '' : 's'} · {Number(j.input_weight ?? 0).toFixed(2)} ct</div>
                <div className="mt-1 truncate text-xs text-slate-500">{left.map((i) => i.code ?? i.piece_no).join(', ')}</div>
              </button></li>);
          })}
        </ul>)}
      {tab === 'issue' && <Issue laser={laser} issuedIds={issuedIds} done={() => setTab('pending')} />}
      {tab === 'transfer' && <Transfer laser={laser} done={() => setTab('pending')} />}
      {tab === 'register' && <Register />}
      {tab === 'loss' && <LossReport />}
    </main>
  );
}
