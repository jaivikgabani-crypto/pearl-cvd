'use client';
// Pearl UI v1 floating context bar (docs/design-system.md), layer L2: stays under the top bar, also while the keyboard is up.
import type { ReactNode } from 'react';

export default function StickyBar({ label, children }: { label: string; children: ReactNode }) {
  return <div role="region" aria-label={label} data-kb-top className="lg-bar under-bar ui-hair sticky z-30 rounded-2xl border px-3 py-2 text-sm print:static">{children}</div>;
}
