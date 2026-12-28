// WebAuthn checks with the built-in Web Crypto (ES256 / P-256 only). The same code runs in the Worker (api/passkey/*) and on the phone
// (offline sign-off). Attestation is not asked for and not checked: the key is bound to a phone the admin set up and a PIN sign-in.
import { cborDecode, coseToSpki } from './cbor';

export type Bytes = Uint8Array<ArrayBuffer>;
export const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function unb64u(s: string): Bytes {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('BAD_REQUEST');
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const sha256 = async (b: Bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

const UP = 0x01, UV = 0x04, AT = 0x40;

export interface Expect { challenge: string; origin: string; rpId: string }

/** the challenge inside clientDataJSON (the database then says whether it is one of ours, unused and not expired) */
export function challengeOf(clientDataJSON: Bytes): string {
  const c = (JSON.parse(new TextDecoder().decode(clientDataJSON)) as { challenge?: unknown }).challenge;
  if (typeof c !== 'string') throw new Error('BAD_CHALLENGE');
  return c;
}

function checkClientData(json: Bytes, type: 'webauthn.create' | 'webauthn.get', want: Expect) {
  const c = JSON.parse(new TextDecoder().decode(json)) as { type?: string; challenge?: string; origin?: string; crossOrigin?: boolean };
  if (c.type !== type) throw new Error('BAD_TYPE');
  if (!c.challenge || c.challenge !== want.challenge) throw new Error('BAD_CHALLENGE');
  if (c.origin !== want.origin || c.crossOrigin === true) throw new Error('BAD_ORIGIN');
}

async function checkAuthData(a: Bytes, rpId: string) {
  if (a.length < 37) throw new Error('BAD_AUTH_DATA');
  if (!same(a.subarray(0, 32), await sha256(new TextEncoder().encode(rpId)))) throw new Error('BAD_RP_ID');
  const flags = a[32];
  if (!(flags & UP)) throw new Error('USER_NOT_PRESENT');
  if (!(flags & UV)) throw new Error('USER_NOT_VERIFIED');       // a face, finger or phone code must have been checked
  return { flags, signCount: new DataView(a.buffer, a.byteOffset + 33, 4).getUint32(0) };
}

/** a new passkey: the credential id and public key taken from the authenticator data itself */
export async function verifyRegistration(r: { attestationObject: Bytes; clientDataJSON: Bytes } & Expect) {
  checkClientData(r.clientDataJSON, 'webauthn.create', r);
  const obj = cborDecode(r.attestationObject).value;
  const raw = obj instanceof Map ? obj.get('authData') : null;
  if (!(raw instanceof Uint8Array)) throw new Error('BAD_AUTH_DATA');
  const authData = new Uint8Array(raw);
  const { flags, signCount } = await checkAuthData(authData, r.rpId);
  // after the 37 fixed bytes: aaguid (16) · id length (2) · id · COSE public key
  if (!(flags & AT) || authData.length < 55) throw new Error('BAD_AUTH_DATA');
  const n = (authData[53] << 8) | authData[54];
  if (n < 1 || n > 1023 || authData.length < 55 + n) throw new Error('BAD_AUTH_DATA');
  const credentialId = authData.slice(55, 55 + n);
  const spki = coseToSpki(cborDecode(authData, 55 + n).value);
  await importKey(spki);                                          // refuses a point that is not on the curve
  return { credentialId: b64u(credentialId), publicKeySpki: b64u(spki), signCount };
}

const importKey = (spki: Bytes) => crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);

/** ECDSA signature as the authenticator sends it (DER: SEQUENCE { r, s }) → the 64 bytes r ‖ s that Web Crypto takes */
export function derToRaw(der: Uint8Array): Bytes {
  const bad = () => new Error('BAD_SIGNATURE');
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) throw bad();
  const out = new Uint8Array(64); let at = 2;
  for (const end of [32, 64]) {
    if (der[at] !== 0x02) throw bad();
    const len = der[at + 1]; let v = der.subarray(at + 2, at + 2 + len);
    if (v.length !== len || len < 1) throw bad();
    while (v.length > 32 && v[0] === 0) v = v.subarray(1);
    if (v.length > 32) throw bad();
    out.set(v, end - v.length); at += 2 + len;
  }
  if (at !== der.length) throw bad();
  return out;
}

/** the counter only goes up; phones that keep none (iPhone) always send 0 */
export const countOk = (stored: number, next: number) => (stored === 0 && next === 0) || next > stored;

/** a sign-in or sign-off: challenge, origin, rpId, user verified, signature over authenticatorData ‖ SHA-256(clientDataJSON), counter */
export async function verifyAssertion(r: { publicKeySpki: string; signCount: number; authenticatorData: Bytes; clientDataJSON: Bytes; signature: Bytes } & Expect) {
  checkClientData(r.clientDataJSON, 'webauthn.get', r);
  const { signCount } = await checkAuthData(r.authenticatorData, r.rpId);
  const signed = new Uint8Array([...r.authenticatorData, ...(await sha256(r.clientDataJSON))]);
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await importKey(unb64u(r.publicKeySpki)), derToRaw(r.signature), signed);
  if (!ok) throw new Error('BAD_SIGNATURE');
  if (!countOk(r.signCount, signCount)) throw new Error('SIGN_COUNT_REPLAY');
  return { signCount };
}
