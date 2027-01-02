import { describe, expect, it } from 'vitest';
import { bandOf, byShiftGroup, type FeedEntry, feedCounts, filtered, isAlert, isOkay, mergeDefects, metricText, observed, readingMetrics, shiftOf, paramChips, splitRemark } from '../src/lib/runFeed';

const e = (id: string, at: string, x: Partial<FeedEntry> = {}): FeedEntry => ({ id, at, type: 'reading', by: 'Ravi', lines: [], changes: [], photos: [], quiet: true, ...x });
const ist = (s: string) => new Date(`${s}+05:30`).toISOString();

describe('shiftOf (Day 08:00–20:00, Night 20:00–08:00 IST)', () => {
  it('edges', () => {
    expect(shiftOf(ist('2026-12-24T07:59:00')).key).toBe('2026-12-23-night');
    expect(shiftOf(ist('2026-12-24T08:00:00')).key).toBe('2026-12-24-day');
    expect(shiftOf(ist('2026-12-24T19:59:00')).key).toBe('2026-12-24-day');
    expect(shiftOf(ist('2026-12-24T20:00:00')).key).toBe('2026-12-24-night');
  });
  it('after midnight belongs to the evening before; the start is right', () => {
    const s = shiftOf(ist('2026-12-25T02:30:00')); expect(s.key).toBe('2026-12-24-night'); expect(new Date(s.from).toISOString()).toBe(ist('2026-12-24T20:00:00'));
  });
  it('groups keep the order', () => {
    const g = byShiftGroup([e('c', ist('2026-12-25T01:00:00')), e('b', ist('2026-12-24T21:00:00')), e('a', ist('2026-12-24T19:00:00'))]);
    expect(g.map((x) => [x.key, x.e.map((y) => y.id).join('')])).toEqual([['2026-12-24-night', 'cb'], ['2026-12-24-day', 'a']]);
  });
});

describe('what is worth showing', () => {
  it('okay words', () => { for (const t of ['Okay', 'ok', 'OK.', 'pcs ok', 'All good', null, '']) expect(isOkay(t)).toBe(true); for (const t of ['okay but one piece moved', '2 pcs dots', 'Edge pieces, watch']) expect(isOkay(t)).toBe(false); });
  it('a made remark becomes chips, other words stay', () => {
    expect(splitRemark('2 pcs dots · 1 pcs crack · arcing · watch the edge')).toEqual({ defects: [{ label: 'Dots', n: 2, serious: false }, { label: 'Crack', n: 1, serious: true }], events: ['Arcing'], rest: 'watch the edge' });
    expect(splitRemark('pcs ok')).toEqual({ defects: [], events: [], rest: null });
    const old = splitRemark('5 pcs dots & 2 pcs crack'); expect(old.defects.map((d) => [d.label, d.n])).toEqual([['Dots', 5], ['Crack', 2]]); expect(old.rest).toBe('5 pcs dots & 2 pcs crack');
  });
  it('a free-text observation names defects, "no dots" does not', () => {
    expect(observed('02 pc have dots').defects.map((d) => [d.label, d.n])).toEqual([['Dots', 2]]); expect(observed('Plasma flicker, 01 pc dull').events).toEqual(['Plasma unstable']);
    expect(observed('No dots, no crack seen').defects).toEqual([]); expect(observed(null)).toEqual({ defects: [], events: [] });
    expect(mergeDefects([{ label: 'Dots', n: 2, serious: false }], [{ label: 'Dots', n: null, serious: false }])).toEqual([{ label: 'Dots', n: 2, serious: false }]);
  });
  it('outside the usual (10th–90th) by a step', () => {
    const hist = Array.from({ length: 11 }, (_, i) => ({ id: String(i), taken_at: '', temp: 900 + i })); const b = bandOf(hist);
    expect(b('temp', 925, 5)).toEqual({ out: 'high', band: '901–909' }); expect(b('temp', 912, 5).out).toBeNull(); expect(b('temp', 890, 5).out).toBe('low');
    expect(bandOf([])('temp', 2000, 5)).toEqual({ out: null });
  });
});

describe('filters and counts', () => {
  const at = (h: number) => ist(`2026-12-24T${String(h).padStart(2, '0')}:00:00`);
  const list = [e('start', at(8), { type: 'start', quiet: false }), e('r1', at(9)), e('d1', at(11), { type: 'defect', quiet: false, defects: [{ label: 'Dots', n: 2, serious: false }] }),
    e('ch', at(13), { quiet: false, changes: [{ k: 'power', from: 3200, to: 3700 }] }), e('rc', at(13), { type: 'recipe' }), e('lk', at(7), { type: 'leak', badges: [{ t: 'Pass', tone: 'green' }] }), e('sp', at(14), { type: 'stop' }),
    e('tr', at(15), { type: 'episode', alert: true })];
  const ids = (l: FeedEntry[]) => l.map((x) => x.id);
  it('All, Readings, Alerts & defects, Changes', () => {
    expect(filtered(list, 'all')).toBe(list);
    expect(ids(filtered(list, 'readings'))).toEqual(['r1', 'ch']);
    expect(ids(filtered(list, 'alerts'))).toEqual(['d1', 'sp', 'tr']);
    expect(ids(filtered(list, 'changes'))).toEqual(['ch', 'rc']);
    expect(isAlert(e('x', at(9), { type: 'leak', badges: [{ t: 'Fail', tone: 'red' }] }))).toBe(true);
  });
  it('the launcher counts edits, alerts and defects apart', () => expect(feedCounts(list)).toEqual({ edits: 2, alerts: 2, defects: 1 }));
  it('a reading line: each value with its change since the reading before', () => {
    const m = readingMetrics([{ k: 'temp', v: 893 }, { k: 'power', v: 7980 }, { k: 'chamber', v: 105 }, { k: 'h2', v: 500 }], [{ k: 'temp', v: 890 }, { k: 'power', v: 7980 }]);
    expect(m.map(metricText)).toEqual(['893 °C (+3)', '7980 W', '105 Torr']);
  });
  it('a set point and its actual are one chip, actual of set', () => {
    const word: Record<string, string> = { temp: 'Temp', ref_power: 'Reflected power', chamber_set: 'Chamber set', chamber: 'Chamber act.', plenum_set: 'Plenum set', plenum: 'Plenum act.' };
    const out = paramChips([{ k: 'temp', v: 940 }, { k: 'ref_power', v: 0 }, { k: 'chamber_set', v: 100 }, { k: 'chamber', v: 98 }, { k: 'plenum_set', v: 60 }], (k) => word[k], (k) => (k === 'temp' ? '°C' : k === 'ref_power' ? 'W' : ''));
    expect(out.map((c) => c.text)).toEqual(['Temp 940 °C', 'Refl 0 W', 'Chamber 98 / 100', 'Plenum — / 60']);
    expect(out[2].keys).toEqual(['chamber', 'chamber_set']);
  });
});
