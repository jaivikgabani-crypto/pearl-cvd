// Live telemetry (0187): what the ingest route accepts, how it signs in, and what fills the Reading form.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reactorAlerts } from '../src/lib/command';
import { isCleared, normalizeAlarm } from '../src/lib/alarmRules';
import { deskText, agoText, autofill, healthAlarm, isFresh, isOn, type Live, gasAlerts, gasChecks, inlets, lockedLive } from '../src/lib/telemetry';
import { lockedSeries, lockedSignal, type RunSignal } from '../src/lib/runSignal';
import { forgetLogin, ingest, shapePayload, type Deps } from '../src/lib/telemetryIngest';

const now = Date.parse('2026-12-28T06:00:00Z');
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
const live = (o: Partial<Live> = {}): Live => ({ machine_id: 'm', code: 'PE01', sample_at: ago(2), received_at: ago(1), temperature_c: 973.6, fp_w: 5850.2, rp_w: 108.4,
  pres_chamber_torr: 90.004, pres_plenum_torr: 61.1, tpr270_torr: 0.012, h2: 500, ch4: 25, n2: 0.5, co2: 0, ar: null, rotary_pump: 'ON', valves: null, water: null,
  cda_bar: 5.8, alarms_now: [], recipe: null, ...o });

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
  it('is marked for cooling and compressed air alarms, not for a gas inlet', () => {
    const on = (m: string) => healthAlarm(normalizeAlarm(m));
    for (const m of ['Chamber Water Flow LO,', 'MW Head Temp High', 'CDA Air Pressure LO']) expect(on(m)).toBe(true);
    for (const m of ['CH4 Inlet Pressure LO,', 'No Alarm']) expect(on(m)).toBe(false);
  });
  it('reads on, off or unknown', () => expect([1, 'Open', 'ON', 0, 'Close', 'OFF', '', null, 'n/a'].map(isOn)).toEqual([true, true, true, false, false, false, null, null, null]));
});

describe('LabVIEW alarm text', () => {
  const names = (m: string) => normalizeAlarm(m).map((a) => a.label);
  it('splits names run together without a comma, and keeps the comma inside one name', () => {
    expect(names('Checksum errorMuegge busMW Head IN Water Temp High')).toEqual(['Muegge Bus Checksum Error', 'MW Head IN Water Temp High']);
    expect(names('Checksum errorCommunication, magnetron headMagnetron not permissible')).toEqual(['Checksum Error', 'Magnetron Head Communication', 'Magnetron Not Permissible']);
    expect(names('CH4 Inlet Pressure LO,N2 Inlet Pressure LO,CO2 Inlet Pressure LO,')).toEqual(['CH4 Inlet Pressure LO', 'N2 Inlet Pressure LO', 'CO2 Inlet Pressure LO']);
  });
  it('puts each in its category and marks the stopped-reactor bundle', () => {
    const of = (m: string) => normalizeAlarm(m).map((a) => [a.category, a.utility]);
    expect(of('Chamber Water FLow LowStage Water Flow Low,MW Water Flow Low')).toEqual([['cooling', true], ['cooling', true], ['cooling', true]]);
    expect(of('MW Head Water Temp High,MW CPU OUT Water Temp High,Stage Water Temp High')).toEqual([['cooling', false], ['cooling', false], ['cooling', false]]);
    expect(of('Mains voltage,Setpoint Power Too Low,power supply')).toEqual(Array(3).fill(['microwave', false]));
    expect(of('Chamber Pressure Overshoot,Temperature Low')).toEqual(Array(2).fill(['process', false]));
    expect(of('H2 Act Flow Error,O2 Below Low Alarm Value,Ar Act Flow Error')).toEqual(Array(3).fill(['gas', false]));
    expect(of('CDA Air Low,H2 Inlet Pressure HI,Ar Inlet Pressure LO')).toEqual(Array(3).fill(['utility', true]));
  });
  it('names the lines seen on PE07', () => {
    expect(names('Setpoint Power Is Too Low')).toEqual(['Setpoint Power Too Low']);
    expect(names('Checksum errorWater temperature, power supply')).toEqual(['Checksum Error', 'Water Temperature', 'power supply']);
    expect(names('Checksum errorWater temperature, magnetron headStage OUT Water Temp High,')).toEqual(['Checksum Error', 'Water Temperature', 'Magnetron Head', 'Stage OUT Water Temp High']);
    expect(normalizeAlarm('magnetron head')).toEqual([{ label: 'Magnetron Head', category: 'microwave', utility: false }]);
    expect(names('MW Head Temp High,MW Head IN Water Temp High')).toEqual(['MW Head Temp High', 'MW Head IN Water Temp High']);
  });
  it('keeps an unknown name as Other, once, and never counts "No Alarm"', () => {
    expect(normalizeAlarm('Door open, Door open,Checksum error')).toEqual([{ label: 'Door open', category: 'other', utility: false }, { label: 'Checksum Error', category: 'microwave', utility: false }]);
    expect(normalizeAlarm('No Alarm')).toEqual([]);
    expect(isCleared(' No Alarm')).toBe(true);
  });
});

describe('machine alarms on the desk', () => {
  it('says how long it has been on, or how often it came back', () => {
    const d = { machine_id: 'm', code: 'PE01', category: 'cooling' as const, label: 'x', more: 0, minutes: null, count: 4, window_min: 45 };
    expect(deskText(d)).toBe('4x in 45 min');
    expect(deskText({ ...d, minutes: 18, count: null, more: 2 })).toBe('Active 18 min · +2 more');
  });
  it('is a red alert with an Acknowledge', () => {
    const ack = () => {};
    const [a] = reactorAlerts([], now, { alarms: [{ code: 'PE01', title: 'Cooling · MW Head Water Temp High', sub: 'Active 18 min', ack }] });
    expect(a).toMatchObject({ level: 'red', kind: 'alarm', item: 'PE01', href: '/machine?code=PE01', ack });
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
    expect(s.alarms).toEqual([{ at: '2026-12-28T05:46:22.000Z', cleared: false, items: [{ label: 'CH4 LO', category: 'other', utility: false }] }]);
  });
  it('takes the detected recipe and its set points; an older collector sends neither', () => {
    const b = good();
    Object.assign(b.sample, { detected_recipe_name: ' k1 / m1\u0007', h2_sp: 500, ch4_sp: 25, n2_sp: 1e12, co2_sp: 0 });
    expect(shapePayload(b, now).sample).toMatchObject({ detected_recipe_name: 'k1 / m1', h2_sp: 500, ch4_sp: 25, n2_sp: null, co2_sp: 0, ar_sp: null });
    expect(shapePayload(good(), now).sample).not.toHaveProperty('detected_recipe_name');
    expect(shapePayload(good(), now).sample).not.toHaveProperty('ch4_sp');
    const custom = good(); Object.assign(custom.sample, { ch4_sp: 35 });
    expect(shapePayload(custom, now).sample).toMatchObject({ ch4_sp: 35 });
  });
  it('says each gas as a word and a %, never a number of sccm', () => {
    expect(gasChecks({ gas_check: { ch4: { diff: 4.2, status: 'drift' }, h2: { diff: -0.4, status: 'ok' }, n2: { status: 'off' }, ar: { diff: 0, status: 'ok' }, co2: { diff: -100, status: 'alert' } } }))
      .toMatchObject([{ key: 'h2', text: 'H2 OK -0.4%', tone: 'green' }, { key: 'ch4', text: 'CH4 Drift +4.2%', tone: 'amber' },
        { key: 'co2', text: 'CO2 Alert -100%', tone: 'red' }, { key: 'ar', text: 'Ar OK 0%', tone: 'green' }]);   // N2 is off: no pill
    expect(gasChecks({ gas_check: null })).toEqual([]);
  });
  it('the board tile has alerts only, a flow against a set point of 0 among them', () => {
    const gas_check = { h2: { diff: 0, status: 'ok' as const }, ch4: { diff: 4.2, status: 'drift' as const }, n2: { diff: -16.7, status: 'alert' as const }, co2: { status: 'alert' as const }, ar: { status: 'off' as const } };
    expect(gasAlerts({ gas_check }).map((g) => g.text)).toEqual(['N2 Alert -16.7%', 'CO2 Alert, flowing']);
    expect(gasAlerts({ gas_check: { h2: { diff: 1, status: 'ok' }, ar: { status: 'off' } } })).toEqual([]);
  });
  it('keeps water flows and temperatures per point', () => {
    const b = good();
    (b.points[0].stats as Record<string, number[]>).mw_flow = [4.8, 0.4, 5.1, 30];
    (b.points[0].stats as Record<string, number[]>).mw_head_c = [28, 27, 900, 30];   // out of range: that one is dropped
    expect(shapePayload(b, now).points[0].stats).toEqual({ temperature_c: [970, 969, 971, 30], mw_flow: [4.8, 0.4, 5.1, 30] });
  });
  it('an older collector: its latest water reading goes into its own minute, never over real min / max', () => {
    const old = good(); Object.assign(old.sample, { serial: 30, water: { mw_flow: 5.2, stage_out_c: 31.5 } });
    const s = shapePayload(old, now);
    expect(s.points[0].stats).toMatchObject({ mw_flow: [5.2, 5.2, 5.2, 1], stage_out_c: [31.5, 31.5, 31.5, 1] });
    (old.points[0].stats as Record<string, number[]>).mw_flow = [4.8, 0.4, 5.1, 30];
    expect(shapePayload(old, now).points[0].stats.mw_flow).toEqual([4.8, 0.4, 5.1, 30]);
    Object.assign(old.sample, { serial: 99 });
    expect(shapePayload(old, now).points[0].stats.stage_out_c).toBeUndefined();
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

describe('a locked Owner (31-12-2026): no recipe name and no sensitive gas, H2 stays', () => {
  it('on a live card and board tile', () => {
    const got = lockedLive(live({ detected_recipe: 'm1', gas_check: { h2: { diff: 6, status: 'alert' }, ch4: { status: 'alert' }, n2: { diff: 3, status: 'drift' }, co2: { diff: -75, status: 'alert' }, ar: { status: 'off' } } }));
    expect(got.detected_recipe).toBeNull();
    expect(gasChecks(got).map((g) => g.key)).toEqual(['h2']);
    expect(gasAlerts(got).map((g) => g.text)).toEqual(['H2 Alert +6%']);
    expect([got.temperature_c, got.fp_w, got.pres_chamber_torr, got.h2]).toEqual([973.6, 5850.2, 90.004, 500]);
    expect(lockedLive(live()).gas_check).toBeUndefined();
  });
  it('in the Run Feed and its charts', () => {
    const e = (key: string) => ({ kind: 'fault', key }) as RunSignal['events'][number];
    const s = lockedSignal({ connected: true, hours: null, stage: null, alarms: [], shifts: [], recipes: [{ name: 'm1', from: ago(9), to: ago(0) }], events: ['rp', 'drift_h2', 'drift_ch4', 'drift_n2', 'drift_co2', 'drift_ar'].map(e) });
    expect(s.recipes).toEqual([]);
    expect(s.events.map((x) => x.key)).toEqual(['rp', 'drift_h2']);
    const row = { at: ago(1), recipe: 'm1', stats: { temperature_c: [1, 1, 1, 1], h2_drift: [1, 1, 1, 1], ch4_drift: [1, 1, 1, 1], co2_drift: [1, 1, 1, 1] } } as never;
    const out = lockedSeries({ step: 5, hours: [row], points: [row] });
    for (const r of [...out.hours, ...out.points]) expect([r.recipe, Object.keys(r.stats)]).toEqual([null, ['temperature_c', 'h2_drift']]);
  });
});

describe('heard from the PLC (passive capture)', () => {
  const at = new Date().toISOString();
  const sample = { at, h2: 500, ch4_sp: 35, h2_sp: 500, pres_chamber_sp: 95, pres_plenum_sp: 40, ch4_inlet_psia: 204, ar_inlet_psia: 78, h2_inlet_psia: 38.75, status_bitmask: 0xef30, water: { mw_flow: 12.13 } };
  it('keeps the set points without a recipe name, and the rest beside the water values', () => {
    const s = shapePayload({ v: 1, sample }).sample!;
    expect(s).toMatchObject({ ch4_sp: 35, h2_sp: 500, water: { mw_flow: 12.13, pres_chamber_sp: 95, pres_plenum_sp: 40, ch4_inlet_psia: 204, status_bitmask: 61232 } });
    expect(s).not.toHaveProperty('detected_recipe_name');
    expect(Object.keys(s.water as object).filter((k) => /^(h2|ch4|n2|co2|ar)_sp$/.test(k))).toEqual([]);
  });
  it('marks an inlet out of LabVIEW limits', () => {
    expect(inlets({ water: { h2_inlet_psia: 38.75, ch4_inlet_psia: 204, ar_inlet_psia: 78, n2_inlet_psia: 12 } }).map((g) => [g.name, g.flag])).toEqual([['H2', null], ['CH4', 'HI'], ['N2', 'LO'], ['Ar', 'HI']]);
    expect(inlets({ water: null })).toEqual([]);
  });
  it('fills the set boxes of a reading from the PLC', () => {
    const l = live({ sample_at: at, water: { pres_chamber_sp: 95, pres_plenum_sp: 40 } });
    expect(autofill(l, Date.now(), 'hourly')).toMatchObject({ chamber_set: '95', plenum_set: '40' });
    expect(autofill(live({ sample_at: at }), Date.now(), 'hourly')).not.toHaveProperty('chamber_set');
  });
});
