---
name: verify
description: Run CC Commander the way a user does (plugin loaded in Claude Code, the ccc CLI, a hook fired with real input) and check the output; use to confirm a change works beyond the test suite.
---

# Verify CC Commander like a user

Use a throwaway home so the run never touches your own Claude config:
```bash
npm ci
export T=$(mktemp -d)
```

## The CLI
```bash
HOME=$T CCC_CONFIG_DIR=$T/cfg node bin/kc.js --version        # CC Commander v<package.json version>
HOME=$T CCC_CONFIG_DIR=$T/cfg node bin/kc.js --test           # "27/27 passed" style module self-test
HOME=$T CCC_CONFIG_DIR=$T/cfg node bin/kc.js --status         # {"version":...,"skills":...,"vendors":17,"health":"ok"}
HOME=$T CCC_CONFIG_DIR=$T/cfg node bin/kc.js --list-skills --json   # JSON array of skills
```
Working means the version matches `package.json`, the self-test passes, and `--status` lists the skills and vendors you expect. `--status` always prints `"health":"ok"` (it is hardcoded in `bin/kc.js`), so treat it as an inventory, not a health check.

## A plugin hook with real input
```bash
echo '{"hook_event_name":"SessionStart","source":"startup","session_id":"t1","cwd":"'$T'"}' \
  | HOME=$T CLAUDE_CONFIG_DIR=$T/.claude CLAUDE_PLUGIN_ROOT=$PWD/commander/cowork-plugin CLAUDE_PLUGIN_DATA=$T/pdata \
    node commander/cowork-plugin/hooks/orchestrator/session-start-orchestrator.js
```
Working means one JSON object with `"continue":true` and `hookSpecificOutput.hookEventName` of `SessionStart`. Other handlers are listed in `commander/cowork-plugin/hooks/hooks.json`; feed them the event's input shape from `docs/reference/platform-facts-2026-10.md`.

## The plugin in Claude Code
```bash
claude plugin validate ./commander/cowork-plugin --strict    # "Validation passed"
claude --plugin-dir ./commander/cowork-plugin                 # one session with the working-tree plugin
```
In that session run `/ccc` and the skill you changed: the menu opens as an AskUserQuestion picker and the skill does what its SKILL.md says.

## The Codex mirror
After a plugin-source change: `npm run build:codex`, then read `git diff commander/cowork-plugin-codex/`. The diff should be exactly the translation of your change.

## The Stop hook
`.claude/hooks/on-stop.sh` is the canonical hook shared by every repo; copy it byte for byte, never edit it here.
- It runs only in a cloud session (`CLAUDE_CODE_REMOTE=true`). It reruns `scripts/check.sh`: a failure sends Claude back with the end of the output, and the 3rd failed check in a row lets Claude stop, then the count starts over. A pass resets the count.
- Its only state is a fail counter in `${TMPDIR:-/tmp}/claude-stop-hook-<uid>/` (folder 700, file 600), keyed by the SHA-256 of the project's physical path, so it is private to you and to this project. No log is kept.
- Anything unsafe or unknown (no project folder, no `scripts/check.sh`, no hasher, a state folder or counter it can't trust, a busy lock, a failed counter update) lets Claude stop with a one-line `systemMessage` saying why; it never sends Claude back without a working count.
- `bash .claude/hooks/tests/stop-hook-test.sh .claude/hooks/on-stop.sh` runs its regression tests (`check.sh` runs them). `bash .claude/hooks/tests/stop-hook-mutation-test.sh .claude/hooks/on-stop.sh` checks that those tests catch deliberately broken hooks; it is slow and is for review, not for `check.sh`.
