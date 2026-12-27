'use client';
// Pearl UI v1 filter chips (docs/design-system.md): one row, 44px, scrolls sideways; the radius of Tabs.
import type { ReactNode } from 'react';

export default function FilterBar<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: [value: T, text: ReactNode, off?: boolean][] }) {
  return (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto p-0.5 [scrollbar-width:none]">
      {items.map(([k, text, off]) => <button key={k} type="button" aria-pressed={value === k} disabled={off} onClick={() => onChange(k)}
        className={`press ui-chip h-11 shrink-0 rounded-xl px-3.5 text-sm font-medium tabular-nums disabled:opacity-50 ${value === k ? 'ui-on' : ''}`}>{text}</button>)}
    </div>);
}
