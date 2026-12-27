'use client';
import Num from '@/components/Num';
import { readWeight, weightWarning } from '@/lib/startWeight';

/** Total Starting Weight (0160): always editable, the calculated ct beside it, a warning over 5 % that never stops the save. */
export default function StartWeight({ value, onChange, calc, from, unweighed = 0, note, required = false, about = false }: { value: string; onChange: (v: string) => void; calc: number | null;
  /** where the calculated figure comes from, e.g. "sum of 32 pieces" */ from: string; unweighed?: number; note?: string | null;
  /** Make a batch (0184): one scale reading of all pieces, never the calculated figure */ required?: boolean; /** the calculated figure has shares of lots weighed together in it */ about?: boolean }) {
  const typed = readWeight(value); const warn = weightWarning(typed, calc, unweighed);
  return (
    <div role="group" aria-label="Total starting weight">
      <Num label={`Total Starting Weight (ct)${required ? ' · needed' : ''}`} ariaLabel="Total Starting Weight (ct)" unit="ct" value={value} onChange={onChange} />
      <div className="mt-1.5 flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-slate-600">
        <span aria-label="Calculated weight">Calculated: <b className="tabular-nums text-slate-900">{calc != null ? `${about ? '≈ ' : ''}${calc.toFixed(2)} ct` : 'not known'}</b> · {from}</span>
        {!required && calc != null && !unweighed && typed == null && <button type="button" onClick={() => onChange(String(Math.round(calc * 1000) / 1000))}
          className="press min-h-9 rounded-full px-3 font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Use {calc.toFixed(2)}</button>}</div>
      {note && <p className="mt-1 text-xs text-slate-600">{note}</p>}
      {value.trim() !== '' && typed == null && <p role="status" className="mt-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">Not a weight above 0{required ? '.' : ': the calculated weight will be used.'}</p>}
      {warn && <p role="status" aria-label="Weight warning" className="mt-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 ring-1 ring-inset ring-amber-200">{warn}</p>}
    </div>
  );
}
