import { describe, expect, it } from 'vitest';
import { depositionHours, withMoved } from '@/lib/floor';
import { badPause, hoursIfMoved, pausesOf } from '@/lib/pauseEdit';

const at = (h: number) => new Date(Date.UTC(2026, 11, 1) + h * 3_600_000).toISOString();
const seg = (seq: number, a: number, b: number | null, end_reason: 'stop' | 'shutdown' | null = 'stop') => ({ seq, start_at: at(a), end_at: b === null ? null : at(b), end_reason, note: null });
// paused at 10, resumed at 12, paused at 20, resumed at 21, running
const c = { start_at: at(0), shutdown_at: null, segments: [seg(1, 0, 10), seg(2, 12, 20), seg(3, 21, null, null)] };
const now = Date.parse(at(30));

describe('edit of pause and resume times (0195)', () => {
  it('lists every pause with its resume', () => {
    expect(pausesOf(c)).toEqual([{ seq: 1, from: at(0), pausedAt: at(10), resumedAt: at(12) }, { seq: 2, from: at(12), pausedAt: at(20), resumedAt: at(21) }]);
    expect(pausesOf({ segments: [seg(1, 0, 5)] })[0].resumedAt).toBeNull();
  });
  it('moves one time and the hours with it', () => {
    expect(depositionHours(c, now)).toBe(27);
    expect(hoursIfMoved(c, 1, 'pause_at', at(9), now)).toBe(26);
    expect(hoursIfMoved(c, 1, 'resume_at', at(11), now)).toBe(28);
    expect(withMoved(c, 9, 'pause_at', at(1))).toBe(c);
    expect(c.segments[0].end_at).toBe(at(10));   // nothing changed in place
  });
  it('keeps the server limits', () => {
    expect(badPause(c, 1, 'pause_at', at(0), now)).toMatch(/methane start/);
    expect(badPause(c, 2, 'pause_at', at(12), now)).toMatch(/was resumed/);
    expect(badPause(c, 1, 'pause_at', at(12), now)).toMatch(/before methane was resumed/);
    expect(badPause(c, 1, 'resume_at', at(10), now)).toMatch(/after the pause/);
    expect(badPause(c, 1, 'resume_at', at(20), now)).toMatch(/next pause/);
    expect(badPause(c, 2, 'resume_at', at(31), now)).toMatch(/future/);
    expect(badPause({ ...c, shutdown_at: at(25) }, 2, 'resume_at', at(26), now)).toMatch(/shut down/);
    expect(badPause({ start_at: at(0), segments: [seg(1, 0, 5)] }, 1, 'resume_at', at(6), now)).toMatch(/not resumed/);
    expect(badPause(c, 1, 'pause_at', at(9), now)).toBeNull();
    expect(badPause(c, 2, 'resume_at', at(22), now)).toBeNull();
  });
});
