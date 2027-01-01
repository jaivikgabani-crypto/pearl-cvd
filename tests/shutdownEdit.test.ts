import { describe, expect, it } from 'vitest';
import { badShutdown, hoursIfShutAt } from '@/lib/shutdownEdit';

const at = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 3_600_000).toISOString();
const seg = (seq: number, a: number, b: number, end_reason: 'stop' | 'shutdown') => ({ seq, start_at: at(a), end_at: at(b), end_reason, note: null });
// 30 h: stopped at hour 10, resumed at hour 12, shut down at hour 30
const c = { start_at: at(0), shutdown_at: at(30), segments: [seg(1, 0, 10, 'stop'), seg(2, 12, 30, 'shutdown')] };

describe('edit of the shut-down time (0189)', () => {
  it('moves only the shut-down stretch', () => { expect(hoursIfShutAt(c, at(28))).toBe(26); expect(hoursIfShutAt(c, at(31))).toBe(29); });
  it('works for a cycle without segments', () => { expect(hoursIfShutAt({ start_at: at(0), shutdown_at: at(30) }, at(20))).toBe(20); });
  it('keeps the server limits', () => {
    const now = Date.parse(at(31));
    expect(badShutdown(c, at(-1), now)).toMatch(/methane start/);
    expect(badShutdown(c, at(11), now)).toMatch(/last Resume/);
    expect(badShutdown({ start_at: at(0), shutdown_at: at(30), segments: [seg(1, 0, 10, 'stop')] }, at(9), now)).toMatch(/last pause/);
    expect(badShutdown(c, at(32), now)).toMatch(/future/);
    expect(badShutdown(c, at(20), now)).toBeNull();
  });
});
