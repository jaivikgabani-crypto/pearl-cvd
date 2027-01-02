'use client';
// A sign-off with Face ID / Fingerprint on the person's own phone (PR 163). The prompt opens at once, inside the Save tap; the answer is
// checked on the phone against the saved public key, so it works without internet. Two failures, or "Use PIN", open the PIN pad.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type BootPerson, useSession } from '@/lib/session';
import { askBiometric, type Challenge, fresh, localChallenge, type LocalPasskey, serverChallenge } from '@/lib/passkey/client';
import { bioName, countFail, pinNow } from '@/lib/passkey/fallback';
import { Spinner } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { RENEW_MS } from '../SignOff';
import BioIcon from './BioIcon';

export default function BioSign({ title, detail, who, passkey, onSigned, onPin, onCancel }:
  { title: string; detail?: ReactNode; who: BootPerson; passkey: LocalPasskey; /** save; returns why it was refused, or null */ onSigned: (p: BootPerson) => Promise<string | null>; onPin: () => void; onCancel: () => void }) {
  const { person, renewPasskey } = useSession();
  const name = bioName(navigator.userAgent);
  const [busy, setBusy] = useState<'ask' | 'save' | null>(null); const [err, setErr] = useState<string | null>(null);
  const fails = useRef(0); const alive = useRef(true); const started = useRef(false); const stop = useRef<AbortController | null>(null);
  const prefetched = useRef<Challenge | null>(null);
  // the sign-in ends soon: the same prompt renews it, so the server's challenge is needed (offline: checked here only)
  const ending = () => !!person && Date.parse(person.expiresAt) - Date.now() < RENEW_MS;
  const run = async (auto: boolean) => {
    if (stop.current) return;
    const ctl = (stop.current = new AbortController());
    setErr(null); setBusy('ask');
    const renew = ending();
    let c: Challenge; let t0 = Date.now();
    try {
      if (renew) c = fresh(prefetched.current) ? prefetched.current : navigator.onLine ? await serverChallenge('auth', 2500).catch(localChallenge) : localChallenge();
      else c = localChallenge();
      prefetched.current = null;   // a challenge is tried once
      t0 = Date.now();
      const a = await askBiometric(passkey, c, ctl.signal);
      if (!alive.current || ctl.signal.aborted) return;
      setBusy('save');
      const bad = (renew ? await renewPasskey(who, a, c) : null) ?? await onSigned(who);
      if (bad && alive.current) setErr(bad);
    } catch {
      if (!alive.current || ctl.signal.aborted) return;
      // dismissed or timed out: the next try needs a new one from the server, fetched now so its prompt opens straight from the tap
      if (renew && navigator.onLine) void serverChallenge('auth').then((x) => { prefetched.current = x; }).catch(() => {});
      fails.current = countFail(fails.current, { auto, ms: Date.now() - t0 });
      if (pinNow(fails.current)) { onPin(); return; }
      setErr(auto && fails.current === 0 ? null : `${name} did not work. Try again or use your PIN.`);
    } finally { stop.current = null; if (alive.current) setBusy(null); }
  };
  useLayoutEffect(() => {
    alive.current = true;
    if (!started.current) { started.current = true; void run(true); }   // eslint-disable-line react-hooks/immutability
    return () => { alive.current = false; };   // a prompt left open by a closed sheet is stopped by the next one (onePrompt)
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- once, inside the tap that opened it
  useEffect(() => { if (ending() && navigator.onLine) void serverChallenge('auth').then((c) => { prefetched.current = c; }).catch(() => {}); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const leave = (then: () => void) => () => { stop.current?.abort(); then(); };
  return (
    <Sheet label={title} title={title} width="max-w-sm" onScrim={null}
      action={<button onClick={leave(onCancel)} disabled={busy === 'save'} className="press btn-ghost min-h-11 shrink-0 rounded-xl px-3">Cancel</button>}
      footer={<>
        <Button big full disabled={!!busy} onClick={() => void run(false)}>Confirm with {name}</Button>
        <Button kind="ghost" full disabled={busy === 'save'} onClick={leave(onPin)}>Use PIN</Button>
      </>}>
      {detail}
      <div className="flex flex-col items-center gap-2 py-3 text-slate-700">
        <BioIcon face={name === 'Face ID'} />
        {busy === 'save' ? <p className="flex min-h-5 items-center gap-2 text-sm font-medium" role="status"><Spinner size={16} />Saving…</p>
          : <p className={`min-h-5 text-center text-sm font-medium ${err ? 'text-red-600' : ''}`} role={err ? 'alert' : undefined}>{err ?? who.name}</p>}
      </div>
    </Sheet>);
}
