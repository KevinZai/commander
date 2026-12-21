#!/usr/bin/env bash
# scripts/check.sh: one local entry point for the repository's checks, used by the Claude Code Stop hook
# (.claude/hooks/on-stop.sh). Runs lint, the full node:test suite, the offline (MCP_DISABLED) suite, the CLI
# self-test and the count, contract, registry, routing, parity and context-budget checks that `npm run test:ci`
# and CI run, plus the Stop hook's regression tests (.claude/hooks/tests/stop-hook-test.sh). Exits non-zero if any
# step fails.
#
# Skipped: `npm run check:codex-models` (probes the real Codex CLI), `claude plugin eval` (runs a model), the
# installer, updater and release scripts, and the apps/mcp-server-cloud tests (their own package and deploy).
# `claude plugin validate --strict` runs only when the `claude` CLI is on PATH.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2

if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)'; then
  echo "check: Node ^20.19 or >=22.12 required (have $(node -v 2>/dev/null || echo none))" >&2; exit 2
fi
if [ ! -d node_modules ]; then
  echo "check: node_modules missing, running npm ci"
  npm ci --silent --no-audit --no-fund || { echo "check: npm ci failed" >&2; exit 2; }
fi

rc=0
step() {
  local label=$1; shift
  local log; log=$(mktemp)
  if "$@" > "$log" 2>&1; then echo "PASS $label"; else echo "FAIL $label"; tail -n 60 "$log"; rc=1; fi
  rm -f "$log"
}

step lint npm run -s lint
step test npm test
# The Stop hook's own regression tests (the canonical suite; the slow mutation suite is for review, not here).
step stop-hook bash .claude/hooks/tests/stop-hook-test.sh .claude/hooks/on-stop.sh
step test:airplane npm run -s test:airplane
step cli-self-test node bin/kc.js --test
step contract node scripts/check-product-contract.js --check
step counts node scripts/audit-counts.js --check
step doc-sync node bin/doc-sync.js
step docs-sync npm run -s docs:sync:check
step routes node scripts/build-routes.js --check
step route-eval node scripts/route-eval.js
step parity node scripts/check-parity.js
step context-budget node scripts/context-budget.js --check
step registry npm run -s check:registry
step version npm run -s check:version
step release-json npm run -s check:release-json
step frontmatter node scripts/audit-frontmatter.js --check
step fable-contract node scripts/add-fable-contract.js --check
step listing npm run -s check:listing
if command -v claude > /dev/null 2>&1; then
  step plugin-validate claude plugin validate ./commander/cowork-plugin --strict
else
  echo "SKIP plugin-validate (claude CLI not on PATH)"
fi
exit $rc
