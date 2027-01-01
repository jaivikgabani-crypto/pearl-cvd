'use client';
// A piece from the Rejection Box goes into a batch only as a trial run, and only after this question (owner 28-12-2026).
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { TRIAL_FROM_REJECT } from '@/lib/batchBoxes';

export default function TrialAsk({ n, onOk, close }: { /** pieces from the Rejection Box */ n: number; onOk: () => void; close: () => void }) {
  return <Sheet role="alertdialog" label={TRIAL_FROM_REJECT} title={TRIAL_FROM_REJECT} width="max-w-sm" close={close}
    footer={<><Button full onClick={onOk}>Use {n === 1 ? 'it' : 'them'} for a trial run</Button><Button kind="ghost" full onClick={close}>Cancel</Button></>}>
    <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{n === 1 ? 'This piece is' : `${n} pieces are`} REJECT (Rejection Box, or out of a trial run). The batch is saved as a trial run, kept out of production numbers, and its pieces come back as REJECT.</p>
  </Sheet>;
}
