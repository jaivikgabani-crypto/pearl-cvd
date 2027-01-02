'use client';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session';
import { bioAvailable, type Challenge, enroll, fresh, serverChallenge } from '@/lib/passkey/client';

/** this phone has a face or finger reader the browser may use */
export function useBioAvailable(on: boolean) {
  const [has, setHas] = useState(false);
  useEffect(() => { if (on) void bioAvailable().then(setHas); }, [on]);
  return has;
}

// one set-up at a time in the whole app (More and the offer can both be on screen): state alone is too late for a double tap
let enrolling = false;

const WHY: Record<string, string> = { PASSKEY_NOT_CONFIGURED: 'The server is not set up for this yet.', NOT_PERSONAL_DEVICE: 'Only a personal phone can use this.',
  SIGN_IN_FIRST: 'Sign out, sign in with your PIN, then turn it on.' };

/** Turning biometrics on. `ready`: fetch the server's challenge now, so the prompt opens straight from the tap. */
export function useEnroll(ready: boolean) {
  const { boot, setPasskey } = useSession();
  const challenge = useRef<Challenge | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const prepare = () => void serverChallenge('register').then((c) => { challenge.current = c; }).catch(() => {});
  useEffect(() => { if (ready) prepare(); }, [ready]);
  const turnOn = async (): Promise<boolean> => {
    if (!boot || enrolling) return false;
    enrolling = true; setBusy(true); setErr(null);
    try {
      const c = fresh(challenge.current) ? challenge.current : await serverChallenge('register');
      challenge.current = null;   // tried once: a dismissed or timed-out prompt never reuses it
      const k = await enroll(c, boot.device.id, boot.device.label);
      await setPasskey(k); return true;
    } catch (e) {
      const m = (e as Error)?.message ?? '';
      if (['NotAllowedError', 'AbortError'].includes((e as Error)?.name) || m === 'CANCELLED') setErr('Not turned on. Tap again to try.');
      else setErr(WHY[m] ?? 'Could not turn it on. Check the internet and try again.');
      prepare();
      return false;
    } finally { enrolling = false; setBusy(false); }
  };
  return { turnOn, busy, err };
}
