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
# CP_GATE_LIB=1 with `.` only defines the step functions (tests/cp-gate.test.js uses that); it runs no step.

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

# npm pack (tests/packlist.test.js) and npm ci exit 236 when npm's cache path is unusable (e.g. a broken symlink);
# probe with the same call so that failure is named here. npm 11+ will not print the cache path (`config get cache`).
# When the default cache is unusable and npm_config_cache is unset, the rest of this run uses a temp cache instead.
npm_cache() {
  if npm pack --dry-run --json --ignore-scripts >/dev/null 2>&1; then return 0; fi
  if [ -z "${npm_config_cache:-}" ]; then
    npm_config_cache="${TMPDIR:-/tmp}/cp-gate-npm-cache"
    export npm_config_cache
    echo "npm's default cache is unusable (broken symlink?); this run uses $npm_config_cache"
    if npm pack --dry-run --json --ignore-scripts >/dev/null 2>&1; then return 0; fi
  fi
  echo "npm pack --dry-run failed: npm's cache directory is unusable. Fix it or set npm_config_cache."
  return 1
}

deps() {
  ok=0
  for d in . apps/mcp-server-cloud; do
    [ -d "$d/node_modules" ] || { echo "missing $d/node_modules: run npm ci in $d"; ok=1; }
  done
  return $ok
}

# The rest mirror the validate job in .github/workflows/ci.yml; keep them in step with it.
shell_syntax() {
  bash -n install.sh && bash -n uninstall.sh && bash -n apps/mcp-server-cloud/scripts/smoke-test.sh
}

js_syntax() {
  for f in hooks/*.js commander/*.js commander/integrations/*.js bin/kc.js; do
    node --check "$f" || { echo "syntax error: $f"; return 1; }
  done
}

json_valid() {
  for f in commander/cowork-plugin/.claude-plugin/plugin.json .claude-plugin/marketplace.json \
    hooks/hooks-standalone.json commander/contract.json commander/adventures/*.json; do
    node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$f" || { echo "invalid JSON: $f"; return 1; }
  done
}

# Tracked files only, so local untracked or ignored files cannot fail or pass the scan. `git grep` exits 1 for no
# match, 0 for a match and >1 when it could not search (not a repo, bad pathspec); only 1 passes. -l prints file
# names, never the matched secret or personal data.
scan_result() {
  case "$1" in
    1) return 0 ;;
    0) echo "$2 in the files listed above"; return 1 ;;
    *) echo "$2 scan could not run (git grep exit $1)"; return 1 ;;
  esac
}

secret_scan() {
  git grep -l -E 'sk-[a-zA-Z0-9]{20}|ghp_[a-zA-Z0-9]{36}' -- '*.js' '*.json' '*.md' \
    ':(exclude,glob)vendor/**' ':(exclude,glob)**/node_modules/**'
  scan_result $? "possible secrets"
}

pii_scan() {
  git grep -l -E '6418588155|1477872497599840369|1480676421457416306|d852cff2|k3v80|/Users/ai/' \
    -- '*.md' '*.js' '*.html' ':(exclude,glob)vendor/**' ':(exclude,glob)**/node_modules/**' \
    ':(exclude,glob)**/coverage/**' ':(exclude,glob)**/kevin/**' ':(exclude,glob)**/docs/**' \
    ':(exclude,glob)**/CHANGELOG.md'
  scan_result $? "PII"
}

skill_structure() {
  count=$(find skills -name 'SKILL.md' | wc -l | tr -d ' ')
  echo "found $count skills with SKILL.md"
  [ "$count" -ge 100 ]
}

mcp_cloud() {
  (cd apps/mcp-server-cloud && npm run --silent "$1")
}

if [ "${CP_GATE_LIB:-}" = 1 ]; then return 0; fi
cd "$(dirname "$0")/.." || exit 2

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
