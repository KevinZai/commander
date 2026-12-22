---
description: "Scaffold or refresh a project's CLAUDE.md, tasks/, lessons.md and .claude/settings.json from the CC Commander template, preserving custom sections. Use when starting a project or when CLAUDE.md is missing, stale, or behind the template."
---

# /ccc-init — project init and refresh

**CC Commander** · /ccc-init · one command that scaffolds a new project or merge-refreshes an existing CLAUDE.md, applied only after you approve the plan.

`/ccc-refresh` is a deprecated alias for the refresh path of this command.

## What happens

1. Locate the template: `CLAUDE.md.template` at the root of the CC Commander install or checkout. Read the installed version from that install's `package.json` (`node -p "require('./package.json').version"` run in that directory). If the template is not found, ask the user for its path and stop until it is given.
2. Detect the project state from the repository root (`git rev-parse --show-toplevel`, or the current directory outside git):
   - **No `CLAUDE.md`** → scaffold.
   - **`CLAUDE.md` unmodified for more than 30 days** (`date -r CLAUDE.md`), **or** its header comment records a version different from the installed one → refresh.
   - **Otherwise** → report healthy, and name any template section it lacks in one line.
3. Check the companions: `tasks/`, `tasks/todo.md`, `tasks/lessons.md`, `.claude/settings.json`.
   Then detect local infrastructure (read-only): run `node <install>/commander/service-detector.js` from the project root (the install path is absolute, the working directory stays the project, so its `.mcp.json` and local MCP scope are the ones read). It lists configured MCP servers by name in the scope that is in effect (Linear and others) and CLIs on PATH (ao, rtk, task-master and others), each with the command that uses it, and probes no port. Add `--probe` only when the user asks to check local services (Fleet Commander, Synapse, OpenClaw, ClaudeSwap and others). Put its block in the plan as-is.
4. Build the merge plan:
   - **Scaffold**: the full layout below.
   - **Refresh**: compare H2 sections of `CLAUDE.md` with the template:
     - **MATCH** — header in both, bodies equal → keep
     - **UPDATE** — header in both, bodies differ → side-by-side proposal
     - **MISSING** — in the template only → list it and leave it out unless the user picks it. When picked, mark it `<!-- Added by CC Commander <installed version> -->`
     - **RETIRED** — in the user's file, written by an older Commander template (directory map, stack list, script list, model routing table, startup checklist) → propose removing it, with the line count saved. Print the exact text to be removed. A line the user added inside such a section is kept: move it under a `## Kept rules` section at the end of the file. When a section to be removed holds a rule that the template now states elsewhere (asking before a deploy, push or delete; keeping secrets out of code; how much to test), that template section replaces it: mark it UPDATE, not MISSING, because a refresh must not drop a safety rule. If the user picks sections one by one and takes the removal without its replacement, say which rule would be lost and ask again.
     - **CUSTOM** — in the user's file only → preserved untouched
   - Aim for a file under 200 lines that holds only what Claude cannot see from the code: exact test commands, decisions and their reasons, misleading patterns, repeated corrections. A refresh should usually make the file shorter.
   - Fill `## Checks` with the project's real commands, read from its manifest. Do not add a stack, folder or script description.
   - Preserve the user's name and every filled-in placeholder; never reintroduce `[placeholder]` text over real content.
5. Show the plan:

   ```
   # Project Initialization

   ## State detected
   - CLAUDE.md: present, header <recorded version> → <installed version> available
   - tasks/lessons.md: missing
   - .claude/settings.json: missing
   - Last modified: <n> days ago

   ## Proposed actions
   + [SCAFFOLD] tasks/lessons.md
   + [SCAFFOLD] .claude/settings.json (project permissions scaffold)
   ~ [REFRESH]  CLAUDE.md — <n> updated, <n> retired (<before> → <after> lines)
   ? [OPTIONAL] CLAUDE.md — <template sections not present>
   = [KEEP]     "My Custom Rules" section (untouched)

   ## Infrastructure detected (read-only)
   - MCP linear (user) → /ccc-linear
   - rtk CLI
   ```

6. Ask with AskUserQuestion (plain-text question where unavailable):
   - 🟢 Apply — write every proposed change; optional sections stay out
   - Show diff first — print the full diff, then ask again (when the plan has RETIRED sections, their text is already printed above this picker)
   - Pick sections — choose which UPDATE, RETIRED and MISSING sections to apply
   - Cancel — nothing is written
7. On Apply, write the changes and set the first line of `CLAUDE.md` to `<!-- CC Commander template | Version: <installed version> | Generated: <YYYY-MM-DD> -->`.
   Before the first write, if `git ls-files --error-unmatch CLAUDE.md` fails or `git diff --quiet HEAD -- CLAUDE.md` reports uncommitted changes, copy the file to `CLAUDE.md.bak-<YYYYMMDD-HHMMSS>` and name the backup.
8. Verify: `head -1 CLAUDE.md`, `ls tasks/ .claude/settings.json`, and `git diff --stat` inside git. Confirm `.claude/settings.json` parses with `node -e "JSON.parse(require('fs').readFileSync('.claude/settings.json'))"`. Report the results.

## Scaffold layout (new project)

```
project-root/
├── CLAUDE.md              # from CLAUDE.md.template, placeholders listed for the user to fill
├── tasks/
│   ├── todo.md            # stub
│   └── lessons.md         # header only
└── .claude/
    └── settings.json      # {"permissions": {"allow": [], "deny": []}}
```

Never overwrite an existing companion file; only create missing ones.

## Startup nudge

The plugin's `stale-claude-md-nudge` hook nudges toward `/ccc-adopt` when a code repository has no `CLAUDE.md`, and toward `/ccc-adopt --check` when `CLAUDE.md` has been untouched for more than 30 days. Set `CC_NUDGE_DISABLE=1` to silence it.

## Done when

The verification in step 8 ran and its output matches the applied plan, or the user cancelled and no file changed.

## Guardrails

- Nothing is written before the Apply pick.
- Infrastructure detection reads PATH and MCP server names (ports only with `--probe`); it suggests commands and never writes their config.
- CUSTOM sections and lines the user added are never modified or removed. A RETIRED section is removed only after its text was shown and the user approved. When it is unclear whether a section is CUSTOM or RETIRED, treat it as CUSTOM; `/ccc-claudemd` audits those.
- No commit or push; the user reviews `git diff` and commits.

## See also

`/ccc-refresh` · `/ccc-adopt` · `/ccc-claudemd` · `/ccc-feature-start`
