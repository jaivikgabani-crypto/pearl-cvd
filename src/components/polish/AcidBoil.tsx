'use client';
// Post-polish acid boiling (owner 19-12-2026, PR #3): every polished job is boiled in acid before it goes back to the Lab Office vault.
// Issued with the receiver's PIN: lab operator, Shift Incharge, polish operator or admin (e.g. Deenanath). Until then the batch cannot go on.
import { useState } from 'react';
import SignOff from '@/components/SignOff';
import { polishLot, useLotTexts } from '@/components/LotTitle';
import LotCard, { CardPill, LotList } from '@/components/LotCard';
import PolishCard, { backAt } from '@/components/polish/PolishCard';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { type AcidJob, type PolishJob, refreshPolish } from '@/lib/polish';
import { useSession } from '@/lib/session';
import { isOwner } from '@/lib/desk';

const ROLES = ['operator', 'supervisor', 'polish', 'admin'];   // Shift Incharge too (22-12-2026, 0149: station_guard and acid_boil allow it)

export default function AcidBoil({ jobs, known, now }: { now: number; jobs: AcidJob[]; /** the jobs with their pieces, for the heading */ known: PolishJob[] }) {
  const { person, boot } = useSession(); const [sel, setSel] = useState<AcidJob | null>(null);
  const old = (j: AcidJob) => j.notes?.split(' · ').slice(1, 2)[0] || 'Polished pieces';   // back over 7 days ago: its pieces are not on this phone
  const of = known.find((x) => x.id === sel?.id); const [lot] = useLotTexts([of ? polishLot(of) : { pieces: [] }], sel ? old(sel) : undefined);
  const may = !!person && ROLES.includes(person.role) && !isOwner(person, boot);
  if (!jobs.length) return null;
  return (
    <section aria-label="Acid boiling">
      <h2 className="mb-2 text-[15px] font-semibold text-slate-700">Acid boiling before the vault ({jobs.length})</h2>
      <LotList cols>{jobs.map((j) => { const k = known.find((x) => x.id === j.id); const act = { now, onClick: may ? () => setSel(j) : undefined, action: may ? 'Boiled →' : undefined };
        return k ? <PolishCard key={j.id} j={{ ...k, received_at: j.received_at }} {...act} />
          : <LotCard key={j.id} kind="blocks" title={old(j)} stats={{ pcs: j.pieces, h: null, ct: null }} pills={<CardPill tone="calm">Polished {backAt(j.received_at)}</CardPill>} refNo={j.job_no} onClick={act.onClick} action={act.action} />; })}</LotList>
      {sel && person && <SignOff title={`Acid boiling ${lot} · receiver`} allowOther allowedRoles={ROLES} onCancel={() => setSel(null)}
        onSigned={async (who) => { await act('acid.boil', { id: uuid(), job_id: sel.id, receiver_id: who.id }, person.id); setSel(null); void refreshPolish(true); }} />}
    </section>);
}
