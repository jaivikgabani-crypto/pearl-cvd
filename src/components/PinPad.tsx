'use client';
import { useState } from 'react';

export default function PinPad({ title, onSubmit, onCancel, confirm = false }:
  { title: string; onSubmit: (pin: string) => Promise<string | null>; onCancel: () => void; confirm?: boolean }) {
  const [pin, setPin] = useState(''); const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const press = async (k: string) => {
    if (busy) return;
    setErr(null);
    if (k === '⌫') return setPin((p) => p.slice(0, -1));
    const next = (pin + k).slice(0, 4); setPin(next);
    if (next.length < 4) return;
    if (confirm && first === null) { setFirst(next); setPin(''); return; }
    if (confirm && first !== next) { setErr('PINs do not match. Try again.'); setFirst(null); setPin(''); return; }
    setBusy(true); const e = await onSubmit(next); setBusy(false);
    if (e) { setErr(e); setPin(''); setFirst(null); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
      <div className="w-full max-w-sm rounded-t-3xl bg-white p-5 pb-8 shadow-xl sm:rounded-3xl">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button onClick={onCancel} className="min-h-12 px-3 text-slate-500">Cancel</button>
        </div>
        <p className="mb-4 text-sm text-slate-600">{confirm ? (first === null ? 'Choose a 4-digit PIN' : 'Enter the same PIN again') : 'Enter your 4-digit PIN'}</p>
        <div className="mb-4 flex justify-center gap-4" aria-label="PIN digits">
          {[0, 1, 2, 3].map((i) => <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-slate-900' : 'border-2 border-slate-300'}`} />)}
        </div>
        <p className="mb-3 min-h-5 text-center text-sm font-medium text-red-600" role="alert">{busy ? 'Checking…' : err}</p>
        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k, i) => k === '' ? <span key={i} /> : (
            <button key={i} onClick={() => void press(k)} className="h-16 rounded-2xl bg-slate-100 text-2xl font-semibold text-slate-900 active:bg-slate-300">{k}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
