import { describe, expect, it } from 'vitest';
import { depositionHours } from '../src/lib/floor';
import { clock, hoursReceipt, istShort, LOCK_MS, lockFresh } from '../src/lib/timeLock';

const t = (s: string) => Date.parse(`2026-12-${s}+05:30`);
const seg = (seq: number, from: string, to: string | null, note: string | null = null) => ({ seq, start_at: new Date(t(from)).toISOString(), end_at: to ? new Date(t(to)).toISOString() : null, end_reason: to ? 'stop' as const : null, note });

describe('time lock (owner 24-12-2026)', () => {
  it('a tick is good for 9 minutes; no tick is never good', () => {
    expect(lockFresh(null)).toBe(false); expect(lockFresh(1000, 1000 + LOCK_MS)).toBe(true); expect(lockFresh(1000, 1001 + LOCK_MS)).toBe(false);
  });
  it('the clock is the factory clock (IST), day after midnight', () => {
    expect(clock(Date.parse('2026-12-18T17:15:00Z'))).toBe('10:45 PM · 18 Dec 2026'); expect(clock(Date.parse('2026-12-18T18:35:00Z'))).toBe('12:05 AM · 19 Dec 2026');
    expect(istShort(Date.parse('2026-12-18T17:15:00Z'))).toBe('18 Dec 22:45');
  });
});
describe('running-hours receipt', () => {
  it('one run: started → shut down', () => {
    const r = hoursReceipt({ start_at: new Date(t('18T22:45:00')).toISOString() }, t('20T04:15:00'));
    expect(r.parts).toHaveLength(1); expect(r.parts[0].stopH).toBeNull(); expect(r.total).toBeCloseTo(29.5);
  });
  it('resumed twice: every stretch, the stops between are not counted, and the total is the one shown everywhere else', () => {
    const c = { start_at: new Date(t('18T08:00:00')).toISOString(), segments: [seg(1, '18T08:00:00', '18T18:00:00', 'Power cut'), seg(2, '18T20:30:00', '19T06:00:00'), seg(3, '19T07:00:00', null)] };
    const r = hoursReceipt(c, t('19T09:30:00'));
    expect(r.parts.map((p) => p.h)).toEqual([10, 9.5, 2.5]); expect(r.parts.map((p) => p.stopH)).toEqual([2.5, 1, null]); expect(r.parts[0].note).toBe('Power cut');
    expect(r.total).toBeCloseTo(22); expect(r.total).toBeCloseTo(depositionHours(c, t('19T09:30:00'))!); expect(r.end).toBe(t('19T09:30:00'));
  });
  it('a shut-down time typed before the last stretch began never counts below zero', () => {
    const c = { start_at: new Date(t('18T08:00:00')).toISOString(), segments: [seg(1, '18T08:00:00', '18T18:00:00'), seg(2, '18T20:00:00', null)] };
    const r = hoursReceipt(c, t('18T19:00:00')); expect(r.parts[1].h).toBe(0); expect(r.total).toBeCloseTo(10);
  });
});
