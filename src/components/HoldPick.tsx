'use client';
// OK or REJECT: the choice for a piece put on hold (owner 24-12-2026). Nothing is picked beforehand.
import { Button } from '@/components/ui/Button';
import type { HoldTag } from '@/lib/hold';

export default function HoldPick({ value, onChange, label = 'Held piece is' }: { value: HoldTag | null; onChange: (v: HoldTag) => void; label?: string }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-2">
      {(['OK', 'REJECT'] as const).map((t) => <Button key={t} kind={value !== t ? 'secondary' : t === 'OK' ? 'ok' : 'danger'} pressed={value === t} onClick={() => onChange(t)} className="min-w-0">{t}</Button>)}
    </div>);
}
