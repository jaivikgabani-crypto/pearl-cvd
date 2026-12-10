#!/usr/bin/env bash
# Fetch Supabase security + performance advisor lints for the STAGING project into .loop/advisors.json.
# Env: SUPABASE_STAGING_REF (required), SUPABASE_ACCESS_TOKEN (personal/management token; may be injected by a proxy),
#      SUPABASE_PROD_REF (optional: the script refuses to run if the staging ref equals it).
# Output: { fetchedAt, projectRef, security: [...lints], performance: [...lints] }
set -euo pipefail
REF="${SUPABASE_STAGING_REF:?set SUPABASE_STAGING_REF to the staging project ref}"
if [[ -n "${SUPABASE_PROD_REF:-}" && "$REF" == "$SUPABASE_PROD_REF" ]]; then echo "refusing: SUPABASE_STAGING_REF is the production project" >&2; exit 2; fi
OUT="$(dirname "$0")/../.loop/advisors.json"; mkdir -p "$(dirname "$OUT")"
API="https://api.supabase.com/v1/projects/$REF/advisors"
AUTH=(); [[ -n "${SUPABASE_ACCESS_TOKEN:-}" ]] && AUTH=(-H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN")
fetch() { curl -fsS --retry 2 "${AUTH[@]}" "$API/$1"; }
SEC="$(fetch security)"; PERF="$(fetch performance)"
node -e '
const [sec, perf, ref, out] = process.argv.slice(1);
const lints = (s) => { const j = JSON.parse(s); return Array.isArray(j) ? j : (j.lints ?? j.result ?? []); };
const data = { fetchedAt: new Date().toISOString(), projectRef: ref, security: lints(sec), performance: lints(perf) };
require("fs").writeFileSync(out, JSON.stringify(data, null, 2) + "\n");
const count = (a, lvl) => a.filter((l) => (l.level ?? "").toUpperCase() === lvl).length;
console.log(`advisors: security ${data.security.length} (${count(data.security, "ERROR")} error), performance ${data.performance.length} (${count(data.performance, "WARN")} warn) -> ${out}`);
' "$SEC" "$PERF" "$REF" "$OUT"
