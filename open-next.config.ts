// OpenNext adapter settings for Cloudflare Workers (see wrangler.jsonc, docs/cloudflare-setup.md).
// Every screen is pre-built, so the pre-built pages are read straight from the Worker's static files: no extra
// storage service to pay for or set up, and less CPU per request (the free plan allows 10 ms).
import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
