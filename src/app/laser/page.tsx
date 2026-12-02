'use client';
import { useEffect, useState } from 'react';
import Issue from '@/components/laser/Issue';
import LossReport from '@/components/laser/LossReport';
import Receive from '@/components/laser/Receive';
import Register from '@/components/laser/Register';
import Transfer from '@/components/laser/Transfer';
import { fmtHours, hoursSince } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { Button, Empty, List, Page, Row, Tabs } from '@/components/ui';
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
  if (tab === 'issue') return <Page title="Issue to laser" back={undefined} action={<Button kind="ghost" onClick={() => setTab('pending')}>Close</Button>}><Issue laser={laser} issuedIds={issuedIds} done={() => setTab('pending')} /></Page>;
  if (tab === 'transfer') return <Page title="Department transfer" action={<Button kind="ghost" onClick={() => setTab('pending')}>Close</Button>}><Transfer laser={laser} done={() => setTab('pending')} /></Page>;
  const late = laser.pending.filter((j) => (hoursSince(j.issued_at, now) ?? 0) > laser.alert_hours).length;
  return (
    <Page title="Laser" sub={`${laser.pending.length} job${laser.pending.length === 1 ? '' : 's'} at the laser${late ? ` · ${late} late` : ''}`}
      action={can('laser.issue') ? <Button onClick={() => setTab('issue')}>Issue</Button> : undefined}>
      <Tabs value={tab} onChange={setTab} items={[['pending', `Pending (${laser.pending.length})`], ['register', 'Register'], ...(can('reports.view') ? [['loss', 'Loss report']] as [Tab, string][] : [])]} />
      {tab === 'pending' && (laser.pending.length === 0 ? <Empty>Nothing at the laser.</Empty> : (
        <List>{[...laser.pending].sort((a, b) => a.issued_at.localeCompare(b.issued_at)).map((j) => {
          const age = hoursSince(j.issued_at, now) ?? 0; const isLate = age > laser.alert_hours; const left = j.inputs.filter((i) => i.status === 'pending');
          return <Row key={j.id} onClick={can('laser.receive') || can('laser.supervise') ? () => setJobId(j.id) : undefined} tone={isLate ? 'red' : 'blue'}
            title={`${j.job_no ?? 'New job (no. on sync)'} · ${OP[j.operation]}`}
            sub={`${j.to}${j.outside ? ' (outside)' : ''} · ${left.length} pc${left.length === 1 ? '' : 's'} · ${left.map((i) => i.code ?? i.piece_no).join(', ')}`}
            right={<span className={isLate ? 'font-semibold text-red-700' : ''}>{fmtHours(age)}</span>} />;
        })}</List>))}
      {tab === 'pending' && can('transfer.dept') && <Button kind="secondary" full onClick={() => setTab('transfer')}>Dept transfer</Button>}
      {tab === 'register' && <Register />}
      {tab === 'loss' && <LossReport />}
    </Page>
  );
}
