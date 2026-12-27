// The browser part of Sentry the app uses, by name: importing '@sentry/nextjs' as a whole keeps every export (tracing, profiling, feedback…)
// in the download. Always load it lazily: `import('@/lib/sentryClient')`.
export { captureException, captureMessage, flush, init, makeBrowserOfflineTransport, makeFetchTransport, replayIntegration } from '@sentry/nextjs';
