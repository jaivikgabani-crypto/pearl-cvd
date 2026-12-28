// PR 163: biometric sign-in and sign-off on personal phones. A software authenticator makes real P-256 keys and signatures.
import { describe, expect, it } from 'vitest';
import { cborDecode, coseToSpki } from '@/lib/passkey/cbor';
import { bioName, countFail, mayUseBio, passkeyFor, pinNow } from '@/lib/passkey/fallback';
import { type Ctx, runStep } from '@/lib/passkey/server';
import { b64u, challengeOf, derToRaw, unb64u, verifyAssertion, verifyRegistration } from '@/lib/passkey/webauthn';

const enc = new TextEncoder();
const sha = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const cat = (...a: ArrayLike<number>[]) => new Uint8Array(a.flatMap((x) => Array.from(x)));
function cbor(v: unknown): number[] {
  const head = (major: number, n: number) => (n < 24 ? [(major << 5) | n] : n < 256 ? [(major << 5) | 24, n] : [(major << 5) | 25, n >> 8, n & 255]);
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === 'string') return [...head(3, v.length), ...enc.encode(v)];
  if (v instanceof Uint8Array) return [...head(2, v.length), ...v];
  const m = v as Map<unknown, unknown>;
  return [...head(5, m.size), ...[...m].flatMap(([k, x]) => [...cbor(k), ...cbor(x)])];
}
/** raw r‖s → DER, as a real authenticator sends it */
function der(raw: Uint8Array) {
  const int = (b: Uint8Array) => { let v = [...b]; while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v = v.slice(1); if (v[0] & 0x80) v = [0, ...v]; return [2, v.length, ...v]; };
  const body = [...int(raw.subarray(0, 32)), ...int(raw.subarray(32))];
  return new Uint8Array([0x30, body.length, ...body]);
}

const RP = 'app.pearllgd.com', ORIGIN = `https://${RP}`;
async function authenticator() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const spki = b64u(await crypto.subtle.exportKey('spki', pair.publicKey));
  const id = crypto.getRandomValues(new Uint8Array(32));
  const cose = new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, point.slice(1, 33)], [-3, point.slice(33)]]);
  const clientData = (type: string, challenge: string, origin = ORIGIN) => enc.encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const authData = async (flags: number, count: number, rp = RP) => cat(await sha(enc.encode(rp)), [flags], [count >>> 24, (count >> 16) & 255, (count >> 8) & 255, count & 255]);
  return {
    id: b64u(id), spki,
    async register(challenge: string, o: { flags?: number; rp?: string } = {}) {
      const data = cat(await authData(o.flags ?? 0x45, 0, o.rp), new Uint8Array(16), [0, id.length], id, cbor(cose));
      return { attestationObject: new Uint8Array(cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', data]]))), clientDataJSON: clientData('webauthn.create', challenge) };
    },
    async sign(challenge: string, o: { flags?: number; rp?: string; count?: number; origin?: string; type?: string } = {}) {
      const clientDataJSON = clientData(o.type ?? 'webauthn.get', challenge, o.origin);
      const authenticatorData = await authData(o.flags ?? 0x05, o.count ?? 0, o.rp);
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, cat(authenticatorData, await sha(clientDataJSON))));
      return { authenticatorData, clientDataJSON, signature: der(raw) };
    },
  };
}
const want = { challenge: 'chal-1', origin: ORIGIN, rpId: RP };

describe('CBOR / COSE P-256', () => {
  it('reads ints, strings, bytes, arrays and maps, and refuses what it does not know', () => {
    expect(cborDecode(new Uint8Array([0x18, 200])).value).toBe(200);
    expect(cborDecode(new Uint8Array([0x26])).value).toBe(-7);
    expect(cborDecode(new Uint8Array([0x82, 0x61, 0x61, 0x42, 1, 2])).value).toEqual(['a', new Uint8Array([1, 2])]);
    for (const bad of [[0x5f], [0x1b, 0, 0, 0, 0, 0, 0, 0, 1], [0x45, 1], []]) expect(() => cborDecode(new Uint8Array(bad))).toThrow('BAD_CBOR');
  });
  it('turns an ES256 COSE key into SPKI, and no other key', async () => {
    const a = await authenticator(); const r = await verifyRegistration({ ...(await a.register('chal-1')), ...want });
    expect(r).toEqual({ credentialId: a.id, publicKeySpki: a.spki, signCount: 0 });
    const rsa = new Map<number, unknown>([[1, 3], [3, -257]]);
    expect(() => coseToSpki(rsa as never)).toThrow('UNSUPPORTED_KEY');
  });
  it('registration: wrong challenge, wrong site, no user check', async () => {
    const a = await authenticator();
    await expect(verifyRegistration({ ...(await a.register('other')), ...want })).rejects.toThrow('BAD_CHALLENGE');
    await expect(verifyRegistration({ ...(await a.register('chal-1', { rp: 'evil.example' })), ...want })).rejects.toThrow('BAD_RP_ID');
    await expect(verifyRegistration({ ...(await a.register('chal-1', { flags: 0x41 })), ...want })).rejects.toThrow('USER_NOT_VERIFIED');
  });
});

describe('assertion', () => {
  const check = async (o: Parameters<Awaited<ReturnType<typeof authenticator>>['sign']>[1] = {}, stored = 0, challenge = 'chal-1') => {
    const a = await authenticator();
    return verifyAssertion({ ...(await a.sign(challenge, o)), publicKeySpki: a.spki, signCount: stored, ...want });
  };
  it('valid (iPhone sends no counter)', async () => { await expect(check()).resolves.toEqual({ signCount: 0 }); });
  it('valid with a counter that went up', async () => { await expect(check({ count: 8 }, 7)).resolves.toEqual({ signCount: 8 }); });
  it.each([
    ['wrong challenge', {}, 0, 'other', 'BAD_CHALLENGE'],
    ['wrong rpIdHash', { rp: 'evil.example' }, 0, 'chal-1', 'BAD_RP_ID'],
    ['wrong origin', { origin: 'https://evil.example' }, 0, 'chal-1', 'BAD_ORIGIN'],
    ['a registration answer used to sign in', { type: 'webauthn.create' }, 0, 'chal-1', 'BAD_TYPE'],
    ['UP = 0', { flags: 0x04 }, 0, 'chal-1', 'USER_NOT_PRESENT'],
    ['UV = 0', { flags: 0x01 }, 0, 'chal-1', 'USER_NOT_VERIFIED'],
    ['replayed counter', { count: 5 }, 5, 'chal-1', 'SIGN_COUNT_REPLAY'],
    ['counter back to 0', { count: 0 }, 5, 'chal-1', 'SIGN_COUNT_REPLAY'],
  ])('%s is refused', async (_, o, stored, challenge, error) => { await expect(check(o, stored as number, challenge as string)).rejects.toThrow(error as string); });
  it('another key or a changed signed byte is refused', async () => {
    const a = await authenticator(), b = await authenticator(); const s = await a.sign('chal-1', { count: 3 });
    await expect(verifyAssertion({ ...s, publicKeySpki: b.spki, signCount: 0, ...want })).rejects.toThrow('BAD_SIGNATURE');
    const changed = s.authenticatorData.slice(); changed[36] = 9;
    await expect(verifyAssertion({ ...s, authenticatorData: changed, publicKeySpki: a.spki, signCount: 0, ...want })).rejects.toThrow('BAD_SIGNATURE');
  });
  it('many signatures: every DER shape converts', async () => {
    const a = await authenticator();
    for (let i = 0; i < 40; i++) await expect(verifyAssertion({ ...(await a.sign('chal-1')), publicKeySpki: a.spki, signCount: 0, ...want })).resolves.toBeTruthy();
    expect(() => derToRaw(new Uint8Array([0x30, 2, 2, 0]))).toThrow('BAD_SIGNATURE');
  });
});

/** the database functions of 0185, enough of them to drive the routes */
function fakeDb(o: { mode?: 'personal' | 'shared' } = {}) {
  const used = new Set<string>(), live = new Set<string>(), keys = new Map<string, { spki: string; count: number }>(), sessions: string[] = [];
  let n = 0;
  const rpc: Ctx['rpc'] = async (fn, args) => {
    const fail = (message: string) => ({ data: null, error: { message } });
    if (fn !== 'passkey_revoke' && o.mode === 'shared') return fail('NOT_PERSONAL_DEVICE');
    if ((fn === 'passkey_register' || fn === 'passkey_auth') && args.p_server_key !== 'k'.repeat(32)) return fail('PASSKEY_SERVER_ONLY');
    const consume = () => { const c = args.p_challenge as string; if (!live.has(c) || used.has(c)) return false; used.add(c); return true; };
    if (fn === 'passkey_challenge') { const challenge = `c${++n}`; live.add(challenge); return { data: { challenge }, error: null }; }
    if (fn === 'passkey_register') { if (!consume()) return fail('BAD_CHALLENGE'); keys.set(args.p_credential_id as string, { spki: args.p_public_key_spki as string, count: 0 }); return { data: { id: 'row' }, error: null }; }
    const k = keys.get(args.p_credential_id as string);
    if (fn === 'passkey_material') return k ? { data: { public_key_spki: k.spki, sign_count: k.count }, error: null } : fail('PASSKEY_UNKNOWN');
    if (fn === 'passkey_auth') { if (!consume()) return fail('BAD_CHALLENGE'); k!.count = args.p_sign_count as number; sessions.push(args.p_session_id as string); return { data: { ok: true }, error: null }; }
    return fail('unexpected');
  };
  return { rpc, sessions };
}
const ctx = (db: ReturnType<typeof fakeDb>): Ctx => ({ rpc: db.rpc, key: 'k'.repeat(32), origin: ORIGIN, rpId: RP });
const SID = '6f9619ff-8b86-4d01-b42d-00c04fc964ff';

describe('server routes', () => {
  async function enrolled() {
    const db = fakeDb(), a = await authenticator(), c = ctx(db);
    const start = (await runStep('register-start', c, {})).body as { challenge: string };
    const reg = await a.register(start.challenge);
    const done = await runStep('register-finish', c, { attestationObject: b64u(reg.attestationObject), clientDataJSON: b64u(reg.clientDataJSON) });
    expect(done.status).toBe(200);
    const signIn = async (challenge: string, count = 0) => {
      const s = await a.sign(challenge, { count });
      return { sessionId: SID, credentialId: a.id, authenticatorData: b64u(s.authenticatorData), clientDataJSON: b64u(s.clientDataJSON), signature: b64u(s.signature) };
    };
    return { db, c, signIn };
  }
  it('register, then sign in; the same challenge a second time is refused', async () => {
    const { db, c, signIn } = await enrolled();
    const { challenge } = (await runStep('auth-start', c, {})).body as { challenge: string };
    const body = await signIn(challenge);
    expect((await runStep('auth-finish', c, body)).status).toBe(200);
    expect(db.sessions).toEqual([SID]);
    expect(await runStep('auth-finish', c, body)).toEqual({ status: 400, body: { error: 'BAD_CHALLENGE' } });
  });
  it('a challenge the server never made is refused', async () => {
    const { db, c, signIn } = await enrolled();
    expect((await runStep('auth-finish', c, await signIn('made-up'))).body).toEqual({ error: 'BAD_CHALLENGE' });
    expect(db.sessions).toEqual([]);
  });
  it('a shared floor phone is rejected on every step', async () => {
    const c = ctx(fakeDb({ mode: 'shared' })); const a = await authenticator(); const s = await a.sign('c1');
    const signed = { sessionId: SID, credentialId: a.id, authenticatorData: b64u(s.authenticatorData), clientDataJSON: b64u(s.clientDataJSON), signature: b64u(s.signature) };
    const reg = await a.register('c1');
    for (const [step, body] of [['register-start', {}], ['register-finish', { attestationObject: b64u(reg.attestationObject), clientDataJSON: b64u(reg.clientDataJSON) }], ['auth-start', {}], ['auth-finish', signed]] as const)
      expect(await runStep(step, c, body)).toEqual({ status: 403, body: { error: 'NOT_PERSONAL_DEVICE' } });
  });
  it('without the server key nothing is started', async () => {
    const c = { ...ctx(fakeDb()), key: undefined };
    expect(await runStep('auth-start', c, {})).toEqual({ status: 503, body: { error: 'PASSKEY_NOT_CONFIGURED' } });
  });
  it('rubbish gets a code, never a crash or a database message', async () => {
    const c = ctx(fakeDb());
    expect((await runStep('auth-finish', c, {})).body).toEqual({ error: 'BAD_REQUEST' });
    expect((await runStep('revoke', c, { id: 'x' })).body).toEqual({ error: 'BAD_REQUEST' });
    expect((await runStep('auth-start', { ...c, rpc: async () => ({ data: null, error: { message: 'relation "x" does not exist' } }) }, {})).body).toEqual({ error: 'PASSKEY_FAILED' });
    expect(() => challengeOf(enc.encode('{}'))).toThrow('BAD_CHALLENGE');
    expect(() => unb64u('a b')).toThrow('BAD_REQUEST');
  });
});

describe('when the PIN is asked instead', () => {
  it('two failures', () => {
    let fails = countFail(0, { auto: true, ms: 4000 });
    expect(pinNow(fails)).toBe(false);
    fails = countFail(fails, { auto: false, ms: 100 });
    expect(pinNow(fails)).toBe(true);
  });
  it('a prompt the phone would not open by itself is not a failure', () => expect(countFail(0, { auto: true, ms: 20 })).toBe(0));
  const k = { deviceId: 'd1', personId: 'p1' };
  it('only the enrolled person signed in: anyone else types their PIN', () => {
    expect(mayUseBio(k, 'p1', 'p1')).toBe(true);
    expect(mayUseBio(k, 'p2', 'p1')).toBe(false);   // someone else picked on this phone
    expect(mayUseBio(k, 'p2', 'p2')).toBe(false);
    expect(mayUseBio(null, 'p1', 'p1')).toBe(false);
  });
  it('a shared phone, another phone or another person has none', () => {
    expect(passkeyFor(k, { id: 'd1', mode: 'personal', person_id: 'p1' })).toBe(k);
    for (const d of [{ id: 'd1', mode: 'shared', person_id: 'p1' }, { id: 'd2', mode: 'personal', person_id: 'p1' }, { id: 'd1', mode: 'personal', person_id: 'p2' }, { id: 'd1' }, null])
      expect(passkeyFor(k, d)).toBeNull();
  });
  it('names the button after the phone', () => {
    expect(bioName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe('Face ID');
    expect(bioName('Mozilla/5.0 (Linux; Android 15)')).toBe('Fingerprint');
    expect(bioName('Mozilla/5.0 (X11; Linux x86_64)')).toBe('biometrics');
  });
});
