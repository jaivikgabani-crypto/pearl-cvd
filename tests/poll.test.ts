// poll(): a screen nobody touches stops refreshing after 10 minutes (owner 13-12-2026: let Neon sleep), the first touch refreshes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const handlers: Record<string, (() => void)[]> = {};
const on = (e: string, f: () => void) => { (handlers[e] ??= []).push(f); };
const off = (e: string, f: () => void) => { handlers[e] = (handlers[e] ?? []).filter((x) => x !== f); };
const fire = (e: string) => (handlers[e] ?? []).forEach((f) => f());

beforeEach(() => {
  vi.useFakeTimers(); vi.resetModules();
  Object.assign(globalThis, { document: { hidden: false, addEventListener: on, removeEventListener: off },
    window: { addEventListener: on, removeEventListener: off } });
});
afterEach(() => { vi.useRealTimers(); for (const k of Object.keys(handlers)) delete handlers[k]; });

describe('poll', () => {
  it('stops after 10 idle minutes and every screen refreshes on the first touch', async () => {
    const { poll } = await import('../src/lib/shared');
    const a = vi.fn(), b = vi.fn();
    poll(a, 60_000); poll(b, 60_000);
    vi.advanceTimersByTime(10 * 60_000); expect(a).toHaveBeenCalledTimes(10);
    vi.advanceTimersByTime(30 * 60_000); expect(a).toHaveBeenCalledTimes(10);   // idle: no calls
    fire('pointerdown'); expect(a).toHaveBeenCalledTimes(11); expect(b).toHaveBeenCalledTimes(11);
    vi.advanceTimersByTime(60_000); expect(a).toHaveBeenCalledTimes(12);
  });
  it('evenIdle keeps going (waiting saves keep retrying)', async () => {
    const { poll } = await import('../src/lib/shared');
    const f = vi.fn(); const stop = poll(f, 30_000, true);
    vi.advanceTimersByTime(60 * 60_000); expect(f).toHaveBeenCalledTimes(120);
    stop(); vi.advanceTimersByTime(60_000); expect(f).toHaveBeenCalledTimes(120);
  });
});
