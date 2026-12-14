// Server side: no Sentry SDK (409 KB); errors are sent by src/lib/serverErrors.ts (owner 14-12-2026). Phones keep the SDK.
import { reportServerError } from '@/lib/serverErrors';

export async function register() {}

export async function onRequestError(err: unknown, request: { path?: string; method?: string }, context: { routerKind?: string; routePath?: string; routeType?: string }) {
  await reportServerError(err, request, context);
}
