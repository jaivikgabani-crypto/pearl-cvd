import { describe, expect, it } from 'vitest';
import { depositionHours, stoppedSince } from '../src/lib/floor';
import { fmtSec, lapSeconds, leakTargets, shutdownChoices, torr } from '../src/lib/sop';

describe('leak test (owner 19-12-2026)', () => {
  it('sets 3 targets of +0.0010 Torr', () => {
    expect(leakTargets(0.0096).map(([a, b]) => `${torr(a)}→${torr(b)}`)).toEqual(['0.0096→0.0106', '0.0106→0.0116', '0.0116→0.0126']);
  });
  it('lap times come from timestamps (survive a locked phone)', () => {
    expect(lapSeconds({ startTorr: 0.0096, startedAt: 0, laps: [42_000, 87_000, 138_000] })).toEqual([42, 45, 51]);
    expect(fmtSec(138)).toBe('2:18');
  });
});

describe('deposition hours', () => {
  const start = '2026-12-01T00:00:00Z';
  it('sums active methane segments only', () => {
    const c = { start_at: start, shutdown_at: '2026-12-02T00:00:00Z', segments: [
      { seq: 1, start_at: start, end_at: '2026-12-01T10:00:00Z', end_reason: 'stop' as const, note: 'power cut' },
      { seq: 2, start_at: '2026-12-01T12:00:00Z', end_at: '2026-12-02T00:00:00Z', end_reason: 'shutdown' as const, note: null }] };
    expect(depositionHours(c)).toBe(22);
    expect(stoppedSince(c)).toBeNull();
  });
  it('is frozen at shut down and falls back to start → shut down without segments', () => {
    expect(depositionHours({ start_at: start, shutdown_at: '2026-12-01T05:00:00Z' }, Date.parse('2026-12-09T00:00:00Z'))).toBe(5);
  });
  it('an open stop pauses the clock', () => {
    const c = { start_at: start, shutdown_at: null, segments: [{ seq: 1, start_at: start, end_at: '2026-12-01T03:00:00Z', end_reason: 'stop' as const, note: null }] };
    expect(depositionHours(c, Date.parse('2026-12-01T09:00:00Z'))).toBe(3);
    expect(stoppedSince(c)).toBe('2026-12-01T03:00:00Z');
  });
});

describe('after shut down: resume only under 40 h (owner 21-12-2026)', () => {
  it('39.9 h offers Resume and Make Result', () => { expect(shutdownChoices(39.9)).toEqual(['resume', 'result']); });
  it('40.0 h offers only Make Result', () => { expect(shutdownChoices(40)).toEqual(['result']); });
  it('150 h offers only Make Result', () => { expect(shutdownChoices(150)).toEqual(['result']); });
});
