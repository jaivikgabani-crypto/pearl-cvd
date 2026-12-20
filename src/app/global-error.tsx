'use client';
// Last-resort error screen for the App Router; reports the render error to Sentry (loaded only now, so normal pages stay light).
import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { void import('@/lib/sentryClient').then((Sentry) => Sentry.captureException(error)); }, [error]);
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center text-slate-900">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="text-slate-600">Your saved entries are safe on this phone. Try again.</p>
        <button onClick={() => reset()} className="h-12 rounded-xl bg-slate-900 px-6 font-semibold text-white">Try again</button>
      </body>
    </html>
  );
}
