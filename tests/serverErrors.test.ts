// Server errors to Sentry without the SDK (owner 14-12-2026): the envelope must match Sentry's ingest format.
import { describe, expect, it } from 'vitest';
import { foreignPost, sentryEnvelope } from '../src/lib/serverErrors';

describe('sentryEnvelope', () => {
  it('builds the ingest URL and a 3-line envelope', () => {
    const e = sentryEnvelope('https://abc123@o42.ingest.sentry.io/77', new TypeError('boom'), { path: '/api/photos', method: 'POST' }, { routePath: '/api/photos', routeType: 'route' }, 'sha1', 'production')!;
    expect(e.url).toBe('https://o42.ingest.sentry.io/api/77/envelope/?sentry_key=abc123&sentry_version=7');
    const [head, item, ev] = e.body.split('\n').map((l) => JSON.parse(l));
    expect(head.event_id).toBe(e.eventId); expect(item.type).toBe('event');
    expect(ev.exception.values[0]).toMatchObject({ type: 'TypeError', value: 'boom' });
    expect(ev).toMatchObject({ level: 'error', release: 'sha1', request: { url: '/api/photos', method: 'POST' }, tags: { route: '/api/photos' } });
  });
  it('ignores a bad DSN', () => { expect(sentryEnvelope('nope', new Error('x'), {}, {})).toBeNull(); });
});

// Sentry PEARL-CVD-D / PEARL-CVD-E (16-12-2026): POSTs to "/" from outside (Cloudflare IP) were read as server actions;
// the app has none, so React's decode failed ("a3.then is not a function", "Connection closed.") and was reported.
describe('foreignPost', () => {
  it('a POST to a page is not ours', () => {
    expect(foreignPost({ method: 'POST', path: '/' }, { routeType: 'action' })).toBe(true);
    expect(foreignPost({ method: 'POST', path: '/' }, { routeType: 'render' })).toBe(true);
  });
  it('a POST to an API route and a page GET are ours', () => {
    expect(foreignPost({ method: 'POST', path: '/api/photos' }, { routeType: 'route' })).toBe(false);
    expect(foreignPost({ method: 'GET', path: '/' }, { routeType: 'render' })).toBe(false);
  });
});
