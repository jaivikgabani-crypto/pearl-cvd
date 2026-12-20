import { describe, expect, it } from 'vitest';
import { heightTone, trayAverage } from '../src/lib/heightCheck';

describe('tray outlier check', () => {
  it('needs 3 heights', () => { expect(trayAverage([0.8, 0.7])).toBeNull(); expect(heightTone(0.8, 0.5, null)).toBeNull(); });
  it('a 10x typo is red and does not move the average', () => {
    const hs = [0.78, 0.8, 0.76, 7.8, 0.79];
    const avg = trayAverage(hs)!;
    expect(avg).toBeCloseTo(0.7825, 3);
    expect(heightTone(7.8, 0.5, avg)).toBe('red');
    expect(heightTone(0.8, 0.5, avg)).toBe('green');
  });
  it('lower than start is amber', () => { expect(heightTone(0.7, 0.75, 0.78)).toBe('amber'); });
  it('25-40 % off is amber, over 40 % red', () => {
    expect(heightTone(1.05, 0.5, 0.78)).toBe('amber');   // +35 %
    expect(heightTone(1.2, 0.5, 0.78)).toBe('red');      // +54 %
    expect(heightTone(0.98, 0.5, 0.78)).toBe('green');   // +26 % but only 0.20 mm
  });
});
