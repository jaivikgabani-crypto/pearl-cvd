'use client';
// PIN sign-off for a step or action (replaces paper signatures). Checked on the phone against the cached PIN hash,
// so it works offline. Optionally lets another person (e.g. supervisor) sign.
import { useState } from 'react';
import { checkPinOffline } from '@/lib/pin';
import { type BootPerson, useSession } from '@/lib/session';
import PinPad from './PinPad';

export default function SignOff({ title, allowOther = false, onSigned, onCancel }:
  { title: string; allowOther?: boolean; onSigned: (person: BootPerson) => void | Promise<void>; onCancel: () => void }) {
  const { boot, person } = useSession();
  const me = boot?.people.find((p) => p.id === person?.personId) ?? null;
  const [who, setWho] = useState<BootPerson | null>(allowOther ? null : me);
  if (!boot || !person) return null;
  if (!who) return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
      <div className="max-h-[80dvh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-white p-5 pb-8 sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">{title}: who signs?</h2>
          <button onClick={onCancel} className="min-h-12 px-3 text-slate-500">Cancel</button></div>
        <div className="grid grid-cols-2 gap-2">
          {[...(me ? [me] : []), ...boot.people.filter((p) => p.id !== me?.id && p.has_pin)].map((p) => (
            <button key={p.id} onClick={() => setWho(p)} className="min-h-14 rounded-xl border border-slate-200 p-2 text-left">
              <span className="block font-semibold">{p.name}{p.id === me?.id ? ' (me)' : ''}</span><span className="text-xs text-slate-500">{p.role}</span>
            </button>))}
        </div>
      </div>
    </div>);
  return <PinPad title={`${title} · ${who.name}`} onCancel={onCancel} onSubmit={async (pin) => {
    const r = await checkPinOffline(who.id, pin, who.pin_hash);
    if (!r.ok) return r.error === 'WRONG_PIN' ? `Wrong PIN (${r.triesLeft} tries left)` : r.error === 'LOCKED' ? 'Locked for 5 minutes' : 'This person has no PIN yet';
    await onSigned(who); return null;
  }} />;
}
