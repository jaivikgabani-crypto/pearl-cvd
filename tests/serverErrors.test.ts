// Server errors to Sentry without the SDK (owner 14-12-2026): the envelope must match Sentry's ingest format.
import { describe, expect, it } from 'vitest';
import { sentryEnvelope } from '../src/lib/serverErrors';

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
