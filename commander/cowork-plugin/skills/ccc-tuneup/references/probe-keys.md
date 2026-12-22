# Tune-up probe keys and cost-settings audit

Linked from [../SKILL.md](../SKILL.md) Steps 1–2. The probe is
[`../lib/tuneup-probes.sh`](../lib/tuneup-probes.sh); it is side-effect-free and
emits `SECTION:<NAME>` markers followed by `KEY=VALUE` lines, each falling back
to `n/a`.

## Probe keys

| Key | What it measures | Scorecard row |
|---|---|---|
| `CLONE`, `PLUGIN_SRC` | Resolved marketplace clone root and plugin source | (input) |
| `JUNK_TEMP` | `temp_*` dirs in `~/.claude/plugins/marketplaces/` | 🔄 Junk sweep |
| `JUNK_BAK` | `*.bak` / `*.old` / `*.backup-*` files older than 14 days (count) | 🔄 Junk sweep |
| `ARCHIVE_DUPES` | Hook files present in both `hooks/_archive/` and `hooks/` (exact-name intersection) | 🔄 Junk sweep |
| `STALE_SESSIONS` | `~/.claude/sessions/` files older than 30 days (count) | ⏳ Stale sessions |
| `LOCAL_AGENT_OVERLAP` | `~/.claude/agents/*.md` basenames that match a plugin agent | 🤖 Local agent supersession |
| `SETTINGS_MISSING_KEYS` | Missing structural keys: `showThinkingSummaries`, `env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`, `toolConcurrency` | 🔧 Settings keys |
| `PLUGIN_ENABLED` | Commander in `enabledPlugins` (yes / no / missing) | 🔐 Plugin enabled |
| `PLUGIN_DISABLED_INSTALLED` | Commander installed but disabled | 🔐 Plugin enabled |
| `MCP_CONNECT_STALE` | Opt-in MCP entries whose configured path or command is missing | 🌐 Opt-in MCP staleness |
| `COST_<KEY>` | `current\|suggested\|verdict` per audited key (below) | 💰 Cost settings |
| `COST_FLAGGED` | Count of non-`ok` cost keys | 💰 Cost settings |
| `SKILL_COUNT` | Live skill directory count in the plugin source | 📝 CLAUDE.md count drift |
| `AGENT_COUNT` | Live `agents/*.md` count | 📝 CLAUDE.md count drift |
| `EVENT_COUNT` | `jq '.hooks \| keys \| length' hooks/hooks.json` | 📝 drift, 🔬 Hooks coverage |
| `HANDLER_COUNT` | `jq '[.hooks[][].hooks // [] \| length] \| add // 0' hooks/hooks.json` | 📝 drift, 🔬 Hooks coverage |
| `VENDOR_COUNT` | `vendor/` directory count at the repo root, when present | 📝 CLAUDE.md count drift |
| `INSTALLED_VERSION` | From `installed_plugins.json`, else `plugin.json` | 📦 Version freshness |
| `CACHED_REMOTE_VERSION` | From `<config dir>/commander/update-cache.json` (else the shared `~/.claude/commander/update-cache.json` that `commander/update-check.js` writes) when under 4 hours old | 📦 Version freshness |
| `CLAUDE_MD_MODE` | `maintainer` or `detect-only` (SKILL.md Step 1e repeats the check) | 📝 CLAUDE.md count drift |

## Cost-settings audit (suggest-only)

The `SECTION:COST` rows surface `settings.json` keys that reduce token spend.
They are never applied by the skill, never offered as a mutating picker
option, and never edited by `--fix` or `--aggressive`.

| Key | Why it cuts spend | Suggested |
|---|---|---|
| `effortLevel` | Lower effort means fewer thinking tokens on routine turns. `/effort` saves a level per model under `modelSettings`; the probe flags a model saved at `xhigh`. A top-level `effortLevel` in user settings is ignored on current models, so it is flagged as a leftover. Unset means the Claude Code default, `medium` | unset, or `/effort medium` |
| `autoCompactEnabled` | Caps runaway context growth, so fewer overflow re-reads | `true` |
| `env.MAX_THINKING_TOKENS` | A leftover value only: it does not cap models with adaptive reasoning, which is every current one. Lower the effort level instead | unset |
| `env.ENABLE_TOOL_SEARCH` | Defers MCP tool schemas; a large saving with many connected servers | `1` |
| `showThinkingSummaries` | Summaries cost fewer output tokens than full thinking | `true` |
| `cleanupPeriodDays` | Bounds transcript retention, so a smaller resume and search surface | `30` |
| `model` | A premium pin (`fable` or `opus`) on the main thread spends more on routine turns | inform only: route routine work to `sonnet` or `haiku` subagents |

Verdicts: `ok` satisfies the intent (do not surface); `missing` means unset;
`suboptimal` means set to a higher-spend value. `∅` in `current` means unset.
`COST_FLAGGED=n/a` means the probe could not read settings: render the row ⏭️.
`model` is inform-only: never suggest overriding the user's chosen model.

Example detail block printed under the scorecard when `COST_FLAGGED` is above 0:

```
### 💰 Cost settings — suggestions (not applied)
- effortLevel: xhigh for claude-opus-5-6 → medium  (run /effort medium on that model)
- env.MAX_THINKING_TOKENS: 10000 → remove  (no effect on current models)
- env.ENABLE_TOOL_SEARCH: unset → 1  (defers MCP tool schemas)

# To apply, paste into ~/.claude/settings.json after reviewing (these are your trade-offs):
"showThinkingSummaries": true,
"env": { "ENABLE_TOOL_SEARCH": "1" }
```

### Skill listing budget (inform only)

Claude Code lists every model-invocable skill's name and description at session
start, within a budget of 1% of the context window (8,000 chars on a 200k
model). On overflow it drops descriptions, least-used skills first. Commander
keeps its 12 core skills, and the menus they open, model-visible; the rest set
`disable-model-invocation: true`, so they cost nothing until typed (`/ccc-*`), picked from `/ccc-more` or
`/ccc-browse`, or offered by the router. `npm run measure:listing` in the
Commander repo prints the listing cost.

Middle ground, `skillOverrides` with `"name-only"`: the skill stays listed by
name, without its description, and stays in the `/` menu. It applies to your
personal and project skills, so use it to free budget for other skills:

```json
"skillOverrides": { "my-legacy-skill": "name-only", "old-deploy": "user-invocable-only" }
```

Per the docs, plugin skills are not affected by `skillOverrides`, so an entry
such as `"commander:ccc-xray": "name-only"` changes nothing; manage plugins
through `/plugin`. For plugin skills, `skillListingMaxDescChars` caps each
description and `skillListingBudgetFraction` (or `SLASH_COMMAND_TOOL_CHAR_BUDGET`)
raises the budget. Source: https://code.claude.com/docs/en/skills#override-skill-visibility-from-settings.

## Scorecard rubric

🟢 90–100 · 🟡 50–89 · 🔴 0–49 · ⏭️ n/a (probe failed or check skipped; never crash).
