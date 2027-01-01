'use client';
// Pearl UI v1 input (docs/design-system.md): label, 48px box, 16px text (no zoom on iPhone), unit, error line, one focus ring.
import type { ComponentProps, ReactNode } from 'react';
import { focusNextField } from '@/lib/focus';
import { useNumKeys } from '@/lib/numkeys';

type FieldProps = Omit<ComponentProps<'input'>, 'className'> & { label: ReactNode; unit?: string; error?: string | null; className?: string };
export function Field({ label, unit, error, className = '', ...input }: FieldProps) {
  return (
    <label className={`block text-sm font-medium ${className}`}>{label}
      <span className={`ui-field mt-1 flex items-center rounded-xl ${error ? 'ui-bad' : ''}`}>
        <input {...input} aria-invalid={!!error || undefined} className="h-12 w-full min-w-0 rounded-xl px-3 text-base" />
        {unit && <span className="ui-ink-2 pr-3 text-sm">{unit}</span>}
      </span>
      {error && <span role="alert" className="mt-1 block text-sm text-red-700">{error}</span>}
    </label>);
}

/** a number: decimal keys, a comma reads as a point, Enter goes to the next box */
export function NumField({ onChange, onEnter, ...props }: Omit<FieldProps, 'onChange' | 'value'> & { value: string; onChange: (v: string) => void; onEnter?: () => void }) {
  const nk = useNumKeys();
  // "1.2.3" or "4-5" is said on the box; half-typed ("-", "4.") is not
  const bad = !['', '-', '.', '-.'].includes(props.value) && Number.isNaN(Number(props.value));
  return <Field {...props} error={props.error ?? (bad ? 'Not a number' : null)} {...nk} enterKeyHint={onEnter ? 'next' : undefined}
    onChange={(e) => onChange(e.target.value.replace(',', '.').replace(/[^0-9.\-]/g, ''))}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (onEnter) onEnter(); else focusNextField(e.currentTarget); } }} />;
}
