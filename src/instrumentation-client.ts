import * as Sentry from '@sentry/nextjs';
import { sentryOptions } from '@/lib/sentry';

// offline transport: errors on a phone without signal are stored and sent when it is back online (floor phones go offline often)
Sentry.init({ ...sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN), transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport) });

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
