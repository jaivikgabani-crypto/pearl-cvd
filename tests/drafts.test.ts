import { beforeEach, describe, expect, it, vi } from 'vitest';

// node has no localStorage / window: a small stand-in
const mem = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  dispatchEvent: () => true,
});
const d = await import('../src/lib/drafts');

beforeEach(() => { mem.clear(); vi.useFakeTimers(); });

describe('form drafts', () => {
  it('keeps changed fields after the debounce, drops a field back at its starting value', () => {
    d.putDraftField('batch:new', 'notes', 'hello', '');
    expect(d.readDraft('batch:new')).toBeNull();                 // not written before the debounce
    vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    expect(d.readDraft('batch:new')).toEqual({ notes: 'hello' });
    d.putDraftField('batch:new', 'photos', [{ id: 'p1' }], []);
    d.putDraftField('batch:new', 'notes', '', '');               // back to empty
    vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    expect(d.readDraft('batch:new')).toEqual({ photos: [{ id: 'p1' }] });
    expect(d.hasDraft('batch:new')).toBe(true);
  });
  it('clears on save / Discard, and forgets a draft older than a day', () => {
    d.putDraftField('endcycle:c1', 'remark', 'x', ''); vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    d.clearDraft('endcycle:c1');
    expect(d.readDraft('endcycle:c1')).toBeNull();
    d.putDraftField('endcycle:c2', 'remark', 'y', ''); vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    expect(d.readDraft('endcycle:c2', Date.now() + d.DRAFT_MAX_AGE_MS + 1)).toBeNull();
  });
  it('a form left at its starting values leaves no draft', () => {
    d.putDraftField('oldstock', 'f', { a: 1 }, { a: 1 }); vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    expect(d.hasDraft('oldstock')).toBe(false);
  });
});
