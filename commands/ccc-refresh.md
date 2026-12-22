---
description: "Deprecated alias for /ccc-init: compare an existing CLAUDE.md with the Commander template, then update or retire template sections after confirmation, preserving custom ones. Use /ccc-init instead; this alias runs the same refresh path."
---

# /ccc-refresh — deprecated alias for /ccc-init

**CC Commander** · /ccc-refresh · the CLAUDE.md refresh path of [`/ccc-init`](./ccc-init.md), kept for backward compatibility.

> ⚠️ Deprecated. Use [`/ccc-init`](./ccc-init.md), which detects whether to scaffold a new CLAUDE.md or refresh an existing one. Print this notice once, then run the steps below; the behavior matches the `/ccc-init` refresh path.

## When to use

- After upgrading Commander.
- When the `claude-md-staleness` hook reports that CLAUDE.md is missing, is over 200 lines or has not changed in over 30 days.
- After `/ccc-makeover` on a project.

If CLAUDE.md does not exist, stop and point to `/ccc-init`, which scaffolds it.

## What happens

1. **Read the current file.** Use the project `CLAUDE.md` when present, otherwise `~/.claude/CLAUDE.md`; say which one. Extract the leading HTML version comment (if any), every H2 (`## `) header with its content, and the user's name from the H1 line.
2. **Read the template.** Read `CLAUDE.md.template` at the root of the Commander checkout the toolkit was installed from (the directory that also holds Commander's `package.json`). If it cannot be found, ask the user for its path in plain text and stop. Parse it into the same H2 structure, and read the installed Commander version from that `package.json`.
3. **Classify each section** (header match is case-insensitive):
   - **MATCH** — in both files. Compare content; when the bodies differ, mark it **UPDATE**.
   - **MISSING** — in the template only; list it as **OPTIONAL** and leave it out unless the user picks it.
   - **RETIRED** — written by an older Commander template (directory map, stack list, script list, model routing table, startup checklist); mark it **REMOVE**. Print the exact text to be removed. A line the user added inside such a section is kept: move it under a `## Kept rules` section at the end of the file. When a section to be removed holds a rule that the template now states elsewhere (asking before a deploy, push or delete; keeping secrets out of code; how much to test), that template section replaces it: mark it **UPDATE**, not OPTIONAL, because a refresh must not drop a safety rule. If the user picks sections one by one and takes the removal without its replacement, say which rule would be lost and ask again. When unsure, treat the section as CUSTOM.
   - **CUSTOM** — in the user's file only; mark it **KEEP** and never touch it.
4. **Present the merge plan:**

   ```text
   | Action | Section       | Reason                          |
   |--------|---------------|---------------------------------|
   | UPDATE   | <section>   | <what changes>                  |
   | REMOVE   | <section>   | Old template text, visible in code |
   | OPTIONAL | <section>   | In template, missing from file  |
   | KEEP     | <section>   | Custom (not in template)        |
   ```

   Below the table, print the full text of every REMOVE row, so no removal is approved unseen.
5. **Decide.** Ask with AskUserQuestion (Codex: plain-text question):
   - 🟢 **Apply all** — update and remove the listed sections; optional sections stay out and custom ones stay as they are.
   - **Pick sections** — choose from the UPDATE, REMOVE and OPTIONAL rows.
   - **Show the diff first** — print each change as a diff block, then ask again.
   - **Cancel** — change nothing.
6. **Apply** after "Apply all" or a pick:
   - First, if the file is not tracked by git (`git ls-files --error-unmatch <file>` fails) or has uncommitted changes (`git diff --quiet HEAD -- <file>` exits 1), copy it to `<file>.bak-<YYYYMMDD-HHMMSS>` and name the backup.
   - Insert picked OPTIONAL sections with the marker `<!-- Added by CC Commander v<installed version> -->`.
   - Replace UPDATE sections with the template version, keeping any user lines the template lacks.
   - Keep the user's name; never replace it with a template placeholder.
   - Set the top comment to `<!-- CC Commander Template v<installed version> | Generated: <YYYY-MM-DD> -->` so the next refresh can read the version.
7. **Verify.** Re-read the file and confirm every UPDATE and picked OPTIONAL header is present, every REMOVE header is gone and every KEEP section is byte-identical to before. Report the line count before and after. Show `git diff --stat -- <file>` when the file is tracked.

## Done when

The re-read matches the approved plan and every custom section is unchanged, or the user cancelled and the file is untouched.

## Guardrails

- Write only after "Apply all" or a pick, and only to the one CLAUDE.md named in step 1.
- Never delete or rewrite a CUSTOM section or a line the user added.
- Replace `<installed version>` with the value read from `package.json`; never hardcode one.

## See also

`/ccc-init` · `/ccc-makeover` · `/ccc-claudemd`
