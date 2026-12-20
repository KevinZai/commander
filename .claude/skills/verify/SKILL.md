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
