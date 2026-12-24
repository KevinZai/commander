---
name: ccc-update
description: "Check which Commander version is loaded and how to get the newest one from the Claude plugin directory. Use when Commander looks outdated."
allowed-tools:
  - Bash
argument-hint: ""
---

# /ccc-update — get onto the latest version

**CC Commander** · /ccc-update · check → sync → restart

Commander is installed from the Claude plugin directory. Claude syncs new versions to your account; Commander never downloads or replaces itself.

## What happens

1. Read the loaded version:

   ```bash
   node -p 'require(require("path").resolve(process.argv[1], ".claude-plugin/plugin.json")).version' "${CLAUDE_PLUGIN_ROOT}"
   ```

2. Tell the user, with the version filled in:

   ```markdown
   Commander <version> is loaded.

   1. Open **Customize → Plugins** in the Claude desktop app or on claude.ai and open `cc-commander`. If an update is offered there, accept it.
   2. Start a new Claude Code session. Plugins sync when a session starts.
   3. Run `/ccc-update` again to see the version that loaded.
   ```

3. If the version did not change, say so plainly and suggest `/ccc-doctor`.

## Done when

- The user has the version that step 1 printed, and the steps above. If step 1 fails, show its error instead of a version.
