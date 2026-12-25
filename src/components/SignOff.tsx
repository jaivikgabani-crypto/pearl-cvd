'use client';
// PIN sign-off for a step or action (replaces paper signatures). Checked on the phone against the cached PIN hash,
// so it works offline. Optionally lets another person (e.g. supervisor) sign.
import { type ReactNode, useState } from 'react';
import { checkPinOffline, triesText } from '@/lib/pin';
import { type BootPerson, useSession } from '@/lib/session';
import { type Staff, staffOf } from '@/lib/staff';
import PinPad from './PinPad';
import { roleLabel } from './PersonPicker';
import { currentShift, onShift, SHIFT_LABEL } from '@/lib/shift';

/** who may be picked to sign (owner 19-12-2026): the roles given, and never the owner (the owner watches, does no floor work) */
const mayPick = (p: Pick<Staff, 'owner' | 'role'>, roles?: string[]) => !p.owner && (!roles || roles.includes(p.role));

/** Quick-Sign chips (0148): staff on the current IST shift first; "All staff" shows the others (other shift, on leave) */
function SignerChips<P extends Staff>({ list, me, sug, onPick }: { list: P[]; me?: string | null; sug?: string; onPick: (p: P) => void }) {
  const [all, setAll] = useState(false); const s = currentShift();
  const now = list.filter((p) => onShift(p, s) || p.id === me || (!!sug && p.name.toLowerCase() === sug));
  const shown = all || now.length === 0 ? list : now; const hidden = list.length - now.length;
  return <>
    <p className="mb-2 text-xs font-semibold text-slate-500">{all || now.length === 0 ? 'All staff' : `${SHIFT_LABEL[s]} shift`}</p>
    <div className="grid grid-cols-2 gap-2">
      {shown.map((p) => (
        <button key={p.id} onClick={() => onPick(p)} className={`min-h-14 rounded-xl border p-2 text-left ${sug && p.name.toLowerCase() === sug ? 'border-sky-500 bg-sky-50' : 'border-slate-200'}`}>
          <span className="block font-semibold">{p.name}{p.id === me ? ' (me)' : ''}</span>
          <span className="text-xs text-slate-500">{roleLabel[p.role] ?? p.role}{p.shift === 'off' ? ' · on leave' : p.shift && p.shift !== 'both' && p.shift !== s ? ` · ${SHIFT_LABEL[p.shift]}` : ''}</span>
        </button>))}
    </div>
    {hidden > 0 && now.length > 0 && <button type="button" onClick={() => setAll(!all)} aria-pressed={all} className="mt-2 min-h-11 w-full rounded-xl text-sm font-semibold text-slate-600 ring-1 ring-inset ring-slate-300">
      {all ? `Only ${SHIFT_LABEL[s].toLowerCase()} shift` : `All staff (+${hidden})`}</button>}
  </>;
}

/** renew the person's sign-in when it ends within this time */
const RENEW_MS = 10 * 60_000;

export default function SignOff({ title, detail, allowOther = false, signer, onSigned, onCancel, fullTitle, allowedRoles }:
  { title: string; /** shown above the keypad: the locked time, the running hours */ detail?: ReactNode; allowOther?: boolean; allowedRoles?: string[]; signer?: string | null; /** title already names the signer */ fullTitle?: boolean; onSigned: (person: BootPerson) => void | Promise<void>; onCancel: () => void }) {
  const { boot, person, signInPerson } = useSession();
  const me = boot?.people.find((p) => p.id === person?.personId) ?? null;
  const fixed = signer ? boot?.people.find((p) => p.id === signer) ?? null : null;
  const [who, setWho] = useState<BootPerson | null>(fixed ?? (allowOther ? null : me));
  if (!boot || !person) return null;
  if (!who) return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:items-center">
      <div className="max-h-[80dvh] w-full max-w-sm overflow-y-auto glass-sheet sheet-up rounded-t-3xl p-5 pb-8 sm:rounded-3xl">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold">{title}: who signs?</h2>
          <button onClick={onCancel} className="min-h-12 px-3 text-slate-600">Cancel</button></div>
        <SignerChips list={[...(me && mayPick(me, allowedRoles) ? [me] : []), ...boot.people.filter((p) => p.id !== me?.id && p.has_pin && mayPick(p, allowedRoles))]} me={me?.id} onPick={setWho} />
      </div>
    </div>);
  return <PinPad title={fullTitle ? title : `${title} · ${who.name}`} detail={detail} onCancel={onCancel} onSubmit={async (pin) => {
    const r = await checkPinOffline(who.id, pin, who.pin_hash);
    if (!r.ok) return r.error === 'WRONG_PIN' ? `Wrong PIN (${triesText(r.triesLeft)})` : r.error === 'LOCKED' ? 'Locked for 5 minutes' : 'This person has no PIN yet';
    // the sign-in ends soon (owner 16-12-2026: saves failed on the server with NO_VALID_PERSON_SESSION): this PIN signs in again first
    if (who.id === person.personId && Date.parse(person.expiresAt) - Date.now() < RENEW_MS) { const e = await signInPerson(who, pin); if (e) return e; }
    try { await onSigned(who); } catch (e) { return (e as Error)?.message || 'Not saved'; }   // refused by the server: say why, keep the form
    return null;
  }} />;
}

/** Hand-over between two people with ONE PIN (owner 05-12-2026): the other person (who takes / returns the pieces) is chosen by name,
 *  only the signed-in person enters their PIN, so the other one is picked from the whole site's staff (0149), not from who may sign in here. `first.signer` already known (e.g. the operator chosen on the form) → no extra step.
 *  Leave `first` out when there is no other person (an outside party). */
export function TwoSignOff({ first, second, onSigned, onCancel }: {
  first?: { title: string; signer?: string | null; suggest?: string | null; allowedRoles?: string[] }; second: { title: string; signer?: string | null; allowOther?: boolean; allowedRoles?: string[] };
  onSigned: (first: Staff | null, second: BootPerson) => void | Promise<void>; onCancel: () => void }) {
  const { boot, person } = useSession();
  const known = first?.signer ? staffOf(boot).find((p) => p.id === first.signer) ?? ({ id: first.signer, name: '', role: '' } satisfies Staff) : null;
  const [a, setA] = useState<Staff | null | undefined>(!first ? null : known ?? undefined);
  if (a === undefined && boot) {
    const sug = (first?.suggest ?? '').trim().toLowerCase();
    const list = [...staffOf(boot)].filter((p) => mayPick(p, first?.allowedRoles)).sort((x, y) => Number(y.name.toLowerCase() === sug) - Number(x.name.toLowerCase() === sug) || Number(y.id === person?.personId) - Number(x.id === person?.personId));
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/35 animate-[fadein_.2s_ease-out] sm:items-center">
        <div className="max-h-[80dvh] w-full max-w-sm animate-[slidein_.2s_ease-out] overflow-y-auto glass-sheet sheet-up rounded-t-3xl p-5 pb-8 sm:rounded-3xl">
          <div className="mb-1 flex items-center justify-between"><h2 className="text-lg font-bold">{first!.title}</h2>
            <button onClick={onCancel} className="min-h-12 px-3 text-slate-600">Cancel</button></div>
          <p className="mb-3 text-sm text-slate-500">Tap the name. Only you enter your PIN next.</p>
          <SignerChips list={list} me={person?.personId} sug={sug} onPick={setA} />
        </div>
      </div>);
  }
  // one line that reads like the register: "Taken by Ramesh · handed over by Priya"
  const bare = (t: string) => t.replace(/\s*\(.*\)$/, '');
  const me = boot?.people.find((p) => p.id === (second.signer ?? person?.personId));
  const full = a?.name && me && !second.allowOther ? `${bare(first!.title)} ${a.name} · ${bare(second.title).toLowerCase()} ${me.name}` : null;
  return <SignOff key="second" title={full ?? second.title} fullTitle={!!full} signer={second.signer} allowOther={second.allowOther} allowedRoles={second.allowedRoles} onCancel={onCancel} onSigned={(p) => onSigned(a ?? null, p)} />;
}

/** Every save is confirmed with the signed-in person's PIN (owner 02-12-2026): gate('Save reading', async () => { …save… }); render {pinEl}. */
/** `allowOther` (21-12-2026): the next operator on a shared phone signs with their own name + PIN; run() is told who signed */
export function usePinGate(opts: { allowOther?: boolean } = {}) {
  const [pending, setPending] = useState<{ title: string; run: (p: BootPerson) => void | Promise<void>; onCancel?: () => void; detail?: ReactNode } | null>(null);
  const gate = (title: string, run: (p: BootPerson) => void | Promise<void>, onCancel?: () => void, detail?: ReactNode) => setPending({ title, run, onCancel, detail });
  const pinEl = pending ? <SignOff key={pending.title} title={pending.title} detail={pending.detail} allowOther={opts.allowOther} onCancel={() => { pending.onCancel?.(); setPending(null); }}
    onSigned={async (p) => { const job = pending; await job.run(p); setPending(null); }} /> : null;   // stays open (Checking…) until the server answers
  return { gate, pinEl };
}
