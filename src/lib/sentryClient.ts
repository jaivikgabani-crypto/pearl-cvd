// Only the Sentry pieces the browser uses. Lazy-imported (instrumentation-client, SwRegister, global-error) instead of
// import('@sentry/nextjs'), whose whole namespace also pulled Feedback etc. into the lazy chunk (weekly-speed 21-12-2026).
export { init, replayIntegration, makeBrowserOfflineTransport, makeFetchTransport, captureMessage, captureException } from '@sentry/nextjs';
