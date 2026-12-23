'use client';
import { forwardRef } from 'react';
import { focusNextField } from '@/lib/focus';
import { useNumKeys } from '@/lib/numkeys';
type Props = { label: string; value: string; onChange: (v: string) => void; unit?: string; onEnter?: () => void; className?: string; placeholder?: string;
  /** spoken name when the short visible label is not enough (e.g. "B20001 weight" in a row of pieces) */ ariaLabel?: string };
const Num = forwardRef<HTMLInputElement, Props>(function Num({ label, value, onChange, unit, onEnter, className = '', placeholder, ariaLabel }, ref) {
  const nk = useNumKeys();
  return (
    <label className={`block text-sm font-medium ${className}`}>{label}
      <span className="mt-1 flex items-center rounded-xl border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-sky-500">
        <input ref={ref} {...nk} enterKeyHint={onEnter ? 'next' : undefined} data-kb-unit={unit} value={value} placeholder={placeholder} aria-label={ariaLabel}
               onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^0-9.\-]/g, ''))}
               onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (onEnter) onEnter(); else focusNextField(e.currentTarget); } }}
               className="h-12 w-full min-w-0 rounded-xl px-3 text-lg outline-none" />
        {unit && <span className="pr-3 text-sm text-slate-500">{unit}</span>}
      </span>
    </label>
  );
});
export default Num;
