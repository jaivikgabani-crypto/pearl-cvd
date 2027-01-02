'use client';
// The phone's side of biometric sign-in and sign-off (PR 163). Only personal phones ever come here (session.tsx decides).
// navigator.credentials.get / create must be called straight from a tap, so the challenges are fetched before the button is tapped.
import { kvGet, kvSet } from '../db';
import { supabase } from '../supabase';
import { b64u, type Bytes, unb64u, verifyAssertion } from './webauthn';

export interface LocalPasskey { id: string; credentialId: string; spki: string; signCount: number; personId: string; deviceId: string; createdAt?: string }
export interface Assertion { credentialId: string; authenticatorData: Bytes; clientDataJSON: Bytes; signature: Bytes }
export interface Challenge { challenge: string; rpId: string; personName: string; personId: string; at: number; server: boolean }

const KEY = 'passkey';
export const loadPasskey = () => kvGet<LocalPasskey | null>(KEY);
export const savePasskey = (k: LocalPasskey | null) => kvSet(KEY, k);

export async function bioAvailable(): Promise<boolean> {
  try { return !!(await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}

interface Row { id: string; credential_id: string; public_key_spki: string; sign_count: number; created_at?: string }
const local = (r: Row, personId: string, deviceId: string): LocalPasskey =>
  ({ id: r.id, credentialId: r.credential_id, spki: r.public_key_spki, signCount: Number(r.sign_count), personId, deviceId, createdAt: r.created_at });

/** what the server says about this phone; null when it could not be asked (offline, or the database is not updated yet) */
export async function fetchStatus(): Promise<{ armed: boolean; passkey: LocalPasskey | null } | null> {
  const before = (await loadPasskey())?.credentialId;
  const { data, error } = await supabase().rpc('passkey_status');
  if (error || !data) return null;
  const s = data as { eligible: boolean; armed: boolean; person_id?: string; device_id?: string; credentials: Row[] };
  if (!s.eligible || !s.person_id || !s.device_id) return { armed: false, passkey: null };
  const mine = await loadPasskey();
  if (mine?.credentialId !== before) return null;   // turned on or off while we asked: this answer is old
  // only the passkey made on this browser is of use here (the server keeps one per phone)
  const row = s.credentials.find((c) => c.credential_id === mine?.credentialId);
  return { armed: s.armed, passkey: row ? { ...local(row, s.person_id, s.device_id), signCount: Math.max(Number(row.sign_count), mine!.signCount) } : null };
}

async function post<T>(step: string, body: object = {}, ms = 8000): Promise<T> {
  const token = (await supabase().auth.getSession()).data.session?.access_token;
  const session = (await kvGet<{ id: string }>('person_session'))?.id;
  const res = await fetch(`/api/passkey/${step}`, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(ms), body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token ?? ''}`, ...(session ? { 'x-person-session': session } : {}) } });
  const out = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !out) throw new Error(out?.error ?? 'NO_SERVER');
  return out;
}

type Start = { challenge: string; person_id: string; person_name: string; rp_id: string };
const toChallenge = (s: Start): Challenge => ({ challenge: s.challenge, rpId: s.rp_id, personId: s.person_id, personName: s.person_name, at: Date.now(), server: true });
export const serverChallenge = async (purpose: 'auth' | 'register', ms?: number) => toChallenge(await post<Start>(`${purpose}-start`, {}, ms));
/** good for 5 minutes on the server; used for at most 4 here */
export const fresh = (c: Challenge | null | undefined, now = Date.now()): c is Challenge => !!c && now - c.at < 4 * 60_000;
/** for a sign-off without the server: checked on this phone only */
export const localChallenge = (): Challenge => ({ challenge: b64u(crypto.getRandomValues(new Uint8Array(32))), rpId: window.location.hostname, personId: '', personName: '', at: Date.now(), server: false });

/** the browser is given 60 s; a prompt that was left behind (app switched, iOS) may then never answer at all, so this side stops it too */
export const PROMPT_MS = 65_000;
let open_: AbortController | null = null;
/** one prompt at a time, and none that hangs: the one still open is stopped first (a phone refuses a second request), and it always ends */
export async function onePrompt<T>(ask: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, ms = PROMPT_MS): Promise<T> {
  open_?.abort();
  const ctl = (open_ = new AbortController());
  const stop = () => ctl.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, ms);
  try {
    return await new Promise<T>((ok, no) => {
      const gone = () => no(new DOMException('The prompt was closed', 'AbortError'));
      if (ctl.signal.aborted) return gone();
      ctl.signal.addEventListener('abort', gone, { once: true });
      ask(ctl.signal).then(ok, no);
    });
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); if (open_ === ctl) open_ = null; }
}

/** Face ID / Fingerprint, checked on the phone against the saved public key. Call straight from the tap. Throws when refused or cancelled. */
export async function askBiometric(k: LocalPasskey, c: Challenge, signal?: AbortSignal): Promise<Assertion> {
  const cred = (await onePrompt((s) => navigator.credentials.get({ signal: s, publicKey: {
    challenge: unb64u(c.challenge), rpId: c.rpId, userVerification: 'required', timeout: 60_000,
    allowCredentials: [{ type: 'public-key', id: unb64u(k.credentialId), transports: ['internal'] }] } }), signal)) as PublicKeyCredential | null;
  if (!cred) throw new Error('CANCELLED');
  const r = cred.response as AuthenticatorAssertionResponse;
  const a: Assertion = { credentialId: b64u(cred.rawId), authenticatorData: new Uint8Array(r.authenticatorData),
    clientDataJSON: new Uint8Array(r.clientDataJSON), signature: new Uint8Array(r.signature) };
  if (a.credentialId !== k.credentialId) throw new Error('PASSKEY_UNKNOWN');
  const { signCount } = await verifyAssertion({ ...a, publicKeySpki: k.spki, signCount: k.signCount, challenge: c.challenge, origin: window.location.origin, rpId: c.rpId });
  await savePasskey({ ...k, signCount });
  return a;
}

export const finishAuth = (a: Assertion, sessionId: string) => post<{ ok: boolean; role: string; expires_at: string }>('auth-finish', {
  sessionId, credentialId: a.credentialId, authenticatorData: b64u(a.authenticatorData), clientDataJSON: b64u(a.clientDataJSON), signature: b64u(a.signature) });

/** make this phone's passkey (the person is signed in by PIN). Call straight from the tap with a challenge already fetched. */
export async function enroll(c: Challenge, deviceId: string, label: string): Promise<LocalPasskey> {
  const id = new TextEncoder().encode(c.personId);
  const cred = (await onePrompt((signal) => navigator.credentials.create({ signal, publicKey: {
    challenge: unb64u(c.challenge), rp: { id: c.rpId, name: 'Pearl CVD' }, user: { id, name: c.personName, displayName: c.personName },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none', timeout: 60_000,
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' } } }))) as PublicKeyCredential | null;
  if (!cred) throw new Error('CANCELLED');
  const r = cred.response as AuthenticatorAttestationResponse;
  const row = await post<Row>('register-finish', { attestationObject: b64u(r.attestationObject), clientDataJSON: b64u(r.clientDataJSON), label });
  const k = local(row, c.personId, deviceId);
  await savePasskey(k);
  return k;
}

export async function removePasskey(k: LocalPasskey) { await post('revoke', { id: k.id }); await savePasskey(null); }
