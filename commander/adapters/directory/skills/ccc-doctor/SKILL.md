---
name: ccc-doctor
description: "Paste-ready Commander health report: loaded version, settings, plugin validation and hook check. Use when Commander misbehaves."
allowed-tools:
  - Bash
argument-hint: ""
---

# /ccc-doctor — check the Commander install

**CC Commander** · /ccc-doctor · one read-only probe → a report to paste → the next step

Doctor only reads. It changes no file or setting and makes no network call.

## What happens

### 1. Probe (one Bash call)

```bash
R="${CLAUDE_PLUGIN_ROOT}"
echo "VERSION=$(node -p 'require(require("path").resolve(process.argv[1], ".claude-plugin/plugin.json")).version' "$R" 2>&1 | tail -1)"
echo "PLUGIN_ROOT=$R"
echo "NODE=$(node --version 2>/dev/null || echo missing)"
echo "OS=$(uname -srm 2>/dev/null || echo unknown)"
if command -v claude >/dev/null 2>&1; then
  echo "CLAUDE=$(claude --version 2>/dev/null | head -1)"
  OUT=$(claude plugin validate "$R" --strict 2>&1); RC=$?
  echo "VALIDATE=$([ "$RC" -eq 0 ] && echo pass || echo "fail (exit $RC)")"
  [ "$RC" -eq 0 ] || printf '%s\n' "$OUT" | tail -20
  echo "--- plugin list ---"
  claude plugin list 2>/dev/null | grep -A4 'commander@'
else
  echo "CLAUDE=not on PATH (normal in Cowork)"
fi
echo "HOOK=$(echo '{}' | node "$R/hooks/prompt-expansion-guard.js" 2>&1 | head -c 200)"
```

### 2. Report

```markdown
## Commander report

| Item | Value |
|---|---|
| Commander | <VERSION> |
| Claude Code | <CLAUDE> |
| Node / OS | <NODE> / <OS> |
| Plugin validation | <VALIDATE> |
| Hook test | <ok when HOOK is one JSON line, else the error> |
| Loaded copies | <the `commander@` entries from the plugin list> |
```

### 3. Next step

Give the first line that applies:

- Node is missing: hooks cannot run. Install Node.js 20 or later, then start a new session.
- Validation fails: remove `cc-commander` in **Customize → Plugins**, add it again, and start a new session.
- Two Commander copies are loaded (for example `commander@…` and `cc-commander@…`): both sets of hooks run. Keep one and turn the other off.
- The version looks old: `/ccc-update`.
- All rows pass and the problem remains: paste the report into a [GitHub issue](https://github.com/KevinZai/commander/issues) with what you expected and what happened.

## Done when

- The report shows real probe output. Write "not checked" for any row that did not run.
