'use client';
// The lock screen of a personal phone with Face ID / Fingerprint (PR 163): nothing of the app is drawn around or behind it (AppShell
// returns only this). One button for the face or finger, "Use PIN" under it. Without the server the PIN pad is shown at once.
import { useEffect, useRef, useState } from 'react';
import { type BootPerson, useSession } from '@/lib/session';
import { askBiometric, type Challenge, fresh, type LocalPasskey, serverChallenge } from '@/lib/passkey/client';
import { bioName, countFail, pinNow } from '@/lib/passkey/fallback';
import { Spinner } from '@/components/ui';
import { Button } from '@/components/ui/Button';
import { PinEntry } from '../PinPad';
import BioIcon from './BioIcon';

const FADE_MS = 200;

export default function LockScreen({ who, passkey }: { who: BootPerson; passkey: LocalPasskey }) {
  const { signInPerson, signInPasskey } = useSession();
  const name = bioName(navigator.userAgent);
  const [pinMode, setPinMode] = useState(false); const [busy, setBusy] = useState(false); const [leaving, setLeaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fails = useRef(0); const challenge = useRef<Challenge | null>(null); const asking = useRef(false);
  const noServer = () => { setMsg('No connection to the server. Use your PIN.'); setPinMode(true); };
  // fetched before the tap, so the prompt opens straight from it
  const prepare = () => serverChallenge('auth').then((c) => { challenge.current = c; });
  useEffect(() => { if (!navigator.onLine) noServer(); else prepare().catch(noServer); }, []);   // eslint-disable-line react-hooks/exhaustive-deps -- once per lock
  const unlock = async () => {
    if (asking.current) return;
    asking.current = true; setBusy(true); setMsg(null);
    try {
      if (!fresh(challenge.current)) { try { await prepare(); } catch { noServer(); return; } }
      const c = challenge.current!;
      let a;
      try { a = await askBiometric(passkey, c); }
      catch {
        fails.current = countFail(fails.current, { auto: false, ms: 0 });
        if (pinNow(fails.current)) { setMsg(`${name} did not work. Use your PIN.`); setPinMode(true); } else setMsg(`${name} did not work. Try again.`);
        return;
      }
      challenge.current = null;
      const bad = await signInPasskey(who, a, () => new Promise<void>((r) => { setLeaving(true); setTimeout(r, FADE_MS); }));
      if (bad) { setMsg(bad); setPinMode(true); }
    } finally { asking.current = false; setBusy(false); }
  };
  return (
    <main aria-label="Locked" className={`mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center bg-[var(--l0)] pl-[max(1.5rem,env(safe-area-inset-left))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-[calc(env(safe-area-inset-top)+1.5rem)] text-center transition-opacity duration-200 motion-reduce:transition-none ${leaving ? 'opacity-0' : 'opacity-100'}`}>
      <div className={`flex flex-col items-center gap-3 ${pinMode ? 'pt-[6vh]' : 'flex-1 justify-center'}`}>
        <img src="/logo-mark.svg" alt="Pearl" width={653} height={847} className="h-14 w-auto" />
        {!pinMode && <span className="mt-4 text-slate-600"><BioIcon face={name === 'Face ID'} /></span>}
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{who.name}</h1>
        <p className="text-sm text-slate-600" role="status">{msg ?? (pinMode ? 'Locked · Enter your PIN' : 'Locked · Tap to unlock')}</p>
      </div>
      {pinMode ? (
        <div className="mt-6 w-full text-left">
          <PinEntry onSubmit={(pin) => signInPerson(who, pin)} />
          {!pinNow(fails.current) && <Button kind="ghost" full onClick={() => { setMsg(null); setPinMode(false); }}>Use {name}</Button>}
        </div>
      ) : (
        <div className="w-full space-y-2">
          <Button big full disabled={busy} onClick={() => void unlock()}>{busy ? <><Spinner size={18} current />Unlocking…</> : `Unlock with ${name}`}</Button>
          <Button kind="ghost" full onClick={() => { setMsg(null); setPinMode(true); }}>Use PIN</Button>
        </div>
      )}
    </main>);
}
