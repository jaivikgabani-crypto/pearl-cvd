// Sentry in the browser, loaded lazily: it stays out of the first-load JS (+71 kB if imported here; floor phones are slow)
// and is only fetched when a DSN is set. Errors in the first moments before it loads are not captured; server errors always are.
// Offline transport: errors on a phone without signal are stored and sent when it is back online.
import { sentryOptions } from '@/lib/sentry';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && typeof window !== 'undefined') {
  const load = () => void import('@/lib/sentryClient').then((Sentry) =>
    Sentry.init({
      ...sentryOptions(dsn),
      transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
      // Session Replay only for sessions that hit an error; all text and inputs masked (PINs, weights)
      integrations: [Sentry.replayIntegration({ maskAllText: true, maskAllInputs: true, blockAllMedia: true })],
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 1,
    }));
  if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 4000 }); else setTimeout(load, 2000);
}
