import { describe, expect, it } from 'vitest';
import { awayTooLong, SHARED_AWAY_MS } from '../src/lib/session';

describe('shared phone asks who is using it after being away', () => {
  const now = 1_000_000_000;
  it('asks again on a shared phone after the away time', () => { expect(awayTooLong(true, now - SHARED_AWAY_MS - 1, now)).toBe(true); });
  it('keeps the person when back within the away time', () => { expect(awayTooLong(true, now - 60_000, now)).toBe(false); });
  it('never on a personal phone', () => { expect(awayTooLong(false, now - 10 * SHARED_AWAY_MS, now)).toBe(false); });
  it('not when never seen before (first open)', () => { expect(awayTooLong(true, 0, now)).toBe(false); });
});
