#!/usr/bin/env bash
# Stop: run test:affected; block stopping (exit 2) while it fails. If Claude was already sent back once
# (stop_hook_active), let it stop so a flaky staging run cannot loop forever; the failure is printed for the report.
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
ACTIVE="$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).stop_hook_active??false))}catch{process.stdout.write("false")}})')"
# nothing changed vs HEAD and no branch commits beyond main → nothing to test
if git diff --quiet HEAD 2>/dev/null && [[ -z "$(git ls-files --others --exclude-standard)" ]] && [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main 2>/dev/null)" ]]; then exit 0; fi
OUT="$(npm run -s test:affected 2>&1)"; CODE=$?
[[ $CODE -eq 0 ]] && exit 0
if [[ "$ACTIVE" == "true" ]]; then echo "test:affected still failing after one retry; stopping anyway. Log it in .loop/skipped.md." >&2; exit 0; fi
printf "test:affected failed; fix before stopping:\n%s\n" "$(echo "$OUT" | tail -40)" >&2
exit 2
