import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: () => ({ rpc }) }));
vi.mock('@/lib/db', () => ({ kvSet: vi.fn(async () => {}), memDrop: vi.fn() }));
import { codeError, isOpen, leftText, lockRecipes, recipesHidden, refreshLock, setLockState, setRecipeOwner, unlockRecipes, VALID_MS, withoutGases } from '@/lib/recipeLock';
import { withoutRecipes, type Floor } from '@/lib/floor';
import { memDrop } from '@/lib/db';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-29T06:00:00Z')); rpc.mockReset(); setRecipeOwner(null); });

describe('the lock on the phone (0193)', () => {
  it('hides only for an Owner, and until they unlock', () => {
    expect(recipesHidden()).toBe(false);   // not an Owner: decided as before
    setRecipeOwner('a'); expect(recipesHidden()).toBe(true);   // not known yet = locked
    setLockState('a', { enrolled: true, until: Date.now() + VALID_MS }); expect(recipesHidden()).toBe(false);
    setRecipeOwner('b'); expect(recipesHidden()).toBe(true);   // another Owner on the same phone
  });
  it('ends after 6 hours by itself and drops the kept copy with the gases', () => {
    setRecipeOwner('c'); setLockState('c', { enrolled: true, until: Date.now() + VALID_MS });
    vi.advanceTimersByTime(VALID_MS - 1000); expect(isOpen('c')).toBe(true);
    vi.advanceTimersByTime(1000); expect(recipesHidden()).toBe(true);
    expect(memDrop).toHaveBeenCalledWith('telemetry_live:c:open');
  });
  it('takes the seconds left from the server, not its clock', async () => {
    rpc.mockResolvedValue({ data: { enrolled: true, seconds_left: 60, unlocked_until: '2000-01-01T00:00:00Z' }, error: null });
    await refreshLock('d'); expect(isOpen('d')).toBe(true); expect(isOpen('d', Date.now() + 61_000)).toBe(false);
  });
  it('a wrong code unlocks nothing; a right one does', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: false, error: 'BAD_CODE', attempts_left: 4 }, error: null });
    expect((await unlockRecipes('e', '000000')).ok).toBe(false); expect(isOpen('e')).toBe(false);
    rpc.mockResolvedValueOnce({ data: { ok: true }, error: null }).mockResolvedValue({ data: null, error: { message: 'offline' } });
    expect((await unlockRecipes('e', '123456')).ok).toBe(true); expect(isOpen('e')).toBe(true);
    expect(rpc).toHaveBeenCalledWith('owner_totp_unlock', { p_code: '123456' });
  });
  it('"Lock now" with no internet hides at once and tells the server later, before asking anything', async () => {
    setLockState('f', { enrolled: true, until: Date.now() + VALID_MS });
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await lockRecipes('f'); expect(isOpen('f')).toBe(false);
    rpc.mockReset(); rpc.mockImplementation(async (fn: string) => ({ data: fn === 'owner_totp_status' ? { enrolled: true, seconds_left: 0 } : { ok: true }, error: null }));
    await refreshLock('f'); expect(rpc.mock.calls.map((c) => c[0])).toEqual(['owner_totp_lock', 'owner_totp_status']);
  });
  it('words', () => {
    expect(leftText(Date.now() + VALID_MS)).toBe('6h 0m left'); expect(leftText(Date.now() + 90_000)).toBe('0h 2m left');
    expect(leftText(Date.now() + VALID_MS, Date.now() - 20_000)).toBe('6h 0m left');
    expect(codeError({ ok: false, error: 'BAD_CODE', attempts_left: 1 })).toBe('That code is not right. 1 try left.');
    expect(codeError({ ok: false, error: 'LOCKED', retry_seconds: 61 })).toBe('Too many wrong codes. Try again in 2 minutes.');
  });
  it('takes the gases out of a reading and the recipe names out of the floor', () => {
    expect(withoutGases([{ h2: 1, ch4: 2, n2: 3, ar: 4 }])).toEqual([{ h2: 1 }]);
    const batch = { id: 'b', recipe: 'R3', recipe_changes: [{ from: 'R1', to: 'R3' }] };
    const f = withoutRecipes({ machines: [{ batch }, { batch: null }], batches: [batch], recipes: [{ id: '1', name: 'R3' }] } as unknown as Floor);
    expect(JSON.stringify(f)).not.toMatch(/R1|R3/);
    expect(batch.recipe).toBe('R3');   // the phone's own copy is not changed
  });
});
