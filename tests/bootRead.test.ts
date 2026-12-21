import { describe, expect, it, vi } from 'vitest';
import { within } from '../src/lib/session';

describe('start-up reads are bounded (iPhone Home Screen app stuck on Loading…)', () => {
  it('a storage read that never answers gives the fallback', async () => {
    vi.useFakeTimers();
    const r = within(new Promise<string>(() => {}), 2500, 'none'); vi.advanceTimersByTime(2500);
    await expect(r).resolves.toBe('none'); vi.useRealTimers();
  });
  it('a failing read gives the fallback; an answer in time is kept', async () => {
    await expect(within(Promise.reject(new Error('IDB closed')), 2500, 'none')).resolves.toBe('none');
    await expect(within(Promise.resolve('boot'), 2500, 'none')).resolves.toBe('boot');
  });
});
