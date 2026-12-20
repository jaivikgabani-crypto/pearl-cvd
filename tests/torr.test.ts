import { describe, expect, it } from 'vitest';
import { leakNumbers, leakRate, parseTorr, torrU } from '../src/lib/sop';

describe('fast Torr entry', () => {
  it('2 digits = 0.00XX, 3 digits = 0.0XXX', () => {
    expect(parseTorr('12')).toBe(0.0012); expect(parseTorr('45')).toBe(0.0045);
    expect(parseTorr('125')).toBe(0.0125); expect(parseTorr('340')).toBe(0.034);
  });
  it('a typed decimal stays', () => { expect(parseTorr('0.0096')).toBe(0.0096); expect(parseTorr('.01')).toBe(0.01); expect(parseTorr('')).toBeNull(); expect(parseTorr('1.2.3')).toBeNull(); });
  it('shows the unit', () => { expect(torrU(0.0012)).toBe('0.0012 Torr'); });
});
describe('leak rate', () => {
  it('3-lap: +0.0030 Torr over the lap total', () => { const n = leakNumbers({ start_torr: 0.0096, laps: [60, 60, 60] }); expect(n.delta).toBe(0.003); expect(n.rate).toBe(0.001); expect(n.timed).toBe(false); });
  it('timed: end - start over the minutes', () => { const n = leakNumbers({ start_torr: 0.0096, end_torr: 0.0126, laps: [], total_s: 1800 }); expect(n.timed).toBe(true); expect(n.rate).toBe(0.0001); });
  it('no time, no rate', () => { expect(leakRate(0.003, 0)).toBeNull(); });
});
