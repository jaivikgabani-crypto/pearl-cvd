'use client';
import { focusNextField } from '@/lib/focus';
// A value tile with a real input (owner 02-12-2026): the device's own keyboard — number keyboard on phones, the real keyboard on a PC.
// Tapping selects the old value so typing replaces it; Enter / "Next" on the keyboard goes to the next value.
import { forwardRef } from 'react';
import { useNumKeys } from '@/lib/numkeys';

type Props = { label: string; unit?: string; value: string; last: string; onChange: (v: string) => void; onEnter?: () => void;
  muted?: boolean; small?: boolean; text?: boolean; lastField?: boolean; /** may be below zero: the iPhone's number pad has no minus key, so a ± stands beside the box */ signed?: boolean; /** must be filled (owner 14-12-2026) */ missing?: boolean };
const ValueTile = forwardRef<HTMLInputElement, Props>(function ValueTile({ label, unit, value, last, onChange, onEnter, muted, small, text, lastField, missing, signed }, ref) {
  const nk = useNumKeys(); const changed = value !== last;
  const d = changed && !text && value !== '' && last !== '' && !Number.isNaN(Number(value)) ? Number(value) - Number(last) : null;
  return (
    <label className={`block min-h-24 cursor-text rounded-2xl border-2 shadow-sm focus-within:border-slate-900 ${small ? 'p-2.5' : 'p-3'} ${missing ? 'border-red-500 bg-red-50' : changed ? 'border-slate-900 bg-slate-500/10' : muted ? 'border-transparent bg-slate-100' : 'border-transparent bg-white'}`}>
      <span className="block text-sm font-medium text-slate-600">{label}</span>
      <span className="flex items-baseline gap-1">
        <input ref={ref} aria-label={label} value={value} placeholder="—"
          {...(text ? { inputMode: 'text' as const } : nk)} enterKeyHint={lastField ? 'done' : 'next'} autoComplete="off"
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(text ? e.target.value.replace(',', '.') : e.target.value.replace(',', '.').replace(/[^0-9.\-]/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (onEnter) onEnter(); else focusNextField(e.currentTarget); } }}
          className={`w-full min-w-0 bg-transparent font-bold tabular-nums text-slate-900 outline-none placeholder:text-slate-300 ${small ? 'text-2xl' : 'text-3xl'}`} />
        {signed && <span data-keep-kb><button type="button" aria-label={`${label}: minus`} aria-pressed={value.startsWith('-')} onClick={() => onChange(value.startsWith('-') ? value.slice(1) : `-${value}`)}
          className="h-10 min-w-10 rounded-lg bg-slate-100 text-lg font-bold text-slate-800 ring-1 ring-slate-300">±</button></span>}
        {unit && <span className="shrink-0 text-xs text-slate-600">{unit}</span>}
      </span>
      <span className={`text-xs ${changed ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>
        {missing ? <span className="font-semibold text-red-700">Needed</span> : changed ? (d != null ? `${d > 0 ? '▲' : '▼'} ${Math.abs(Math.round(d * 100) / 100)}` : 'changed') : last === '' ? 'not entered yet' : muted ? 'same' : 'same as last'}</span>
    </label>
  );
});
export default ValueTile;
