// Shared Sentry options (client, server, edge). Off unless a DSN is set; release = git SHA (NEXT_PUBLIC_BUILD, see next.config.ts).
// Traces: 100% in local dev (to verify), 20% elsewhere (free tier). Errors are kept (the nightly loop ranks them by users affected). Override with env if needed.
export const sentryOptions = (dsn: string | undefined) => ({
  dsn,
  enabled: Boolean(dsn),
  release: process.env.NEXT_PUBLIC_BUILD,
  environment: process.env.NEXT_PUBLIC_SENTRY_ENV ?? process.env.VERCEL_ENV ?? 'development',
  tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? (process.env.NODE_ENV === 'development' ? 1 : 0.2)),
  sampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_ERROR_SAMPLE_RATE ?? 1),
  sendDefaultPii: false,
  // logs are on by default in SDK v11 (Sentry.logger.*)
});
