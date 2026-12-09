#!/usr/bin/env bash
# PostToolUse (Edit/Write/MultiEdit): eslint + typecheck for the edited file only. Errors go back to Claude (exit 2).
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
FILE="$(node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);process.stdout.write(j.tool_input?.file_path??"")}catch{}})')"
[[ -z "$FILE" ]] && exit 0
REL="${FILE#"$PWD"/}"
[[ "$REL" =~ \.(ts|tsx|js|jsx|mjs|cjs)$ ]] || exit 0
[[ -f "$REL" && "$REL" != node_modules/* ]] || exit 0
OUT=""
LINT="$(npx --no-install eslint --max-warnings=0 "$REL" 2>&1)" || OUT+="eslint $REL:\n$LINT\n"
if [[ "$REL" =~ \.(ts|tsx)$ ]]; then
  mkdir -p node_modules/.cache
  # project-wide tsc is needed for types; incremental keeps it fast, and only errors in the edited file are reported
  TSC="$(npx --no-install tsc --noEmit -p . --incremental --tsBuildInfoFile node_modules/.cache/hook.tsbuildinfo 2>&1 | grep -F "$REL" || true)"
  [[ -n "$TSC" ]] && OUT+="typecheck $REL:\n$TSC\n"
fi
if [[ -n "$OUT" ]]; then printf "%b" "$OUT" >&2; exit 2; fi
exit 0
