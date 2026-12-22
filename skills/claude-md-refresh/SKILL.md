---
name: claude-md-refresh
description: Refresh a CLAUDE.md against the latest CC Commander template, retiring old template text and keeping custom sections
disable-model-invocation: true
---

# CLAUDE.md Refresh Skill

## Purpose

Bring an existing CLAUDE.md in line with the current CC Commander template without losing anything the user wrote. The file loads on every turn, so a refresh should usually make it shorter: under 200 lines, holding only what Claude cannot see from the code.

## Steps

1. Split the existing CLAUDE.md and the template into sections on their `## ` headers. Match headers without regard to case. "Coding Standards" equals "Code Style"; "Workflow" equals "Development Workflow".
2. Classify each section:
   - **UPDATE**: in both, and the bodies differ.
   - **REMOVE**: text an older Commander template wrote that Claude can read from the code (directory map, stack list, script list) or that current models do not need (model routing table, startup checklist). A line the user added inside such a section is kept: move it under a `## Kept rules` section at the end of the file. When a section to be removed holds a rule that the template now states elsewhere (asking before a deploy, push or delete; keeping secrets out of code; how much to test), that template section replaces it: it is UPDATE, not OPTIONAL, because a refresh must not drop a safety rule. If the user picks sections one by one and takes the removal without its replacement, say which rule would be lost and ask again.
   - **OPTIONAL**: in the template only. List it; add it only if the user picks it.
   - **KEEP**: the user's own section. When it is unclear whether a section is KEEP or REMOVE, it is KEEP.
3. Show the plan as a table, then the full diff:

   ```
   | Action   | Section         | Reason                              |
   |----------|-----------------|-------------------------------------|
   | UPDATE   | Checks          | Test command changed in package.json |
   | REMOVE   | Directory map   | Visible in the code                 |
   | OPTIONAL | Boundaries      | In the template, not in this file   |
   | KEEP     | My Custom Rules | Custom section                      |
   ```

4. Apply after the user confirms. If git does not track the file, or it has uncommitted changes, copy it to `CLAUDE.md.bak-<YYYYMMDD-HHMMSS>` first. In an updated or removed section, keep any line the user wrote.
5. Set the top comment to `<!-- CC Commander Template vX.Y.Z | Generated: YYYY-MM-DD -->` with the installed version.
6. Re-read the file. Report the line count before and after, and confirm that each KEEP section is unchanged.

## Limits

- Show the diff before writing, because the file steers every later session.
- Do not change or remove a KEEP section. `/ccc-claudemd` audits those with evidence.
- Keep the user's name in the H1; do not write `[Your Name]` or another placeholder over real content.
- Keep the user's section order. A picked OPTIONAL section goes after its nearest neighbor in the template order.

## Integration

- **Commands**: `/ccc-init` and its alias `/ccc-refresh` run the same refresh.
- **Hook**: `claude-md-staleness.js` reports a missing, long or old CLAUDE.md.
- **Installer**: `install.sh` uses `CLAUDE.md.template` for the first copy; this skill handles later updates.
