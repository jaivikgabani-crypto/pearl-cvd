'use client';
import { useState } from 'react';
import { BOOT_FAILED, type BootPerson, useSession } from '@/lib/session';
import PinPad from './PinPad';
import { Loading } from '@/components/ui';

/** role names on screen (owner 19-12-2026: supervisor reads "Shift Incharge"; the stored role stays supervisor) */
export const roleLabel: Record<string, string> = { admin: 'Admin', supervisor: 'Shift Incharge', operator: 'Operator', laser: 'Laser', polish: 'Polish', viewer: 'Viewer' };

export default function PersonPicker() {
  const { boot, bootError, refreshBoot, signInPerson, setFirstPin } = useSession();
  const [retrying, setRetrying] = useState(false);
  const [picked, setPicked] = useState<BootPerson | null>(null);
  const [q, setQ] = useState('');
  if (!boot && bootError === BOOT_FAILED) return (
    <div className="p-6"><button className="h-11 rounded-xl border border-slate-300 px-4 font-semibold disabled:opacity-60" disabled={retrying}
      onClick={() => { setRetrying(true); void refreshBoot().finally(() => setRetrying(false)); }}>{retrying ? 'Trying…' : 'Retry'}</button></div>);
  if (!boot) return <Loading text="Loading people…" />;
  // personal device (owner 09-12-2026): that one person, PIN only
  const own = boot.device.mode === 'personal' ? boot.people.find((p) => p.id === boot.device.person_id) : undefined;
  if (boot.device.mode === 'personal') return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="mb-1 text-2xl font-bold text-slate-900">{own ? own.name : 'Personal device'}</h1>
      <p className="mb-4 text-slate-600">{own ? `${boot.device.label} · enter your PIN.` : 'This device is not set up for anyone. An admin sets it up under Admin → Devices.'}</p>
      {own && (own.has_pin
        ? <PinPad title={own.name} onSubmit={(pin) => signInPerson(own, pin)} />
        : <PinPad title={`${own.name}: new PIN`} confirm
            onSubmit={async (pin) => { const e = await setFirstPin(own, pin); if (e) return e; return signInPerson({ ...own, has_pin: true }, pin); }} />)}
    </main>);
  const people = boot.people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <main className="mx-auto max-w-xl p-4">
      <h1 className="mb-1 text-2xl font-bold text-slate-900">Who are you?</h1>
      <p className="mb-4 text-slate-600">Tap your name, then enter your PIN.</p>
      {boot.people.length > 8 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name" className="mb-3 h-12 w-full rounded-xl border border-slate-300 px-4 text-base" />
      )}
      {people.length === 0 && <p className="rounded-xl bg-amber-50 p-4 text-amber-900">No one can sign in on this device yet. An admin adds people (Admin → People) with a role this device allows (Admin → Devices).</p>}
      <div className="grid grid-cols-2 gap-3">
        {people.map((p) => (
          <button key={p.id} onClick={() => setPicked(p)} className="min-h-16 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm active:bg-slate-100">
            <span className="block text-base font-semibold text-slate-900">{p.name}</span>
            <span className="text-xs text-slate-500">{roleLabel[p.role]}{!p.has_pin && ' · set PIN'}</span>
          </button>
        ))}
      </div>
      {picked && (picked.has_pin
        ? <PinPad title={picked.name} onCancel={() => setPicked(null)} onSubmit={(pin) => signInPerson(picked, pin)} />
        : <PinPad title={`${picked.name}: new PIN`} confirm onCancel={() => setPicked(null)}
            onSubmit={async (pin) => { const e = await setFirstPin(picked, pin); if (e) return e; return signInPerson({ ...picked, has_pin: true }, pin); }} />)}
    </main>
  );
}
