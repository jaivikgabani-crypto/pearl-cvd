#!/usr/bin/env bash
# Cloudflare's deploy command for `main` (docs/cloudflare-setup.md section 5): the data Worker first, then the app.
# The data Worker keeps no state and answers old and new app versions alike, so this order is always safe.
# Stops at the first error; the app then stays on its previous version.  --dry-run: check both, upload nothing.
set -euo pipefail
: "${NEXT_PUBLIC_DATA_API_URL:?missing: it is a build variable of the pearl-cvd Worker (Settings -> Build)}"
npx wrangler deploy --config workers/db/wrangler.jsonc --var "NEXT_PUBLIC_DATA_API_URL:$NEXT_PUBLIC_DATA_API_URL" "$@"
if [ "${1:-}" = --dry-run ]; then npx wrangler deploy --dry-run; else npx opennextjs-cloudflare deploy; fi
