'use client';
// The Owner's recipe lock on screen (0193): the calm card where recipes would be, the two sheets (set up once, then a code every
// 6 hours) and the rows under More → Security. Nothing here is ever drawn for anyone but an Owner.
import { type FormEvent, useEffect, useState } from 'react';
import Qr from '@/components/Qr';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import Sheet from '@/components/ui/Sheet';
import { List, Row, Section } from '@/components/ui';
import Icon from '@/components/Icon';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { beginSetup, codeError, confirmSetup, leftText, lockRecipes, refreshLock, unlockRecipes, useLockState } from '@/lib/recipeLock';

function useOwnerLock() {
  const { person, boot } = useSession(); const pid = person && isOwner(person, boot) ? person.personId : null;
  const state = useLockState(pid); const [now, setNow] = useState(() => Date.now()); const [open, setOpen] = useState(false);
  useEffect(() => { if (!pid) return; const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, [pid]);
  const unlocked = !!state && state.until > Math.max(now, 0);
  /** not known yet = it may be set up already: the sheet asks the server */
  const enrolled = state?.enrolled ?? true;
  const sheet = open && pid ? (enrolled ? <UnlockSheet pid={pid} close={() => setOpen(false)} /> : <SetupSheet pid={pid} close={() => setOpen(false)} />) : null;
  return { pid, unlocked, enrolled, left: state && unlocked ? leftText(state.until, now) : '', sheet,
    show: () => { if (pid) void refreshLock(pid); setOpen(true); }, lock: () => { if (pid) void lockRecipes(pid); } };
}

export function RecipeLockCard({ className = '' }: { className?: string }) {
  const k = useOwnerLock();
  if (!k.pid) return null;
  return (<div className={`print:hidden ${className}`}>
    {k.unlocked
      ? <section aria-label="Recipe lock" className="surface flex flex-wrap items-center justify-between gap-2 rounded-2xl py-1.5 pl-3 pr-1.5">
          <p className="text-sm text-slate-700">Recipes unlocked · Valid for 6 hours ({k.left})</p>
          <button type="button" onClick={k.lock} className="press btn-glass min-h-11 rounded-xl px-4 text-sm font-semibold text-slate-900">Lock now</button>
        </section>
      : <section aria-label="Recipe lock" className="surface space-y-3 rounded-2xl p-4">
          <div><h2 className="font-semibold text-slate-900">Recipes locked</h2><p className="text-sm text-slate-600">Recipe and gas flows are hidden.</p></div>
          <Button kind="secondary" full onClick={k.show}>{k.enrolled ? 'Unlock recipes (valid for 6 hours)' : 'Set up Authenticator'}</Button>
        </section>}
    {k.sheet}
  </div>);
}

/** More → Security */
export function RecipeLockSettings() {
  const k = useOwnerLock();
  if (!k.pid) return null;
  return (
    <Section title="Security">
      <List>
        {k.unlocked
          ? <Row lead={<Icon k="person" />} title="Lock now" sub={`Recipes unlocked · Valid for 6 hours (${k.left})`} onClick={k.lock} chevron={false} />
          : <Row lead={<Icon k="person" />} title={k.enrolled ? 'Unlock recipes' : 'Set up Authenticator'} sub={k.enrolled ? 'Recipes locked · a code from your Authenticator, valid for 6 hours' : 'Needed once, to see recipes and gas flows'} onClick={k.show} chevron={false} />}
      </List>
      {k.sheet}
    </Section>);
}

/** six digits; iPhone Passwords and the keyboard fill it in one tap, and the sixth digit sends it */
function useCode(send: (code: string) => Promise<string | null>) {
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const go = async (c: string) => { if (busy || c.length !== 6) return; setBusy(true); setError(null); const e = await send(c); setBusy(false); if (e) { setError(e); setCode(''); } };
  const type = (v: string) => { const c = v.replace(/\D/g, '').slice(0, 6); setCode(c); setError(null); if (c.length === 6) void go(c); };
  const submit = (e: FormEvent) => { e.preventDefault(); void go(code); };
  return { code, busy, error, type, submit };
}
const codeBox = { inputMode: 'numeric', autoComplete: 'one-time-code', pattern: '[0-9]*', name: 'one-time-code', enterKeyHint: 'done' } as const;

function UnlockSheet({ pid, close }: { pid: string; close: () => void }) {
  const c = useCode(async (code) => { const a = await unlockRecipes(pid, code); if (a.ok) { close(); return null; } return codeError(a); });
  return (
    <Sheet label="Unlock recipes" title="Unlock recipes" sub="Valid for 6 hours" close={close}>
      <form onSubmit={c.submit} className="space-y-3">
        <Field label="6-digit code from your Authenticator" aria-label="6-digit code" {...codeBox} autoFocus value={c.code} onChange={(e) => c.type(e.target.value)} error={c.error} />
        <Button type="submit" full disabled={c.busy || c.code.length !== 6}>{c.busy ? 'Checking…' : 'Unlock'}</Button>
      </form>
    </Sheet>);
}

function SetupSheet({ pid, close }: { pid: string; close: () => void }) {
  const [key, setKey] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null); const [copied, setCopied] = useState(false); const [again, setAgain] = useState(0);
  useEffect(() => {
    let gone = false;
    void beginSetup().then((r) => {
      if (gone) return;
      if (typeof r !== 'string') return setKey(r);
      // set up on another phone meanwhile: the state is read again and the unlock sheet takes this one's place
      if (r === 'ALREADY_ENROLLED') void refreshLock(pid); else setProblem('No internet: setting up needs the server.');
    });
    return () => { gone = true; };
  }, [pid, again]);
  const c = useCode(async (code) => { const a = await confirmSetup(pid, code); if (a.ok) { close(); return null; } return codeError(a); });
  const copy = () => { void navigator.clipboard?.writeText(key!.secret).then(() => setCopied(true), () => undefined); };
  return (
    <Sheet label="Set up Authenticator" title="Set up Authenticator" sub="Once only. Verification stays valid for 6 hours." close={close}>
      {problem ? <div className="space-y-3"><p role="alert" className="text-sm text-red-700">{problem}</p><Button kind="secondary" full onClick={() => { setProblem(null); setAgain((n) => n + 1); }}>Try again</Button></div>
        : !key ? <p role="status" className="py-6 text-center text-sm text-slate-600">Making your key…</p>
        : <>
          <p className="text-sm text-slate-700">Add this key to iPhone Passwords or Google Authenticator: scan the code with another phone, or copy the key.</p>
          <Qr value={key.otpauth_uri} label="QR code to set up the Authenticator" margin={4} className="mx-auto h-52 w-52 rounded-xl" />
          <div className="space-y-2">
            <p aria-label="Setup key" className="select-all break-all text-center font-mono text-base font-semibold tracking-wider text-slate-900">{key.secret.match(/.{1,4}/g)!.join(' ')}</p>
            <Button kind="secondary" full onClick={copy}>{copied ? 'Copied' : 'Copy setup key'}</Button>
            <a href={key.otpauth_uri} className="press flex min-h-11 items-center justify-center text-sm font-semibold text-slate-900 underline">Open in an Authenticator on this phone</a>
          </div>
          <form onSubmit={c.submit} className="space-y-3">
            <Field label="Then type the 6-digit code it shows" aria-label="6-digit code" {...codeBox} value={c.code} onChange={(e) => c.type(e.target.value)} error={c.error} />
            <Button type="submit" full disabled={c.busy || c.code.length !== 6}>{c.busy ? 'Checking…' : 'Turn on'}</Button>
          </form>
        </>}
    </Sheet>);
}
