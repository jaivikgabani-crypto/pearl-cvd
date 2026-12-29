'use client';
// The compulsory weight box of an issue to the laser or to polish (0193).
import { NumField } from '@/components/ui/Field';
import { ctCheck, ctValue } from '@/lib/enteringCt';

export default function EnteringCt({ value, known, onChange, label = 'Entering weight (ct)' }: { value: string; known: string; onChange: (v: string) => void; label?: string }) {
  const off = ctCheck(value, known);
  return (
    <div>
      <NumField label={label} unit="ct" value={value} onChange={onChange} aria-label={label} error={value && ctValue(value) === null ? 'Enter a weight above 0' : null} />
      {off ? <p className="mt-1 text-sm text-amber-900" role="status">{off}</p>
        : ctValue(value) === null && <p className="mt-1 text-sm text-amber-900">Weigh the whole lot and enter it: compulsory</p>}
    </div>);
}
