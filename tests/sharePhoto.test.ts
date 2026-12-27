import { afterEach, describe, expect, it, vi } from 'vitest';
import { mayRunFeed } from '@/lib/runFeed';
import { photoBytes, photoFile, sendPhotos, sharesFiles, uniqueNames } from '@/lib/sharePhoto';

afterEach(() => { vi.unstubAllGlobals(); });
const jpg = new Blob(['abc'], { type: 'image/jpeg' });
const phone = (share: (d: ShareData) => Promise<void>, coarse = true, can = true) => {
  vi.stubGlobal('navigator', { share, canShare: () => can }); vi.stubGlobal('matchMedia', () => ({ matches: coarse })); };
const page = () => { const a = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
  vi.stubGlobal('document', { createElement: () => a, body: { append: vi.fn() } }); vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }); return a; };
const err = (name: string) => Object.assign(new Error(name), { name });

describe('share or download a photo', () => {
  it('the file has a name a person can read and the type of the picture', () => {
    const f = photoFile(jpg, 'PE07 Reading 9:05 am'); expect([f.name, f.type]).toEqual(['PE07-Reading-9-05-am.jpg', 'image/jpeg']);
    expect(photoFile(new Blob(['x'], { type: 'image/png' }), 'a').name).toBe('a.png');
    expect(photoFile(new Blob(['x'], { type: 'application/octet-stream' }), '··').type).toBe('image/jpeg'); expect(photoFile(jpg, '··').name).toBe('photo.jpg');
  });
  it('a phone shares; a computer, an old browser and one that cannot share files download', () => {
    const s = async () => {}; phone(s); expect(sharesFiles()).toBe(true); phone(s, false); expect(sharesFiles()).toBe(false); phone(s, true, false); expect(sharesFiles()).toBe(false);
    vi.stubGlobal('navigator', {}); expect(sharesFiles()).toBe(false);
  });
  it('the picture alone goes to the share sheet', async () => {
    const share = vi.fn(async () => {}); phone(share); const f = photoFile(jpg, 'a'); expect(await sendPhotos([f])).toBe('done'); expect(share).toHaveBeenCalledWith({ files: [f] });
  });
  it('several pictures go together in one message; more than the phone takes is said, never cut', async () => {
    const share = vi.fn(async () => {}); phone(share); const f = uniqueNames([photoFile(jpg, 'PE07 Reading 9:05'), photoFile(jpg, 'PE07 Reading 9:05'), photoFile(jpg, 'b')]);
    expect(f.map((x) => x.name)).toEqual(['PE07-Reading-9-05.jpg', 'PE07-Reading-9-05-2.jpg', 'b.jpg']); expect(f[1].size).toBe(3);
    expect(await sendPhotos(f)).toBe('done'); expect(share).toHaveBeenCalledOnce(); expect(share).toHaveBeenCalledWith({ files: f });
    phone(share, true, false); expect(await sendPhotos(f, true)).toBe('many'); expect(share).toHaveBeenCalledOnce();
  });
  it('a computer saves every picture, one after the other', async () => {
    vi.useFakeTimers(); const a = page(); expect(await sendPhotos([photoFile(jpg, 'a'), photoFile(jpg, 'b'), photoFile(jpg, 'c')], false)).toBe('done');
    expect(a.click).toHaveBeenCalledTimes(1); vi.advanceTimersByTime(600); expect(a.click).toHaveBeenCalledTimes(3); vi.useRealTimers();
  });
  it('closing the sheet does nothing more; a late sheet asks for a new tap; any other fault downloads', async () => {
    const a = page(); const f = photoFile(jpg, 'a');
    phone(async () => { throw err('AbortError'); }); expect(await sendPhotos([f])).toBe('done'); phone(async () => { throw err('NotAllowedError'); }); expect(await sendPhotos([f])).toBe('again'); expect(a.click).not.toHaveBeenCalled();
    phone(async () => { throw err('DataError'); }); expect(await sendPhotos([f])).toBe('done'); expect(a.click).toHaveBeenCalledOnce(); expect(a.download).toBe('a.jpg');
  });
  it('a kept copy the browser refuses is asked for anew; an error page is never a photo', async () => {
    const get = vi.fn().mockRejectedValueOnce(new TypeError('cors')).mockResolvedValueOnce(new Response(jpg)); vi.stubGlobal('fetch', get);
    expect((await photoBytes('u'))?.size).toBe(3); expect(get.mock.calls.map((c) => c[1].cache)).toEqual(['default', 'no-store']);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 }))); expect(await photoBytes('u')).toBeNull();
  });
});
it('Run Feed is for the CVD floor, Admin and Owner', () => {
  expect(['operator', 'supervisor', 'admin'].every((r) => mayRunFeed(r, false))).toBe(true); expect(['laser', 'polish', 'viewer', null].some((r) => mayRunFeed(r, false))).toBe(false); expect(mayRunFeed('viewer', true)).toBe(true);
});
