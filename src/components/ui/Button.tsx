'use client';
// Pearl UI v1 buttons (docs/design-system.md): one solid monochrome primary per screen or sheet; disabled is hollow and faint (tokens.css).
import Link from 'next/link';
import type { ReactNode } from 'react';

const KIND = { primary: 'btn-liquid', secondary: 'btn-glass text-slate-900', ghost: 'btn-ghost', danger: 'btn-danger-liquid', /** factory status only */ ok: 'btn-ok' } as const;
type BtnProps = { children: ReactNode; onClick?: () => void; href?: string; kind?: keyof typeof KIND; disabled?: boolean; full?: boolean; big?: boolean; ariaLabel?: string; pressed?: boolean; type?: 'button' | 'submit'; className?: string };
export function Button({ children, onClick, href, kind = 'primary', disabled, full, big, ariaLabel, pressed, type = 'button', className = '' }: BtnProps) {
  const cls = `press inline-flex h-12 items-center justify-center gap-2 rounded-xl px-5 font-medium ${big ? 'text-lg' : ''} ${full ? 'w-full' : ''} ${KIND[kind]} ${className}`;
  // a link cannot be disabled: a disabled one is drawn as a dead button, never a link that still goes
  return href && !disabled ? <Link href={href} onClick={onClick} className={cls} aria-label={ariaLabel}>{children}</Link>
    : <button type={type} onClick={onClick} disabled={disabled} className={cls} aria-label={ariaLabel} aria-pressed={pressed}>{children}</button>;
}
