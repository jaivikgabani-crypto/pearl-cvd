// Server errors to Sentry without the Sentry SDK (owner 14-12-2026: the SDK's server part was 409 KB, 14% of the app,
// next to the free plan's 3 MB limit). Phones keep the full SDK (instrumentation-client.ts); this sends one plain
// Sentry "envelope" per server error, the format the SDK itself uses. Off without a DSN; never throws.
type Ctx = { routerKind?: string; routePath?: string; routeType?: string };
type Req = { path?: string; method?: string };

export function sentryEnvelope(dsn: string, err: unknown, req: Req, ctx: Ctx, release?: string, environment?: string) {
  const m = /^https:\/\/([^@]+)@([^/]+)\/(\d+)$/.exec(dsn.trim()); if (!m) return null;
  const [, key, host, project] = m;
  const e = err instanceof Error ? err : new Error(String(err));
  const eventId = crypto.randomUUID().replace(/-/g, '');
  const frames = (e.stack ?? '').split('\n').slice(1, 30).map((l) => ({ function: l.trim().replace(/^at\s+/, '').slice(0, 200) })).reverse();
  const event = {
    event_id: eventId, timestamp: Date.now() / 1000, platform: 'javascript', level: 'error', logger: 'server',
    release, environment, server_name: 'cloudflare-worker',
    exception: { values: [{ type: e.name, value: e.message.slice(0, 2000), stacktrace: frames.length ? { frames } : undefined }] },
    request: { url: req.path, method: req.method },
    tags: { runtime: 'server', route: ctx.routePath ?? '', route_type: ctx.routeType ?? '', router: ctx.routerKind ?? '' },
  };
  const body = `${JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn })}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}`;
  return { url: `https://${host}/api/${project}/envelope/?sentry_key=${key}&sentry_version=7`, body, eventId };
}

// The app has no server actions: a POST to a page comes from outside (bots via Cloudflare) and fails in Next's action
// decoding, not in our code (Sentry PEARL-CVD-D/E, 16-12-2026). API routes (routeType 'route') still report.
export const foreignPost = (req: Req, ctx: Ctx) => (req.method ?? 'GET').toUpperCase() === 'POST' && (ctx.routeType === 'render' || ctx.routeType === 'action');

export async function reportServerError(err: unknown, req: Req, ctx: Ctx) {
  if (foreignPost(req, ctx)) return;
  const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN; if (!dsn) return;
  const env = sentryEnvelope(dsn, err, req, ctx, process.env.NEXT_PUBLIC_BUILD, process.env.NEXT_PUBLIC_SENTRY_ENV ?? 'production');
  if (!env) return;
  try { await fetch(env.url, { method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, body: env.body }); } catch { /* never break the request */ }
}
