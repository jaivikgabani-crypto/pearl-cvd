// api/telemetry/ingest: what the reactor PC may send, and how it reaches the database (migration 0187). Pure rules here
// (tests/telemetry.test.ts). The route answers 400 only for a payload that can never be accepted (the collector then drops it);
// a value out of range is blanked, never the whole payload, so one bad sensor cannot block the queue behind it.
import { isCleared, normalizeAlarm } from './alarmRules';

export const MAX_BODY = 600_000;
const MAX_POINTS = 500, MAX_ALARMS = 200;
/** allowed range per value; outside = not stored */
export const RANGE = {
  temperature_c: [-50, 3000], fp_w: [0, 100_000], rp_w: [-1000, 100_000], pres_chamber_torr: [0, 2000], pres_plenum_torr: [0, 2000],
  tpr270_torr: [0, 10_000], h2: [-100, 100_000], ch4: [-100, 100_000], n2: [-100, 100_000], co2: [-100, 100_000], ar: [-100, 100_000], cda_bar: [-1, 100],
} as const;
export type Key = keyof typeof RANGE;
const KEYS = Object.keys(RANGE) as Key[];
/** water flows and temperatures: kept per point (so the hourly min / max hold their dips and spikes), not as live columns */
export const WATER_RANGE = {
  chamber_flow: [0, 10_000], stage_flow: [0, 10_000], mw_flow: [0, 10_000], stage_out_c: [-50, 300], mw_head_c: [-50, 500],
  mw_head_in_c: [-50, 300], mw_head_out_c: [-50, 300], cpu_in_c: [-50, 300], cpu_out_c: [-50, 300],
} as const;
const STAT_RANGE: Record<string, readonly [number, number]> = { ...RANGE, ...WATER_RANGE };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const bad = (why: string): never => { throw new Error(`BAD_PAYLOAD ${why}`); };
const num = (v: unknown, [lo, hi]: readonly [number, number] = [-1e9, 1e9]) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null);
/** an ISO time with a zone, not in the future (10 min of PC clock drift) and not older than a year */
function time(v: unknown, now: number): string | null {
  if (typeof v !== 'string' || v.length > 40 || !/(Z|[+-]\d\d:?\d\d)$/.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && t <= now + 600_000 && t > now - 400 * 864e5 ? new Date(t).toISOString() : null;
}
/** a small flat object of numbers / short words (valves, water) */
function flat(v: unknown): Obj | null {
  if (!isObj(v)) return null;
  const out: Obj = {};
  for (const [k, x] of Object.entries(v).slice(0, 20)) {
    if (!/^[\w .-]{1,30}$/.test(k)) continue;
    const y = typeof x === 'string' ? x.slice(0, 20) : num(x);
    if (y !== null) out[k] = y;
  }
  return out;
}
/** what the reactor's PLC says beyond the run log (collector's passive capture): kept beside the water values, which everyone
 *  sees. No gas set point belongs here (those are the recipe: own columns, owner only). */
export const PLC_RANGE = {
  pres_chamber_sp: [0, 2000], pres_plenum_sp: [0, 2000], h2_inlet_psia: [0, 1000], ch4_inlet_psia: [0, 1000],
  n2_inlet_psia: [0, 1000], co2_inlet_psia: [0, 1000], ar_inlet_psia: [0, 1000], status_bitmask: [0, 65_535],
} as const;
const withPlc = (water: Obj | null, s: Obj): Obj | null => {
  const plc = Object.fromEntries(Object.entries(PLC_RANGE).flatMap(([k, range]) => { const v = num(s[k], range); return v === null ? [] : [[k, v]]; }));
  return Object.keys(plc).length ? { ...water, ...plc } : water;
};
/** the .rcp the collector matched (0198) and the gas set points: the PLC's own, or that recipe step's; an older collector sends none */
function recipeOf(s: Obj) {
  const name = typeof s.detected_recipe_name === 'string' ? s.detected_recipe_name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : '';
  const sent = (['h2', 'ch4', 'n2', 'co2', 'ar'] as const).filter((k) => name || s[`${k}_sp`] !== undefined);
  const sp = Object.fromEntries(sent.map((k) => [`${k}_sp`, num(s[`${k}_sp`], RANGE[k])]));
  return name ? { detected_recipe_name: name, ...sp } : sp;
}
const values = (s: Obj) => Object.fromEntries(KEYS.map((k) => [k, num(s[k], RANGE[k])])) as Record<Key, number | null>;

export function shapePayload(body: unknown, now = Date.now()) {
  if (!isObj(body) || body.v !== 1) bad('version');
  const b = body as Obj;
  const source_file = typeof b.source_file === 'string' && b.source_file ? b.source_file.slice(0, 120) : null;
  const machine = typeof b.machine === 'string' ? b.machine.slice(0, 10) : null;
  if (b.points !== undefined && (!Array.isArray(b.points) || b.points.length > MAX_POINTS)) bad('points');
  if (b.alarms !== undefined && (!Array.isArray(b.alarms) || b.alarms.length > MAX_ALARMS)) bad('alarms');

  let sample: Obj | null = null;
  if (b.sample != null) {
    if (!isObj(b.sample)) bad('sample');
    const s = b.sample as Obj, at = time(s.at, now);
    if (at) sample = { at, ...values(s), ...recipeOf(s), rotary_pump: s.rotary_pump == null ? null : String(s.rotary_pump).slice(0, 20), valves: flat(s.valves), water: withPlc(flat(s.water), s) };
  }
  const points = ((b.points ?? []) as unknown[]).flatMap((p) => {
    if (!isObj(p) || !isObj(p.stats)) return [];
    const at = time(p.at, now), first = num(p.first_serial, [0, 1e12]), last = num(p.last_serial, [0, 1e12]), n = num(p.n, [1, 100_000]);
    if (!at || first === null || last === null || n === null || last < first) return [];
    const stats: Record<string, number[]> = {};
    for (const [k, range] of Object.entries(STAT_RANGE)) {
      const v = (p.stats as Obj)[k];
      if (!Array.isArray(v) || v.length !== 4) continue;
      const [avg, min, max] = v.slice(0, 3).map((x) => num(x, range)), c = num(v[3], [1, 100_000]);
      if (avg !== null && min !== null && max !== null && c !== null) stats[k] = [avg, min, max, Math.round(c)];
    }
    return [{ at, first_serial: Math.round(first), last_serial: Math.round(last), n: Math.round(n), stats, latest: isObj(p.latest) ? values(p.latest) : null }];
  });
  // a collector installed before 29-12-2026 sends water only as the latest reading: keep that one in its own minute
  const last = isObj(b.sample) ? points.find((p) => p.last_serial === (b.sample as Obj).serial) : undefined;
  if (last && isObj(sample?.water)) for (const [k, range] of Object.entries(WATER_RANGE)) {
    const v = num((sample.water as Obj)[k], range);
    if (v !== null && !last.stats[k]) last.stats[k] = [v, v, v, 1];
  }
  const alarms = ((b.alarms ?? []) as unknown[]).flatMap((a) => {
    if (!isObj(a)) return [];
    const at = time(a.at, now), message = typeof a.message === 'string' ? a.message.trim().slice(0, 500) : '';
    if (!at || !message) return [];
    const cleared = a.cleared === true || isCleared(message), items = cleared ? [] : normalizeAlarm(message);
    return cleared || items.length ? [{ at, cleared, items }] : [];
  });
  return { machine, source_file, sample, points, alarms };
}

export interface Env { serverKey?: string; email?: string; password?: string; authUrl?: string; anonKey?: string }
export interface Deps { env: Env; rpc: (jwt: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>; fetch?: typeof fetch }

// The Data API takes only a signed login token, so the route signs in as one account that has no device and no person (it can
// read nothing). The token is reused while this server instance lives.
let cached: { jwt: string; until: number } | null = null;
export const forgetLogin = () => { cached = null; };
async function login(d: Deps): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.jwt;
  const { email, password, authUrl, anonKey } = d.env;
  const r = await (d.fetch ?? fetch)(`${authUrl}/auth/v1/token?grant_type=password`, { method: 'POST',
    headers: { apikey: anonKey!, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  const j = (await r.json().catch(() => null)) as { access_token?: string; expires_in?: number } | null;
  if (!r.ok || !j?.access_token) throw new Error('TELEMETRY_LOGIN_FAILED');
  cached = { jwt: j.access_token, until: Date.now() + ((j.expires_in ?? 3600) - 120) * 1000 };
  return cached.jwt;
}

export async function ingest(req: Request, d: Deps): Promise<{ status: number; body: unknown }> {
  const fail = (status: number, error: string) => ({ status, body: { error } });
  const token = req.headers.get('authorization')?.match(/^Bearer\s+([\w.~+/=-]{32,200})$/i)?.[1];
  if (!token) return fail(401, 'BAD_TOKEN');
  const { serverKey, email, password, authUrl, anonKey } = d.env;
  if (!serverKey || !email || !password || !authUrl || !anonKey) return fail(503, 'TELEMETRY_NOT_CONFIGURED');
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(413, 'TOO_LARGE');
  let shaped;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return fail(413, 'TOO_LARGE');
    shaped = shapePayload(JSON.parse(text));
  } catch { return fail(400, 'BAD_PAYLOAD'); }
  try {
    const { data, error } = await d.rpc(await login(d), { p_server_key: serverKey, p_token: token, p: shaped });
    if (!error) return { status: 200, body: data };
    const code = error.message.match(/^(BAD_TOKEN|MACHINE_MISMATCH|TELEMETRY_SERVER_ONLY|TELEMETRY_NOT_CONFIGURED)/)?.[1];
    if (code) return fail(code === 'BAD_TOKEN' ? 401 : code === 'TELEMETRY_NOT_CONFIGURED' ? 503 : 403, code);
    if (/JWT|401/i.test(`${error.code} ${error.message}`)) forgetLogin();
    return fail(502, 'TELEMETRY_FAILED');   // kept by the collector and sent again
  } catch (e) { return fail(502, (e as Error).message === 'TELEMETRY_LOGIN_FAILED' ? 'TELEMETRY_LOGIN_FAILED' : 'TELEMETRY_FAILED'); }
}
