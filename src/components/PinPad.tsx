'use client';
// PIN entry with the device's own keyboard (owner 02-12-2026): phone number keyboard on phones, the real keyboard on a PC — no on-screen keypad.
import { useEffect, useRef, useState } from 'react';

export default function PinPad({ title, onSubmit, onCancel, confirm = false }:
  { title: string; onSubmit: (pin: string) => Promise<string | null>; onCancel: () => void; confirm?: boolean }) {
  const [pin, setPin] = useState(''); const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, [first, busy]);
  const change = async (raw: string) => {
    if (busy) return;
    setErr(null);
    const next = raw.replace(/\D/g, '').slice(0, 4); setPin(next);
    if (next.length < 4) return;
    if (confirm && first === null) { setFirst(next); setPin(''); return; }
    if (confirm && first !== next) { setErr('PINs do not match. Try again.'); setFirst(null); setPin(''); return; }
    setBusy(true); const e = await onSubmit(next); setBusy(false);
    if (e) { setErr(e); setPin(''); setFirst(null); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[12vh] sm:items-center sm:pt-0" onClick={() => ref.current?.focus()}>
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button onClick={onCancel} className="min-h-12 px-3 text-slate-500">Cancel</button>
        </div>
        <label className="mb-2 block text-sm text-slate-600" htmlFor="pin-input">{confirm ? (first === null ? 'Choose a 4-digit PIN' : 'Enter the same PIN again') : 'Enter your 4-digit PIN'}</label>
        <input id="pin-input" ref={ref} aria-label="PIN" value={pin} disabled={busy} onChange={(e) => void change(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
          type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={4} autoFocus
          style={{ WebkitTextSecurity: 'disc' } as React.CSSProperties}
          className="h-16 w-full rounded-2xl border-2 border-slate-300 text-center text-4xl tracking-[0.6em] focus:border-sky-500 focus:outline-none" />
        <p className="mt-2 min-h-5 text-center text-sm font-medium text-red-600" role="alert">{busy ? 'Checking…' : err}</p>
      </div>
    </div>
  );
}
