// The audit fixes of 01-01-2027: shared-phone drafts, numbers that do not read, CSV formulas, zip limits.
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { csvCell, csvText } from '../src/lib/csv';
import { makeZip, readZip, ZIP_TOO_BIG } from '../src/lib/zip';

const mem = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) },
  dispatchEvent: () => true,
});
const d = await import('../src/lib/drafts');
const { adoptOld } = await import('../src/lib/serverDraft');
const { badNumber } = await import('../src/lib/floor');

describe('shared phone', () => {
  it('a form draft is seen only by who typed it', () => {
    vi.useFakeTimers();
    d.setDraftOwner('a'); d.putDraftField('purchase', 'price', '120', ''); vi.advanceTimersByTime(d.DRAFT_DEBOUNCE_MS);
    d.setDraftOwner('b'); expect(d.readDraft('purchase')).toBeNull();
    d.setDraftOwner(null); expect(d.readDraft('purchase')).toBeNull();
    d.setDraftOwner('a'); expect(d.readDraft('purchase')).toEqual({ price: '120' });
    d.setDraftOwner(null); vi.useRealTimers();
  });
  it('an unsent laser backup kept under the old shared key goes to its owner only', () => {
    mem.set('pearl-work:laser:j1', JSON.stringify({ data: {}, at: 1, pid: 'a', sent: false }));
    adoptOld('laser', 'j1', 'b'); expect(mem.has('pearl-work:laser:j1')).toBe(true);
    adoptOld('laser', 'j1', 'a'); expect(mem.has('pearl-work:laser:j1')).toBe(false); expect(mem.has('pearl-work:a:laser:j1')).toBe(true);
  });
});

describe('inputs and files', () => {
  it('finds a number that did not read, however deep', () => {
    expect(badNumber({ a: 1, b: null, c: '2..5', d: [{ e: 0 }] })).toBe(false);
    expect(badNumber({ pieces: [{ height: Number('2..5') }] })).toBe(true);
  });
  it('no CSV cell starts a formula; numbers stay numbers', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('@sum')).toBe('"\'@sum"');
    expect(csvCell(-1.5)).toBe('"-1.5"');
    expect(csvText([['a "b"', null]])).toBe('"a ""b""",""');
  });
  it('unpacks a compressed entry, and stops one that grows past the limit', async () => {
    const plain = new TextEncoder().encode('y'.repeat(5000)); const z = makeZip([{ name: 'b.txt', data: new Uint8Array(deflateRawSync(plain)) }]);
    const v = new DataView(z.buffer, z.byteOffset, z.byteLength); const dir = v.getUint32(z.length - 22 + 16, true);
    v.setUint16(8, 8, true); v.setUint16(dir + 10, 8, true);   // mark the stored bytes as deflated
    expect((await readZip(z))[0].data).toEqual(plain);
    await expect(readZip(z, 100)).rejects.toThrow(ZIP_TOO_BIG);
  });
  it('a zip that opens to more than allowed is refused', async () => {
    const z = makeZip([{ name: 'a.txt', data: 'x'.repeat(2000) }]);
    expect((await readZip(z))[0].data.length).toBe(2000);
    await expect(readZip(z, 1000)).rejects.toThrow(ZIP_TOO_BIG);
  });
});
