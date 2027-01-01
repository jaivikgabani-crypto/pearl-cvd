// The log in the Run Feed (0200, 0208): its words, what is shown and what is a blip, the alerts badge, the chart series.
import { describe, expect, it } from 'vitest';
import { type FeedEntry, filtered } from '../src/lib/runFeed';
import { plcParams, pointsOf, type Series, stretches } from '../src/lib/plcSeries';
import { chartsFor, edgeRows } from '../src/components/floor/FeedDetail';
import { nearest } from '../src/components/floor/ScrubChart';
import { buildFeed, eventText, health, type RunSignal, type SignalEvent, stepGroups } from '../src/lib/runSignal';

const ist = (s: string) => new Date(`${s}+05:30`).toISOString();
const e = (id: string, at: string, x: Partial<FeedEntry> = {}): FeedEntry => ({ id, at, type: 'reading', by: 'Ravi', lines: [], changes: [], photos: [], quiet: true, ...x });
const ev = (kind: SignalEvent['kind'], key: string, at: string, x: Partial<SignalEvent> = {}): SignalEvent => ({ kind, key, at, end: at, from: null, to: null, peak: null, raw: null, ...x });
const signal = (x: Partial<RunSignal> = {}): RunSignal => ({ connected: true, hours: null, stage: 'growth', events: [], alarms: [], shifts: [], ...x });
const feed = (human: FeedEntry[], s: RunSignal | null, x: { running?: boolean; now?: string } = {}) =>
  buildFeed({ human, signal: s, now: Date.parse(x.now ?? ist('2026-12-25T12:00:00')), running: x.running ?? true, endAt: null });

describe('words for a signal', () => {
  it('a trip and a ramp-down are told apart', () => {
    expect(eventText(ev('plasma', 'off_trip', ist('2026-12-24T10:00:00'))).badge).toEqual({ t: 'Sudden / DB trip', tone: 'red' });
    expect(eventText(ev('plasma', 'off_ramp', ist('2026-12-24T10:00:00'))).alert).toBe(false);
  });
  it('a drift says % only, unless the raw value came', () => {
    const d = ev('fault', 'drift_ch4', ist('2026-12-24T10:00:00'), { end: ist('2026-12-24T10:05:00'), peak: 11.1 });
    expect(eventText(d).line).toBe('+11.1% from its set point · 5 min');
    expect(eventText({ ...d, raw: 27.8 }).line).toContain('27.8 sccm');
  });
  it('a step says from and to', () => expect(eventText(ev('step', 'fp', ist('2026-12-24T10:00:00'), { from: 5000, to: 5300 })).line).toBe('5000 → 5300 W'));
});

describe('the feed', () => {
  it('keeps every reading as its own card with only its own photos', () => {
    const human = [e('a', ist('2026-12-24T09:00:00'), { photos: [1] }), e('b', ist('2026-12-24T10:00:00'), { photos: [2] })];
    const out = feed(human, null);
    expect(out.map((x) => [x.id, x.photos])).toEqual([['a', [1]], ['b', [2]]]);
  });
  it('signed steps with photos are never put together', () => {
    const s = (id: string, photos: number[]) => e(id, ist('2026-12-24T09:00:00'), { type: 'stage', quiet: false, photos });
    expect(feed([s('a', [1]), s('b', [2])], null)).toHaveLength(2);
    expect(feed([s('a', []), s('b', [])], null)).toHaveLength(1);
  });
  it('puts the log’s trip onto the shut-down a person wrote, not a second card', () => {
    const out = feed([e('shutdown', ist('2026-12-24T10:10:00'), { type: 'shutdown', quiet: false })], signal({ events: [ev('plasma', 'off_trip', ist('2026-12-24T10:00:00'))] }), { running: false });
    expect(out.map((x) => x.id)).toEqual(['shutdown']);
    expect(out[0].alert).toBe(true);
    expect(out[0].badges?.[0].t).toBe('Sudden / DB trip');
  });
  it('a fault shows only when it lasted 5 minutes, with its peak and whether it came back', () => {
    const f = (min: number, at: string) => ev('fault', 'rp', ist(at), { end: new Date(Date.parse(ist(at)) + min * 60_000).toISOString(), peak: 260, from: 100 });
    const out = feed([], signal({ events: [f(2, '2026-12-24T09:00:00'), f(7, '2026-12-24T10:00:00'), f(9, '2026-12-25T11:50:00')] }));
    expect(out.map((x) => [x.badges?.[0].t, x.lines[0].t])).toEqual([['Recovered', 'Peak 260 W (usual 100 W) · 7 min'], ['Ongoing', 'Peak 260 W (usual 100 W) · 9 min']]);
  });
  it('a LabVIEW alarm under 5 minutes is left out; a vacuum one is not', () => {
    const a = (label: string, min: number) => ({ at: ist('2026-12-24T09:00:00'), end: new Date(Date.parse(ist('2026-12-24T09:00:00')) + min * 60_000).toISOString(), labels: [label] });
    expect(feed([], signal({ alarms: [a('CDA Air Low', 2)] }))).toEqual([]);
    expect(feed([], signal({ alarms: [a('CDA Air Low', 6)] }))[0].badges?.[0].t).toBe('Recovered');
    expect(feed([], signal({ alarms: [a('Vacuum lost', 1)] }))).toHaveLength(1);
  });
  it('a move that goes back within two hours is one excursion, with peak and duration', () => {
    const step = (at: string, from: number, to: number, key = 'temp') => ev('step', key, ist(at), { from, to });
    const out = feed([], signal({ events: [step('2026-12-24T09:00:00', 950, 990), step('2026-12-24T09:40:00', 990, 952)] }));
    expect(out.map((x) => [x.tag, x.alert, x.lines[0].t])).toEqual([['Temp excursion', true, 'Peak 990 °C (from 950) · 40 min']]);
    // the database saw it come back by itself
    expect(feed([], signal({ events: [ev('step', 'temp', ist('2026-12-24T09:00:00'), { end: ist('2026-12-24T09:08:00'), from: 950, to: 950, peak: 990 })] })).map((x) => x.tag)).toEqual(['Temp excursion']);
    // gone for good: a change, not an alert; a fifth of the pressure: a loss
    expect(feed([], signal({ events: [step('2026-12-24T09:00:00', 950, 990)] }))[0]).toMatchObject({ tag: 'Temp changed', alert: false });
    expect(feed([], signal({ events: [step('2026-12-24T09:00:00', 100, 60, 'pres')] }))[0]).toMatchObject({ tag: 'Pressure loss', alert: true });
  });
  it('the growth after a Treatment Run says so; the chamber opening after the end is the unload', () => {
    const s = signal({ events: [ev('treatment', 'on', ist('2026-12-24T09:00:00')), ev('growth', 'on', ist('2026-12-24T11:00:00')), ev('chamber', 'open', ist('2026-12-24T20:00:00'))] });
    const out = buildFeed({ human: [], signal: s, now: Date.parse(ist('2026-12-25T12:00:00')), running: false, endAt: ist('2026-12-24T18:00:00') });
    expect(out.map((x) => x.tag)).toEqual(['Treatment Run started', 'Treatment → Growth', 'Unloaded · chamber opened']);
  });
  it('the alerts badge: clean, or how many alerts and defects', () => {
    expect(health([])).toEqual({ ok: true, text: 'Clean run' });
    const s = signal({ events: [ev('plasma', 'off_trip', ist('2026-12-24T10:00:00'))] });
    expect(health(feed([e('d', ist('2026-12-24T11:00:00'), { type: 'defect' })], s, { running: false }))).toEqual({ ok: false, text: '1 alert · 1 defect' });
  });
});

describe('chart series', () => {
  const s: Series = { step: 5, hours: [{ at: ist('2026-12-22T10:00:00'), stats: { fp_w: [5000, 4900, 5100, 60], ch4: [25, 24, 26, 60] } }], points: [{ at: ist('2026-12-24T10:00:00'), stats: { fp_w: [5200, 5200, 5200, 1] } }] };
  it('an hour is a band at its middle, then the minutes', () => {
    const p = pointsOf(s, 'fp_w'); expect(p.map((x) => [x.hour, x.avg, x.min, x.max])).toEqual([[true, 5000, 4900, 5100], [false, 5200, 5200, 5200]]);
    expect(p[0].at).toBe(ist('2026-12-22T10:30:00'));
    expect(stretches(p)).toHaveLength(2);
  });
  it('a locked phone lists no gas curve', () => {
    expect(plcParams(s, true).map((x) => x.key)).toEqual(['fp_w']);
    expect(plcParams(s, false).map((x) => x.key)).toEqual(['fp_w', 'ch4']);
  });
});

describe('Run Feed v2 (0201)', () => {
  const step = (key: string, at: string, from: number, to: number) => ev('step', key, at, { from, to });
  const down = [step('temp', ist('2026-12-24T09:01:00'), 990, 907), step('pres', ist('2026-12-24T09:02:00'), 100, 85.5), step('fp', ist('2026-12-24T09:02:00'), 7900, 6851)];
  it('temperature, pressure and power that move together are one card', () => {
    const out = feed([], signal({ events: down }), { running: false }).filter((x) => x.type === 'episode');
    expect(out.map((x) => x.tag)).toEqual(['Temp −83 °C · Pressure −14.5 Torr · Power −1049 W'.replaceAll('−', '-')]);
    expect(out[0].lines).toHaveLength(3);
  });
  it('steps further apart than 2 minutes stay apart', () => {
    expect(stepGroups([down[0], step('fp', ist('2026-12-24T09:30:00'), 7900, 6851)])).toHaveLength(2);
  });
  it('a shut-down takes the log’s ramp-down, plasma off and the steps of the ramp', () => {
    const human = [e('shutdown', ist('2026-12-24T09:02:00'), { type: 'shutdown', quiet: false, lines: [{ t: 'height reached', tone: 'quote' }] })];
    const out = feed(human, signal({ events: [...down, ev('plasma', 'off_ramp', ist('2026-12-24T10:55:00'), { peak: 115 })] }), { running: false });
    expect(out.map((x) => x.id)).toEqual(['shutdown']);
    const c = out.find((x) => x.id === 'shutdown')!;
    expect(c.plc?.map((p) => p.t)).toEqual(['Ramp-down started', 'Plasma off']);
    expect(c.span).toEqual({ from: ist('2026-12-24T09:00:00'), to: ist('2026-12-24T10:55:00') });
    expect(c.lines).toHaveLength(4);
  });
  it('a start takes the chamber closing, the plasma and the CH4 the log saw', () => {
    const human = [e('start', ist('2026-12-24T14:00:00'), { type: 'start', quiet: false })];
    const out = feed(human, signal({ events: [ev('chamber', 'closed', ist('2026-12-24T09:00:00'), { from: 700, to: 20 }), ev('plasma', 'on', ist('2026-12-24T11:20:00')), ev('growth', 'on', ist('2026-12-24T14:05:00'))] }));
    expect(out.map((x) => x.id)).toEqual(['start']);
    expect(out[0].plc?.map((p) => p.t)).toEqual(['Chamber closed · vacuum', 'Plasma ignited', 'Growth started']);
  });
  it('the Treatment Run has its own start and end cards', () => {
    const out = feed([], signal({ events: [ev('treatment', 'on', ist('2026-12-24T09:00:00')), ev('treatment', 'off', ist('2026-12-24T11:00:00'))] }));
    expect(out.filter((x) => x.type === 'milestone').map((x) => x.tag)).toEqual(['Treatment Run started', 'Treatment Run ended']);
  });
  it('a gas’s own flow is only in the details for an unlocked Owner', () => {
    expect(chartsFor(false).flatMap((c) => c.keys)).not.toContain('ch4');
    expect(chartsFor(false).flatMap((c) => c.keys)).not.toContain('h2');
    expect(chartsFor(false).flatMap((c) => c.keys)).toContain('ch4_drift');
    expect(chartsFor(true).flatMap((c) => c.keys)).toContain('ch4');
  });
  it('start → end: the readings at those two moments, never an average around them; a counted move as the log counted it', () => {
    const at = (s: string, fp: number) => ({ at: ist(s), stats: { fp_w: [fp, fp, fp, 1] as [number, number, number, number], ch4: [25, 25, 25, 1] as [number, number, number, number] } });
    const s = { step: 1, hours: [], points: [at('2026-12-24T08:30:00', 9999), at('2026-12-24T09:01:00', 7900), at('2026-12-24T10:59:00', 1200), at('2026-12-24T11:30:00', 9)] };
    const span = { from: ist('2026-12-24T09:00:00'), to: ist('2026-12-24T11:00:00') };
    expect(edgeRows(s, span, false)).toEqual([{ key: 'fp_w', label: 'Power (FP)', unit: 'W', before: 7900, after: 1200 }]);
    expect(edgeRows(s, span, false, [{ k: 'fp', from: 3450, to: 2401 }])[0]).toMatchObject({ before: 3450, after: 2401 });
  });
  it('the hairline reads the nearest reading, and nothing where the log was silent', () => {
    const pts = [{ t: 0, v: 1 }, { t: 60_000, v: 2 }];
    expect(nearest(pts, 50_000)?.v).toBe(2);
    expect(nearest(pts, 30 * 60_000)).toBeNull();
    expect(nearest([{ t: 0, v: 5, hour: true }], 30 * 60_000)?.v).toBe(5);
  });
  it('a card says the recipe the machine named then; without one it says nothing', () => {
    const named = signal({ recipes: [{ name: 'Main Run', from: ist('2026-12-24T08:00:00'), to: ist('2026-12-24T12:00:00') }] });
    expect(feed([e('a', ist('2026-12-24T10:00:00'), { quiet: false, type: 'start' })], named).find((x) => x.id === 'a')?.recipes).toEqual(['Main Run']);
    expect(feed([e('a', ist('2026-12-23T10:00:00'), { quiet: false, type: 'start' })], named).find((x) => x.id === 'a')?.recipes).toBeUndefined();
  });
});
