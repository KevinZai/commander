@AGENTS.md

## Claude Code

- Release-check marker: **8.4.0**; **16 vendor** packages; the ecosystem catalog under `skills/` holds 568 skills. `scripts/audit-counts.js --check` and `bin/doc-sync.js` require these literals in this file, so update them through release validation.
- In cloud sessions the Stop hook (`.claude/hooks/on-stop.sh`) reruns `scripts/check.sh` and sends Claude back on a failure; after the 3rd failed check in a row it lets Claude stop.
- `.claude/settings.json` enables `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, which `/ccc-fleet` needs. Do not change runtime settings as a side effect of other work.
- Run `node commander/status-line.js` only when session status or a `/ccc` menu flow asks for it.
