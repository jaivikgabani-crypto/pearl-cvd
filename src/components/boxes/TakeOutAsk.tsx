'use client';
// Out of a box into no box (owner 28-12-2026, 0190): an Admin signs, and says why. The reason goes on the box ledger.
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';

export const REASONS = ['Lab inspection', 'Re-weigh / Re-pack', 'Correction'];
export const reasonText = (why: string, note: string) => [why, note.trim()].filter(Boolean).join(': ');

export default function TakeOutAsk({ title, onOk, close }: { title: string; onOk: (reason: string) => void; close: () => void }) {
  const [why, setWhy] = useState(''); const [note, setNote] = useState('');
  return <Sheet label="Why does it leave the box?" title={title} sub="It will lie in no box until it is put somewhere again." width="max-w-sm" close={close}
    footer={<><Button full disabled={!why} onClick={() => onOk(reasonText(why, note))}>{why ? 'Take out · Admin PIN' : 'Choose the reason'}</Button><Button kind="ghost" full onClick={close}>Cancel</Button></>}>
    <div role="radiogroup" aria-label="Reason" className="grid gap-2">{REASONS.map((r) => <button key={r} type="button" role="radio" aria-checked={why === r} onClick={() => setWhy(r)} className={`press min-h-12 rounded-xl px-3 text-left text-sm font-semibold ${why === r ? 'ui-picked' : 'text-slate-800 ring-1 ring-inset ring-slate-300'}`}>{r}</button>)}</div>
    <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note (optional)" placeholder="Note (optional)" maxLength={120} />
  </Sheet>;
}
