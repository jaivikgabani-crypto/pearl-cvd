// The five passkey routes (api/passkey/*). The database work runs as the calling phone (its own login token); the two writes that trust
// a signature checked here also carry PASSKEY_SERVER_KEY, which only this server has (see migration 0185).
import { callerClient } from '@/lib/dataApi';
import { challengeOf, type Expect, unb64u, verifyAssertion, verifyRegistration } from './webauthn';

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
export interface Ctx { rpc: Rpc; key: string | undefined; origin: string; rpId: string }
type Body = Record<string, unknown>;
export type Step = 'register-start' | 'register-finish' | 'auth-start' | 'auth-finish' | 'revoke';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (b: Body, k: string, max = 4096) => { const v = b[k]; if (typeof v !== 'string' || !v || v.length > max) throw new Error('BAD_REQUEST'); return v; };

async function call(c: Ctx, fn: string, args: Record<string, unknown>) {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}
const serverKey = (c: Ctx) => { if (!c.key) throw new Error('PASSKEY_NOT_CONFIGURED'); return c.key; };
const expect = (c: Ctx, challenge: string): Expect => ({ challenge, origin: c.origin, rpId: c.rpId });

export const STEPS: Record<Step, (c: Ctx, b: Body) => Promise<unknown>> = {
  'register-start': async (c) => { serverKey(c); return { ...(await call(c, 'passkey_challenge', { p_purpose: 'register' }) as object), rp_id: c.rpId }; },

  'register-finish': async (c, b) => {
    const key = serverKey(c);
    const clientDataJSON = unb64u(str(b, 'clientDataJSON')), challenge = challengeOf(clientDataJSON);
    const r = await verifyRegistration({ attestationObject: unb64u(str(b, 'attestationObject', 16384)), clientDataJSON, ...expect(c, challenge) });
    return call(c, 'passkey_register', { p_server_key: key, p_challenge: challenge, p_credential_id: r.credentialId,
      p_public_key_spki: r.publicKeySpki, p_sign_count: r.signCount, p_label: typeof b.label === 'string' ? b.label.slice(0, 80) : null });
  },

  'auth-start': async (c) => { serverKey(c); return { ...(await call(c, 'passkey_challenge', { p_purpose: 'auth' }) as object), rp_id: c.rpId }; },

  'auth-finish': async (c, b) => {
    const key = serverKey(c);
    const credentialId = str(b, 'credentialId', 1400), sessionId = str(b, 'sessionId', 36);
    if (!UUID.test(sessionId)) throw new Error('BAD_REQUEST');
    const clientDataJSON = unb64u(str(b, 'clientDataJSON')), challenge = challengeOf(clientDataJSON);
    const k = await call(c, 'passkey_material', { p_credential_id: credentialId }) as { public_key_spki: string; sign_count: number };
    const { signCount } = await verifyAssertion({ publicKeySpki: k.public_key_spki, signCount: Number(k.sign_count), clientDataJSON,
      authenticatorData: unb64u(str(b, 'authenticatorData')), signature: unb64u(str(b, 'signature', 512)), ...expect(c, challenge) });
    return call(c, 'passkey_auth', { p_server_key: key, p_challenge: challenge, p_credential_id: credentialId, p_sign_count: signCount, p_session_id: sessionId });
  },

  revoke: async (c, b) => { const id = str(b, 'id', 36); if (!UUID.test(id)) throw new Error('BAD_REQUEST'); await call(c, 'passkey_revoke', { p_id: id }); return { ok: true }; },
};

const STATUS: [RegExp, number][] = [[/NOT_PERSONAL_DEVICE|NOT_A_DEVICE|NOT_ALLOWED|SIGN_IN_FIRST|PASSKEY_SERVER_ONLY/, 403],
  [/PASSKEY_UNKNOWN/, 404], [/TOO_MANY/, 429], [/PASSKEY_NOT_CONFIGURED/, 503]];
const CODE = /^(BAD_|UNSUPPORTED_KEY|USER_NOT|SIGN_|NOT_|PASSKEY_|PERSON_NOT|TOO_MANY)/;

/** run one step and turn a refusal into { error: CODE } with a status; anything unexpected says only PASSKEY_FAILED */
export async function runStep(step: Step, c: Ctx, body: Body): Promise<{ status: number; body: unknown }> {
  try { return { status: 200, body: await STEPS[step](c, body) }; }
  catch (e) {
    const m = e instanceof SyntaxError ? 'BAD_REQUEST' : (e as Error)?.message ?? '';
    const error = CODE.test(m) ? m.split(' ')[0] : 'PASSKEY_FAILED';
    return { status: STATUS.find(([r]) => r.test(error))?.[1] ?? 400, body: { error } };
  }
}

export const passkeyRoute = (step: Step) => async (req: Request) => {
  const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'NOT_A_DEVICE' }, 401);
  // the address the phone is on: its passkey is bound to this host name
  const host = req.headers.get('host') ?? new URL(req.url).host;
  const rpId = host.replace(/:\d+$/, '');
  const origin = `${rpId === 'localhost' ? new URL(req.url).protocol : 'https:'}//${host}`;
  const session = req.headers.get('x-person-session');
  const db = callerClient(token, session ? { 'x-person-session': session } : {});
  const rpc: Rpc = async (fn, args) => db.rpc(fn, args);
  const body = (await req.json().catch(() => ({}))) as Body;
  const r = await runStep(step, { rpc, key: process.env.PASSKEY_SERVER_KEY, origin, rpId }, body ?? {});
  return json(r.body, r.status);
};
