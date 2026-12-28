// Live telemetry (0187): what the ingest route accepts, how it signs in, and what fills the Reading form.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactorAlerts } from '../src/lib/command';
import { activeAlarms, agoText, autofill, healthAlarm, isFresh, isOn, type Live } from '../src/lib/telemetry';
import { forgetLogin, ingest, shapePayload, type Deps } from '../src/lib/telemetryIngest';

const now = Date.parse('2026-12-28T06:00:00Z');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const live = (o: Partial<Live> = {}): Live => ({ machine_id: 'm', code: 'PE01', sample_at: ago(2), received_at: ago(1), temperature_c: 973.6, fp_w: 5850.2, rp_w: 108.4,
  pres_chamber_torr: 90.004, pres_plenum_torr: 61.1, tpr270_torr: 0.012, h2: 500, ch4: 25, n2: 0.5, co2: 0, ar: null, rotary_pump: 'ON', valves: null, water: null,
  cda_bar: 5.8, active_alarm: null, alarm_at: null, alarms: [], ...o });

describe('reading form auto-fill', () => {
  it('fills the form in its own units: Power in W, not kW', () =>
    expect(autofill(live(), now, 'hourly')).toEqual({ temp: '974', power: '5850', ref_power: '108', chamber: '90', plenum: '61.1', h2: '500' }));
  it('adds the vacuum in mTorr before a start only, and only when it is a vacuum', () => {
    expect(autofill(live(), now, 'pre_process').m_torr).toBe('12');
    expect(autofill(live({ tpr270_torr: 740 }), now, 'pre_process').m_torr).toBeUndefined();
  });
  it('fills nothing from stale, missing or alarm-only data', () => {
    expect(autofill(live({ sample_at: ago(10) }), now, 'hourly')).toEqual({});
    expect(autofill(live({ sample_at: null }), now, 'hourly')).toEqual({});
    expect(autofill(undefined, now, 'hourly')).toEqual({});
    expect(isFresh(live({ sample_at: ago(9) }), now)).toBe(true);
  });
  it('leaves a box alone when the machine sent no value', () => expect(autofill(live({ h2: null }), now, 'hourly')).not.toHaveProperty('h2'));
  it('says how old', () => expect([agoText(0), agoText(5), agoText(125), agoText(4000)]).toEqual(['just now', '5 min ago', '2 h ago', '2 days ago']));
});

describe('health section and valves', () => {
  it('is marked for water, temperature and air alarms, not for a gas inlet', () => {
    for (const m of ['Chamber Water Flow LO,', 'MW Head Temp HI', 'CDA Air Pressure LO']) expect(healthAlarm(m)).toBe(true);
    for (const m of ['CH4 Inlet Pressure LO,', null]) expect(healthAlarm(m)).toBe(false);
  });
  it('reads on, off or unknown', () => expect([1, 'Open', 'ON', 0, 'Close', 'OFF', '', null, 'n/a'].map(isOn)).toEqual([true, true, true, false, false, false, null, null, null]));
});

describe('machine alarms on the desk', () => {
  it('only alarms still on, from a PC heard in the last day, as a red alert', () => {
    const on = activeAlarms([live({ active_alarm: 'CH4 Inlet Pressure LO,N2 Inlet Pressure LO,', alarm_at: ago(30) }), live({ code: 'PE02' }),
      live({ code: 'PE03', active_alarm: 'x', alarm_at: ago(3000), received_at: ago(2000) })], now);
    expect(on.map((a) => a.code)).toEqual(['PE01']);
    const [a] = reactorAlerts([], now, { alarms: on });
    expect(a).toMatchObject({ level: 'red', kind: 'alarm', title: 'PE01 machine alarm', href: '/machine?code=PE01' });
    expect(a.sub).toContain('CH4 Inlet Pressure LO, N2 Inlet Pressure LO · ');
  });
});

const good = () => ({ v: 1, machine: 'PE01', source_file: 'PE01_run', sample: { at: ago(1), temperature_c: 970, fp_w: 5850, h2: 1e12, valves: { V1: 1, 'bad key!': 2 } },
  points: [{ at: ago(2), first_serial: 1, last_serial: 30, n: 30, stats: { temperature_c: [970, 969, 971, 30], evil: [1, 1, 1, 1], fp_w: [1, 2] }, latest: { fp_w: 5850 } }],
  alarms: [{ at: '2026-12-28T11:16:22+05:30', message: ' CH4 LO, ', cleared: false }] });

describe('ingest payload', () => {
  it('keeps what is in range and blanks the rest', () => {
    const s = shapePayload(good(), now);
    expect(s.sample).toMatchObject({ temperature_c: 970, fp_w: 5850, h2: null, valves: { V1: 1 } });
    expect(s.points[0].stats).toEqual({ temperature_c: [970, 969, 971, 30] });
    expect(s.alarms).toEqual([{ at: '2026-12-28T05:46:22.000Z', message: 'CH4 LO,', cleared: false }]);
  });
  it('drops times without a zone, from the future or years old', () => {
    const b = good(); b.sample.at = '2026-12-28T05:59:00'; b.points[0].at = ago(-60); b.alarms[0].at = '2020-01-01T00:00:00Z';
    expect(shapePayload(b, now)).toMatchObject({ sample: null, points: [], alarms: [] });
  });
  it('refuses a shape that can never be stored', () => {
    for (const b of [null, [], { v: 2 }, { v: 1, points: {} }, { v: 1, points: Array(501).fill({}) }, { v: 1, sample: 'x' }]) expect(() => shapePayload(b, now)).toThrow(/BAD_PAYLOAD/);
  });
});

describe('ingest route', () => {
  const env = { serverKey: 'k'.repeat(40), email: 'a@b.c', password: 'p', authUrl: 'https://auth', anonKey: 'anon' };
  const req = (body: unknown, token = 't'.repeat(64)) => new Request('https://app/api/telemetry/ingest', { method: 'POST',
    headers: { authorization: `Bearer ${token}` }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const deps = (error: { message: string } | null = null) => {
    const login = vi.fn(async () => Response.json({ access_token: 'jwt', expires_in: 3600 }));
    const rpc = vi.fn(async () => ({ data: error ? null : { ok: true }, error }));
    return { env, rpc, fetch: login as unknown as typeof fetch, login } satisfies Deps & { login: unknown };
  };
  beforeEach(() => forgetLogin());

  it('signs in once and passes both keys to one rpc', async () => {
    const d = deps();
    expect((await ingest(req(good()), d)).status).toBe(200); await ingest(req(good()), d);
    expect(d.login).toHaveBeenCalledTimes(1);
    expect(d.rpc).toHaveBeenCalledWith('jwt', expect.objectContaining({ p_server_key: env.serverKey, p_token: 't'.repeat(64) }));
  });
  it('says what is wrong, so the collector knows whether to keep or drop', async () => {
    expect((await ingest(req(good(), 'short'), deps())).status).toBe(401);
    expect((await ingest(req(good()), { ...deps(), env: { ...env, serverKey: undefined } })).status).toBe(503);
    expect((await ingest(req('{nope'), deps())).status).toBe(400);
    expect((await ingest(req('x'.repeat(700_000)), deps())).status).toBe(413);
    expect((await ingest(req(good()), deps({ message: 'BAD_TOKEN' }))).status).toBe(401);
    expect((await ingest(req(good()), deps({ message: 'MACHINE_MISMATCH (this token belongs to PE02)' }))).status).toBe(403);
    expect(await ingest(req(good()), deps({ message: 'connection reset' }))).toEqual({ status: 502, body: { error: 'TELEMETRY_FAILED' } });
  });
});
