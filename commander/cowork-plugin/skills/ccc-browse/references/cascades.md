# /ccc-browse cascades

All names, descriptions and counts come from disk at run time. Use the same plugin root `R` as in step 1 of the skill.

## Shared picker shape

- At most four options per AskUserQuestion. Reserve one slot for "Next" while more remain, and add "Back" from the second page on.
- `label`: emoji plus name. `description`: the first sentence of the skill's `description` or the agent's `desc`. Put detail in `preview` where the picker supports it.
- Keep a short page marker in your reply, for example "Page 2 of 3".

## Domains

Domain routers are plugin skills under `$R/skills/ccc-*/` that route to many sub-skills. List every `ccc-*` skill with its description:

```bash
for f in "$R"/skills/ccc-*/SKILL.md; do
  n=$(basename "$(dirname "$f")")
  d=$(sed -n 's/^description: *"\{0,1\}\(.*\)/\1/p' "$f" | head -1 | cut -c1-90)
  echo "$n|$d"
done
```

Offer the routers among them (design, marketing, saas, devops, seo, testing, security, data, research, mobile, makeover, and any newer router the listing shows). Show a sub-skill count only when you counted it from the router's own directory or SKILL.md in this turn. On a pick, invoke that router; it runs its own picker.

## Workflows

The click-first flows: `ccc-start`, `ccc-plan`, `ccc-build`, `ccc-review`, `ccc-ship`, `ccc-learn`, `ccc-xray`, `ccc-linear`, `ccc-fleet`, plus any listed by `menus/` that exist on disk. Check each exists before offering it. On a pick, invoke it.

## Agents

```bash
R="${CLAUDE_PLUGIN_ROOT:-${PLUGIN_ROOT:-commander/cowork-plugin}}"
node "$R/lib/plugin-catalog.js" --agents
```

Use the JSON rows for each agent's name, description (`desc`), model and definition filename (`file`). On failure, report the error and skip the picker. Include the model in the preview when available. On a pick, offer:

- 🟢 Delegate a task to it now — follow step 6 of the skill
- Show the full definition — read `$R/agents/<file>` (Claude Markdown or Codex TOML) and render it
- Which flows use it — `grep -rl "<agent-name>" "$R/skills"`
- Back
