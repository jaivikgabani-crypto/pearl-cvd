#!/usr/bin/env bash
# Nightly Kodllin → Pearl CVD top-up during the parallel run.
# 1) read-only download of Kodllin data (no photos) into a fresh folder, 2) re-runnable import into the live database, 3) short summary.
# Owner 14-12-2026: the live data is on Neon; this runs nightly in GitHub Actions (.github/workflows/kodllin-topup.yml) with
# DATABASE_URL = the Neon database and KODLLIN_TOKEN from the repository secrets. Supabase's tables are the frozen fallback
# since the switch (13-12-2026), so without DATABASE_URL this stops instead of writing there.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${DATABASE_URL:-}" ]; then echo "STOP: DATABASE_URL (the Neon database) is not set. The live data is on Neon; Supabase's copy is frozen."; exit 3; fi
export NODE_USE_ENV_PROXY=1 KODLLIN_TOKEN="${KODLLIN_TOKEN:-proxy-injected}"
OUT="${TOPUP_DIR:-/tmp/kodllin-topup-$(date +%Y%m%d-%H%M)}"
mkdir -p "$OUT"
echo "== download Kodllin data → $OUT"
BACKUP_RAW="$OUT" SKIP_PHOTOS=1 node --no-warnings scripts/kodllin/backup.mjs run | tail -n 25
if grep -q '"STOP' "$OUT/_summary.json" 2>/dev/null || [ ! -f "$OUT/_summary.json" ]; then echo "DOWNLOAD FAILED (Kodllin token expired?)"; exit 2; fi
echo "== import into Pearl CVD (Neon)"
node --no-warnings scripts/kodllin_import.mjs "$OUT" | tail -n 40
echo "== done"
