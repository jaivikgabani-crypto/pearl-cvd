'use client';
import { useState } from 'react';

/** Big number pad: first key replaces the value (like a calculator); "Same as last" undoes; Next jumps to the next value. */
export default function NumPad({ field, last, value, onChange, onClose, onNext, nextLabel, slash = false }:
  { field: { label: string; unit?: string }; slash?: boolean; last: string; value: string; onChange: (v: string) => void; onClose: () => void; onNext: () => void; nextLabel: string | null }) {
  const [fresh, setFresh] = useState(true);
  const press = (k: string) => {
    if (k === '⌫') { setFresh(false); onChange(value.slice(0, -1)); return; }
    const base = fresh ? '' : value;
    if (k === '.' && (base.split('/').pop() ?? '').includes('.')) return;
    if (k === '/' && (base.includes('/') || base === '')) return;
    setFresh(false); onChange((base + k).replace(/^0(\d)/, '$1'));
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div className="w-full max-w-sm rounded-t-3xl bg-white p-4 pb-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${field.label} keypad`}>
        <div className="mb-1 flex items-baseline justify-between">
          <span className="text-lg font-bold">{field.label}</span>
          <span className="text-sm text-slate-500">last {last || '—'} {field.unit}</span>
        </div>
        <div className={`mb-3 rounded-2xl px-4 py-3 text-right text-5xl font-bold tabular-nums ${value !== last ? 'bg-sky-50 text-sky-900' : 'bg-slate-100 text-slate-900'}`} aria-live="polite">
          {value || '—'}<span className="ml-2 text-base font-normal text-slate-400">{field.unit}</span></div>
        <div className="grid grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫', ...(slash ? ['/'] : [])].map((k) => (
            <button key={k} onClick={() => press(k)} aria-label={k === '⌫' ? 'Delete' : k === '/' ? 'slash' : `key ${k}`} className={`h-14 rounded-2xl bg-slate-100 text-2xl font-semibold active:bg-slate-300 ${k === '/' ? 'col-span-3' : ''}`}>{k}</button>))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={() => { onChange(last); setFresh(true); }} className="h-12 rounded-xl border border-slate-300 text-sm font-semibold">Same as last</button>
          <button onClick={() => { setFresh(true); onNext(); }} className="h-12 rounded-xl bg-slate-900 font-semibold text-white">{nextLabel ? `Next: ${nextLabel} →` : 'Done ✓'}</button>
        </div>
      </div>
    </div>
  );
}
