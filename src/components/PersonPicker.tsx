'use client';
import { useState } from 'react';
import { type BootPerson, useSession } from '@/lib/session';
import PinPad from './PinPad';

const roleLabel: Record<string, string> = { admin: 'Admin', supervisor: 'Supervisor', operator: 'Operator', laser: 'Laser', polish: 'Polish', viewer: 'Viewer' };

export default function PersonPicker() {
  const { boot, signInPerson, setFirstPin } = useSession();
  const [picked, setPicked] = useState<BootPerson | null>(null);
  const [q, setQ] = useState('');
  if (!boot) return <p className="p-6 text-slate-600">Loading people…</p>;
  const people = boot.people.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="mx-auto max-w-xl p-4">
      <h1 className="mb-1 text-2xl font-bold text-slate-900">Who are you?</h1>
      <p className="mb-4 text-slate-600">Tap your name, then enter your PIN.</p>
      {boot.people.length > 8 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name" className="mb-3 h-12 w-full rounded-xl border border-slate-300 px-4 text-base" />
      )}
      {people.length === 0 && <p className="rounded-xl bg-amber-50 p-4 text-amber-900">No people set up for this site yet. An admin adds people under Admin → People.</p>}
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
    </div>
  );
}
