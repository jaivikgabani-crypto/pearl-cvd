'use client';
// After a PIN sign-in on a personal phone: "Turn on Face ID / Fingerprint?" once; "Not now" is remembered (PR 163). More has it always.
import { useState } from 'react';
import { useSession } from '@/lib/session';
import { bioName } from '@/lib/passkey/fallback';
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import BioIcon from './BioIcon';
import { useBioAvailable, useEnroll } from './useEnroll';

const key = (device: string, person: string) => `pearl-passkey-no:${device}:${person}`;
const dismissed = (k: string) => { try { return !!localStorage.getItem(k); } catch { return false; } };

export default function PasskeyOffer() {
  const { boot, person, passkey, bioReady, pinSignIn } = useSession();
  const [closed, setClosed] = useState(false);
  const mine = !!person && !!boot && boot.device.mode === 'personal' && person.personId === boot.device.person_id;
  const wanted = mine && bioReady && !passkey && pinSignIn === person.personId && !closed && !dismissed(key(boot.device.id, person.personId));
  const available = useBioAvailable(wanted);
  const show = wanted && available;
  const { turnOn, busy, err } = useEnroll(show);
  if (!show) return null;
  const name = bioName(navigator.userAgent);
  const no = () => { try { localStorage.setItem(key(boot.device.id, person.personId), '1'); } catch { /* storage blocked: asked again next time */ } setClosed(true); };
  return (
    <Sheet label={`Turn on ${name}`} title={`Turn on ${name}?`} width="max-w-sm" onScrim={null} action={null}
      footer={<>
        <Button big full disabled={busy} onClick={() => void turnOn()}>Turn on</Button>
        <Button kind="ghost" full disabled={busy} onClick={no}>Not now</Button>
      </>}>
      <div className="flex flex-col items-center gap-3 py-2 text-center text-slate-700">
        <BioIcon face={name === 'Face ID'} />
        <p className="text-sm">Unlock this phone and sign your work with {name} instead of typing the PIN. Your PIN still works.</p>
        {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
      </div>
    </Sheet>);
}
