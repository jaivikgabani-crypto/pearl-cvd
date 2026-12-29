import { describe, expect, it } from 'vitest';
import { bandOf, bigChange, byShiftGroup, dateShown, type FeedEntry, filtered, isAlert, isOkay, mergeDefects, minorTrim, observed, shiftOf, shiftSummary, span, splitRemark, storyArc } from '../src/lib/runFeed';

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

describe('filters, strips, summary, arc', () => {
  const at = (h: number) => ist(`2026-12-24T${String(h).padStart(2, '0')}:00:00`);
  const list = [e('start', at(8), { type: 'start', quiet: false }), e('r1', at(9), { vals: { temp: 905, power: 3200 } }), e('r2', at(10), { vals: { temp: 912, power: 3200 }, photos: [1, 2] }),
    e('d1', at(11), { type: 'defect', quiet: false, defects: [{ label: 'Dots', n: 2, serious: false }] }), e('d2', at(12), { type: 'defect', quiet: false, defects: [{ label: 'Crack', n: 1, serious: true }], plan: { t: 'Shut after 6 h', go: false } }),
    e('ch', at(13), { quiet: false, changes: [{ k: 'power', from: 3200, to: 3700 }], plan: { t: 'Continue running', go: true } }), e('lk', at(7), { type: 'leak', quiet: false, badges: [{ t: 'Pass', tone: 'green' }] }), e('sp', at(14), { type: 'stop', quiet: false })];
  const ids = (l: FeedEntry[]) => l.map((x) => x.id);
  it('Key events is the whole feed, Alerts only what went wrong (0200)', () => {
    expect(filtered(list, 'key')).toBe(list);
    expect(ids(filtered(list, 'alerts'))).toEqual(['d1', 'd2', 'sp']);
    expect(isAlert(list[5])).toBe(false);
    expect(isAlert(e('x', at(9), { type: 'leak', badges: [{ t: 'Fail', tone: 'red' }] }))).toBe(true);
  });
  it('Notes & photos opens a shift digest and keeps what was written or shot', () => {
    const digest = e('dg', at(20), { type: 'digest', folded: [e('a', at(9)), e('b', at(10), { photos: [1] }), e('c', at(11), { lines: [{ t: 'edge is fine', tone: 'quote' }] })] });
    expect(ids(filtered([digest, e('n', at(12), { lines: [{ t: 'note', tone: 'quote' }] }), e('q', at(13))], 'notes'))).toEqual(['c', 'b', 'n']);
  });
  it('the date stands under the first dot of a factory day and under the last one', () => {
    const on = (...t: string[]) => dateShown(t.map((x) => ({ at: ist(x) })));
    expect(on('2026-12-14T16:55:00', '2026-12-14T18:00:00', '2026-12-14T23:59:00', '2026-12-15T00:01:00', '2026-12-15T02:00:00', '2026-12-15T05:00:00')).toEqual([true, false, false, true, false, true]);
    expect(on('2026-12-14T10:00:00')).toEqual([true]); expect(on()).toEqual([]);
  });
  it('shift summary', () => { const s = shiftSummary(list); expect([s.readings, s.temp, s.changes, s.stops, s.photos]).toEqual([3, '905–912', 1, 1, 2]); expect(s.defects.map((d) => d.label)).toEqual(['Crack', 'Dots']); });
  it('arc: oldest first, same kind in one shift on one dot, a passed leak test is no milestone', () => {
    const a = storyArc(list); expect(a.map((m) => [m.kind, m.n, m.bad])).toEqual([['start', 1, false], ['defect', 2, true], ['change', 1, false], ['stop', 1, true]]);
    expect(a[1].id).toBe('d2'); expect(a.reduce((s, m) => s + m.gap, 0)).toBeCloseTo(1);
  });
  it('a change counts from more than 10 %, or on / off (owner 25-12-2026)', () => {
    const c = (from: number, to: number) => bigChange({ from, to });
    expect([c(3200, 3250), c(100, 110), c(0.5, 0.55), c(100, 90), c(0, 0)]).toEqual([false, false, false, false, false]);
    expect([c(100, 111), c(100, 89), c(0, 2), c(2, 0), c(3200, 3700)]).toEqual([true, true, true, true, true]);
  });
  it('a small trim is no dot', () => {
    const trim = e('tr', at(15), { quiet: false, changes: [{ k: 'power', from: 3200, to: 3250 }], plan: { t: 'Continue running', go: true } }); const l = [...list, trim];
    expect(minorTrim(trim)).toBe(true); expect(trim.quiet).toBe(false); expect(storyArc(l).map((m) => m.id)).toEqual(storyArc(list).map((m) => m.id));
    // with something else to look at it is shown, but still no "Changed" dot
    const plan = { ...trim, plan: { t: 'Shut after 6 h', go: false } }; expect(minorTrim(plan)).toBe(false); expect(storyArc([plan])[0].kind).toBe('plan'); expect(minorTrim({ ...trim, defects: [{ label: 'Dots', n: 1, serious: false }] })).toBe(false);
    // one big change among small ones: the reading counts
    expect(minorTrim({ ...trim, changes: [...trim.changes, { k: 'n2', from: 0, to: 1 }] })).toBe(false);
  });
  it('span', () => { expect(span([null, undefined])).toBeNull(); expect(span([3200, 3200])).toBe('3200'); });
});
