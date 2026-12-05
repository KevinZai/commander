#!/bin/sh
# Full local gate (CP-GIT-007). Run it through ~/.control-plane/githooks/cp-gate-run, which runs this script on a clean
# committed tree and writes the receipt the global pre-push requires; or run `sh scripts/cp-gate.sh` from the repo root.
# Every step runs even after a failure, so one pass reports every problem. Exit 0 only when every step passed.
#
# Steps: scripts/release-gate.js (the repo's one gate list: counts, contract, registry, licenses, routes, lint,
# Codex mirror, `claude plugin validate`, test:ci, smoke, full suite), then the checks only .github/workflows/ci.yml
# runs, then the apps/mcp-server-cloud job (typecheck, tests, build). Add a release gate to release-gate.js, not here.
# Build output goes to gitignored paths (apps/mcp-server-cloud/dist and data), so the tree stays clean.
# Needs `npm ci` in the repo root and in apps/mcp-server-cloud (paseo.json worktree.setup does both).
# The step functions live in scripts/cp-gate-lib.sh (defines functions only; tests/cp-gate.test.js sources it).

np=0
nf=0
failed=""

# Each step is spelled out below as `begin <name>; <command>; record <name> $?` (no command held in a variable).
begin() {
  printf '\n== %s\n' "$1"
}

record() {
  if [ "$2" -eq 0 ]; then
    printf 'PASS  %s\n' "$1"
    np=$((np + 1))
  else
    printf 'FAIL  %s (exit %s)\n' "$1" "$2"
    nf=$((nf + 1))
    failed="$failed $1"
  fi
}

cd "$(dirname "$0")/.." || exit 2
. scripts/cp-gate-lib.sh || exit 2

begin npm-cache; npm_cache; record npm-cache $?
begin deps; deps; record deps $?
begin release-gate; node scripts/release-gate.js --require-plugin-validate; record release-gate $?
begin ci-shell-syntax; shell_syntax; record ci-shell-syntax $?
begin ci-js-syntax; js_syntax; record ci-js-syntax $?
begin ci-json; json_valid; record ci-json $?
begin ci-code-mode-smoke; node scripts/code-mode-smoke.js; record ci-code-mode-smoke $?
begin ci-secret-scan; secret_scan; record ci-secret-scan $?
begin ci-pii-scan; pii_scan; record ci-pii-scan $?
begin ci-skill-structure; skill_structure; record ci-skill-structure $?
begin ci-release-json; node scripts/propagate-release.js --check; record ci-release-json $?
begin mcp-cloud-typecheck; mcp_cloud typecheck; record mcp-cloud-typecheck $?
begin mcp-cloud-test; mcp_cloud test; record mcp-cloud-test $?
begin mcp-cloud-build; mcp_cloud build; record mcp-cloud-build $?

printf '\ncp-gate summary: %s passed, %s failed\n' "$np" "$nf"
if [ "$nf" -ne 0 ]; then
  printf 'FAILED:%s\n' "$failed"
  exit 1
fi
echo "cp-gate: all steps passed"
