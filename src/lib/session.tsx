'use client';
// App-wide session: the device (signed in once), the acting person (PIN), and background sync.
import { poll } from './shared';
import { isOwner } from './desk';
import { setRecipeOwner, watchLock } from './recipeLock';
import { setDraftOwner } from './drafts';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { kvGet, kvSet } from './db';
import { counts, enqueue, flush, uuid } from './outbox';
import { photosUploaded, uploadPendingPhotos } from './photos';
import { refreshFloor } from './floor';
import { refreshLaser } from './laser';
import { refreshUtility } from './utility';
import { checkPinOffline, triesText } from './pin';
import { type Assertion, type Challenge, fetchStatus, finishAuth, loadPasskey, type LocalPasskey, savePasskey } from './passkey/client';
import { passkeyFor } from './passkey/fallback';
import { hasStoredSession, setPersonSessionHeader, supabase } from './supabase';

export const BOOT_FAILED = 'Could not load the list of people from the server. Check the internet and tap Retry.';
export const DEVICE_OFF = 'This phone or PC is switched off by the admin. Ask the admin to switch it on again.';
export type Role = 'admin' | 'supervisor' | 'operator' | 'laser' | 'polish' | 'viewer';
export interface BootPerson { id: string; name: string; role: Role; /** the owner: an admin with the owner screen (owner 08-12-2026) */ owner?: boolean; pin_hash: string | null; has_pin: boolean; locked_until: string | null; perms?: string[]; /** 0148 shift roster */ shift?: import('./shift').Shift | null }
export interface Boot { device: { id: string; label: string; site_id: string; mode?: 'personal' | 'shared'; area?: 'lab' | 'laser' | 'polish' | 'admin' | 'owner' | null; person_id?: string | null; roles?: string[] }; site: { id: string; code: string; name: string }; people: BootPerson[]; /** everyone active at the site (0149): names, roles, shift; no PIN, no rights. Read with staffOf() */ staff?: import('./staff').Staff[]; server_time: string }
export interface PersonSession { id: string; personId: string; name: string; role: Role; expiresAt: string; offline: boolean; deviceId?: string }

interface Ctx {
  ready: boolean; signedIn: boolean; boot: Boot | null; person: PersonSession | null; online: boolean; bootError: string | null;
  signInDevice(email: string, password: string): Promise<string | null>;
  signOutDevice(): Promise<void>;
  signInPerson(p: BootPerson, pin: string): Promise<string | null>;
  setFirstPin(p: BootPerson, pin: string): Promise<string | null>;
  signOutPerson(): Promise<void>;
  refreshBoot(): Promise<void>;
  /** Send waiting entries now. Returns the error to show, or null. */
  syncNow(): Promise<string | null>;
  /** Does the signed-in person have this right? (from the server's role defaults + admin overrides; works offline) */
  can(code: string): boolean;
  /** Face ID / Fingerprint set up on this personal phone for its person; always null on a shared phone (PR 163) */
  passkey: LocalPasskey | null;
  /** the server is ready for biometrics and this is a personal phone */
  bioReady: boolean;
  /** kept after turning it on, or cleared after removing it */
  setPasskey(k: LocalPasskey | null): Promise<void>;
  /** sign in with a checked biometric: the same 12 h session as a PIN. Needs the server. Returns the error to show, or null. */
  signInPasskey(p: BootPerson, a: Assertion, /** runs when the server said yes, before the app appears (the lock screen fades) */ before?: () => Promise<void>): Promise<string | null>;
  /** renew a sign-in that is about to end, after a biometric sign-off; without the server an offline session, as with the PIN */
  renewPasskey(p: BootPerson, a: Assertion, c: Challenge): Promise<string | null>;
  /** the person who has just typed their PIN to sign in (the offer to turn biometrics on follows) */
  pinSignIn: string | null;
}
const SessionCtx = createContext<Ctx | null>(null);
export const useSession = () => { const c = useContext(SessionCtx); if (!c) throw new Error('no session'); return c; };

const APP_VERSION = '0.1.0';
export const NO_SERVER = 'No internet: the server could not be reached. Check the Wi-Fi or mobile data and tap again.';
/** does the server answer? (navigator.onLine can say offline on a working connection, and the other way round) */
async function reachable() {
  try { return (await fetch('/api/version', { cache: 'no-store', signal: AbortSignal.timeout(5000) })).ok; } catch { return false; }
}
const errMsg: Record<string, string> = {
  WRONG_PIN: 'Wrong PIN', LOCKED: 'Too many wrong PINs. Locked for 5 minutes.', NO_PIN: 'Set your PIN first', NOT_ALLOWED_ON_DEVICE: 'Not allowed on this device',
};

/** A cold start of the iPhone Home Screen app (standalone WebKit) can leave IndexedDB without an answer for a long time, and the app sat on
 *  "Loading…" for ever (floor 21-12-2026). Start-up reads wait at most this long, then go on as if nothing was saved (sign in again). */
export const BOOT_READ_MS = 2500;
/** p, or `fallback` when p fails or has not answered within ms */
export function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((res) => { const t = setTimeout(() => res(fallback), ms); p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(fallback); }); });
}

/** Shared floor phones (owner 14-12-2026): when the app was closed or in the background for a while, the next person must pick their
 *  name and enter their PIN, so every task is saved under the right name. Personal phones keep their sign-in (12 h). */
export const SHARED_AWAY_MS = 5 * 60_000;
const SEEN_KEY = 'pearl-last-seen';
const isShared = (b: Boot | null | undefined) => !!b && b.device.mode !== 'personal';
const lastSeen = () => { try { return Number(localStorage.getItem(SEEN_KEY) || 0); } catch { return 0; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* storage blocked */ } };
/** true when a shared phone has been away from the app long enough to ask who is using it */
export function awayTooLong(shared: boolean, seen: number, now = Date.now()) { return shared && seen > 0 && now - seen > SHARED_AWAY_MS; }

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [person, setPerson] = useState<PersonSession | null>(null);
  const [online, setOnline] = useState(true);
  const syncing = useRef(false); const again = useRef(false);
  const [savedKey, setSavedKey] = useState<LocalPasskey | null>(null); const [armed, setArmed] = useState(false);
  const [pinSignIn, setPinSignIn] = useState<string | null>(null);

  const applyPerson = useCallback(async (p: PersonSession | null) => {
    // the screen changes at once; the saved copy may wait on a slow IndexedDB (iPhone Home Screen app) but never holds the app up
    setPersonSessionHeader(p?.id ?? null); setPerson(p); await within(kvSet('person_session', p), BOOT_READ_MS, undefined);
  }, []);

  const refreshBoot = useCallback(async () => {
    // Owner 14-12-2026: a new phone stayed on "Loading people…" when this call failed once (e.g. the database waking up).
    // Try 3 times; if it still fails and there is no saved copy, say so (AppShell shows it, PersonPicker offers Retry).
    let data: unknown = null, error: { message?: string } | null = null;
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, i * 2000));
      ({ data, error } = await supabase().rpc('device_bootstrap', { p_app_version: APP_VERSION }));
      if (!error || error.message?.includes('NOT_A_DEVICE') || !navigator.onLine) break;
    }
    if (error) {
      // the server no longer knows this device: switched off or removed by the admin (owner 10-12-2026) — nobody may sign in on it
      if (error.message?.includes('NOT_A_DEVICE')) { setBootError(DEVICE_OFF); await applyPerson(null); }
      else if (navigator.onLine && !(await kvGet('boot'))) setBootError(BOOT_FAILED);
      return; // offline: keep the cached copy
    }
    setBootError(null); setBoot(data as Boot); await kvSet('boot', data);
  }, [applyPerson]);

  const syncNow = useCallback(async (): Promise<string | null> => {
    // a save made while a sync runs must not wait for the next 30 s poll (act waits for its answer): run once more after this one
    if (syncing.current) { again.current = true; return null; }
    // the phone's "offline" flag can be stale (redesign plan 16-12-2026): ask the server itself before giving up
    if (!navigator.onLine) { if (!(await reachable())) return NO_SERVER; setOnline(true); }
    syncing.current = true; let err: string | null = null;
    try {
      await uploadPendingPhotos().catch(() => {});
      const r = await flush(async (items) => {
        const { data, error } = await supabase().rpc('sync_push', { p_items: items });
        if (error) { err = error.message || 'The server refused the entries'; throw error; }
        return data as { client_id: string; status: string; error?: string | null; result?: unknown }[];
      }, 50, (it) => photosUploaded(((it.payload as { photos?: { id: string }[] })?.photos ?? []).map((p) => p.id)));
      if (r.sent || r.conflicts) await Promise.all([refreshFloor(true), refreshLaser(true), refreshUtility(true)]);
      if (r.failed && !err) err = 'Some entries could not be sent. Try again.';
    } catch (e) { err = (e as Error)?.message || 'Sync failed'; }
    finally { syncing.current = false; }
    if (again.current) { again.current = false; setTimeout(() => window.dispatchEvent(new Event('pearl-sync')), 0); }
    return err;
  }, []);

  // Start-up: restore cached device data + person session (works offline).
  useEffect(() => {
    (async () => {
      // Open at once from what this phone has saved. Do NOT wait for getSession(): with an old login token it first renews it over the
      // network, which on a phone opened after some hours kept the app on "Loading…" (owner 05-12-2026, iPhone Safari).
      const stored = hasStoredSession();
      try {
        // bounded (iPhone Home Screen app, floor 21-12-2026): a stalled or failing IndexedDB means "nothing saved", never an endless spinner
        const [cachedBoot, cachedPerson, cachedKey] = await within(Promise.all([kvGet<Boot>('boot'), kvGet<PersonSession>('person_session'), loadPasskey()]), BOOT_READ_MS, [undefined, undefined, undefined]);
        setSignedIn(stored);
        if (cachedKey) setSavedKey(cachedKey);
        if (cachedBoot) setBoot(cachedBoot);
        const away = awayTooLong(isShared(cachedBoot), lastSeen());
        if (cachedPerson && new Date(cachedPerson.expiresAt) > new Date() && !away) void applyPerson(cachedPerson);
        else if (cachedPerson && away) { void kvSet('person_session', null).catch(() => {}); if (navigator.onLine) void supabase().rpc('close_person_session', { p_session_id: cachedPerson.id }); }
        markSeen();
        setOnline(navigator.onLine);
      } catch { setSignedIn(stored); }
      finally { setReady(true); }
      const { data } = await supabase().auth.getSession().catch(() => ({ data: { session: null } }));   // renews the token in the background if needed
      if (!data.session && !stored) setSignedIn(false);
      if (data.session) { setSignedIn(true); if (navigator.onLine) { await refreshBoot(); void syncNow(); } }
    })();
    const on = () => { setOnline(true); void refreshBoot(); void syncNow(); };
    const off = () => setOnline(false);
    const kick = () => { void syncNow(); };
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('pearl-sync', kick);
    // online-only (owner 16-12-2026): saves go straight to the server; this only sends entries queued before the upgrade, while any are left
    const stopPoll = poll(() => { if (navigator.onLine) void counts().then((c) => { if (c.pending) void syncNow(); }); }, 30_000, true);
    const { data: sub } = supabase().auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('pearl-sync', kick); stopPoll(); sub.subscription.unsubscribe(); };
  }, [applyPerson, refreshBoot, syncNow]);

  // A person switched off (or no longer allowed on this device) is signed out here as soon as the device list says so (owner 09-12-2026:
  // a phone kept showing "Admin" signed in after the reset).
  useEffect(() => {
    if (person && boot && !boot.people.some((x) => x.id === person.personId)) void applyPerson(null);
    // A sign-in belongs to the device it was made on. After the phone is set up again as a new device the old one is refused by the
    // server (NO_VALID_PERSON_SESSION, owner 10-12-2026: two readings lost), so ask for the PIN again instead of keeping it.
    else if (person && boot && person.deviceId !== boot.device.id) void applyPerson(null);
  }, [boot, person, applyPerson]);

  // Shared phone: remember when the app was last used; coming back after SHARED_AWAY_MS asks "Who are you?" again.
  useEffect(() => {
    let t = 0;
    const touch = () => { const n = Date.now(); if (n - t > 15_000) { t = n; markSeen(); } };
    const vis = () => {
      if (document.hidden) { markSeen(); return; }
      if (person && awayTooLong(isShared(boot), lastSeen())) {
        if (navigator.onLine) void supabase().rpc('close_person_session', { p_session_id: person.id });
        void applyPerson(null);
      }
      markSeen();
    };
    // left open and untouched (0210): the same 5 minutes as being away
    const idle = window.setInterval(() => {
      if (!document.hidden && person && awayTooLong(isShared(boot), lastSeen())) {
        if (navigator.onLine) void supabase().rpc('close_person_session', { p_session_id: person.id });
        void applyPerson(null);
      }
    }, 30_000);
    window.addEventListener('pointerdown', touch, { capture: true, passive: true }); window.addEventListener('keydown', touch, { capture: true }); window.addEventListener('input', touch, { capture: true });
    document.addEventListener('visibilitychange', vis); window.addEventListener('pagehide', markSeen);
    return () => { window.clearInterval(idle); window.removeEventListener('pointerdown', touch, { capture: true }); window.removeEventListener('keydown', touch, { capture: true }); window.removeEventListener('input', touch, { capture: true });
      document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', markSeen); };
  }, [person, boot, applyPerson]);

  const setPasskey = useCallback(async (k: LocalPasskey | null) => { setSavedKey(k); await within(savePasskey(k), BOOT_READ_MS, undefined); }, []);
  // biometrics (PR 163): asked only on a personal phone; a shared phone keeps none
  useEffect(() => {
    if (!boot || !signedIn) return;
    if (boot.device.mode !== 'personal') { void savePasskey(null).catch(() => {}); return; }   // not used there anyway (passkeyFor, bioReady)
    let off = false;
    if (navigator.onLine) void fetchStatus().then(async (s) => { if (off || !s) return; setArmed(s.armed); await setPasskey(s.passkey); }).catch(() => {});
    return () => { off = true; };
  }, [boot, signedIn, setPasskey]);
  const passkey = passkeyFor(savedKey, boot?.device);

  // Person session expiry check.
  useEffect(() => {
    if (!person) return;
    const ms = new Date(person.expiresAt).getTime() - Date.now();
    const t = setTimeout(() => { void applyPerson(null); }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [person, applyPerson]);

  const signInDevice = useCallback(async (email: string, password: string) => {
    const { error } = await supabase().auth.signInWithPassword({ email, password });
    if (error) return error.message;
    setSignedIn(true); await refreshBoot(); return null;
  }, [refreshBoot]);

  const signOutDevice = useCallback(async () => {
    await applyPerson(null); await supabase().auth.signOut(); await kvSet('boot', null); setBoot(null); setSignedIn(false); await setPasskey(null);
  }, [applyPerson, setPasskey]);

  const newSession = useCallback((id: string, p: BootPerson, offline: boolean, role: Role = p.role): PersonSession =>
    ({ id, personId: p.id, name: p.name, role, offline, deviceId: boot?.device.id, expiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString() }), [boot?.device.id]);
  const openOffline = useCallback(async (id: string, p: BootPerson) => {
    await enqueue('person_session.open_offline', { session_id: id, person_id: p.id }, id);
    await applyPerson(newSession(id, p, true));
  }, [applyPerson, newSession]);

  const signInPerson = useCallback(async (p: BootPerson, pin: string) => {
    const sessionId = uuid();
    const signedInAs = (s: PersonSession) => { if (person?.personId !== p.id) setPinSignIn(p.id); return applyPerson(s); };
    let failed: string | null = null;
    if (navigator.onLine) {
      // the database may be waking up (Neon sleeps after 5 min): try 3 times, 1.5 s apart, before thinking offline (plan 16-12-2026)
      for (let i = 0; i < 3; i++) {
        if (i) await new Promise((res) => setTimeout(res, 1500));
        const { data, error } = await supabase().rpc('open_person_session', { p_session_id: sessionId, p_person_id: p.id, p_pin: pin });
        if (!error) {
          const r = data as { ok: boolean; error?: string; role?: Role; tries_left?: number };
          if (!r.ok) return r.error === 'WRONG_PIN' ? `Wrong PIN (${triesText(r.tries_left)})` : errMsg[r.error ?? ''] ?? r.error ?? 'Failed';
          await signedInAs(newSession(sessionId, p, false, r.role)); return null;
        }
        failed = error.message || 'no answer'; if (!navigator.onLine) break;
      }
    }
    // Offline sign-in only on a phone that has worked before (it has the floor saved). A new phone or browser would otherwise be stuck
    // on "Sign-in (offline)" with every screen saying "First time needs internet" (plan 16-12-2026).
    if (!(await kvGet('floor'))) return failed ? `Could not reach the server (${failed}). Check the internet and tap Sign in again.` : 'The first sign-in on this phone needs internet.';
    // an Admin's PIN is not kept on a shared device (0210): only the server checks it
    if (!p.pin_hash && p.has_pin) return failed ? `Could not reach the server (${failed}). Check the internet and tap Sign in again.` : 'This sign-in needs internet. Connect and try again.';
    const r = await checkPinOffline(p.id, pin, p.pin_hash, Date.now(), p.locked_until);
    if (!r.ok) return r.error === 'WRONG_PIN' ? `Wrong PIN (${triesText(r.triesLeft)})` : errMsg[r.error];
    if (person?.personId !== p.id) setPinSignIn(p.id);
    await openOffline(sessionId, p);
    return null;
  }, [applyPerson, newSession, openOffline, person?.personId]);

  const signInPasskey = useCallback(async (p: BootPerson, a: Assertion, before?: () => Promise<void>) => {
    const sessionId = uuid();
    try { const r = await finishAuth(a, sessionId); await before?.(); await applyPerson(newSession(sessionId, p, false, r.role as Role)); return null; }
    catch (e) {
      const code = (e as Error)?.message ?? '';
      if (code === 'PASSKEY_UNKNOWN') { await setPasskey(null); return 'This phone’s biometric sign-in was switched off. Use your PIN.'; }
      return 'The server could not check this. Use your PIN.';
    }
  }, [applyPerson, newSession, setPasskey]);

  const renewPasskey = useCallback(async (p: BootPerson, a: Assertion, c: Challenge) => {
    const sessionId = uuid();
    if (c.server) {
      try { const r = await finishAuth(a, sessionId); await applyPerson(newSession(sessionId, p, false, r.role as Role)); return null; }
      catch (e) {
        const code = (e as Error)?.message ?? '';
        if (code === 'PASSKEY_UNKNOWN') await setPasskey(null);
        // refused by the server: the PIN decides. Not reached: on as offline.
        if (/^(BAD_|PASSKEY_|NOT_|PERSON_|SIGN_|USER_)/.test(code)) return 'The server did not accept this. Use your PIN.';
      }
    }
    if (!(await kvGet('floor'))) return 'Could not reach the server. Use your PIN.';
    await openOffline(sessionId, p);
    return null;
  }, [applyPerson, newSession, openOffline, setPasskey]);

  const setFirstPin = useCallback(async (p: BootPerson, pin: string) => {
    if (!navigator.onLine) return 'Setting a PIN needs internet. Connect and try again.';
    const { error } = await supabase().rpc('set_person_pin', { p_person_id: p.id, p_new_pin: pin });
    if (error) return error.message.includes('NOT_ALLOWED') ? 'Only a supervisor can change an existing PIN.' : error.message;
    await refreshBoot();
    return null;
  }, [refreshBoot]);

  const signOutPerson = useCallback(async () => {
    // closing the session on the server must not hold the tap (a hung iPhone connection made Sign out do nothing): wait at most 4 s
    if (person && navigator.onLine) await within(Promise.resolve(supabase().rpc('close_person_session', { p_session_id: person.id })).then(() => undefined), 4000, undefined);
    await applyPerson(null);
  }, [person, applyPerson]);

  const can = useCallback((code: string) => {
    if (!person) return false;
    if (person.role === 'admin') return true;
    const me = boot?.people.find((p) => p.id === person.personId);
    return !!me?.perms?.includes(code);
  }, [person, boot]);

  // 0193: recipes stay hidden from an Owner until the Authenticator code; said while drawing, so no first screen shows them
  const ownerId = person && isOwner(person, boot) ? person.personId : null;
  setRecipeOwner(ownerId);
  setDraftOwner(person?.personId ?? null);
  useEffect(() => (ownerId ? watchLock(ownerId) : undefined), [ownerId]);
  const bioReady = armed && boot?.device.mode === 'personal';
  const value = useMemo<Ctx>(() => ({ ready, signedIn, boot, person, online, bootError, signInDevice, signOutDevice, signInPerson, setFirstPin, signOutPerson, refreshBoot, syncNow, can, passkey, bioReady, setPasskey, signInPasskey, renewPasskey, pinSignIn }),
    [ready, signedIn, boot, person, online, bootError, signInDevice, signOutDevice, signInPerson, setFirstPin, signOutPerson, refreshBoot, syncNow, can, passkey, bioReady, setPasskey, signInPasskey, renewPasskey, pinSignIn]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
