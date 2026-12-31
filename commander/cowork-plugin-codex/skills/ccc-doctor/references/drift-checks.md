# Source-tree drift checks (`/ccc-doctor full`)

Linked from [../SKILL.md](../SKILL.md) Step 6. The checks live in
[`../lib/diagnostics.js`](../lib/diagnostics.js); `runDiagnostics(root)` runs
them against a Commander repository root (the marketplace clone or a dev
checkout), not against the user's `~/.claude/` state, except where noted.
`/ccc-tuneup` consumes the same module, so the two skills report the same rows.

| Category | What it verifies |
|---|---|
| `claude-teams-flag` | `env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS` is `"1"` in `~/.claude/settings.json` (needed for `/ccc-fleet` fan-out). Reads user settings. |
| `effort-default` | Each `modelSettings.<model>.effortLevel` in `~/.claude/settings.json`, where `/effort` saves it, is a level Claude Code can save (`low`, `medium`, `high`, `xhigh`) or unset. A top-level `effortLevel` there is a leftover that current models ignore, so it warns. Reads user settings. |
| `license-cleanup` | No `license.json`, `licenseFile`, `tier === 'free'` or `isPro()` residue in plugin hooks. The core is free; any residue is a red flag. |
| `hook-chain` | Every script referenced from `hooks/hooks.json` exists and uses ESM `import`; orphan hook files are flagged. |
| `mcp-availability` | `.mcp.json` lists exactly the bundled servers and `CONNECTORS.md` advertises the expected opt-in connector rows. |
| `contract-integrity` | `commander/contract.json` exists, parses, and its counts match the filesystem. |
| `vendor-submodules` | `vendor/` directory count matches `contract.json` `vendor_submodules` and the `CLAUDE.md` release marker. |
| `bundled-mcp-servers` | The bundled MCP contract in `.mcp.json` matches the expected server set. |
| `agent-models` | Each sub-agent's `model:` is its current alias: deep agents on `fable`, writer/strategist/worker agents on `sonnet`, the rest on `opus`. Legacy dated ids from earlier generations fail (`LEGACY_MODEL_IDS` in `diagnostics.js`). |
| `test-suite` | `scripts/audit-frontmatter.js`, `scripts/audit-counts.js` and `scripts/check-version-parity.js` exist. Doctor checks presence only; the user runs each with `--check`. |
| `display-name` | `plugin.json.displayName` and the marketplace entry's `displayName` are both `Commander`. |
| `version-parity` | `package.json` and `plugin.json` versions match. The full check is `node scripts/check-version-parity.js`. |
| `critical-files` | `CHANGELOG.md`, `README.md`, `LICENSE`, `package.json` and `commander/core/registry.yaml` exist. |
| `network-mode` | Informational, always `ok`: shows telemetry, offline and ci-ticker on/off from `CCC_TELEMETRY`, `CCC_OFFLINE`, `CCC_CI_TICKER` and `~/.commander/config.json` (`lib/network-mode.js`). Reads user env and config. |
| `secret-guard` | `lib/secret-patterns.json` exists, parses, has a `patterns` array, and every regex compiles. `secret-leak-guard.js` fails closed: with a missing or invalid file, or a pattern that does not compile, it blocks every call it scans, so `fail` here usually means Bash, edits, web search and MCP calls are refused. With an empty list it checks nothing. `warn` means a broken allowlist entry is skipped. |
| `code-mode` | Report only. Whether `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE` is on (shell, or `env` in the lane's user `settings.json`; a `0` in either place wins), the `claude --version` (2.1.323+, 2.1.326+ with agent teams), and the known blockers from [the Code Mode docs](https://code.claude.com/docs/en/code-mode#code-mode-doesnt-start) (read 2026-11-30): `apiKeyHelper`, `ANTHROPIC_AUTH_TOKEN` or an auth header in `ANTHROPIC_CUSTOM_HEADERS`, OpenTelemetry tracing, a gateway variable, and a non-Anthropic `ANTHROPIC_BASE_URL` on every version; OpenTelemetry events and metrics (`CLAUDE_CODE_ENABLE_TELEMETRY`) and `DISABLE_TELEMETRY` and the other feature-flag switches only below 2.1.329; cloud-provider variables (Bedrock, Agent Platform, Foundry, Claude Platform on AWS) only below 2.1.331. With the version unknown, the version-gated items are reported with the version that lifts them. Never changes a setting. Reads user env and settings. |

The expected values (bundled server names, connector row count, agent tiers)
are constants exported by `diagnostics.js`; read them there instead of copying
numbers into prose.

## Result shape

```
{
  category: string,          // e.g. 'hook-chain'
  status: 'ok' | 'warn' | 'fail',
  message: string,           // one-line summary
  remediation?: string       // present when status !== 'ok'
}
```

Doctor never blocks on these rows: a `fail` is diagnostic output, and the fix
belongs to `/ccc-tuneup` (local state) or a maintainer change (source tree).
