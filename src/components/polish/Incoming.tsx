'use client';
// Inside an open polish card: the next pieces the laser sent for it, waiting to join (0203). One tap, the PIN, and they are on the card: the same
// accept as the list above the cards. A box being typed in is never moved: the line appears once the keyboard is gone.
import { useState, useSyncExternalStore } from 'react';
import { amount } from '@/components/Incoming';
import { usePinGate } from '@/components/SignOff';
import { act } from '@/lib/floor';
import { useHandovers } from '@/lib/handover';
import { type PolishJob, refreshPolish, usePolish } from '@/lib/polish';
import { useSession } from '@/lib/session';

const typing = () => !!document.activeElement?.matches('input, textarea');
/** focus moving from one box to the next is not the keyboard closing: looked at a moment later */
function watch(changed: () => void) {
  const later = () => setTimeout(changed, 0);
  document.addEventListener('focusin', later); document.addEventListener('focusout', later);
  return () => { document.removeEventListener('focusin', later); document.removeEventListener('focusout', later); };
}

export default function IncomingWave({ job }: { job: PolishJob }) {
  const { board } = usePolish(); const { waiting, reload } = useHandovers(); const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const found = job.job_no ? (board?.open ?? []).filter((j) => j.joins === job.job_no && j.id !== job.id) : [];
  const key = found.map((j) => j.id).join();
  const calm = useSyncExternalStore(watch, () => !typing(), () => true);
  const [shown, setShown] = useState('');
  if (calm && shown !== key) setShown(key);
  if (!person) return null;
  return (
    <>
      {found.filter((j) => shown.split(',').includes(j.id)).map((j) => { const h = waiting(j.id); if (!h || h.status === 'rejected') return null; const n = j.pieces.length; return (
        <div key={j.id} role="status" data-incoming-wave className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
          <p className="min-w-0 flex-1 font-semibold">+{n} pcs from Laser waiting to join{!h.mine && ` · ${h.to ?? 'polish'} to accept`}</p>
          {h.mine && <button type="button" onClick={() => gate(`Accept ${amount(h)}`, async () => { await act('handover.confirm', { id: h.id, ref_no: h.ref_no }, person.id); void reload(); void refreshPolish(true); })}
            className="h-12 shrink-0 rounded-xl btn-liquid px-4 font-semibold">Accept +{n} · PIN</button>}
        </div>); })}
      {pinEl}
    </>);
}
