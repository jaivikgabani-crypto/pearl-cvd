import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import sandbox from "./scripts/sandbox/config.json";

// The sandbox build (docs/sandbox.md) may only talk to the sandbox database and the staging sign-in: anything else stops it.
if (process.env.NEXT_PUBLIC_SANDBOX === "1"
  && (process.env.NEXT_PUBLIC_DATA_API_URL !== sandbox.dataApiUrl || process.env.NEXT_PUBLIC_SUPABASE_URL !== sandbox.supabaseUrl))
  throw new Error("SANDBOX build refused: the data or sign-in address is not the sandbox one (scripts/sandbox/config.json)");
if (process.env.WRANGLER_CI_OVERRIDE_NAME === "pearl-cvd-sandbox" && process.env.NEXT_PUBLIC_SANDBOX !== "1")
  throw new Error("SANDBOX Worker: set its Cloudflare build command to `npm run cf:build:sandbox`");

// one id per deploy: a phone still running an older copy finds out and reloads (owner 09-12-2026: "app is stuck, not responding to clicks")
// set once here: the build runs this file in several workers, which inherit the value (a fresh Date.now() each would differ)
// Vercel and Cloudflare Workers Builds each give the git commit of the build (owner 13-12-2026: hosting moves to Cloudflare)
process.env.PEARL_BUILD ||= process.env.VERCEL_GIT_COMMIT_SHA || process.env.WORKERS_CI_COMMIT_SHA || `local-${Date.now()}`;
const BUILD = process.env.PEARL_BUILD;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: BUILD, NEXT_PUBLIC_ON_VERCEL: process.env.VERCEL ? '1' : '',
    // Sentry environment for browser events too (VERCEL_ENV is server-only): production / preview / development
    NEXT_PUBLIC_SENTRY_ENV: process.env.NEXT_PUBLIC_SENTRY_ENV || process.env.VERCEL_ENV
      || (process.env.WORKERS_CI_BRANCH ? (process.env.WORKERS_CI_BRANCH === 'main' ? 'production' : 'preview') : 'development') },
  // Every screen is pre-built and loads its data on the phone, so a screen's file only changes with a new version (and SwRegister reloads
  // the app then). Keep the copies fetched ahead of time for a day, not 5 minutes: on weak floor signal, a tap after 5 minutes had to fetch
  // the screen again and did nothing until it came (owner 10-12-2026: installed app "taps do nothing / slow").
  experimental: { staleTimes: { static: 86_400 } },
  // An internal app: never in a search engine (owner 25-12-2026). Files from public/ are served without Next.js, see public/_headers.
  headers: async () => [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }],
};

// Sentry: source maps upload only when SENTRY_AUTH_TOKEN/ORG/PROJECT are set (CI/Vercel); otherwise the build is unchanged.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  release: { name: BUILD },
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
});
