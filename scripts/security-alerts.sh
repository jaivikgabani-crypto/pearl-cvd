#!/usr/bin/env bash
# Open Dependabot + CodeQL alerts for this repo as compact JSON (needs `gh` authenticated with security_events read).
set -euo pipefail
REPO="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
DEP="$(gh api "repos/$REPO/dependabot/alerts?state=open&per_page=100" --jq '[.[] | {n: .number, pkg: .dependency.package.name, scope: .dependency.scope, severity: .security_advisory.severity, summary: .security_advisory.summary, fixed_in: .security_vulnerability.first_patched_version.identifier, vulnerable: .security_vulnerability.vulnerable_version_range, url: .html_url}]' 2>/dev/null || echo '[]')"
CQL="$(gh api "repos/$REPO/code-scanning/alerts?state=open&per_page=100" --jq '[.[] | {n: .number, rule: .rule.id, severity: (.rule.security_severity_level // .rule.severity), desc: .rule.description, file: .most_recent_instance.location.path, line: .most_recent_instance.location.start_line, url: .html_url}]' 2>/dev/null || echo '[]')"
printf '{"repo":"%s","dependabot":%s,"codeql":%s}\n' "$REPO" "$DEP" "$CQL"
