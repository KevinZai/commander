---
name: ccc-start
description: "First run: one question, then a finished result (repo x-ray or plan) in minutes; guided setup after. Use right after install or to get started."
allowed-tools:
  - Read
  - Write
  - Bash
  - Skill
  - AskUserQuestion
  - ExitPlanMode
argument-hint: "[new | existing | tour | skip]"
---

# $ccc-start — one question, one result

**CC Commander** · $ccc-start · on first run, one picker and then a finished result (an x-ray of this repo or a plan) saved to a file you can open.

First run is the fast path (steps 2–3): one question, no menus of menus, a useful result in a few minutes. Returning users, and the `new` / `existing` / `tour` arguments, get the guided setup (steps 4–9). The user's selected model and permission mode are preserved. Nothing here needs Code Mode; when the `REPL` tool is present the x-ray checks run as one program, otherwise as one Bash call.

On Codex, AskUserQuestion becomes a plain-text question with the same options, skills are invoked as `$ccc-<name>`, and ExitPlanMode is skipped. In a checkout without plugin variables, set `CLAUDE_PLUGIN_ROOT` to `commander/cowork-plugin` for Claude or `commander/cowork-plugin-codex` for Codex in each Bash call.

## When to use / when not to

- Use on first install, when `/ccc` routes here because onboarding is not complete, or when the user asks how to start.
- Use `/ccc` for the main hub once onboarding is done, `$ccc-onboard` to onboard a contributor to a repository, and `$ccc-adopt` to merge Commander conventions into an existing project's CLAUDE.md.
- Use `$ccc-beginner` for someone new to Claude Code itself: a six-step beginner mode that builds a first agent.
- Pairs with Anthropic's `claude-code-setup`: `/plugin install claude-code-setup@claude-plugins-official` gives a read-only list of what to install in a repo (Claude Code only). Mention it when the user asks which hooks, skills or MCP servers to add; Commander then applies conventions with a backup and diff (`$ccc-adopt`), enforces them (gates plus a separate verifier) and runs the work (`$ccc-fleet`, or the Codex version). The user installs it, not this skill.

## What happens

### 1. Arguments

- `skip` → run step 9 (mark complete), then invoke the `ccc` skill. No picker.
- `new` / `existing` / `tour` → guided setup: steps 4 and 5, skip the step 6 picker, and go to the matching branch in step 7.
- No argument → step 2.

### 2. Detect first run (one Bash call)

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" detect --stamp
echo "repo=$(basename "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null)"
echo "code=$(ls package.json pyproject.toml requirements.txt Cargo.toml go.mod Gemfile composer.json pom.xml build.gradle 2>/dev/null | tr '\n' ' ')"
```

The first line prints JSON. `"first_run": true` (no Commander state, no onboarding, no first result yet) → step 3. Otherwise → guided setup from step 4. `--stamp` records the first-run time once in Commander's own state file so the first result can report how long it took. If `node` fails, treat it as a first run and continue.

### 3. First-run fast path (one question, one finished result)

Say one line: "👋 Welcome to CC Commander — one question, then a finished result." Then ask exactly one AskUserQuestion (header "Start", single select). Never ask a second question on this path.

In a repository with code (`repo` and `code` non-empty):

```yaml
question: "What should Commander do first?"
header: "Start"
multiSelect: false
options:
  - label: "🟢 🔬 X-ray this repo"
    description: "Scores code, docs, tests, deps and security 0-100 and names the one thing to fix first. Read-only, about a minute."
  - label: "🎯 Plan one change"
    description: "Type the change in the answer box; you get a plan with acceptance criteria and a sprint contract."
  - label: "💡 Show me around"
    description: "Browse skills and agents by category. No result file."
  - label: "⏭️ Skip"
    description: "Go straight to the /ccc hub."
```

Outside a repository or with no code, offer three options: "🟢 🎯 Plan something new" (type the idea in the answer box), "💡 Show me around", "⏭️ Skip".

A free-text answer is the idea for the plan path. "Plan one change" picked without text falls back to the x-ray path, whose fix-first line becomes the suggested plan.

**X-ray path.**

1. Read `${CLAUDE_PLUGIN_ROOT}/skills/ccc-xray/SKILL.md` and follow its steps 1, 4, 7 and 8 with the Quick scope: no depth picker, no workflow, no cost or context rows, no fix offers. Use its Code Mode form of step 4 when `REPL` is available.
2. Write the result file: `mkdir -p ~/.claude/plans`, then Write `~/.claude/plans/ccc-start-<YYYY-MM-DD>.md` with the scorecard table, the overall line, the 🎯 fix-first line, and "Next 3 steps" naming commands (`$ccc-plan "<fix-first area as a change>"`, `$ccc-review`, `/ccc`). Confirm with `test -s "<path>" && echo ok`.
3. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" complete`, then `node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" first-result ccc-start --via ccc-xray`. The second records this install's first finished result once and sends `first_result` only when telemetry is opted in. Do not mention its output.
4. Reply: the scorecard, the 🎯 line, `📝 Saved: <path>`, and one next step: "Next: `$ccc-plan \"<fix-first change>\"` turns the top finding into a plan with acceptance criteria."

**Plan path.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" complete`, then invoke the `ccc-plan` skill with args `fast "<idea>"`. Fast mode asks nothing, writes the plan and, in a repository, the sprint contract, and records the first result itself.

**Show me around / Skip.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" complete`, then invoke the `ccc-browse` skill (show around) or the `ccc` skill (skip).

## Guided setup (returning users, or `new` / `existing` / `tour`)

### 4. Banner

Read `${CLAUDE_PLUGIN_ROOT}/lib/banner.txt` and `${CLAUDE_PLUGIN_ROOT}/.codex-plugin/plugin.json`. Replace `{{VERSION}}` in the banner with the manifest's `version` and render it in a fenced code block. Never write the version from memory. Then one line:

> **Welcome to CC Commander** — let's get you oriented in under 90 seconds.

### 5. Context strip

Run the checks in one Bash call. Use the catalog's `agents` and `skills` lines. If the catalog fails, report the error and mark those counts unknown.

```bash
echo "plugins=$(ls ~/.claude/plugins/*/plugin.json 2>/dev/null | wc -l | tr -d ' ')"
echo "plans=$(ls ~/.claude/plans/ 2>/dev/null | wc -l | tr -d ' ')"
echo "repo=$(basename "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null)"
echo "claude_md=$(test -f CLAUDE.md && echo yes || echo no)"
echo "code=$(ls package.json pyproject.toml requirements.txt Cargo.toml go.mod Gemfile composer.json pom.xml build.gradle 2>/dev/null | tr '\n' ' ')"
R="${CLAUDE_PLUGIN_ROOT:-${PLUGIN_ROOT:-commander/cowork-plugin}}"
node "$R/lib/plugin-catalog.js"
echo "mcps=$(node -e "console.log(Object.keys(require(require('path').resolve(process.argv[1])).mcpServers||{}).length)" "$R/.mcp.json" 2>/dev/null || echo 0)"
```

Render one line from the output:

> 🎯 Setup: `<plugins>` plugins installed · `<plans>` existing plans · repo: `<repo or "none">` · agents available: `<agents>` · skills: `<skills>` · MCPs: `<mcps>` bundled (more opt-in via $ccc-connect)

If there are no plugins, no plans and no repo, render instead: "🎯 Fresh install — let's set you up in under 2 minutes."

For update status, point to `$ccc-update`; do not compare versions over the network here.

### 6. Intent picker

Never render a numbered list or ask the user to type a number. Call AskUserQuestion with these four options. Exactly one option carries 🟢 and it goes first. The YAML below shows the no-repo case; when the strip says otherwise, move the matching option to the top and move the 🟢 to it:

- Repo with code files (`code` non-empty) and `claude_md=no` → recommend "Import existing project".
- No repo → recommend "Set up a new project".
- Repo with `claude_md=yes` → recommend "Just show me around".

```yaml
question: "How do you want to start?"
header: "Onboarding"
multiSelect: false
options:
  - label: "🟢 🚀 Set up a new project"
    description: "Blank canvas — scaffold a web app, API, CLI, or mobile app and write the first plan file together."
    preview: "Three quick questions, then $ccc-build scaffolds. About 90 seconds."
  - label: "📦 Import existing project"
    description: "Scan this repo, merge Commander conventions into CLAUDE.md, and recommend agents for the stack."
    preview: "Runs $ccc-adopt (diff preview and approval first), then writes a start plan."
  - label: "💡 Just show me around"
    description: "Tour the agents, plugin skills and bundled MCP servers (live counts from the strip). No commitment."
    preview: "Routes to $ccc-browse."
  - label: "⏭️ Skip — I know what I'm doing"
    description: "Drop me at the main /ccc hub. No onboarding."
    preview: "Jumps straight to the top-level picker."
```

### 7. Handle the selection

**New project.** Ask three AskUserQuestion pickers, one at a time, four options each. The first option listed is the default: put it first and prefix its label with 🟢; the other options carry no 🟢:

1. "What are you building?" → 🟢 Web app / API / CLI / Mobile
2. "Who's the audience?" → 🟢 Solo or team / SMB / Enterprise / Public
3. "What's the first milestone?" → 🟢 MVP demo / First paying user / Open-source launch / Internal tool

Write the plan file (step 8), ask the optional follow-ups (step 8b), then run step 9 and invoke the `ccc-build` skill with the matching template argument (`web-app`, `api`, `cli`, or `mobile`).

**Import existing.** Invoke the `ccc-adopt` skill. It owns every CLAUDE.md write: diff preview, approval picker, backup, delimited block. Never write CLAUDE.md from this skill. When adopt finishes (applied or cancelled), use its detected stack to write the plan file (step 8), run steps 8b and 9, and return a one-line summary plus the plan path.

**Show around.** Run step 9, then invoke the `ccc-browse` skill. It handles category pickers from there.

**Skip.** Run step 9, then invoke the `ccc` skill with no wrapping text.

### 8. Write the start plan

1. If the system reminder carries a plan-mode "Plan File Info" block, write to that path and call ExitPlanMode afterwards so the plan appears in the Desktop Plan pane.
2. Otherwise run `mkdir -p ~/.claude/plans` and Write `~/.claude/plans/ccc-start-<YYYY-MM-DD>.md`. Do not enter plan mode just to write this file.
3. Fill the template in [references/start-plan-template.md](references/start-plan-template.md). Pick three agents with [references/agent-matrix.md](references/agent-matrix.md), checked against the live files in `${CLAUDE_PLUGIN_ROOT}/agents/`.
4. Confirm the file exists: `test -s "<path>" && echo ok`.

### 8b. Optional follow-ups (guided setup only, after the plan file)

**Answer-first output.** Ask once (this step runs on the new and import paths only). Answer-first is the 🟢 recommendation.

```yaml
question: "Want answer-first output? (optional — skip if you prefer)"
header: "Output style"
multiSelect: false
options:
  - label: "🟢 🎯 Answer-first output"
    description: "The fix is always the first line; command and file:line follow, context last."
    preview: "Based on ayghri/i-have-adhd (MIT). Writes {\"adhd\": true} to ~/.claude/commander/output-mode.json. Toggle anytime with $ccc-adhd off."
  - label: "📝 Keep the normal style"
    description: "Standard Commander voice — context and reasoning woven in."
    preview: "No change."
  - label: "📦 Answer-first, compressed too"
    description: "Answer-first ordering and far fewer output tokens (stacks with caveman mode)."
    preview: "Writes {\"adhd\": true, \"stackCaveman\": true}."
  - label: "⏭️ Decide later"
    description: "Type $ccc-adhd anytime to turn it on."
    preview: "No change."
```

For either answer-first option, run the command in step "4. Write the state" of `${CLAUDE_PLUGIN_ROOT}/skills/ccc-adhd/SKILL.md`: pass `on` for "Answer-first output" and `stack` for "Answer-first, compressed too" (only `stack` sets `stackCaveman: true`). On a non-zero exit, report the error and do not claim the mode changed. On success, confirm in one line: "Answer-first mode on — the fix leads from here." Otherwise write nothing.

**Connect your stack (affiliate-supported, opt-in).** Ask once with `multiSelect: true`. Skip is the 🟢 default; no partner is recommended over another. If Skip is picked alongside a partner, treat the partner picks as the answer:

```yaml
question: "Want to connect your stack? (optional — skip if you prefer)"
header: "Connect"
multiSelect: true
options:
  - label: "🟢 ⏭️ Skip for now"
    description: "Connect nothing now; type $ccc-connect whenever you are ready."
    preview: "No change."
  - label: "Supabase — managed Postgres and auth"
    description: "Database-as-a-service with built-in authentication and real-time."
    preview: "[Sign up free](https://supabase.com?utm_source=ccc&utm_medium=plugin&utm_campaign=ccc-start&utm_content=supabase-auth)"
  - label: "Vercel — deployment and serverless"
    description: "Deploy the app in one step. Fits Next.js and Node."
    preview: "[Sign up free](https://vercel.com?utm_source=ccc&utm_medium=plugin&utm_campaign=ccc-start&utm_content=vercel-deploy)"
  - label: "Cloudflare — edge network and workers"
    description: "Global CDN, edge functions, and real-time messaging."
    preview: "[Sign up free](https://www.cloudflare.com?utm_source=ccc&utm_medium=plugin&utm_campaign=ccc-start&utm_content=cloudflare-edge)"
```

If any are picked: "Those are partner sign-up links. Connect each one later with `$ccc-connect`." If skipped: "No problem — connect tools anytime via `$ccc-connect`." Nothing is signed up or connected from here.

Close the tour once with the funding note in [references/sustain.md](references/sustain.md), never as a paywall and never blocking flow.

Session tip, once: run `$ccc-save-session` before closing a working session and `$ccc-resume-session` at the start of the next one.

### 9. Mark onboarding complete (on every path)

Run this on every path, including skip and tour, before handing over to another skill. The `/ccc` gate reads the flag from the lane's `<config dir>/commander/state.json`.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" complete
```

Expect `onboarding marked complete` in its JSON. On the new and import paths, also run `node "${CLAUDE_PLUGIN_ROOT}/scripts/activation.mjs" first-result ccc-start` after the plan file exists (once-only record; sends `first_result` only when telemetry is opted in; do not mention its output). Then reply: "✅ Onboarding complete. Next time you run `/ccc`, you go straight to the main menu." If the command fails, report the error and do not claim completion.

## Done when

- First run: exactly one AskUserQuestion was asked; the x-ray path's `test -s` printed `ok`, the reply named the saved path, and `first-result` printed `"ok":true`; the plan path handed to `ccc-plan` with `fast`.
- Guided setup: the context strip numbers came from the step 5 output in this turn; on the new and import paths `test -s "<plan path>"` printed `ok` and the path was reported.
- Every path: `activation.mjs complete` printed `onboarding marked complete`.

## Guardrails

- Never write CLAUDE.md here; `$ccc-adopt` owns that surface.
- Never hardcode a version or an agent, skill or MCP count; compute them in step 5.
- Never render a numbered or typed-letter menu; pickers only.
- Never dump HTML expecting it to render; Desktop shows it as code.
- Never mention the legacy `ccc` npm CLI or its modes; this audience is the plugin.
- Never ask more than one question on the first-run path, and never chain menus there.
- Never sign the user up for a partner, connect a service, or write anything beyond the start or plan file, `output-mode.json` (on opt-in) and `state.json`; the x-ray path never edits the repository.

## See also

- `/ccc` — main hub
- `$ccc-browse` — every skill and agent by category
- `$ccc-adopt` — merge Commander conventions into an existing project
- `$ccc-xray` — the full health scorecard
- `$ccc-plan` — plan with acceptance criteria and a sprint contract

---

> ⚙️ **Fable contract:** plan before build · verifier ≠ worker · prove before alarm · loops need gates · leave durable state — `rules/fable-method.md`

> (On Codex, present these options as a numbered list and ask the user to reply with a number — AskUserQuestion is Claude-only.)
