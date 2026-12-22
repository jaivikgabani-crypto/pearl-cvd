'use client';
// Post-polish acid boiling (owner 19-12-2026, PR #3): every polished job is boiled in acid before it goes back to the Lab Office vault.
// Issued with the receiver's PIN: lab operator, Shift Incharge, polish operator or admin (e.g. Deenanath). Until then the batch cannot go on.
import { useState } from 'react';
import SignOff from '@/components/SignOff';
import { List, Row } from '@/components/ui';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { type AcidJob, refreshPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

const ROLES = ['operator', 'supervisor', 'polish', 'admin'];   // Shift Incharge too (22-12-2026, 0149: station_guard and acid_boil allow it)

export default function AcidBoil({ jobs }: { jobs: AcidJob[] }) {
  const { person } = useSession(); const [sel, setSel] = useState<AcidJob | null>(null);
  const may = !!person && ROLES.includes(person.role);
  if (!jobs.length) return null;
  return (
    <section aria-label="Acid boiling">
      <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Acid boiling before the vault ({jobs.length})</h2>
      <List>{jobs.map((j) => <Row key={j.id} tone="amber" onClick={may ? () => setSel(j) : undefined} title={j.notes?.split(' · ').slice(1, 2)[0] || j.job_no || 'Polish job'}
        sub={`${j.job_no ?? ''} · ${j.pieces} pcs · polished ${new Date(j.received_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`}
        right={may ? <span className="font-semibold text-sky-700">Boiled →</span> : undefined} />)}</List>
      {sel && person && <SignOff title={`Acid boiling ${sel.job_no ?? ''} · receiver`} allowOther allowedRoles={ROLES} onCancel={() => setSel(null)}
        onSigned={async (who) => { await act('acid.boil', { id: uuid(), job_id: sel.id, receiver_id: who.id }, person.id); setSel(null); void refreshPolish(true); }} />}
    </section>);
}
