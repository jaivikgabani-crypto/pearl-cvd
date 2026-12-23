#!/usr/bin/env bash
# Cloudflare's deploy command for `main` (docs/cloudflare-setup.md section 5): the data Worker first, then the app.
# The data Worker keeps no state and answers old and new app versions alike, so this order is always safe.
# Stops at the first error; the app then stays on its previous version.  --dry-run: check both, upload nothing.
set -euo pipefail
: "${NEXT_PUBLIC_DATA_API_URL:?missing: it is a build variable of the pearl-cvd Worker (Settings -> Build)}"
# Cloudflare's build machine sets WRANGLER_CI_OVERRIDE_NAME=pearl-cvd, which beats the name in the config: on 22-12-2026 the data Worker was
# deployed over the app that way. It must be off for the data Worker only (tests/cfRelease.test.ts); the app keeps it.
env -u WRANGLER_CI_OVERRIDE_NAME -u WRANGLER_CI_MATCH_TAG npx wrangler deploy --config workers/db/wrangler.jsonc --var "NEXT_PUBLIC_DATA_API_URL:$NEXT_PUBLIC_DATA_API_URL" "$@"
if [ "${1:-}" = --dry-run ]; then npx wrangler deploy --dry-run; else npx opennextjs-cloudflare deploy; fi
