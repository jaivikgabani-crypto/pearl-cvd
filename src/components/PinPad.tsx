'use client';
// PIN entry with the device's own keyboard (owner 02-12-2026): phone number keyboard on phones, the real keyboard on a PC — no on-screen keypad.
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui';
import Sheet from '@/components/ui/Sheet';

type EntryProps = { /** what is about to be saved (the locked time), above the keypad */ detail?: ReactNode; onSubmit: (pin: string) => Promise<string | null>; onCancel?: () => void; confirm?: boolean };

/** The 4 dots and the hidden box that takes the digits: inside the PIN sheet, and by itself on the lock screen (PR 163). */
export function PinEntry({ detail, onSubmit, onCancel, confirm = false, inputRef }: EntryProps & { inputRef?: RefObject<HTMLInputElement | null> }) {
  const [pin, setPin] = useState(''); const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const own = useRef<HTMLInputElement>(null); const ref = inputRef ?? own;
  useEffect(() => { ref.current?.focus(); }, [first, busy, ref]);
  const change = async (raw: string) => {
    if (busy) return;
    setErr(null);
    const next = raw.replace(/\D/g, '').slice(0, 4); setPin(next);
    if (next.length < 4) return;
    if (confirm && first === null) { setFirst(next); setPin(''); return; }
    if (confirm && first !== next) { setErr('PINs do not match. Try again.'); setFirst(null); setPin(''); return; }
    setBusy(true); const e = await onSubmit(next); setBusy(false);
    if (e) { setErr(e); setPin(''); setFirst(null); }
  };
  return (
    <div className="pb-2">
      {detail}
      <label className="mb-2 block text-sm text-slate-600" htmlFor="pin-input">{confirm ? (first === null ? 'Choose a 4-digit PIN' : 'Enter the same PIN again') : 'Enter your 4-digit PIN'}</label>
      {/* the digits are never drawn: the box text is invisible and 4 dots show how many are typed (owner 02-12-2026) */}
      <div className={`ui-field relative rounded-xl ${err ? 'ui-bad' : ''}`}>
        <input id="pin-input" ref={ref} aria-label="PIN" value={pin} disabled={busy} onChange={(e) => void change(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onCancel?.(); }}
          type="text" data-own-enter inputMode="numeric" pattern="[0-9]*" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={4} autoFocus
          onSelect={(e) => { const el = e.currentTarget; el.setSelectionRange(el.value.length, el.value.length); }}
          className="h-16 w-full rounded-xl text-center text-4xl text-transparent caret-transparent selection:bg-transparent" />
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-5" aria-hidden>
          {[0, 1, 2, 3].map((i) => <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-[var(--ink-1)]' : 'border-2 border-slate-300'}`} />)}
        </div>
      </div>
      {busy ? <p className="mt-2 flex min-h-5 items-center justify-center gap-2 text-sm font-medium text-slate-600" role="status"><Spinner size={16} />Checking…</p>
        : <p className="mt-2 min-h-5 text-center text-sm font-medium text-red-600" role="alert">{err}</p>}
    </div>
  );
}

export default function PinPad({ title, ...rest }: EntryProps & { title: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <Sheet label={title} title={title} place="top" width="max-w-sm" onScrim={() => ref.current?.focus()}
      action={rest.onCancel ? <button onClick={rest.onCancel} className="press btn-ghost min-h-11 shrink-0 rounded-xl px-3">Cancel</button> : null}>
      <PinEntry {...rest} inputRef={ref} />
    </Sheet>
  );
}
