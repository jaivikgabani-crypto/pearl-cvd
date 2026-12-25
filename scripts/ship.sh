#!/usr/bin/env bash
# Ship the current branch to the live app, fail-fast (owner 14-12-2026: "minutes, not 15-minute retry loops").
#   bash scripts/ship.sh            preflight + merge into main + push + wait for the live deploy (max 8 min) + verify
#   bash scripts/ship.sh --check    only the preflight (changes nothing)
#   bash scripts/ship.sh --verify   only wait for / verify the deploy of origin/main
# Order it enforces: migrations applied first (Actions -> "Apply migrations to Neon"), then code. Any failure stops at
# once with the exact error, its exit code and the way back. It never retries a merge, push or build.
# Cloudflare build status: CF_ACCOUNT (default below) + CF_EMAIL with the API key injected by the session proxy,
# or CLOUDFLARE_API_TOKEN. Without either, it checks the live /api/version only.
set -uo pipefail
CF_ACCOUNT=${CF_ACCOUNT:-290182ecfce075f3df4af1e975407160}; WORKER_TAG=${WORKER_TAG:-49437af5321244948f0b2b9eb2dff20b}
LIVE=${LIVE:-https://app.pearllgd.com}; MAX_MIN=${MAX_MIN:-8}
die() { local code=$1; shift; echo "STOP ($code): $*" >&2; exit "$code"; }
run() { echo "+ $*"; "$@"; local c=$?; [ $c -eq 0 ] || die $c "'$*' failed (exit $c)"; }
cf() { if [ -n "${CLOUDFLARE_API_TOKEN:-}" ]; then curl -sS -m 20 -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4$1";
       else curl -sS -m 20 -H "X-Auth-Email: $CF_EMAIL" -H "X-Auth-Key: ${CF_KEY:-proxy-injected}" "https://api.cloudflare.com/client/v4$1"; fi; }
app_change() { git diff --name-only "$1" "$2" | grep -qvE '^(docs/|\.loop/|supabase/|tests/|e2e/|\.github/|test-data/|screenshots/|\.claude/|scripts/kodllin/|scripts/oneoff/)|\.md$'; }

preflight() {
  [ -z "$(git status --porcelain)" ] || { git status --short; die 3 "uncommitted changes: commit or stash them first"; }
  run git fetch -q origin main
  local br; br=$(git rev-parse --abbrev-ref HEAD)
  git merge-base --is-ancestor origin/main HEAD || die 4 "$br is behind main: run 'git rebase origin/main' (or merge), fix conflicts, test, then ship again"
  # new migration files in this change must already be on Neon (applied first, then code)
  local mig; mig=$(git diff --name-only --diff-filter=A origin/main HEAD -- supabase/migrations)
  if [ -n "$mig" ] && [ "${MIGRATED:-}" != 1 ]; then
    echo "$mig"; die 5 "new migrations above: apply them first (Actions -> Apply migrations to Neon: dry run, then run), then ship with MIGRATED=1"
  fi
  run node --no-warnings scripts/db_apply.mjs --check
  run npm run -s typecheck
  run npm test --silent
  echo "OK: preflight passed for $br ($(git rev-parse --short HEAD))"
}

# /api/db must be answered by the data Worker next to Neon (workers/db). A note, not a failure: without it the app's own route answers, only slower.
db_check() {
  local out; out=$(curl -sS -m 10 -D - "$LIVE/api/db/ping" 2>/dev/null | tr -d '\r')
  case "$out" in
    *pearl-cvd-db*) echo "OK: the data Worker answers /api/db (placement: $(sed -n 's/^cf-placement: *//Ip' <<<"$out" | grep . || echo 'not reported'))" ;;
    *) echo "note: /api/db is still answered by the app, not the data Worker next to Neon: set the deploy command once (docs/cloudflare-setup.md section 5)" ;;
  esac
}

# the live site itself: /api/version must name this commit (a few seconds after the build). Not reachable = say so, not fail.
live_check() {
  local live="" i; for i in 1 2 3 4 5 6; do
    live=$(curl -sS -m 10 "$LIVE/api/version" 2>/dev/null | python3 -c "import json,sys;print(json.load(sys.stdin).get('build',''))" 2>/dev/null)
    [ "$live" = "$1" ] && { echo "OK: $LIVE now serves ${1:0:7}"; db_check; return 0; }; [ -z "$live" ] && break; sleep 10
  done
  [ -z "$live" ] && echo "note: $LIVE not reachable from here; the build is live per Cloudflare" || echo "note: $LIVE still shows ${live:0:7}; it switches within a minute"
}

verify() {
  # base = main before this push. Cloudflare decides on every file of the whole push, so compare the whole range,
  # not only the last commit (15-12-2026: a log-only last commit hid an app change before it).
  local sha=$1 base=${2:-} start=$SECONDS build="" st="" out="" seen=0
  if [ -n "$base" ] && ! app_change "$base" "$sha" 2>/dev/null; then echo "OK: ${base:0:7}..${sha:0:7} changes no app files, so Cloudflare skips the build (nothing to deploy)"; return 0; fi
  echo "Waiting for the live deploy of ${sha:0:7} (at most $MAX_MIN min, checked every 20 s)…"
  while [ $((SECONDS - start)) -lt $((MAX_MIN * 60)) ]; do
    if [ -n "${CLOUDFLARE_API_TOKEN:-}${CF_EMAIL:-}" ]; then
      read -r build st out < <(cf "/accounts/$CF_ACCOUNT/builds/workers/$WORKER_TAG/builds?per_page=20" | python3 -c "
import json,sys
for b in json.load(sys.stdin).get('result') or []:
  m=b.get('build_trigger_metadata') or {}
  if m.get('branch')=='main' and m.get('commit_hash')=='$sha': print(b['build_uuid'], b.get('status'), b.get('build_outcome')); break" 2>/dev/null)
      [ -n "$build" ] && seen=1
      if [ -z "$base" ] && [ $seen = 0 ] && [ $((SECONDS - start)) -ge 90 ]; then echo "OK: Cloudflare made no build for ${sha:0:7} in 90 s: that push changed no app files (nothing to deploy)"; return 0; fi
      case "$out" in
        success) echo "OK: Cloudflare build $build succeeded in $(( (SECONDS - start) / 60 )) min"; live_check "$sha"; return 0 ;;
        fail*|cancel*)
          echo "--- last lines of the build log ---"
          cf "/accounts/$CF_ACCOUNT/builds/builds/$build/logs" | python3 -c "
import json,sys
for l in (json.load(sys.stdin).get('result') or {}).get('lines',[])[-40:]: print(l[1] if isinstance(l,list) else l)"
          die 6 "Cloudflare build $build: $out. Live app unchanged (still the previous version). Fix and ship again, or undo with: git revert ${sha:0:7} && git push origin HEAD:main" ;;
        skipped) die 7 "build $build was skipped (a newer push replaced it): verify that one with --verify" ;;
      esac
    else
      local live; live=$(curl -sS -m 10 "$LIVE/api/version" | python3 -c "import json,sys;print(json.load(sys.stdin).get('build',''))" 2>/dev/null)
      [ "$live" = "$sha" ] && { echo "OK: $LIVE serves ${sha:0:7}"; db_check; return 0; }
    fi
    sleep 20
  done
  [ "$out" = success ] || die 8 "no finished deploy of ${sha:0:7} within $MAX_MIN min (status: ${st:-unknown}). Check https://dash.cloudflare.com -> Workers -> pearl-cvd -> Deployments; don't push again until it ends"
  echo "Live checks: $LIVE/api/version should show build $sha · open $LIVE on a phone (sign-in, one machine, one photo)"
}

case "${1:-}" in
  --check) preflight ;;
  --verify) git fetch -q origin main; verify "$(git rev-parse origin/main)" "${BASE:-}" ;;   # BASE=<commit before the push> to decide at once
  "") preflight
      base=$(git rev-parse origin/main)   # main before this push
      br=$(git rev-parse --abbrev-ref HEAD)
      if [ "$br" != main ]; then run git push -q origin "HEAD:main"; else run git push -q origin main; fi
      verify "$(git rev-parse HEAD)" "$base" ;;
  *) die 2 "unknown option $1 (use --check or --verify)" ;;
esac
