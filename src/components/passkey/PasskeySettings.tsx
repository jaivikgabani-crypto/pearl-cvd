'use client';
// More → Biometric sign-in & sign-off: turn on, test or remove this phone's passkey (PR 163). Personal phones only.
import { useRef, useState } from 'react';
import { useSession } from '@/lib/session';
import { askBiometric, localChallenge, removePasskey } from '@/lib/passkey/client';
import { bioName } from '@/lib/passkey/fallback';
import Icon from '@/components/Icon';
import { List, Row, Section } from '@/components/ui';
import { useBioAvailable, useEnroll } from './useEnroll';

export default function PasskeySettings() {
  const { boot, person, passkey, bioReady, setPasskey } = useSession();
  const mine = !!person && boot?.device.mode === 'personal' && person.personId === boot.device.person_id;
  const available = useBioAvailable(mine);
  const show = mine && available && (bioReady || !!passkey);
  const { turnOn, busy, err } = useEnroll(show && !passkey);
  const [note, setNote] = useState<string | null>(null);
  // one thing at a time (PR 5B): a second tap, also before the screen has redrawn, does nothing
  const working = useRef(false); const [doing, setDoing] = useState<'test' | 'remove' | 'on' | null>(null);
  const once = (what: 'test' | 'remove' | 'on', job: () => Promise<unknown>) => { if (working.current) return; working.current = true; setDoing(what); setNote(null); void job().finally(() => { working.current = false; setDoing(null); }); };
  if (!show) return null;
  const name = bioName(navigator.userAgent);
  const test = () => once('test', () => askBiometric(passkey!, localChallenge()).then(() => setNote(`${name} works.`), () => setNote(`${name} did not work.`)));
  const remove = () => once('remove', () => removePasskey(passkey!).then(async () => { await setPasskey(null); setNote(`${name} is off on this phone.`); })
    .catch(() => setNote('Could not remove it. Check the internet and try again.')));
  return (
    <Section title="Biometric sign-in & sign-off">
      <List>
        {passkey ? <>
          <Row lead={<Icon k="person" />} title={`Test ${name}`} sub={doing === 'test' ? 'Waiting…' : 'On for this phone'} onClick={test} chevron={false} />
          <Row lead={<Icon k="signout" />} title={`Remove ${name}`} sub={doing === 'remove' ? 'Removing…' : 'Sign in and sign with the PIN again'} onClick={remove} chevron={false} />
        </> : <Row lead={<Icon k="person" />} title={`Turn on ${name}`} sub={busy || doing === 'on' ? 'Waiting…' : 'Unlock and sign without typing the PIN'} onClick={() => once('on', turnOn)} chevron={false} />}
      </List>
      {(err || note) && <p className="mt-2 px-1 text-sm text-slate-700" role="status">{err ?? note}</p>}
    </Section>);
}
