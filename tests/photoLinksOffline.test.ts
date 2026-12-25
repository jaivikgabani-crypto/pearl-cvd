import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/supabase', () => ({ supabase: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } }) }));
import { originalLink } from '../src/lib/photos';

// Sentry PEARL-CVD-C (25-12-2026, /machine): the Wi-Fi dropped while thumbnails loaded; the ask for the original's link failed too,
// nobody caught it ("Failed to fetch") and the thumbnail's onError never ran.
describe('photo links while the network is down', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('the original of a failed thumbnail: no link instead of an error', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    await expect(originalLink('S/a.jpg')).resolves.toBeNull();
  });
  it('gives the link when the server answers', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ urls: { 'S/a.jpg': 'https://x/a' } })));
    await expect(originalLink('S/a.jpg')).resolves.toBe('https://x/a');
  });
  it('no fire-and-forget photoLinks() without a catch', () => {
    const files = (fs.readdirSync('src', { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const bad = files.flatMap((f) => fs.readFileSync(path.join('src', f), 'utf8').split('\n')
      .flatMap((l, i) => (/void photoLinks\(/.test(l) && !/\.catch\(/.test(l) ? [`${f}:${i + 1}`] : [])));
    expect(bad).toEqual([]);
  });
});
