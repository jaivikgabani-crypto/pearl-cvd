import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PearlDB, _setDbForTests, db } from '../src/lib/db';
import { _setUploaderForTests, ensurePhotosUploaded, photoState } from '../src/lib/photos';

let n = 0;
const add = (id: string) => db().photos.add({ id, blob: new Blob(['x']), path: `S/${id}.jpg`, status: 'pending', created_at: Date.now(), taken_at: '' });
beforeEach(() => { _setDbForTests(new PearlDB(`ph-${n++}`)); });

describe('ensurePhotosUploaded', () => {
  it('uploads, and marks the photo uploaded', async () => {
    await add('a'); let calls = 0; _setUploaderForTests(async () => { calls++; return true; });
    expect(await ensurePhotosUploaded(['a'])).toBe(true);
    expect((await db().photos.get('a'))?.status).toBe('uploaded'); expect(photoState('a')).toBe('uploaded');
    expect(await ensurePhotosUploaded(['a'])).toBe(true); expect(calls).toBe(1);   // already in the store: not sent again
  });
  it('a failed upload is tried once more; still failing blocks the save', async () => {
    await add('b'); let calls = 0; _setUploaderForTests(async () => ++calls > 1);
    expect(await ensurePhotosUploaded(['b'])).toBe(true); expect(calls).toBe(2);
    await add('c'); _setUploaderForTests(async () => false);
    expect(await ensurePhotosUploaded(['c'])).toBe(false); expect(photoState('c')).toBe('failed');
  });
  it('waits for an upload already running, and a photo of another phone is left to the server', async () => {
    await add('d'); let release!: (v: boolean) => void; let calls = 0;
    _setUploaderForTests(() => { calls++; return new Promise<boolean>((r) => { release = r; }); });
    const first = ensurePhotosUploaded(['d']); await new Promise((r) => setTimeout(r, 10));
    const second = ensurePhotosUploaded(['d']); release(true);
    expect(await first).toBe(true); expect(await second).toBe(true); expect(calls).toBe(1);
    expect(await ensurePhotosUploaded(['unknown'])).toBe(true);
  });
});
