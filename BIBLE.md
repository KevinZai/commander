# CC Commander — by Kevin Zicherman
> Updated: 2026-11-03 | Version: 8.4.1 (see package.json) | Non-coder friendly. Practical examples throughout.
> Sources: 200+ best practices distilled from: ykdojo 45 tips · hooeem Claude Certified Architect Guide · aiedge_ Skills 2.0 Guide · dr_cintas Cowork Complete Guide · MichLieben Vibe Marketing ($7M B2B) · coreyganim Cowork Plugins Guide · GriffinHilly Weekly Loop/COMP System · bekacru Agent Auth Protocol · SuperClaude Framework · chddaniel Mobile Dev · Trail of Bits · Anthropic Official Docs

> **Which document?** **BIBLE.md = learning guide (you are here).** CHEATSHEET.md = daily reference (quick lookup). SKILLS-INDEX.md = skill discovery (search by keyword/category).

> **The competitive moat:** Claude Code has 500+ skills and 50+ plugins. Every beginner hits the same wall — **info paralysis**. CC Commander is the first guided PM layer that reads your project state, picks ONE next step, and names the exact tool to use (including competitor plugins when they're the right call). Every other plugin is a slice. CC Commander is the map.
> **Latest: v8.4.1** is a fix release: Commander no longer shows tool-call budget messages you did not ask for, the 95% context message no longer claims your work was saved, `/ccc-doctor` and `/ccc-update` find the plugin when `CLAUDE_CONFIG_DIR` is set, the build pipeline offers gstack and Superpowers skills under their real names, and the Codex plugin shows the same name as the Claude one, Commander. No skill, agent or hook was added or removed. The release before it added `/ccc-consensus`: models from two providers judge one major decision before you commit. `/ccc-plan` began checking its acceptance criteria before you approve them and stopped changing approved ones unasked. Its other fixes were mostly for the hosted server, whose billing stays off; revoking its license keys works once migration `005` is run. v8.3.1 was a fix release: the hosted server finds and installs catalog skills again, a split-mode task is no longer lost when a tmux pane closes during launch, the interactive menu shows the right vendor count, the docs FAQ page builds and old docs addresses redirect, and the bundled database migration no longer lets users change their own tier. The Desktop plugin's skills, agents and hooks did not change in it; the release before it followed Anthropic's Opus 5.6 prompting guidance, wrote a shorter CLAUDE.md (the template went from 155 lines to 53), ran the `builder` and `reviewer` agents at `medium` effort on Claude, made `/ccc-doctor` and `/ccc-tuneup` read the effort level Claude Code really uses, and stopped bundling `rtk`. v8.2.2 moved the default and fast tiers to Claude Opus 5.6 and Sonnet 5.6 (Claude Code 2.1.354 or later on the Anthropic API) and Codex deep work to GPT-6.3 Astra, dropped four unneeded hook registrations, and stopped Codex from rejecting its tool hooks. v8.2.1 fixed CLI crashes in narrow terminals, recovery from a damaged `history.json`, build cancellation, streamed output, session IDs and costs, and made skills, sessions and Mission Control follow the selected profile; the skill browser pages through every skill, deep review covers uncommitted changes, and the VS Code extension prompts for a literal task and lists every shipped agent. v8.2.0 asked before it ran a skill (new default routing mode `ask`: it scores your prompt, names the skill it would use and why, and waits for a yes), rewrote Commander's prompts to get out of the model's way (goal, reason and done criteria instead of step-by-step scripts; one completion check; delegation left to judgment), added `/ccc-beginner`, and hardened the CLI spend gate, the signed task queue and the hosted server. v8.1.9 shipped the safe installer to people installing from the latest tag, ran CCC skills on every turn and every fleet worker, and made the secret guard and config protection fail closed. v8.1.6 added `ccc hold set|clear|show`, the one writer of the lane's `fleet-hold.json`, and fixes `pr-wait` (time limit, hand-back when no AI reviewer arrives), the Codex mirror's executable bits and the Superfleet status line's time-zone parsing. The 8.1.5 release made the permission gate deny every force-push and remote-delete form, folds the context-warning hook into `context-guard`, fixes several hook, telemetry and session bugs, shows each lane's 7-day usage window next to the 5-hour one in the Superfleet status line and in `ccc checkin` (a new `usage` block), and adds nine on-demand PR-workflow skills adapted from t3dotgg/tstack (`/ccc-full-send`, `/ccc-babysit-pr`, `/ccc-council` and six more; now 30 model-visible, 65 on demand) with CCC's safety rules: no force-push, draft PRs and the full local suite before every push. v8.1.4 loaded most skills on demand, turned telemetry and outbound lookups off by default, closed the status-line injection hole, added saved auto-routing modes with an offline routing eval, and added a one-channel `/ccc-broadcast` option. v8.1.3 made CCC lane-aware: `ccc checkin --json` for the Fleet dispatch gate, per-lane state in `<config dir>/commander`, a green `ccc doctor` hook chain and a Superfleet status-line segment. The release before it fixed the status line: it reads the CCC version from the installed plugin and shows the lane from `CLAUDE_CONFIG_DIR`. The previous fix release brought a secret scan that cannot be silently disabled, session state keyed on the real session id, skill pickers that fit the tool schema, correct installer config dir and Sonnet cost pricing. v8.1.0 added MCP catalog annotations and reliable cloud test startup. The October 2026 revamp remains included: `/ccc-codex` manages the Codex CLI from Claude, the Commander HUD mod draws a status band above the prompt, six plugin workflows ship as `/commander:<name>`, eight plugin evals guard the core skills, six of the hook events added since August are wired (24 events, 43 handlers), and every model reference moved to the Claude 5.5 generation and the GPT-6 family. See [What's New in v8](#whats-new-in-v8). Earlier releases are in [CHANGELOG.md](CHANGELOG.md).

---

## What's New in v8

> Introduced in 8.0.0 (2026-10-13) — full notes in [CHANGELOG.md](CHANGELOG.md).

### `/ccc-codex` — the Codex CLI from inside Claude

One click-first skill for the whole Codex surface: `codex doctor`, model selection, plugins and marketplaces, MCP servers, installing Commander's agents as Codex TOML subagents in `~/.codex/agents/`, Codex Cloud tasks, remote control, `codex review`, `codex update`, `/import` guidance and `config.toml` edits. Every config write asks first, backs the file up and verifies with `codex doctor --json`.

### Load on demand and safe defaults

- **Claude sees 30 of the 95 plugin skills.** The 12 core skills (`ccc`, `ccc-build`, `ccc-review`, `ccc-research`, `ccc-security`, `ccc-plan`, `ccc-testing`, `ccc-suggest`, `ccc-systematic-debugging`, `ccc-design`, `ccc-qa`, `ccc-save-session`) plus the skills their menus open are model-visible; the other 65 load on demand (`disable-model-invocation: true`). Type `/ccc-<name>` to open any of them; when a prompt matches one, the router offers it in a menu instead of invoking it. The skill listing dropped from 22,643 chars (283% of the 8,000-char budget, truncated) to 7,218 chars (90.2%); `npm run measure:listing` re-measures it and `npm run check:listing` fails the build if it goes over budget.
- **Skills keep your model.** No plugin skill pins `model:` or `effort:` any more, so the model and effort you picked stay in force; agents keep their own aliases when a skill delegates.
- **Telemetry is opt-in.** Nothing is sent unless you set `CCC_TELEMETRY=1` (or `"telemetry": true` in `~/.commander/config.json`). `CCC_OFFLINE=1` (or `"offline": true`) blocks every call Commander makes itself: telemetry, the session-start update check and the CI ticker. The CI status lookup through your own `gh` login is opt-in with `CCC_CI_TICKER=1`. `ccc doctor` prints the current mode. The hosted server at `mcp.commanderplugin.com` is a separate service described in the [privacy policy](https://commanderplugin.com/privacy).
- **Cost ceiling off by default.** `cost-ceiling-enforcer` only counts tool calls when `CCC_COST_CEILING=<units>` or `costCeiling` in the lane config is set (`0` or `off` disables it). When it trips it denies the tool call with a readable reason and names the lane config file it read.
- **Voice layer opt-in.** `voice-injector` adds nothing at session start unless `CCC_VOICE=1` or `"voice": true` is set.
- **One lane resolver.** `commander/lib/lane.js` resolves the lane (`CCC_CONFIG_DIR` > `CLAUDE_CONFIG_DIR` > `~/.claude`) with aliases from `DEFAULT_ALIASES` (`guestnetworks` → `ai5`) overlaid by `lanes.aliases` in `~/.commander/config.json`; the status line and `ccc doctor --instances` use the same table.
- **Elicitation hooks log documented fields.** `elicitation-logger` and `elicitation-result-handler` record `mcp_server_name`, `mode`, `elicitation_id`, `action` and `session_id`, omit absent fields, and never log the message, URL, requested schema or content.

### The Commander HUD mod

A Claude Mod (`commander/cowork-plugin/mods/commander-hud/`) draws one line above the prompt: Commander Method state, running agents, the session's tool-call budget and an update pill. `/ccc-hud` toggles it (`on`, `off`, `status`) without starting a model turn. It only observes — no tool, permission or prompt hooks, no model calls, no network — and reads only `~/.claude/commander/`. Needs Claude Code 2.1.287+ (Desktop 2.1.286+); older clients ignore it. Details: [docs/MODS.md](docs/MODS.md).

### Plugin workflows

Six dynamic workflows ship in the plugin and run as `/commander:<name>`: `ccc-audit`, `ccc-deep-review`, `ccc-fleet-run`, `ccc-migrate`, `ccc-prompt-audit` and `ccc-release-audit`. Each fans out agents and has a fresh agent confirm or refute every finding before it reaches you.

### Plugin evals

Fourteen `claude plugin eval` cases under `commander/cowork-plugin/evals/` (hub, plan, plan-contract, review, doctor, fable, update, suggest, codex, build, ship, start, xray, consensus):

```bash
claude plugin eval ./commander/cowork-plugin --case ccc-plan --runs 3
claude plugin eval ./commander/cowork-plugin --allow-tools Write Bash --runs 3
```

A run pre-approves only read-only tools. The build, codex, doctor, plan-contract, review, ship, start and xray cases call Bash or Write, so grant those with `--allow-tools` (put the target first); otherwise the tools are removed and those cases score low. Bash grants run under Claude Code's sandbox (code.claude.com/docs/en/plugin-evals, fetched 2026-11-30).

### New hook events

24 lifecycle hooks, 43 handlers. New in v8:

| Event | Handler | What it does |
|---|---|---|
| `PermissionDenied` | `permission-denied-logger` | Auto-mode denials reach `/ccc-safety` |
| `PostModelSwitch` | `model-switch-logger` | Routing telemetry and a tier reminder |
| `TeammateIdle` | `fleet-telemetry` | Fleet telemetry |
| `CwdChanged` / `DirectoryAdded` | `session-state-sync` | Session state follows the working directory |
| `FileChanged` | `stale-claude-md-nudge` | Stale-instructions nudge when `CLAUDE.md` changes (watch list seeded at SessionStart) |

`WorktreeCreate` and `WorktreeRemove` are deliberately not registered: a hook on either replaces git's own worktree handling. The Codex mirror wires 9 of Codex's 14 events (Commander registers no PreCompact or PostCompact handler; Interrupt, PreModelRequest and PostModelRequest have no Claude source).

### Routing

| Tier | Claude alias | Codex | Use |
|---|---|---|---|
| Deep | `fable` (Fable 5.2) | `gpt-6.3-astra` | architecture, migrations, threat models, verification |
| Default | `opus` (Opus 5.6) | `gpt-6.2-sol` | implementation, review, orchestration |
| Fast | `sonnet` (Sonnet 5.6) | `gpt-6-sol` | bounded edits, docs, routers |
| Bulk | `haiku` (Haiku 5.5) | `gpt-6-luna` | classification, extraction, hook-side summaries |

Agents name an alias, never a pinned id, so they track the newest model in each line.

---

## Table of Contents

### The Commandments
- [Golden Rules](#golden-rules) — The 7 non-negotiable principles
- [The Kevin Z Method](#the-kevin-z-method) — Build types, CCC domains, checklists, the Commander Method (12 pillars)
- [The Loop Taxonomy](#the-loop-taxonomy) — 4 loop primitives, `/goal`/`/loop`/`/schedule`, verifier-separation, state files
- [The Intelligence Layer](#the-intelligence-layer) — How `/ccc-suggest` kills info-paralysis (3 reasoning tiers + always-on PM loop)
- [What's New in v8](#whats-new-in-v8) — `/ccc-codex`, the HUD mod, plugin workflows, evals, new hook events, routing, load on demand and safe defaults
- [The 95 Plugin Skills](#the-95-plugin-skills) — The curated plugin surface

### The Chapters
- [Chapter 1: Genesis](#stage-1-starting-a-new-project) — Starting a New Project
- [Chapter 2: Foundations](#stage-2-daily-development-loop) — Daily Development Loop
- [Chapter 3: Construction](#stage-3-building-features) — Building Features
- [Chapter 4: Debugging](#stage-4-debugging--fixing) — Fixing & Debugging
- [Chapter 5: Deployment](#stage-5-shipping--production) — Shipping & Production
- [Chapter 6: Autonomy](#stage-6-long-running--autonomous-work) — Long-Running & Autonomous Work

### The Appendices
- [CC Commander](#cc-commander) *(v8.4.1 — Desktop plugin + CLI, Desktop-first)*
- [Built on Claude Agent SDK](#built-on-claude-agent-sdk) *(brain/hands + 23 specialist sub-agent personas)*
- [Intelligence Layer Deep Dive](#intelligence-layer-deep-dive) *(v5.1.0 — 4 modules that make CCC smart)*
- [CLAUDE.md Templates](#claudemd-templates)
- [Skills Catalog](#skills-catalog)
- [Commands Reference](#commands-reference)
- [Tools Reference](#tools-reference)
- [Prompt Templates](#prompt-templates)
- [The 45 Tips — Quick Reference](#the-45-tips--quick-reference-ykdojo)
- [Power Combos](#power-combos) *(advanced only — full table in CHEATSHEET)*
- [Workflow Modes](#workflow-modes) *(10 modes)*
- [Prompt Library](#prompt-library) *(36+ templates)*
- [Integrations](#integrations) *(Agency Orchestrator + OpenClaw)*
- [Proactive Automation Suite](#proactive-automation-suite) *(24 kit-native hooks)*
- [Settings Reference](#settings-reference)
- [Appendix A: Model Selection](#model-selection)
- [Appendix B: Contributor Credits](#contributor-credits)
- [Claude Certified Architect — Domain Summary](#claude-certified-architect--domain-summary)

---

## Golden Rules

> For commands, CLI flags, and model tables see **CHEATSHEET.md**.

1. **Plan before coding** — `/ccc-plan` every multi-step task
2. **Context is milk** — fresh + condensed = best output
3. **Verify, don't trust** — always `/ccc-verify` before done
4. **Subagents = fresh context** — parallel work, no bloat
5. **CLAUDE.md = investment** — your rules compound over time
6. **Boring solutions win** — AI has a bias for complexity; push back
7. **Operationalize fixes** — every bug → test → rule update

---

## The Kevin Z Method

> Run `/ccc-init` to get this automatically configured. The decision tree asks these questions and sets up your project.

### Build Type Selection

Before touching ANY code, answer one question: **What kind of build is this?**

| Build Type | Time | Approach | Model | CCC Domains |
|------------|------|----------|-------|----------------|
| **QUICK** | <4 hours | Direct execute, ship fast | Sonnet | Stack-specific only |
| **DEEP** | 1-5 days | Spec-first, TDD, subagents | Opus | mega-{domain} + ccc-testing |
| **SAAS** | 1-4 weeks | Full lifecycle: scaffold→auth→billing→ship | Opus | ccc-saas + ccc-seo + ccc-testing + ccc-devops |
| **OVERNIGHT** | 6-12h autonomous | Checkpoints, error recovery | Opus | overnight-runner + domain skills |
| **ARCHITECTURE / THREAT-MODEL / MIGRATION** | Any | Deep reasoning, multi-angle analysis | Fable 5.2 | `/model fable` — escalation tier only |

### Orchestrator / Executor Model

This is the Kevin Z way to spend model budget: **pay for Fable on the thinking, not the typing.**

Use a high-reasoning orchestrator for ambiguity, judgment, and acceptance criteria. Use a cheaper execution runtime for the token-heavy reads, writes, diffs, and test loops.

| Role | Job | Default Tool |
|------|-----|--------------|
| **Orchestrator** | Compress fuzzy intent into a Skill.md-style goal file with concrete done-when checks. It does not write production code. | Claude Fable 5.2 `effort: high`, or Opus 5.6 |
| **Executor** | Implements the goal file exactly, runs its own tests as a first gate, and reports evidence — the orchestrator (or a fresh verifier) independently confirms. It does not re-plan. | The Codex CLI executor (GPT-6.2 Sol, or GPT-6.3 Astra for deep work) via `codex`, or a Sonnet subagent |
| **Verifier** | Re-reads the goal file and checks every acceptance criterion before calling the work done. | Same Fable/Opus orchestrator |

Run `/ccc-orchestrate` when the work is big enough that planning and execution should be split. The orchestrator writes the goal file, dispatches the Codex CLI executor (GPT-6.2 Sol) through the `codex` adapter or a Sonnet subagent, then verifies against the checklist. If one criterion fails, re-dispatch only that gap.

Run `/ccc-handoff` frequently. Context quality decays as the window fills; the fix is not one giant compaction at the end. Write a dense handoff file, start a fresh chat, and resume from the saved state while the problem is still crisp.

Run `/ccc-adopt` once inside any existing non-CC-Commander project. It merges the Orchestrator/Executor doctrine into that project's `CLAUDE.md` inside a marked block, preserves local rules, detects the stack, and prints the CCC skills/agents worth using there.

### CCC Domains (Load ONE, Get Everything)

| CCC Domain | Skills Inside | What It Covers |
|------------|--------------|----------------|
| `ccc-seo` | 18 | Technical SEO, AI search, content strategy, analytics, programmatic SEO |
| `ccc-design` | 39 | Animations, visual effects, design systems, landing pages, Impeccable polish suite |
| `ccc-testing` | 15 | TDD, E2E, verification, QA, regression, visual testing, load testing |
| `ccc-marketing` | 45 | Content, CRO, channels, growth, intelligence, sales |
| `ccc-saas` | 20 | Auth, billing, database, API, frontend stack, metrics, CRO |
| `ccc-devops` | 20 | CI/CD, containers, AWS, monitoring, zero-downtime deploy, Terraform |
| `ccc-research` | 8 | Deep research, literature review, competitive analysis, data synthesis |
| `ccc-mobile` | 8 | iOS, Android, React Native, Flutter, Expo, app store optimization |
| `ccc-security` | 9 | Pen testing, OWASP, supply chain, secrets management, threat modeling |
| `ccc-data` | 8 | ETL pipelines, data warehousing, analytics, visualization, ML ops |
| `ccc-makeover` | 3 | `/xray` project audit + `/makeover` design swarm + report generation |

### Automatic Checklists

#### Quick Build
- [ ] Build the thing
- [ ] `/ccc-verify` — works end-to-end
- [ ] `git commit` — conventional commit
- [ ] Ship

#### Deep Build
- [ ] `/ccc-init` — deep build, skills loaded
- [ ] `/ccc-plan` — spec interview complete
- [ ] New session with spec
- [ ] TDD: write failing tests first
- [ ] Implement until tests pass
- [ ] `/ccc-code-review`
- [ ] `/ccc-verify` — full verification
- [ ] `operationalize-fixes` if bugs found
- [ ] `/ccc-pr` — create draft PR

#### SaaS Build
- [ ] `/ccc-init` — SaaS build, template selected
- [ ] Scaffold from starter template
- [ ] Auth (better-auth)
- [ ] Database schema (drizzle-neon)
- [ ] Core features via spec-driven sessions
- [ ] Billing (stripe-subscriptions)
- [ ] Dashboard + analytics
- [ ] SEO (ccc-seo)
- [ ] E2E tests (ccc-testing)
- [ ] Deploy (ccc-devops)

#### Overnight Build
- [ ] `/ccc-init` — overnight build configured
- [ ] Define batch tasks + error strategy
- [ ] Set checkpoint frequency
- [ ] Launch with `overnight-runner`
- [ ] Review checkpoints in morning

---

### The Commander Method

> **Distilled from frontier-model practice, written to run on any model.** Frontier-model results come from the *system around the model*, not just raw capability. Every instinct that makes a frontier model reliable — refusing a single pass, isolating blast radius, verifying against ground truth, treating context as disposable, operating like a PM instead of a typist — can be externalized as a gate any model can follow. Arm it with `/ccc-fable on`. Full text: `commander/cowork-plugin/rules/fable-method.md`.

**The one-line version:** *judgment as process.* When the model is weaker, the process must be stronger.

**The 12 pillars, as gates (checkable), not values (aspirational):**

| # | Pillar | Gate question |
|---|--------|----------------|
| 1 | Orchestrate, don't type | Is the plan written down with acceptance criteria before implementation started? |
| 2 | Never trust a single pass | Who verified this, and were they the one who made it? |
| 3 | Loops with gates | What is the verifier, where is the state file, and what stops this? |
| 4 | Prove it before you alarm | What's the evidence, and what would disprove this? |
| 5 | Isolation and blast-radius control | Is the main tree tracked-clean, and did the agent verify its worktree before editing? |
| 6 | Truth over cache | Is this from the source of truth, or from something that could be stale? |
| 7 | Context is disposable; state is durable | If this session died right now, could a fresh one resume from durable state alone? |
| 8 | Delegation discipline | Could a competent stranger execute this brief without asking me anything? |
| 9 | Lead with the outcome | Does the first sentence contain the answer? |
| 10 | The proactive PM posture | Did I evaluate IMPROVE/SCOPE/AUDIT, and did I resist executing the flags inline? |
| 11 | Effort calibration | Did a small pilot validate this approach and its cost before scaling it? |
| 12 | Operationalize every fix | What prevents this exact class of bug from recurring, and is that prevention mechanical? |

**Model-agnostic promise:** a frontier model does some of this by instinct; a mid-tier model does none of it by instinct. That's why every pillar is a gate rather than a value — Sonnet, GPT, or any executor following these gates produces frontier-shaped results. The weaker the model, the more the gates matter. **The method IS the moat.**

**Related:** `/ccc-fable` (arms the doctrine as a session contract) · `rules/workflow-first.md` (Pillars 1, 2, 6, 7, 8, 9, 11 as ambient session rules) · `rules/common/reasoning-hygiene.md` (Pillar 4 in full) · `/ccc-orchestrate` (Pillar 1 implementation) · `/ccc-suggest` (Pillar 10 implementation).

---

## The Loop Taxonomy

> **Pillar 3 (Loops with gates), operationalized.** `/ccc-loop` is the entry point — pick the right loop primitive before you reach for one by habit. Full text: `commander/cowork-plugin/skills/ccc-loop/SKILL.md`.

Claude Code has **four loop primitives**, not one:

| Type | Trigger | Stop criteria | CCC primitive | Best for |
|---|---|---|---|---|
| **Turn-based** | A user prompt | Claude judges "done" itself | Just run the skill directly | Short one-off tasks |
| **Goal-based** | A manual prompt, real-time | Goal achieved OR max turns — an evaluator model checks the condition every time Claude tries to stop | `/goal` | Verifiable exit criteria (test count, score threshold, exact command output) |
| **Time-based** | An interval | You cancel it, or work completes | `/loop` (local) + `/schedule` (cloud) | Recurring work, polling external systems |
| **Proactive** | An event or schedule, no human in real time | Each task exits on its own goal; the routine runs until turned off | `/schedule` + `/goal` + dynamic Workflow + auto mode | Recurring streams of well-defined work |

### Should this be a loop? (gate before you build one)

All four must be true, or the loop costs more than it returns:

1. **Recurs at least weekly** — a one-time job is better served by one good prompt.
2. **Verification is automated** — a test suite, linter, or build that can fail the work without a human in the room.
3. **Your token budget absorbs the waste** — loops re-read context, retry, explore, whether they ship anything or not.
4. **The agent has real tools** — logs, a reproduction environment, the ability to run what it writes and see what breaks.

### `/goal` — deterministic stop conditions (Claude Code v2.1.139+)

```
/goal <what "done" looks like> [, stop after N tries]
```

The evaluator judges only what Claude has already surfaced in the conversation — it doesn't run commands itself. State the check, not just the goal: `"npm test exits 0"`, not `"tests pass"`.

```
/goal run /ccc-review until there are zero 🔴 Critical or 🟠 High findings, stop after 5 passes
/goal get the /ccc-xray health score to 90 or above, stop after 5 tries
```

### `/loop` and `/schedule` — time-based

```
/loop [interval] <prompt-or-skill>     # 5m, 30m, 1h, or self-paced if omitted
```

`/loop` runs on your machine — closing it stops it. Graduate to `/schedule` when the work should survive your laptop closing.

### The verifier-separation rule (non-negotiable)

**The agent that does the work must not be the agent that grades it.** Without a real, independent check, you don't have a loop — you have an agent agreeing with itself on repeat. Spawn a *second* persona for the check step (Agent tool), or route through `/ccc-review` / `/code-review` instead of letting the implementer self-certify.

### State-file convention

Any loop that resumes across runs writes state to `.claude/loop-state/<loop-name>.json`:

```json
{
  "iteration": 3,
  "lastRun": "2026-07-06T14:32:00Z",
  "attempted": ["fix-1", "fix-2"],
  "stopCondition": "zero blocking findings",
  "history": [{ "iteration": 1, "result": "2 blockers found", "ts": "..." }]
}
```

Without this, each pass repeats the same mistake because it doesn't know what was already tried. The status-line shows `🔁` when a loop is active (`CLAUDE_LOOP_ACTIVE`).

**Common `/loop` + CCC patterns:** `/loop 5m /ccc-doctor` (health check) · `/loop /ccc-review` (self-paced audit) · `/loop /ccc-suggest` (always-on PM — see below) · `/goal run /ccc-review until zero blocking findings, stop after 5 passes` (deterministic cleanup) · `/schedule nightly /ccc-devops security-scan` (survives laptop close).

**Related:** `commander/cowork-plugin/skills/ccc-loop/SKILL.md` (full taxonomy) · `rules/fable-method.md` Pillar 3 (the gate this section operationalizes) · `/ccc-suggest` (the one skill CCC recommends running as a standing loop).

---

## The Intelligence Layer

> *The meta-methodology. This is how CC Commander answers the hardest question in AI coding: **"what should I do next?"***

Every beginner hits the same wall at session 3: **info paralysis.** 500+ skills. 50+ plugins. 15 slash commands. Where do you click? CC Commander's `/ccc-suggest` collapses that wall. It reads your project, scores three reasoning tiers, and returns **one starred recommendation** with plain-English reasoning and named third-party plugins.

### The three reasoning tiers

`/ccc-suggest` fires these signals in order. The highest-priority hit wins — no round-robin, no hedging.

#### Tier 1: Strong signals (hard state)

Direct, unambiguous facts about your project. These override everything.

| Signal | Recommendation |
|---|---|
| Open PR with unresolved review comments | `/ccc-review` with the reviewer agent |
| Failing test in `tests/` | `systematic-debugging` skill + the `debugger` agent |
| Dirty worktree with >20 uncommitted files | `/ccc-ship` pre-flight or `/ccc-review diff` |
| Mid-plan session (`tasks/plan-*.md` modified in last hour) | `/ccc-build` — resume execution from plan |
| New Linear ticket assigned to you | `/ccc-linear pick` → `/ccc-plan` |
| `.env` tracked in git | `ccc-security` domain — secrets remediation |

#### Tier 2: Stack signals (project shape)

Detected from `package.json`, `Dockerfile`, `go.mod`, `.github/workflows/`, framework manifests. Matches stack → domain.

| Stack detected | Recommendation |
|---|---|
| nextjs + Stripe + Prisma | `ccc-saas` domain (auth + billing + schema) |
| React Native / Expo | `ccc-mobile` domain |
| `docker-compose.yml` + Terraform | `ccc-devops` domain |
| `.github/workflows/` present, no tests | `ccc-testing` domain — TDD scaffold |
| Marketing site + blog dir | `ccc-seo` + `ccc-marketing` domains |
| No `CLAUDE.md` | `/ccc-start` onboarding flow |

#### Tier 3: User intent (pattern match)

Pattern-matches your last 5 prompts against the 568-skill catalog, cross-references the trending skills window (last 7 days), and boosts skills that succeeded in your past sessions. If a **third-party plugin** serves the intent better than CC Commander's own tools, it is named:

- Recall-heavy intent ("what did I decide about X?") → **`claude-mem`**
- Structured planning drift ("keep losing the thread") → **`superpowers`**
- Heavy iteration burning tokens → **`caveman`** mode
- Visual-polish intent ("make it pixel-perfect") → **`impeccable`**
- "Map this codebase / paper / doc" → **`graphify`**
- "I keep making the same mistake" → **`claude-reflect`**
- "Pack the repo for another AI" → **`repomix`**
- "Real-time cost + status" → **`claude-hud`** or **`oh-my-claudecode`**

**Why this matters:** CC Commander doesn't try to own every workflow. When another plugin is the best tool, `/ccc-suggest` names it. That's why we call it a **guided PM** — a PM delegates, they don't hoard.

### The output contract

Every `/ccc-suggest` response ships the same shape:

```
🌟 Recommended next step:
   /ccc-review security

💡 Why:
   • Last commit touched src/auth/* (12 files)
   • OWASP A03 keyword triggered ("injection")
   • No security review in your 30-day history
   • ccc-security domain is trending +40% this week

🎯 Confidence: 87%
🔀 Alternatives (in order):
   1. /ccc-xray security-focused   (full scorecard)
   2. Install `superpowers` plugin (forces structured review)
   3. /ccc-fleet FOR/AGAINST        (dialectic review)
```

One starred move. Reasoning. Alternatives. Named plugins. No paralysis.

### Always-on mode — the PM loop

`/ccc-suggest` isn't just an on-demand command — it's **auto-triggered on every user turn** via the `suggest-ticker.js` `UserPromptSubmit` hook, running a lightweight Sonnet pass and surfacing recommendations based on the current **involvement level**:

| Level | Name | Behavior | Default when |
|---|---|---|---|
| 1 | **Passive** | Reasoning runs but never displays — logs to `~/.claude/commander/suggest-log.jsonl` | Project is green (tests pass, branch clean, no todos) |
| 2 | **Gentle nudge** | One-line suggestion at the bottom, only when confidence ≥ HIGH | Signals present but no blockers (default) |
| 3 | **Assertive** | Boxed recommendation card at the top with confidence + alternatives | Blockers present (failed CI, security alerts, drift) |
| 4 | **Autopilot** | Runs the top read-only recommendation after a 5-second countdown | Never auto-activates — opt-in only via `CCC_SUGGEST_LEVEL=4` |

Every pass — explicit invocation and ambient tick alike — runs **three PM lenses** before ranking anything else, framed by Commander Method Pillar 10:

1. **IMPROVE** — what skill/hook could make things better right now? Same fix twice → propose encoding it.
2. **SCOPE** — is the current work properly defined? No plan file or ballooning scope → flag it. **SCOPE outranks IMPROVE.**
3. **AUDIT** — what's currently unverified? Branch ahead with no review, deps unscanned, docs drifted → surface it.

**Arm it as a standing loop:** `/ccc-suggest loop` starts `/loop /ccc-suggest` (self-paced) or `/loop 30m /ccc-suggest` — a **time-based** loop per the taxonomy above, graduating to `/schedule /ccc-suggest` for teams. It's the one skill CCC recommends running as a standing loop rather than one-shot, because it passes the should-you-loop gate on all four counts: recurs every turn, verifier = deterministic project-state signals (not self-judged), cost = capped cheap Sonnet pass per tick, real tools = git/gh/fs already wired.

**State file** (dogfoods the `/ccc-loop` convention): `.claude/loop-state/ccc-suggest.json` — tracks `iteration`, `dismissed`, and `history`. **Anti-nag rule:** a suggestion in `dismissed` is never re-surfaced unless its underlying signal materially changed (e.g. CI flips from green to red). `/ccc-suggest loop status` shows iteration count + last recommendation + dismissed list; `/ccc-suggest loop stop` cancels it.

**Overrides:** `CCC_SUGGEST_LEVEL=1..4` hard-locks the level · `CCC_SUGGEST_DISABLE=1` disables ambient mode entirely · `/ccc-suggest --tune` calibrates via a quick AskUserQuestion flow.

---

## The 95 Plugin Skills

> *Every skill that ships with `/plugin install commander`. Not the 568-skill ecosystem — just the curated plugin surface.*

| Skill | What it does |
|---|---|
| `ccc` | Main hub — 6-intent chip picker |
| `ccc-adhd` | Answer-first output — fix, then command, then file:line, context last (based on ayghri/i-have-adhd, MIT) |
| `ccc-adopt` | Merge the CCC Orchestrator/Executor doctrine into an existing project's `CLAUDE.md` |
| `ccc-agent-writing` | Clear, persuasive, testable specs and documentation |
| `ccc-brainstorm` | Design-first ideation with 3 alternatives before code |
| `ccc-broadcast` | Scrubbed build/deploy/CI/task/cost status to chat or email |
| `ccc-browse` | Cascading catalog: Domains · Workflows · Agents · All |
| `ccc-build` | Scaffold: web / API / CLI / mobile / from-spec |
| `ccc-changelog` | Render the latest release as a concise digest |
| `ccc-cheatsheet` | Live filesystem-backed map of the whole plugin |
| `ccc-ci` | CI/CD webhook channel and failure diagnostics |
| `ccc-claudemd` | Audit `CLAUDE.md` drift with approval-gated fixes |
| `ccc-code-review` | Security, performance, correctness, and maintainability review |
| `ccc-codex` | Manage the Codex CLI: doctor, models, plugins, MCP, agents, cloud tasks, review, update, config |
| `ccc-connect` | Opt-in MCP connector setup |
| `ccc-console` | Inline Commander Console — Overview · Usage · Safety · Memory · History · Launch |
| `ccc-consensus` | Models from two providers agree on one major decision, or show why not |
| `ccc-content` | Blog, social, email, copy, and documentation creation |
| `ccc-data` | Data router: pipelines, SQL, analytics, ML ops |
| `ccc-debate` | Adversarial multi-agent debate and synthesis |
| `ccc-deploy` | Detect, run, and verify a platform deployment |
| `ccc-deploy-check` | Pre-deployment readiness gate |
| `ccc-design` | 39-skill design router and click-first UI/UX workflow |
| `ccc-devops` | DevOps router: CI/CD, containers, cloud, IaC, runbooks |
| `ccc-doc-sync` | Sync version and count references from canonical sources |
| `ccc-doctor` | Plugin and local-install diagnostic report |
| `ccc-domains` | Browse and activate the 11 canonical CCC domains |
| `ccc-e2e` | Isolated unit, QA, and Playwright release assessment |
| `ccc-ecc` | Selective Everything Claude Code component loader |
| `ccc-fable` | Arm the model-agnostic Commander Method session contract |
| `ccc-fleet` | Worktree-isolated multi-agent orchestration |
| `ccc-fleet-viz` | Live agent fleet progress and cost view |
| `ccc-handoff` | Dense context-reset handoff for a fresh chat |
| `ccc-harden` | Read-only production hardening audit across 11 pillars |
| `ccc-hermes` | Optional OpenClaw Hermes Gateway bridge |
| `ccc-infra` | Infrastructure, fleet, cost, and worker-pool hub |
| `ccc-knowledge` | Search and browse compounded project lessons |
| `ccc-learn` | Skill discovery across 11 CCC domains |
| `ccc-linear` | Linear integration: view / pick / create / overview |
| `ccc-linear-board` | Browse and sync Linear issues |
| `ccc-loop` | Safe recurring-loop taxonomy, gates, and state convention |
| `ccc-makeover` | Project audit, design swarm, and report card |
| `ccc-marketing` | Marketing router: content, CRO, growth, sales |
| `ccc-memory` | Two-tier persistent project memory |
| `ccc-mission-control` | Live agent dashboard — roster, task board, delegation flow, Charts strip |
| `ccc-mobile` | Mobile router: React Native, Flutter, SwiftUI, Android |
| `ccc-more` | Long-tail click-first tools menu |
| `ccc-night-mode` | Checkpointed autonomous overnight builds |
| `ccc-nightwatch` | Remote approval relay for unattended sessions |
| `ccc-onboard` | Contributor onboarding and first-hour checklist |
| `ccc-orchestrate` | Cross-runtime Orchestrator/Executor with independent verification |
| `ccc-plan` | Spec interview → implementation plan file |
| `ccc-plan-exec` | Cheap-model plan, capable-model execution loop |
| `ccc-prompt-fix` | Diagnose prompts against 6 patterns and tighten them |
| `ccc-qa` | Test planning, coverage, edge cases, and flaky-test quarantine |
| `ccc-recall` | Search prior Claude Code sessions |
| `ccc-relay` | Durable spec → build → review cross-session loop chain |
| `ccc-research` | Research router: multi-source, competitive, literature, synthesis |
| `ccc-resume-session` | Restore a saved session briefing |
| `ccc-review` | Audit branch diff, security, performance, or full x-ray |
| `ccc-rollback` | Revert, redeploy, and verify recovery |
| `ccc-saas` | SaaS router: auth, billing, database, APIs, growth |
| `ccc-safety` | Safety deck — blocked/auto-fixed actions + redacted tool-failure hotspots |
| `ccc-save-session` | Save decisions, changes, failures, and next steps |
| `ccc-security` | Security router: OWASP, secrets, dependencies, incidents |
| `ccc-seo` | SEO router: technical, AI search, content, analytics |
| `ccc-session` | Session history, resume, and review router |
| `ccc-settings` | Theme, cost, integration, and hook configuration |
| `ccc-ship` | Pre-flight → release → deploy → rollback |
| `ccc-smb-ops` | 6-skill small-business operations router |
| `ccc-spawn` | Click-first isolated session, fleet, relay, or expert spawn |
| `ccc-standup` | Standup update from recent project activity |
| `ccc-start` | First-run onboarding + plan file + persona intro |
| `ccc-suggest` 🌟 | Intelligence layer — ONE starred next step + reasoning |
| `ccc-systematic-debugging` | Root-cause-first Iron Law debugging |
| `ccc-tasks` | Lightweight Markdown task tracking |
| `ccc-testing` | Testing router: TDD, E2E, visual, load, coverage |
| `ccc-triage` | GitHub issue and PR triage |
| `ccc-tuneup` | Read-only local setup optimization with safe fixes |
| `ccc-ultracode` | Explains `/effort ultracode` and launches a verified multi-agent workflow |
| `ccc-upgrade` | Audit and update vendor submodules |
| `ccc-update` | Click-first plugin update — detect installed vs. latest, update, restart, verify |
| `ccc-usage` | Usage & Cost deck — burn, estimated savings, cost-by-app |
| `ccc-xray` | Project health scorecard with fix chips |
| `ccc-yolo-setup` | Fewer approval prompts: auto permission mode, a vetted read-only allowlist and secret deny rules |

**Plus 23 specialist agents** (architect, security-auditor, performance-engineer, content-strategist, data-analyst, designer, product-manager, technical-writer, devops-engineer, qa-engineer, reviewer, builder, researcher, debugger, fleet-worker, verifier, typescript-reviewer, python-reviewer, go-reviewer, rust-reviewer, java-reviewer, kotlin-reviewer, csharp-reviewer) — each with a persona voice layer in `commander/cowork-plugin/rules/personas/`.

**Plus 2 credential-free bundled MCPs** (context7, sequential-thinking) — 19 more opt-in via `/ccc-connect` (Tavily, Firecrawl, Exa, GitHub, Figma, Playwright, Notion, Zapier, Supabase, Slack, GDrive, and more) + 24 lifecycle hooks × 43 handlers (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PermissionRequest, PermissionDenied, PostModelSwitch, Stop, SubagentStop, TeammateIdle, FileChanged, SessionEnd, and more). Plus the Commander HUD mod, 6 plugin workflows (`/commander:<name>`) and 14 plugin evals.

---

## Stage 1: Starting a New Project

### Mindset
You're briefing a brilliant contractor who knows nothing about your project yet. The more complete your brief, the less time you waste in corrections. Invest 20 minutes upfront to save 10 hours later.

Stock Claude Code starts every session with amnesia. CC Commander doesn't. Before you type a single prompt, the Intelligence Layer has already read your `package.json`, scored the complexity of what you're about to build, and pre-ranked the skills most likely to help. See [Intelligence Layer Deep Dive](#intelligence-layer-deep-dive) in the appendices.

### Three-Stage Mastery Path

Track your progression from beginner to power user using this framework (from @aakashgupta on X):

| Stage | Focus | Outcomes |
|-------|-------|----------|
| **1. Fundamentals** | Models, prompting, context windows, cost management | Can write effective prompts; understand model behavior |
| **2. Agent Patterns** | Delegation, sub-agents, lifecycle hooks, CLAUDE.md, project setup | Can architect multi-step workflows; build reusable agents |
| **3. OpenClaw-Level Orchestration** | Multi-agent fleets, autonomous loops, production deploys, observability | Can manage teams of agents; handle complex enterprise patterns |

Each CCC domain (ccc-design, ccc-seo, ccc-saas, etc.) fits into Stage 2-3. Mastery is domain expertise + agent patterns combined.

### Quick Start (3 paths)

| Path | You Use | Command |
|------|---------|---------|
| **CLI** | `claude` in terminal | the installer one-liner from the README → `ccc` |
| **Slash commands only** | Claude Code sessions | `curl ... \| bash` → `/ccc` in any session |
| **Desktop plugin** | Claude Desktop | `/plugin marketplace add KevinZai/commander` |

Arrow keys to navigate. No commands to memorize. The Intelligence Layer handles model selection, budget, and skill routing automatically.

### Key Commands

```bash
# Step 1: Initialize project context
/ccc-init                    # Creates CLAUDE.md from the template
/ccc-plan                    # Spec interview — Claude asks 5–7 questions

# Step 2: Set up the COMP system (4 files every project needs)
```

### The COMP System (from @GriffinHilly)
Every project gets exactly 4 files:

| File | What goes here | Who reads it |
|------|---------------|--------------|
| `CLAUDE.md` | How the AI should behave | Claude every session |
| `ORIENT.md` | What a human needs to know to work here | New team members |
| `MEMORY.md` | Accumulated decisions, gotchas, context | Claude + humans |
| `PLAN.md` | Roadmap, progress, next steps | Claude + humans |

Separate behavioral instructions from orientation from accumulated knowledge from direction. Each has different audience and update frequency.

### CLAUDE.md Quick-Start Template

```markdown
# CLAUDE.md — [Project Name]

## Checks
- One test file: `npm test -- path/to/file.test.ts`
- Full suite: `npm test` | Lint: `npm run lint`

## Working rules
- Run the tests for what you changed, once. Run the full suite once at the end.
- Do what I asked. List other work worth doing at the end and leave it alone.
- Fix a bug by reproducing it in a test first.

## Gotchas
- [A decision or old pattern the code does not explain, and why]

## Active Tasks
See `tasks/todo.md`
```

### Kickoff Workflow

```
1. /ccc-init → generates baseline CLAUDE.md
2. /ccc-plan → spec interview → spec saved to tasks/spec-YYYYMMDD.md
3. New session with spec as context
4. Execute against spec
5. /ccc-verify after each milestone
```

### CLAUDE.md Gotchas

- **Don't edit mid-session** — invalidates the cache (costs more tokens)
- **Start lean** — add instructions only when you catch yourself repeating them
- **Static content first** — improves cache hit rate
- **Use `#` shortcut** — type `# always use TypeScript strict mode` → adds to CLAUDE.md automatically
- **Progressive Disclosure** — keep CLAUDE.md lean; trigger rules like "when X, read guide Y" (guides load on demand)

### Path-Specific Rules (Power Move)

Instead of one bloated CLAUDE.md, use `.claude/rules/` with YAML frontmatter:

```yaml
# .claude/rules/testing.md
---
paths: ["**/*.test.tsx", "**/*.spec.ts"]
---
# Testing Rules
- Always use describe/it blocks
- Mock external dependencies
- Test edge cases first
```

This loads **only** when editing matching files. Saves tokens. Works across the entire codebase regardless of directory depth.

---

## Stage 2: Daily Development Loop

### Mindset
Structure your day. AI works best in short focused sessions with clear handoffs. Don't let context bloat. Write HANDOFF.md before stopping. Start each session by reading it.

### The Weekly Loop (from @GriffinHilly)

**Weekly cadence:**
1. Download your saved bookmarks/articles
2. Have Claude read and categorize them
3. Identify anything new to add to your workflow
4. Run your Claude through the new patterns
5. Update CLAUDE.md with anything that stuck

```bash
# The bookmark pipeline (from github.com/griffinhilly/claude-code-synthesis)
# Every week: export bookmarks as HAR files → pipeline categorizes/embeds → search semantically
python search.py "agent orchestration pattern" --top-k 5
```

Your bookmarks are a curated signal. The pipeline turns them into a searchable knowledge base that improves your workflow automatically.

### Daily Session Structure

```
Morning:
1. Read tasks/todo.md and tasks/HANDOFF.md (if exists)
2. Load relevant CLAUDE.md context
3. /compact if picking up a long-running session
4. Execute on the top 1–3 tasks

Before stopping:
1. Write tasks/HANDOFF.md (see prompt template in §12)
2. Git commit all progress
3. Update tasks/todo.md
```

### Cowork: Daily Automation Mode

If you have Claude Cowork (desktop app), set up scheduled tasks for daily automation:

```
Setup: Claude Desktop App → Cowork mode → Settings > Cowork > Edit Global Instructions

Write your global instructions once (who you are, your projects, your format preferences).
Every task starts with this context loaded automatically.
```

**Example Global Instructions:**
```
I run a B2B SaaS company. My team uses Google Workspace and Slack.
Reports in Word format unless specified. Default landscape for slides.
My main projects: [list]. Preferred tone: direct, no jargon.
```

**Daily scheduled tasks (type `/schedule`):**

```
Monday 8am: Pull calendar, draft weekly priorities doc, save to Desktop.
Friday 4pm: Scan Downloads folder, sort new files into project folders.
Daily 12pm: Check Gmail for urgent messages, draft responses, save as text file.
```

**Cowork quota management:**
- Cowork tasks use significantly more quota than regular chat (agentic = more compute)
- One file-organization session ≈ dozens of regular messages
- Start with 1–2 scheduled tasks; monitor usage with `/usage`
- Complex multi-step pipelines: batch in one session rather than many small ones
- If quota is tight: use Chat mode for Q&A, Cowork only for execution

### Context Management Daily Rules

1. **Start a new session for each new topic** — don't chain unrelated work
2. **Compact at 40–50 turns** — not after context fills
3. **Static content first in CLAUDE.md** — improves cache hits
4. **Don't edit CLAUDE.md mid-session** — breaks the cache
5. **`/ccc-aside` for side questions** — preserves main context budget
6. **Subagents = fresh windows** — use them for parallel work

### Tool & Context Awareness

These failure modes come from reverse-engineering Claude Code's internal behavior (sources: iamfakeguru/claude-md, code.claude.com/docs/en/best-practices):

1. **Tool Result Blindness** — Tool results may be truncated to ~2,000 bytes. Always re-read files after modification. Never assume a tool call succeeded based on the result preview alone.
2. **Context Decay** — Re-read files if >10 messages have passed since last read. Your memory of file contents degrades as the conversation grows. Treat file state as volatile.
3. **File Read Budget** — The Read tool has a 2,000-line cap per call. For large files, use `offset` and `limit` parameters. Never assume you've read the entire file.
4. **One Source of Truth** — Never duplicate state across multiple files. Pick one canonical location and reference it. Duplicated state drifts and causes silent bugs.

### Power Commands

| Command | What It Does |
|---------|-------------|
| `/btw` | Ask a side question without polluting main context |
| `Ctrl+G` | Open the current plan in your editor |
| `/compact` | Compress context. Add "When compacting, always preserve: [items]" to your CLAUDE.md |
| `@path/to/file` | Import file content into CLAUDE.md at load time (compose from multiple sources) |
| `/ccc-aside` | Similar to `/btw` — preserves main context budget |

### CLAUDE.md Include/Exclude Table

| DO include | Do NOT include |
|-----------|---------------|
| Exact test, typecheck and lint commands | Folder maps, stack and dependency lists |
| Decisions the code does not show, with the reason | Anything a linter, hook or CI check enforces |
| Old patterns that new code must not copy | "Think hard", "be thorough", capital-letter emphasis |
| Things you corrected twice | Workarounds for bugs that are fixed |
| How much to test, and what needs your approval | Multi-step procedures (make them a skill) |
| One plain sentence for a rule a hook enforces | Secrets or credentials |

Keep the file under 200 lines. `/ccc-claudemd` audits it and `/doctor prompt-audit` finds instructions written for older models.

### Rate Limit Management (Cowork)

- Track usage: `/usage` or check Settings → Usage
- If hitting limits: switch to Haiku for bulk tasks, Sonnet for general work, Opus for judgment calls, Fable 5.2 only when deep reasoning is the bottleneck (architecture / threat-model / migration)
- Rate limits reset: check `/usage` for exact timing
- Max plan ($200/month) has higher Cowork limits than Pro ($20/month)

---

## Stage 3: Building Features

### Mindset
Never start coding without a spec. Claude's first attempt is usually directionally right but has rough edges. Plan, implement in small steps, verify each step, then move forward. For client deliverables, vibe coding is acceptable — but add tests for anything going to production.

### Key Commands

```bash
/ccc-plan          # Always first — spec interview before building
/ccc-tdd           # Test-driven development mode
/review        # After implementing
/ccc-verify        # Before marking done
/ccc-pr            # Create PR when ready
```

### Feature Build Workflow

```
1. /ccc-plan → spec document saved to tasks/
2. New session: load spec + execute
3. Write tests FIRST (TDD)
4. Implement until tests pass
5. /review → address feedback
6. /ccc-verify → confirm it's actually done
7. /ccc-checkpoint → git save
8. /ccc-pr → create draft PR
```

### For Non-Coders: Breaking Down Problems

**The decomposition rule:** If Claude can't one-shot it, break it smaller.

```
Big task → Sub-task 1 → Sub-task 1a
                      → Sub-task 1b
         → Sub-task 2
```

**Real example:** Building a voice transcription app
1. First: just download a model (nothing else)
2. Then: just record voice (nothing else)
3. Then: just transcribe pre-recorded audio
4. Finally: combine them

### Vibe Marketing / B2B Client Work (from @MichLieben)

For GTM and lead gen work, Claude Code + APIs is a force multiplier:

**The Vibe Marketing Stack:**
- **Conductor** — UI layer for running Claude Code + Codex side-by-side; branches, easy toggles
- **Claude Code** — primary engine for API calls, MCP connections, lead gen workflows
- **Codex** — backup when Claude Code gets stuck on a build

**8 APIs for B2B prospecting (connect via Claude Code):**
| API | Purpose |
|-----|---------|
| Wiza | Email + phone data |
| Apify | Web scraping + automation |
| Prospeo | Email finding + verification |
| Lemlist | Multi-channel outreach at scale |
| Instantly | Automated email sequences |
| OpenMart | Local business leads |
| FullEnrich | Phone numbers + verified emails |
| PredictLeads | Company signals + technographic data |

**Example workflow:**
```
"Use Exa API and Prospeo to build a lead list of [ICP].
For each company, pull their tech stack from PredictLeads.
Build a table with company, contact, email, phone, and top 3 outreach angles."
```

**Mini-tools for lead gen autopilot:**
- Build free tools (email finder, phone finder, signal finder) that live on your site
- Users input info → tool outputs leads → feeds your CRM
- Claude Code builds these in one session with the right API connections

**Conductor UI:** Solves the terminal-feels-clunky problem with Claude Code. Visual interface, branch management, easy Claude/Codex toggle. `conductor.dev`

**Progression:** Lovable (easiest, great for first projects) → Cursor (visual, good UI) → Claude Code (unlimited $200/mo, concurrent agents, best for GTM scale)

### Mobile Development with Claude Code (from @chddaniel)

**Shipper platform** — Claude Opus 4.8 builds complete iOS/Android apps:
- Complete mobile apps from one prompt
- iOS + Android compatibility handled automatically
- App store listing autofill (icon, screenshots, descriptions, keywords, privacy policy)
- Cost: ~$0.17/app
- Publishable from first prompt; built in 5 min, not months

Ask Claude: `"create a mobile app for my business"` or `"create an iOS app for [idea]"` via Shipper.

### Skills for Building Features

| Skill | When to use |
|-------|------------|
| `spec-interviewer` | Starting any feature > 1 day |
| `tdd-workflow` | Write tests first |
| `frontend-design` | Anti-slop design |
| `landing-page-builder` | High-converting pages |
| `laravel-patterns` | Laravel routing, Eloquent |
| `vue-nuxt` | Vue 3, Nuxt 4, Pinia |

### Multi-Agent Feature Building

```
"Spawn two subagents:
 - Agent 1: Build the API endpoint (use Sonnet)
 - Agent 2: Write the test suite (use Haiku)
 Have both report back when done."
```

Each subagent gets a fresh full context window — perfect for parallel work.

---

## Stage 4: Debugging & Fixing

### Mindset
Never fix a bug without finding the root cause first. The investigate-first rule prevents you from solving symptoms while the real problem festers. Every bug is a learning opportunity — operationalize the fix.

### Key Commands

```bash
# Bug workflow
investigate skill → root cause → write test → fix → operationalize
/ccc-verify              # Confirm fix works
```

### Bug Fix Workflow

```
1. DO NOT touch code yet
2. Use `investigate` skill — find root cause
3. Write a test that REPRODUCES the bug (watch it fail)
4. Commit the failing test
5. Fix the root cause (not the symptom)
6. Test passes → commit the fix
7. `operationalize-fixes` skill → check for similar bugs, update CLAUDE.md
8. /ccc-verify → confirm clean
```

### The Operationalize Rule (from @GriffinHilly)

> Don't just fix the bug. Write tests that catch the whole CLASS of similar bugs. Check for other instances. If it reveals a gap in your instructions, update CLAUDE.md. Every bug is a learning opportunity.

After every fix:
- Write tests that cover the whole pattern, not just this instance
- `grep -r "similar_pattern" ./src` — scan for other occurrences
- Add a rule to CLAUDE.md: "Never do X because it causes Y"

### Test-First Bug Fix (Anti-Sycophancy Rule)

```
"Write a failing test that reproduces this bug BEFORE attempting any fix.
Show me the test running and failing.
Then fix the root cause.
Then show the test passing."
```

This ensures Claude doesn't just patch the symptom and tell you it's fixed.

### Systematic Debugging Skill

```
"Use systematic-debugging skill on this error:
[paste error]

Steps to reproduce:
- [step]
- [step]
Expected: [behavior]
Actual: [behavior]"
```

### CI/CD Failure Investigation

```
"Investigate this CI failure: [paste URL or error]

Use gh CLI:
1. Find the failing step
2. Is it new or flaky? Check last 10 runs.
3. Find the commit that introduced it
4. Root cause (one sentence)
5. Draft fix as a PR"
```

---

## Stage 5: Shipping & Production

### Mindset
Shipping is a systems problem, not a code problem. Every deploy should be repeatable, verifiable, and reversible. Use draft PRs, tests, and staged deploys. Never merge without a review pass.

### Key Commands

```bash
/review          # Final code review
/ccc-verify          # Confirm working
/ccc-pr              # Create draft PR
/ccc-deploy          # Deploy command
/ccc-docs            # Generate/update docs
```

### Ship Workflow

```
1. Feature complete → /review
2. Address feedback → /ccc-verify
3. /ccc-pr → create DRAFT PR (safe — not merged yet)
4. Review diff in GitHub Desktop (visual)
5. CI passes → mark PR ready
6. /ccc-deploy
7. Verify in production (smoke test)
```

### Cloudflare Dynamic Workers — AI Agent Sandboxing (from Cloudflare blog)

**Why this matters:** Traditional containers take 100s of milliseconds to boot and 100s of MB of memory. When every user has an agent writing code, containers don't scale.

**Dynamic Workers = V8 isolate-based sandbox:**
- ⚡ **100x faster startup** than containers (few milliseconds vs hundreds)
- 💾 **10–100x less memory** per sandbox
- 🌍 Runs in every Cloudflare PoP worldwide (zero latency)
- 🔐 Battle-hardened security (8+ years of Workers security)
- 📈 Unlimited concurrency (same tech that handles millions of req/sec)
- 💰 Pricing: $0.002/unique Worker/day (waived during beta)

**Use cases:**
- Run AI-generated code safely without containers
- Let agents write and execute JavaScript against your APIs
- Build platforms where users' agents run code (Zite example: millions of executions/day)
- Code Mode: agent writes a single TypeScript function that chains API calls → runs in Worker → returns result (cuts token usage by 81%)

**Quick start:**
```javascript
// Have your LLM generate this code
let agentCode = `
  export default {
    async myAgent(param, env, ctx) {
      // agent does work here
    }
  }
`;

// Load it in a secure sandbox
let worker = env.LOADER.load({
  compatibilityDate: "2026-03-01",
  mainModule: "agent.js",
  modules: { "agent.js": agentCode },
  globalOutbound: null,  // block internet access
});

await worker.getEntrypoint().myAgent(param);
```

**TypeScript APIs > HTTP APIs for agents:**
- TypeScript interface: few tokens to describe, easy for agents to call
- OpenAPI spec: verbose, hard to narrow to exact capabilities
- Use TypeScript RPC for agent-facing APIs (see @cloudflare/codemode npm package)

**Available packages:**
- `@cloudflare/codemode` — DynamicWorkerExecutor, Code Mode SDK
- `@cloudflare/worker-bundler` — bundle npm packages for Dynamic Workers
- `@cloudflare/shell` — virtual filesystem for agents (read/write/search/diff, backed by SQLite + R2)

**Credential injection pattern:**
```javascript
// globalOutbound callback intercepts every HTTP request from the agent
// Inject auth keys → agent never sees the secret → can't leak it
globalOutbound: async (request) => {
  request.headers.set('Authorization', `Bearer ${env.SECRET_KEY}`);
  return fetch(request);
}
```

**Get started:** Workers Paid plan → [developers.cloudflare.com/dynamic-workers](https://developers.cloudflare.com/dynamic-workers)

### Verification Before Shipping

Multiple verification strategies:
1. **Tests** — let Claude write them; verify they don't just return `true`
2. **GitHub Desktop** — visual diff of all changed files
3. **Draft PRs** — review everything before marking ready
4. **Self-check prompt:** `"Double check every claim in your output. Make a table of what you could verify."`
5. **TDD pattern** — write tests first → fail → commit → implement → pass

### The Boring Solution Rule

> AI has a bias for complexity. Constantly push back.

After any implementation:
```
"Is this the simplest possible way to accomplish the goal?
Can this be fewer lines?
Are these abstractions earning their complexity?
What would you remove?"
```

---

## Stage 6: Long-Running & Autonomous Work

### Mindset
Autonomous agents need structure, checkpoints, and security boundaries. Never give an agent more access than it needs for the specific task. Plan for failure — every long-running job should be resumable.

### Overnight / Batch Work

```
"Use overnight-runner skill.

Task: [describe the batch job]
Hours available: 8
Checkpoint every: 30 min (write to tasks/checkpoint-HHMMSS.md)
On completion: notify via [method]
On error: write error details to tasks/errors.md and stop"
```

### Agent Auth Protocol — Production Security (from @bekacru)

**The problem:** Traditional OAuth gives coarse scopes (`mail.write`). Agents are non-deterministic — you don't know what they'll need, so you over-provision. Result: agent has access to everything, can do anything, at any time.

**Agent Auth Protocol** — makes each agent a first-class principal with its own identity:

**Core concepts:**

| Concept | What it means |
|---------|--------------|
| **Host** | The runtime (Claude Desktop, VS Code extension, CI pipeline) — stable identity |
| **Agent** | A specific session/chat — ephemeral, registered under a host |
| **Capability** | What the agent can do, with exact constraints |
| **Discovery** | Agents find services via `/.well-known/agent-configuration` or intent-based directory |

**Granular capabilities vs coarse scopes:**
```
# Bad: OAuth scope
Scope: mail.write   # What does "write" mean? Anything.

# Good: Agent Auth capability
Capability: "send email"
  - to: jane@company.com
  - subject: "Meeting invite: Q3 planning"
  - max_uses: 1
  - expires: 3600s
```

**Approval methods:**
- **Device Authorization** — familiar "visit URL + enter code" flow; universal fallback
- **CIBA** — server pushes notification to user (phone/email/app); approve without navigating anywhere

**Key rules for production:**
1. Every agent action must trace to a specific agent identity
2. Two different chats = two different agents = separate capabilities
3. Revoking one agent doesn't touch others
4. Agents can request new capabilities mid-session (`request_capability` escalation)
5. Works on top of existing OAuth infrastructure — no major app changes

**Quick start:**
```bash
npx auth ai   # Interactive wizard for client + server setup
```

**Public directory:** [agent-auth.directory](https://agent-auth.directory) — searchable index of Agent Auth services

**For production agents:** Never use bare credentials in agent prompts. Use credential injection (Cloudflare Dynamic Workers pattern) or Agent Auth Protocol capability constraints.

### Containers for Risky Tasks

Use containers when:
- Long-running autonomous tasks (`--dangerously-skip-permissions`)
- Experimental work (isolated from your main system)
- Multi-model orchestration

**SafeClaw** — [github.com/ykdojo/safeclaw](https://github.com/ykdojo/safeclaw) — isolated Claude sessions with web terminal dashboard.

### Git Worktrees for Parallel Work

Work on multiple branches simultaneously without conflicts:

```bash
# Claude can do this for you:
git worktree add ../feature-auth feature/auth-system
cd ../feature-auth
claude  # Full clean context window for this branch
```

**Combine with terminal tabs:**
```
Tab 1: Main (always left)
Tab 2: Feature branch A (worktree)
Tab 3: Feature branch B (worktree)
Tab 4: Current focus
```

### GitAgent — Git-Native Agent Standard (from github.com/open-gitagent/gitagent)

**The problem:** Every AI framework has its own agent structure. No portable standard.

**GitAgent:** A framework-agnostic, git-native standard. Clone a repo, get an agent.

**Required files (just 2):**
```
agent.yaml    # Manifest — name, version, model, compliance
SOUL.md       # Identity, personality, values
```

**Full structure:**
```
my-agent/
├── agent.yaml          # Manifest (required)
├── SOUL.md             # Identity (required)
├── RULES.md            # Hard constraints
├── DUTIES.md           # Segregation of duties
├── skills/             # Reusable capability modules
├── tools/              # MCP-compatible tool definitions
├── workflows/          # Multi-step YAML procedures
├── knowledge/          # Reference documents
├── memory/             # Persistent cross-session memory
│   └── runtime/        # Live state (dailylog.md, context.md)
├── hooks/              # Lifecycle handlers (bootstrap.md, teardown.md)
└── agents/             # Sub-agent definitions (recursive)
```

**Key patterns GitAgent supports:**
- **Human-in-the-loop** — agent opens PR for any skill/memory change
- **Segregation of duties** — maker/checker/executor/auditor roles; conflict matrix
- **Agent versioning** — every change is a git commit; rollback bad prompts
- **Branch deployment** — dev → staging → main just like shipping software
- **Knowledge tree** — entity relationships with embeddings for runtime reasoning

**Framework adapters (export to any runtime):**
```bash
gitagent export --format claude-code    # → CLAUDE.md
gitagent export --format openai         # → OpenAI Agents SDK
gitagent export --format crewai         # → CrewAI YAML
gitagent export --format openclaw       # → OpenClaw format
gitagent export --format gemini         # → GEMINI.md + settings.json
gitagent export --format cursor         # → .cursor/rules/*.mdc
```

**Get started:**
```bash
npm install -g gitagent
gitagent init --template standard
gitagent validate
```

### Context Crash Recovery

Each agent writes structured state to a known file:
```
tasks/checkpoint-HHMMSS.md:
- What was done
- What's in progress
- Files modified
- Next steps
- Any errors encountered
```

On resume:
```
"Load tasks/checkpoint-[latest].md and continue from where we left off."
```

### Split Mode (Tabbed tmux)

Long-running or multi-task work benefits from visual separation. CCC's split mode runs the interactive menu in tab 0 and opens a new tmux window for each dispatched task — so you can watch Claude work, switch between jobs, and return to the menu without disrupting anything.

```bash
ccc --split
```

Each dispatched task gets its own named window. Claude output streams in full. No logs to tail — it's all visible.

**Navigation:**

| Key | Action |
|-----|--------|
| `Ctrl+A n` | Next tab |
| `Ctrl+A p` | Previous tab |
| `Ctrl+A 0` | Back to CCC menu |
| `Ctrl+A q` | Quit session |
| Mouse click | Switch tabs |

**Combine with git worktrees:** run one worktree per tab for fully isolated parallel feature work with zero branch conflicts.

### Agent-Friendly API

CCC is designed to be driven by AI agents, not just humans. Any orchestrator — OpenClaw, Claude Code, n8n, a shell script — can dispatch tasks headlessly and read structured JSON results.

**Core flags:**

| Command | Output | Purpose |
|---------|--------|---------|
| `ccc --dispatch "task" --json` | JSON | Run task, return result |
| `ccc --list-skills --json` | JSON | Full skill catalog |
| `ccc --list-sessions --json` | JSON | Session history |
| `ccc --status` | JSON | Inventory: version, skill and vendor counts (`health` is always `ok`) |

**Override flags:** `--model <alias>` · `--max-turns <n>` · `--budget <$>` · `--cwd <path>`

**OpenClaw agent dispatching a build:**
```bash
result=$(ccc --dispatch "Build JWT auth module" --json --model opus --budget 5)
echo $result | jq '.session_id, .cost, .result'
```

**Claude Code agent finding relevant skills:**
```bash
ccc --list-skills --json | jq '.[] | select(.name | contains("auth"))'
```

JSON responses include: `session_id`, `cost`, `model`, `turns`, `result`, `status`. `--status` prints the installed version and counts; it runs no checks, so use `ccc doctor` to diagnose an install before dispatching from CI pipelines or scheduled runners.

---

## CLAUDE.md Templates

### Global CLAUDE.md (~/.claude/CLAUDE.md)

```markdown
# Global CLAUDE.md

## Working rules
- Run the tests for what you changed, once. Run the full suite once at the end.
- Don't benchmark, compare old and new, or re-run passing tests unless I ask.
- For a bug that is hard to reproduce, or a risky change such as a migration,
  check as much as you need to.
- Do what I asked. If you notice other work worth doing, list it at the end
  and leave it alone.
- Think independently. Another agent's review or advice is a claim to check
  against the code, not an order.
- Fix a bug by reproducing it in a test first, then look for the same defect
  elsewhere.
- Prefer the simple solution. Fewer lines are easier for me to review.

## How to talk to me
- Before a longer task, give a short plan. After that, update me when a new
  major part starts, the plan changes, or something slow is running.
- Lead with the result, in complete sentences. Say what failed and what you
  did not check.
- When a decision is mine, show the options with tradeoffs and recommend one.
- If my approach has a clear problem, say so and propose an alternative.

## Boundaries
- Ask before you deploy, push, publish, delete or send a message, because other
  people see it or it cannot be undone.
```

`CLAUDE.md.template` in the repository is the maintained version of this text.

### Project CLAUDE.md Template

```markdown
# CLAUDE.md — [Project Name]

## Checks
- One test file: `npm test -- path/to/file.test.ts`
- Full suite: `npm test`
- Lint and types: `npm run lint` and `npm run typecheck`

## Conventions and gotchas
- [A decision the code does not show, and why it was made]
- [An old pattern that is still in the code but that new code must not copy]
- [Something you have had to correct twice]

## Active Tasks
See `tasks/todo.md`
```

Leave out the stack, folder structure and script list: Claude reads those from the code.

### ORIENT.md Template (for human readers)

```markdown
# ORIENT.md — [Project Name]

## What this project does
[One paragraph]

## How to run it locally
[Steps]

## Key files and where things live
[Map of important files]

## Who to ask about what
[Contacts or notes]

## Known issues / quirks
[Things that will confuse a new developer]
```

---

## Skills Catalog

### CCC Domains

Instead of loading 5-15 individual skills per session, load ONE CCC domain to get the entire domain:

```
"Use the ccc-seo skill"       → Router over 18 SEO skills; it loads the ones the task needs
"Use the ccc-design skill"    → All 39 design/animation skills loaded
"Use the ccc-testing skill"   → All 15 testing skills loaded
"Use the ccc-marketing skill" → All 45 marketing skills loaded
"Use the ccc-saas skill"      → All 20 SaaS building skills loaded
"Use the ccc-devops skill"    → All 20 DevOps skills loaded
"Use the ccc-research skill"  → All 8 research skills loaded
"Use the ccc-mobile skill"    → All 8 mobile dev skills loaded
"Use the ccc-security skill"  → All 9 security skills loaded
"Use the ccc-data skill"      → All 8 data/analytics skills loaded
"Use the ccc-makeover skill"  → /xray audit + /makeover swarm (3 skills)
```

Each CCC domain has a **router** that matches your intent to the right specialist sub-skill. See the Absorbed Skills Manifest in each CCC domain's SKILL.md for exactly which skills it contains.

### How Skills Work

Skills are reusable instruction sets that load only when needed (token-efficient). Three types:

| Type | Where stored | Scope |
|------|-------------|-------|
| Skills | `~/.claude/skills/` or project `.claude/skills/` | On-demand |
| CLAUDE.md | `~/.claude/CLAUDE.md` or `./CLAUDE.md` | Always loaded |
| Plugins | Installed via Cowork sidebar | Bundle of skills + connectors + commands |

**Invoke any skill:**
```
"Use the spec-interviewer skill"
"Follow the tdd-workflow skill"
"Use my brand-voice skill for this LinkedIn post"
```

### Skills 2.0 — New Features (March 2026, from @aiedge_)

**1. Built-in Evals & Testing**
- Before saving a skill: write realistic test prompts → Claude runs them with AND without the skill → outputs scored + displayed
- You review actual outputs and leave feedback
- Know your skill works before shipping it

**2. A/B Testing**
- Compare two versions of the same skill against identical prompts
- Made a change? Run A/B test to confirm improvement
- Use it: `"A/B test these two versions of my brand-voice skill"`

**3. Trigger Optimization**
- Automatically rewrites and tests your skill's description until it triggers reliably
- Fixes: skill doesn't trigger, skill triggers at wrong times
- Use it: `"Optimize my trigger description for this skill"`

### Building Great Skills (from @aiedge_)

1. **Reverse prompting:** `"I want to build [X] skill — ask me 10–50 questions first"`
2. **Reverse building:** `"Based on everything you know about me, what Skills would help?"`
3. **Context dump:** Paste PDFs, attach docs — more context = better skill
4. **Use existing chats:** `"Use everything from this chat as context for building a [X] skill"` — Claude knows your preferences from the conversation history
5. **Iterate:** First output = rough draft. Read it, list changes, refine. 3 iterations to get it right.
6. **Include a real example:** One strong example inside the Skill file is worth ten bullet points of instruction
7. **QC checklist:** End every skill with 3–5 self-check questions Claude runs before responding
8. **Manual review:** Always read the skill file yourself — painful once, saves time forever

**Build a skill from scratch:**
```
You are building a Claude Skill — a reusable instruction set in markdown format.

My Skill is for: [describe the task]

Context Claude needs:
- My name / brand: [name]
- My audience: [who]
- My tone and voice: [how]
- My standards: [what good looks like]
- What to avoid: [don'ts]

Write a complete SKILL.md that:
1. Opens with one-line description
2. Defines Claude's role when Skill is active
3. Lists exact rules Claude must follow
4. Includes at least one example of great output
5. Ends with a quality checklist Claude runs before responding
```

**Skill resources:**
- SkillsMSP marketplace: [skillsmp.com](https://skillsmp.com) — 66K+ skills ready to download
- Awesome Claude Skills: [github.com/ComposioHQ/awesome-claude-skills](https://github.com/ComposioHQ/awesome-claude-skills)
- Anthropic Complete Guide: [resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf)

### Tiered Skill Loading

Skills are installed in tiers — smaller tiers load faster and save ~10k tokens per session:

| Tier | Flag | Count | Best for |
|------|------|-------|---------|
| Essential | `--skills=essential` (default) | ~30 | Most developers — core workflows |
| Recommended | `--skills=recommended` | ~100 | Active builders who use many domains |
| Domain | `--skills=domain` | 11 routers | Load one ccc-domain per domain as needed |
| Full | `--skills=full` | 568 | Legacy behavior — everything installed |

```bash
./install.sh --skills=essential   # Default — saves ~10k tokens per session
./install.sh --skills=recommended # Good balance for full-time users
./install.sh --skills=full        # All 568+ skills (original behavior)
```

Tiers are defined in `skills/_tiers.json`. You can always load an on-demand skill mid-session with: `"use the skill-name skill"`.

### 🎯 Essential Skills by Category

#### Planning & Execution

| Skill | Invoke | Use when |
|-------|--------|---------|
| `spec-interviewer` | "use spec-interviewer skill" | Starting any feature > 1 day |
| `evals-before-specs` | "use evals-before-specs" | Define "done" BEFORE writing specs |
| `writing-plans` | "use writing-plans skill" | Need structured plan |
| `executing-plans` | "use executing-plans skill" | Have a plan, need execution with checkpoints |
| `delegation-templates` | "use delegation-templates" | Dispatching to subagents |
| `dialectic-review` | "use dialectic-review" | Important decision — FOR/AGAINST/Referee |

#### Code Quality & Review

| Skill | Invoke | Use when |
|-------|--------|---------|
| `review` | "use review skill" | Code review |
| `tdd-workflow` | "use tdd-workflow" | Write tests first |
| `systematic-debugging` | "use systematic-debugging" | Broken, need root cause |
| `investigate` | "use investigate skill" | Never fix without root cause |
| `operationalize-fixes` | "use operationalize-fixes" | After fixing: test → sweep → update rules |
| `verification-before-completion` | "use verification-before-completion" | Proof before marking done |

#### DevOps & Infra

| Skill | Invoke | Use when |
|-------|--------|---------|
| `github` | "use github skill" | gh CLI: issues, PRs, CI |
| `gh-issues` | "use gh-issues" | Fetch issues → spawn subagents to fix |
| `docker-development` | "use docker-development" | Docker/container work |
| `senior-devops` | "use senior-devops" | CI/CD, cloud, infrastructure |
| `overnight-runner` | "use overnight-runner" | Unattended batch jobs |

#### Design & Frontend

| Skill | Invoke | Use when |
|-------|--------|---------|
| `frontend-design` | "use frontend-design" | Anti-slop design |
| `landing-page-builder` | "use landing-page-builder" | High-converting landing page |
| `polish` | "use polish skill" | Final quality pass |
| `critique` | "use critique skill" | Evaluate design effectiveness |
| `bolder` | "use bolder skill" | Design is boring, needs amplification |

**Reference:** See [ancoleman/ai-design-components](https://github.com/ancoleman/ai-design-components) for reusable design component patterns.

#### Business & SEO

| Skill | Invoke | Use when |
|-------|--------|---------|
| `saas-metrics-coach` | "use saas-metrics-coach" | ARR, MRR, churn, LTV, CAC |
| `seo-optimizer` | "use seo-optimizer" | Technical SEO audit |
| `ai-seo` | "use ai-seo" | Optimize for AI search |
| `aaio` | "use aaio" | Agentic AI Optimization |
| `cold-email` | "use cold-email skill" | B2B cold outreach |
| `churn-prevention` | "use churn-prevention" | Cancellation flows |

**SEO Reference:** See [geo-seo-claude](https://github.com/zubair-trabzada/geo-seo-claude) for geolocation-based SEO optimization patterns.

#### Context & Memory

| Skill | Invoke | Use when |
|-------|--------|---------|
| `strategic-compact` | "use strategic-compact" | Manual context compaction |
| `session-startup` | "use session-startup" | Consistent session start |
| `overnight-runner` | "use overnight-runner" | Long autonomous batch jobs |

### Cowork Plugins (from @coreyganim)

Plugins bundle: skills + connectors + slash commands + sub-agents.

**11 Official Anthropic Plugins (shipped Jan 30, 2026 — all free, open source):**

| Plugin | Slash Commands | Purpose |
|--------|---------------|---------|
| Sales | `/sales:call-prep`, `/sales:account-plan`, `/sales:objection-handling` | Prospect research, call briefs |
| Marketing | `/marketing:seo-audit`, `/marketing:email-sequence`, `/marketing:competitive-brief` | Content + SEO |
| Legal | `/legal:contract-review`, `/legal:compliance-check` | Risk analysis |
| Finance | Budget analysis, forecasting | Financial modeling |
| Customer Support | Ticket response, escalation | Support workflows |
| Product Management | `/pm:prd`, `/pm:roadmap` | PRDs, roadmaps |
| Data Analysis | `/data:clean-dataset`, `/data:visualize` | Dashboards, cleaning |
| Enterprise Search | Cross-platform search | Company-wide search |
| Biology Research | Literature review | Experiment design |
| Productivity | Task management, meeting prep | Scheduling |
| Plugin Create | Build custom plugins | Meta-plugin |

**Browse:** `github.com/anthropics/knowledge-work-plugins`

**Install:** Cowork → Customize (sidebar) → Browse Plugins → Add plugin

**Custom plugin structure:**
```
my-plugin/
├── plugin.json           # Manifest
├── commands/
│   └── my-command.md     # Slash command definition
├── skills/
│   └── my-skill/
│       └── SKILL.md
└── .mcp.json             # Connector config
```

**Build a plugin:**
```
"I want to build a plugin for [workflow].
Walk me through creating the structure, skills, and commands.
My workflow: [describe steps].
My tools: [list tools/APIs]."
```

---

## Commands Reference

### 🔥 Daily Slash Commands

| Command | What it does | When to use |
|---------|-------------|-------------|
| `/ccc-init` | Create `CLAUDE.md` for the project | First time in new repo |
| `/help` | Show all commands + keyboard shortcuts | When lost |
| `/clear` | Clear conversation, fresh start | New topic, stuck agent, bloated context |
| `/compact` | Smart compress context | Every 40–50 turns |
| `/new` | Start fresh same session | New sub-topic without full reset |
| `/model` | Switch model for session | Need more power mid-task |
| `/think` | Enable extended reasoning | Hard architecture decisions |
| `/ccc-plan` | Spec-first planning | Before ANY multi-step task |
| `/review` | Code review pass | After implementing |
| `/ccc-verify` | Full verification | Before saying "it's done" |
| `/ccc-cost` | Show token usage + cost | Checking spend |
| `/context` | Show what's in current context | When confused |
| `/ccc-context-budget` | How much context used vs remaining | Before long tasks |
| `/memory` | View/edit CLAUDE.md files | Updating project rules |
| `/doctor` | Diagnose Claude Code setup | Something broken? |
| `/add` | Add files/dirs to active context | Claude doesn't know about a file |
| `/ccc-aside` | Quick side question, keeps main context | Quick question mid-task |
| `/ccc-checkpoint` | Git checkpoint | Mid-work safety save |
| `/ccc-complete` | Mark task done with verification | Finishing a task |
| `/resume` | Resume a previous session | Continuing yesterday's work |
| `/ccc-pr` | Create pull request | Ready to merge |
| `/ccc-deploy` | Deploy to production | Shipping |
| `/ccc-docs` | Generate/update docs | After building something |
| `/usage` | Check rate limits | Worried about hitting limits |
| `/stats` | Usage stats + activity graph | Curious about usage |
| `/chrome` | Toggle native browser integration | Need logged-in browser state |
| `/mcp` | Manage MCP servers | Adding/checking integrations |
| `/release-notes` | What's new in current version | Staying current |
| `/fork` | Fork current session | Try different approach |
| `/permissions` | Manage approved commands | Security audit |
| `/schedule` | Schedule a Cowork task | Cowork mode autopilot |

### 🛠️ Plugin Workflows (v8.4.1)

CC Commander is now a Claude Code plugin. The primary UX is plain `/ccc-*` slash commands with a native AskUserQuestion chip picker. The plugin ships 95 skills; these core workflow shortcuts require no menu traversal:

| Workflow | What it does |
|----------|-------------|
| `/ccc-build` | Spec-first feature build with clarification questions |
| `/ccc-review` | Pre-landing code review with severity ratings |
| `/ccc-ship` | Tests → changelog → commit → PR pipeline |
| `/ccc-plan` | Multi-step plan with risk + rollback |
| `/ccc-systematic-debugging` | Root-cause investigation (Iron Law workflow) |
| `/ccc-learn` | Extract reusable patterns from the session |
| `/ccc-research` | Structured competitive / market research |
| `/ccc-design` | Route into the 39-skill design domain |
| `/ccc-deploy` | Pre-deploy GO/CAUTION/NO-GO gate |
| `/ccc-relay` | Chain independently gated spec → build → review sessions with a durable baton |
| `/ccc-broadcast` | Relay scrubbed build, deploy, CI, task, and cost status to chat or email |
| `/ccc-spawn` | Start an isolated session, fleet, relay, or expert pass from one click-first hub |
| `/ccc-prompt-fix` | Diagnose a prompt against 6 quality patterns and return a tighter rewrite |
| `/ccc-smb-ops` | Route into 6 owner-facing invoicing, cash-flow, expense, payroll, CRM, and briefing skills |
| `/ccc-usage` | Usage & Cost deck — burn, estimated savings vs. all-Opus baseline, cost-by-app |
| `/ccc-safety` | Safety deck — blocked/auto-fixed action outcomes, redacted tool-failure hotspots |
| `/ccc-update` | Click-first update walkthrough — detect installed vs. latest, update, restart, verify hooks |
| `/ccc-codex` | Manage the Codex CLI from Claude — doctor, models, plugins, MCP, agents, cloud, review, update |

The six bundled dynamic workflows also run directly as `/commander:ccc-audit`, `/commander:ccc-deep-review`, `/commander:ccc-fleet-run`, `/commander:ccc-migrate`, `/commander:ccc-prompt-audit` and `/commander:ccc-release-audit`.

Pick one and the plugin handles it — no service ports, no persistent process. For CLI-only power-user commands (fleet dispatch, AO worker pool, cost dashboard), see the [CLI-Only Commands appendix](#cli-only-commands-cli-power-user) below.

### 💻 CLI Entry Points

```bash
claude                               # Start interactive session
claude "fix the TypeScript errors"   # One-shot task
claude -p "explain this" < file.ts   # Print mode (pipe-friendly)
claude -c                            # Continue last conversation
claude --resume abc123               # Resume specific session by ID
claude update                        # Update Claude Code to latest
claude mcp list                      # List MCP servers
claude config list                   # List all config values
```

### 🚀 Key CLI Flags

| Flag | What it does |
|------|-------------|
| `--model <model>` | Set model (overrides config) |
| `-p` | Non-interactive print mode (required for CI!) |
| `--output-format json` | JSON output for scripting |
| `--json-schema <schema>` | Structured JSON output with schema |
| `--add-dir <path>` | Add directory to initial context |
| `--max-turns <n>` | Limit agentic loop iterations |
| `--dangerously-skip-permissions` | Skip all permission prompts (containers only) |
| `--verbose` | Show detailed tool call output |
| `--debug` | Enable debug logging |
| `--fork-session` | Fork session on continue |

**CRITICAL for CI:** Always use `-p` flag in CI scripts or the job hangs waiting for interactive input.

### ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+C` | Cancel current generation |
| `Ctrl+D` | Exit Claude Code |
| `Ctrl+R` | Reverse search history |
| `Shift+Enter` | Insert newline |
| `Tab` | Autocomplete slash commands |
| `Ctrl+B` | Move running bash command to background |
| `Ctrl+V` | Paste image from clipboard |
| `Ctrl+G` | Open prompt in external editor |
| `Cmd+A` / `Ctrl+A` | Select all (paste pages into Claude) |
| `Ctrl+W` | Delete previous word |
| `Ctrl+U` | Delete to start of line |
| `Ctrl+K` | Delete to end of line |
| `↑` / `↓` | Browse input history |

### 🔧 Quick Terminal Aliases

```bash
alias c='claude'
alias ch='claude --chrome'
alias cs='claude --dangerously-skip-permissions'  # containers only

# Fork shortcut
claude() {
  local args=()
  for arg in "$@"; do
    [[ "$arg" == "--fs" ]] && args+=("--fork-session") || args+=("$arg")
  done
  command claude "${args[@]}"
}
# Usage: c -c --fs  (fork the last session)
```

---

## Tools Reference

### Cloudflare Dynamic Workers (NEW — 2026)

**Purpose:** Isolate AI-generated code execution. 100x faster than containers.

**When to use:**
- Running AI-generated code safely
- Code Mode (agent writes TypeScript, runs in sandbox, returns result)
- Building platforms where users' agents execute code
- Any "give the agent compute" scenario

**Get started:** Workers Paid plan required. [developers.cloudflare.com/dynamic-workers](https://developers.cloudflare.com/dynamic-workers)

**Key packages:** `@cloudflare/codemode`, `@cloudflare/worker-bundler`, `@cloudflare/shell`

### v0 by Vercel (UI Mockup Tool)

**Purpose:** Generate React/Tailwind UI components from descriptions or screenshots.

**When to use:**
- Rapid UI prototyping
- "Make it look like [site]"
- Starting point for frontend components

**Access:** [v0.dev](https://v0.dev) | Pricing: [v0.dev/pricing](https://v0.dev/pricing)

**Workflow:** Describe UI → v0 generates component → paste into Claude Code for customization

### developer-icons (Tech Stack Icons & Logos)

**Purpose:** 500+ optimized SVG icons for tech stacks, frameworks, tools, and languages. React-ready, tree-shakeable.

**When to use:** Any time you need tech icons, framework logos, language badges, or stack visualization. Never build custom SVG icons when this library covers it.

**Install:** `npm install developer-icons`

**Browse:** [xandemon.github.io/developer-icons/icons/All](https://xandemon.github.io/developer-icons/icons/All)

### agentplace.io (No-Code Agents)

**Purpose:** No-code agent creation and deployment platform.

**When to use:**
- Non-technical users who need an agent without coding
- Rapid agent prototyping
- Business process automation without engineering resources

**Access:** [agentplace.io](https://agentplace.io)

### companies.sh (Company Directory)

**Purpose:** Company directory and data lookup.

**When to use:**
- B2B prospecting research
- Company intelligence gathering
- ICP discovery

**Access:** [companies.sh](https://companies.sh)

### gitagent (Git-Native Agent Framework)

**Purpose:** Framework-agnostic, git-native standard for defining AI agents.

**When to use:**
- You want portable agent definitions that work across Claude Code, OpenAI, LangChain
- You want version control for your agent's prompts and rules
- Building compliant agents (FINRA, SEC, SOD requirements)
- Team needs shared agent definitions

**Get started:**
```bash
npm install -g gitagent
gitagent init --template standard
gitagent validate
gitagent export --format claude-code  # generates CLAUDE.md
```

**Access:** [github.com/open-gitagent/gitagent](https://github.com/open-gitagent/gitagent)

### Anthropic Official Courses

**When to use:** Structured learning path, official best practices.

| Course | URL |
|--------|-----|
| Building with Claude API | anthropic.skilljar.com/claude-with-the-anthropic-api |
| Intro to MCP | anthropic.skilljar.com/introduction-to-model-context-protocol |
| Claude Code in Action | anthropic.skilljar.com/claude-code-in-action |
| Claude 101 | anthropic.skilljar.com/claude-101 |

All at: [anthropic.skilljar.com](https://anthropic.skilljar.com)

### Conductor (UI for Claude Code)

**Purpose:** Visual interface for running Claude Code (and Codex) side-by-side.

**When to use:**
- Claude Code's terminal feels clunky
- Want to run agents concurrently with branch management
- Toggle between Claude and Codex easily

**Access:** `conductor.dev` (requires Claude + OpenAI accounts)

### SocratiCode (Codebase Intelligence)

```
"Use SocratiCode to find all places we handle payment errors"
"Index this codebase and tell me the architecture"
```

### karpathy/autoresearch (Autonomous Research Agent)

**Purpose:** Autonomous research agent that can search, synthesize, and evaluate sources across the web.

**When to use:**
- Large-scale competitive analysis
- Market research requiring 50+ sources
- Autonomous research during overnight builds

**Access:** [github.com/karpathy/autoresearch](https://github.com/karpathy/autoresearch)

### HKUDS/LightRAG (Lightweight RAG Framework)

**Purpose:** Lightweight RAG framework optimized for document retrieval with minimal overhead.

**When to use:**
- Building RAG systems without infrastructure overhead
- Local document search without embedding services
- Cost-efficient retrieval-augmented generation

**Access:** [github.com/HKUDS/LightRAG](https://github.com/HKUDS/LightRAG)

### steipete/agent-scripts (Agent Script Library)

**Purpose:** Collection of useful agent scripts and utilities for Claude Code automation.

**When to use:**
- Copy-paste agent workflows
- Automation patterns you can fork and customize

**Access:** [github.com/steipete/agent-scripts](https://github.com/steipete/agent-scripts)

### Playwright MCP (Browser Automation)

```
"Screenshot the homepage"
"Run the signup flow and verify it works"
"Use playwright to test the checkout"
```

### kepano/obsidian-skills (Obsidian Vault Integration)

**Purpose:** Obsidian vault integration for Claude Code — read/write notes, search vault, link memory to sessions.

**When to use:**
- Pairing Claude Code with Obsidian's daily-notes system
- Memory-first workflows using PARA organization
- Linking session context to your personal knowledge base

**Install:** `npm install kepano/obsidian-skills`

**Access:** [github.com/kepano/obsidian-skills](https://github.com/kepano/obsidian-skills)

### github/spec-kit (Structured PRD Toolkit)

**Purpose:** GitHub's official spec toolkit for structured PRDs, templates, and validation.

**When to use:**
- Complement `/ccc-plan` spec-first workflow
- Enforce spec validation rules in CI/CD
- Align team on structured PRD format

**Install:** `npm install github/spec-kit`

**Access:** [github.com/github/spec-kit](https://github.com/github/spec-kit)

### last30days Skill (Real-Time Research)

**Purpose:** Real-time research skill — searches Reddit, X, YouTube, HN, web for recent content on any topic.

**When to use:**
- Competitive analysis requiring current data
- Market research with fresh signals
- Tech stack evaluation using recent posts

**Access:** Pre-installed in CCC — run `/last30days <topic>`

**Creator:** mvanhorn

### Google 64-Page AI Agent Design Guide

**Purpose:** Google's comprehensive agent design guide covering patterns, evaluation, and deployment.

**When to use:**
- Learning foundational agent architecture
- Designing complex multi-step agent flows
- Production readiness checklist for agents

**Read:** Shared by @ihtesham2005 on X (2026)

### aakashgupta 3-Stage Mastery Framework

**Purpose:** Three-stage Claude Code mastery framework:
1. **Fundamentals** — understand models, prompting, context windows
2. **Agent Patterns** — learn delegation, sub-agents, lifecycle hooks
3. **OpenClaw-Level Orchestration** — multi-agent fleets, autonomous loops, production deploys

**When to use:**
- Tracking your progression from beginner to power user
- Understanding where each CCC domain fits in the learning path
- Designing curricula for team onboarding

**Source:** @aakashgupta on X (2026)

### Available MCP Servers

CC Commander bundles **2 credential-free MCPs** out of the box (no setup needed):

| MCP | Say this... | For... |
|-----|------------|--------|
| `context7` | "use context7" | Latest library docs |
| `sequential-thinking` | (used internally by agents) | Structured multi-step reasoning |

**19 more connect via `/ccc-connect`** (opt-in, credentials required) — examples below. Which ones you have depends on what you've connected; these are not bundled or "always on":

| MCP | Say this... | For... |
|-----|------------|--------|
| `playwright` | "screenshot this" | Browser automation, E2E testing |
| `github` | "check the repo" | GitHub issues/PRs |
| `n8n-mcp` | "run the workflow" | n8n automation |
| `granola` | "check my meeting notes" | Meeting transcripts |
| `figma` | "pull this Figma design" | Figma → code |
| `supabase` | "check the database" | Supabase project ops |
| `slack` | "post to the channel" | Slack messaging |

Full connector list: `commander/cowork-plugin/CONNECTORS.md`.

---

## Prompt Templates

### Handoff Prompt (Between Sessions)

```
Before I start a new session, write a HANDOFF.md to tasks/HANDOFF.md.

Include:
- What we were building (one sentence)
- Current state — what's done, what's in progress
- What we tried that didn't work (important!)
- The next 3 specific steps
- Any file paths or context the next agent needs
- Any gotchas or warnings

Be comprehensive. The next agent gets ONLY this file.
```

### Bug Fix Prompt

```
There's a bug: [DESCRIBE THE BUG]

Steps to reproduce:
- [step 1]
- [step 2]
Expected: [what should happen]
Actual: [what happens instead]

Error output: [paste error]

Rules:
- Find root cause BEFORE writing any code (use investigate skill)
- Do not change unrelated code
- Write a test that reproduces the bug FIRST
- Watch it fail. Then fix. Then watch it pass.
- After fixing: run /ccc-verify and confirm the test passes
- Then use operationalize-fixes: check for similar bugs, update CLAUDE.md
```

### Code Review Prompt

```
Review the recent changes in this repo (or file: [FILENAME]).

Focus on:
1. Correctness — does it do what was intended?
2. Security — any vulnerabilities or exposure?
3. Performance — any obvious inefficiencies?
4. Maintainability — hard to change in 6 months?
5. Edge cases — what inputs could break this?

Format: severity (critical/major/minor), file+line, issue, suggested fix.
Skip nitpicks. Prioritize critical issues first.
```

### Architecture Review Prompt

```
Review the architecture of [COMPONENT/SYSTEM].

Context: [what it does, who uses it, scale]
Current state: [describe current architecture]

Evaluate:
1. Scalability — will it hold at 10x current load?
2. Reliability — single points of failure?
3. Security — attack surface?
4. Operational complexity — hard to debug?
5. Cost efficiency — unnecessary spend?

Output: verdict (keep/change/rebuild), specific recommendations, priority order.
```

### Research Prompt

```
Research: [TOPIC]

I need to know:
- [specific question 1]
- [specific question 2]
- [specific question 3]

Sources to check: [GitHub repo / Reddit / URLs]

Output:
- Summary (3–5 bullets)
- Key findings table
- Sources cited
- Confidence level per claim (high/medium/low)

Double-check every factual claim.
```

### PR Description Prompt

```
Create a PR description for these changes.

Format:
## Summary
[1–2 sentences: what changed and why]

## Changes
[bullet list]

## Testing
[what was tested, how to test]

## Breaking changes
[yes/no — if yes: what and migration path]

Keep it under 200 words. No filler.
```

### CI Failure Investigation

```
Investigate this CI failure: [URL or paste error]

Steps:
1. Identify the failing test/step
2. Check if new failure or flaky (check last 10 runs via gh CLI)
3. Find the commit that introduced it
4. Identify root cause — be specific
5. Propose a fix

Output: root cause (1 sentence), evidence, proposed fix.
```

### Subagent Dispatch Prompt (from delegation-templates skill)

```
Spawn a [Implementer/Researcher/Reviewer/Batch/Explorer] subagent.

Task: [specific, scoped task]
Context they need: [paste all relevant context — subagents don't share memory]
Model: [Sonnet for execution / Haiku for bulk / Opus for judgment / Fable 5.2 for architecture·threat-model·migration]
Report format:
- What was done
- What files were changed
- Any issues encountered
- Recommended next steps

Return all results to me when complete.
```

### Evals-First Prompt

```
Before we write the spec for [feature], define success.

Write an evals document that describes:
1. What the happy path looks like (with example inputs/outputs)
2. Edge cases that must be handled correctly
3. What failure looks like (should NOT happen)
4. How we'll verify it's working (test strategy)

Save to tasks/evals-[feature].md
Then we'll write the spec.
```

---

> **Troubleshooting?** See CHEATSHEET.md for common issues, fixes, and mistakes.

---

## The 45 Tips — Quick Reference (ykdojo)

| # | Tip | Key Action |
|---|-----|-----------|
| 0 | Customize status line | `scripts/context-bar.sh` — shows model, branch, token usage |
| 1 | Learn essential slash commands | `/usage`, `/chrome`, `/mcp`, `/stats`, `/clear` |
| 2 | Use voice input | SuperWhisper / MacWhisper / built-in voice mode |
| 3 | Break down large problems | Decompose until each piece is solvable |
| 4 | Git and GitHub CLI | Let Claude commit, branch, push, create draft PRs |
| 5 | Context is like milk | Fresh + condensed = best performance |
| 6 | Get output out of terminal | `/copy`, `pbcopy`, write to file → open in VS Code |
| 7 | Terminal aliases | `c='claude'`, `ch='claude --chrome'` |
| 8 | Proactively compact | Write HANDOFF.md, then `/clear` + new session |
| 9 | Write-test cycle | Write code → run → check → repeat |
| 10 | Cmd+A and Ctrl+A | Select-all pages, Reddit posts → paste into Claude |
| 11 | Codex CLI fallback | For work Claude can't reach or shouldn't execute directly |
| 12 | Invest in your workflow | CLAUDE.md, aliases, tools are your edge |
| 13 | Search conversation history | `~/.claude/projects/` — JSONL files |
| 14 | Multitask with terminal tabs | Cascade left-to-right, max 3–4 tasks |
| 15 | Slim the system prompt | Patch CLI to save ~10k tokens per session |
| 16 | Git worktrees | Parallel branches in separate directories |
| 17 | Manual exponential backoff | Check CI/Docker with `1min → 2min → 4min` |
| 18 | Writing assistant | Draft → go line by line → refine iteratively |
| 19 | Markdown is the format | Write everything in markdown |
| 20 | Notion preserves links | Slack/web text → Notion → Claude (links survive) |
| 21 | Containers for risky tasks | `--dangerously-skip-permissions` only in containers |
| 22 | Best way to learn: use it | The "billion token rule" |
| 23 | Clone/fork conversations | `/fork`, `--fork-session`, or `/dx:clone` |
| 24 | Use `realpath` | Get absolute paths for files in other folders |
| 25 | CLAUDE.md vs Skills vs Plugins | CLAUDE.md = always; Skills = on-demand; Plugins = bundles |
| 26 | Interactive PR reviews | `gh` to fetch PR → go file by file |
| 27 | Research tool | Google/deep research + GitHub + Reddit + Slack MCP |
| 28 | Verify output | Tests, GitHub Desktop, draft PRs, self-check |
| 29 | DevOps engineer | CI failures → `gh` CLI → root cause → draft PR fix |
| 30 | Keep CLAUDE.md simple | Start empty, add only repeated instructions |
| 31 | Universal interface | Video edit, audio transcription, data analysis |
| 32 | Right level of abstraction | Vibe coding OK sometimes; dig deeper when it matters |
| 33 | Audit approved commands | `npx cc-safe .` — check for risky permissions |
| 34 | Write lots of tests | TDD: tests first → fail → commit → implement → pass |
| 35 | Be brave in the unknown | Iterative problem solving works even in unfamiliar territory |
| 36 | Background commands | `Ctrl+B` moves to background; subagents run in parallel |
| 37 | Era of personalized software | Build custom tools for yourself |
| 38 | Navigate input box | readline shortcuts: `Ctrl+A`, `Ctrl+E`, `Ctrl+W`, `Ctrl+K` |
| 39 | Plan but prototype quickly | Plan early decisions; prototype to validate |
| 40 | Simplify overcomplicated code | Ask "why did you add this?" — AI has bias for more |
| 41 | Automation of automation | Any repeated task → automate it |
| 42 | Share knowledge | Teaching → learning |
| 43 | Keep learning | `/release-notes`, r/ClaudeAI, follow @adocomplete |
| 44 | Install dx plugin | `/dx:gha`, `/dx:handoff`, `/dx:clone`, `/dx:reddit-fetch` |
| 45 | Quick setup script | `bash <(curl -s .../setup.sh)` — sets up all tips |

### CCC-Specific Tips (v5.1.0)

| # | Tip | Key Action |
|---|-----|-----------|
| A | Caveman mode | `"use caveman skill"` — strips markdown/emojis/prose, ~75% token savings for iteration |
| B | Update checker | Runs silently on session start (4h cache) — notifies when a new CCC version is available |
| C | Tiered skill install | `./install.sh --skills=essential` (default) — installs 30 core skills, saves ~10k tokens |
| D | ClaudeSwap rate meters | Footer shows rate + budget as `%` numbers — ClaudeSwap failover keeps sessions alive |

---

## Power Combos

> Full table in CHEATSHEET.md. These are the advanced/unique combos:

| Goal | Workflow |
|------|---------|
| **AI agent sandbox** | CF Dynamic Workers → generate code → run in isolate → result (100x faster than containers) |
| **Secure agent deploy** | Agent Auth Protocol → register agent → granular capabilities → CIBA approval |
| **Portable agent def** | gitagent init → SOUL.md + agent.yaml → export to any framework |
| **B2B lead gen** | Connect APIs (Wiza/Prospeo/PredictLeads) → describe ICP → Claude builds list |
| **Weekly workflow** | Download bookmarks → Claude reads + categorizes → update CLAUDE.md with new patterns |

---

## Workflow Modes

> Switch your entire workflow persona with one command.

Modes adjust Claude's behavior, verbosity, risk tolerance, and auto-loaded skills. Think of them as presets for different types of work.

| Mode | Behavior | When to use |
|------|----------|------------|
| `normal` | Balanced — plan-first, verify-before-done | Default for most work |
| `design` | Visual-first — loads design/animation skills, critique loop | Building UIs, landing pages |
| `saas` | Full SaaS lifecycle — auth, billing, DB, deploy pipeline | Building a SaaS product |
| `marketing` | Content + CRO — SEO, copy, conversion optimization | Marketing campaigns, content |
| `research` | Deep research — citations, confidence levels, source verification | Competitive analysis, learning |
| `writing` | Long-form content — structured drafts, editing | Blog posts, docs, reports |
| `night` | Autonomous overnight — checkpoints, error recovery, notifications | Batch jobs, migrations |
| `yolo` | Max speed — skip confirmations, auto-approve, ship fast | Quick prototypes, demos |
| `unhinged` | No guardrails — experimental, creative, push boundaries | Hackathons, experiments |
| `caveman` | Ultra-compressed output — strips markdown/emojis/prose (~75% token savings) | Iteration, high-frequency loops |

**How to switch:**
```
/cc mode design        # Via command center
"Switch to research mode"  # Natural language
```

Each mode auto-loads the relevant CCC domains and adjusts the session behavior. You can switch modes mid-session, though starting a fresh session with the new mode is recommended for best results.

---

## Prompt Library

> 36+ battle-tested prompt templates across 6 categories.

Instead of crafting prompts from scratch every time, use the pre-built templates in `prompts/`:

| Category | Count | Key templates |
|----------|-------|--------------|
| **Coding** | 8 | Bug fix, code review, architecture review, TDD setup, refactor brief, performance audit |
| **Planning** | 6 | Spec interview, evals-first, decomposition, handoff, sprint planning, project kickoff |
| **Design** | 5 | Design critique, accessibility audit, animation brief, design system setup |
| **Marketing** | 6 | SEO content brief, cold email sequence, landing page copy, ad creative |
| **DevOps** | 5 | CI failure investigation, deploy checklist, incident response, monitoring setup |
| **Meta** | 5+ | Subagent dispatch, research, PR description, skill creation, CLAUDE.md generation |

**Access:** `/cc prompts` or browse the `prompts/` directory directly.

Templates are designed to be copy-pasted with minimal modification. Each includes placeholders in `[BRACKETS]` for your specific context.

---

## Integrations

> Patterns for multi-agent orchestration.

### Agency Orchestrator

For coordinating multiple Claude instances or AI agents working in parallel:

- Coordinator/worker topology with structured dispatch
- Progress tracking and aggregation
- Error recovery and retry patterns
- Report validation before accepting subagent output

### OpenClaw Patterns

Integration patterns for OpenClaw multi-agent platform:

- Agent configuration templates
- Channel routing patterns
- Session management and handoff
- Tool binding and capability mapping
- Inter-agent communication protocols

---

## Proactive Automation Suite

24 kit-native hooks that run automatically throughout every session. No prompting required — they guard, track, checkpoint, and coach in the background.

### The 9 New Hooks

The original 4 hooks (careful-guard, auto-notify, preuse-logger, status-checkin) are joined by 11 new proactive hooks:

| Hook | Lifecycle | What it does |
|------|-----------|-------------|
| `context-guard` | PostToolUse | Tracks context usage — warns at ~70% and auto-saves session before overflow |
| `pre-commit-verify` | PreToolUse | Runs TypeScript check before any git commit — blocks on tsc errors |
| `auto-checkpoint` | PostToolUse | Opt-in (`CCC_AUTO_CHECKPOINT=1`): every 10 file edits, snapshots tracked changes to `refs/ccc-checkpoints/<session>/<n>`; the worktree, index and stash list are untouched, untracked files are not captured |
| `confidence-gate` | PreToolUse | Warns on risky multi-file bash operations (sed -i on globs, find -exec) |
| `session-end-verify` | Stop | Verifies modified files and checks for leftover console.log statements |
| `cost-alert` | PostToolUse | Cost proxy alerts at ~$0.50 (30 tool calls) and ~$2.00 (60 calls) |
| `auto-lessons` | PostToolUse | Automatically captures errors and corrections to tasks/lessons.md |
| `rate-predictor` | PostToolUse | Predicts remaining session duration based on tool call rate |
| `pre-compact` | PreCompact | Saves session state and critical context before context compaction |
| `self-verify` | PostToolUse | Auto-verifies file changes against stated intent, catches drift |

### Session Coach (retired 2026-07-10)

The session-coach hook was folded into the Desktop plugin suggest engine (`commander/cowork-plugin/hooks/lib/confidence.mjs`) — its stack-aware skill hints now surface through `suggest-lightweight.js`. `CC_COACH_DISABLE=1` still silences those hints.

| Env Var | Default | What it does |
|---------|---------|-------------|
| `CC_COACH_INTERVAL` | `10` | Responses between coaching nudges |
| `CC_COACH_DISABLE` | `0` | Set to `1` to disable session coach entirely |

### Hook Totals

| Configuration | Hooks | File |
|---------------|-------|------|
| Kit standalone | 28 | `hooks-standalone.json` |
| Kit + ECC | 28 | `hooks.json` |

To turn a kit-native hook off, remove its entry from the installed `hooks.json`. Only `auto-checkpoint` reads a `KZ_DISABLE_*` variable (`KZ_DISABLE_AUTO_CHECKPOINT=1`); the other `KZ_DISABLE_*` names listed in CHEATSHEET.md are not read by any hook.

---

## Settings Reference

### `.claude/settings.json`

```json
{
  "model": "opus",
  "permissions": {
    "allow": [
      "Bash(npm run *)",
      "Bash(git *)",
      "Bash(gh *)",
      "Read(**)",
      "Write(src/**)"
    ],
    "deny": [
      "Bash(rm -rf *)",
      "Bash(sudo *)"
    ]
  },
  "env": {
    "NODE_ENV": "development",
    "DISABLE_AUTOUPDATER": "1",
    "ENABLE_TOOL_SEARCH": "true"
  },
  "attribution": {
    "commit": "",
    "pr": ""
  }
}
```

### `.mcp.json` (Project MCP Config)

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_TOKEN": "${GITHUB_TOKEN}"
      }
    }
  }
}
```

Note: `${GITHUB_TOKEN}` expands from environment variables — keeps credentials out of version control. Each developer sets their own tokens locally.

### System Prompt Slimming

Claude's default system prompt + tool definitions = ~19k tokens. Patch saves ~10k tokens:

```json
// ~/.claude/settings.json
{
  "env": {
    "DISABLE_AUTOUPDATER": "1",
    "ENABLE_TOOL_SEARCH": "true"
  }
}
```

---

## Claude Certified Architect — Domain Summary

> From @hooeem's teardown of the Anthropic partner exam. Learn these patterns = production-grade Claude applications.

### Domain 1: Agentic Architecture & Orchestration (27%)

**The #1 mistake:** Assuming subagents share context with the coordinator. **They don't.** Every piece of information must be passed explicitly in the prompt.

**Anti-patterns to reject:**
- Parsing natural language to determine loop termination (use `stop_reason` instead)
- Arbitrary iteration caps as primary stopping mechanism
- Checking for assistant text as completion indicator

**Key rules:**
- When stakes are financial or security-critical: enforce programmatically with hooks (not just prompts)
- Hub-and-spoke: coordinator handles task decomp + routing + error handling; subagents never talk to each other
- All communication flows through the coordinator
- Parallel spawning: emit multiple Task tool calls in one coordinator response

**Session management:**
- Resume: prior context still valid
- Fork: explore divergent approaches from shared baseline
- Fresh + injected summary: when context degraded or files changed

### Domain 2: Tool Design & MCP Integration (18%)

**Tool descriptions are the primary mechanism for tool selection** — not few-shot examples, not classifiers. Vague descriptions → misrouting.

**Good tool description includes:**
- What the tool does (primary purpose)
- What inputs it expects (formats, constraints)
- Example queries it handles well
- Explicit boundaries: when to use THIS tool vs similar tools

**Optimal:** 4–5 tools per agent, scoped to its role. 18 tools degrades selection reliability.

**`tool_choice` options:**
- `"auto"` — model may return text or call a tool
- `"any"` — must call a tool, picks which
- `{"type": "tool", "name": "X"}` — must call specific tool (use for mandatory first steps)

**MCP scoping:**
- Project-level (`.mcp.json`): version-controlled, shared
- User-level (`~/.claude.json`): personal, NOT shared

### Domain 3: Claude Code Config & Workflows (20%)

**CLAUDE.md hierarchy:**
- User-level (`~/.claude/CLAUDE.md`): only YOU get this — NOT version-controlled, NOT shared
- Project-level (`.claude/CLAUDE.md`): everyone gets this — version-controlled, shared
- Directory-level: applies to files in that specific directory only

**Path-specific rules (`.claude/rules/`):**
- Use YAML frontmatter glob patterns
- Load only when editing matching files
- Better than directory CLAUDE.md for cross-codebase patterns (e.g., all test files)

**Plan mode vs direct execution:**
- Plan mode: complex multi-file changes, architectural decisions, multiple valid approaches
- Direct execution: single-file bug fix, clear scope, approach already known

**CI/CD:** Always use `-p` flag for non-interactive mode. Without it: job hangs.

**Independent review:** Same session that generated code is less effective at reviewing it. Use separate review instance.

### Domain 4: Prompt Engineering & Structured Output (20%)

**"Be conservative" doesn't work. Be explicit:**
```
Wrong: "Only report high-confidence findings"
Right: "Flag comments only when claimed behaviour contradicts actual code behaviour.
        Report bugs and security vulnerabilities. Skip style preferences."
```

**Few-shot examples = most effective technique** for consistency. 2–4 targeted examples with reasoning for ambiguous cases.

**`tool_use` with JSON schemas** eliminates syntax errors. Does NOT prevent semantic errors.

**Schema design for extractions:**
- Optional/nullable fields when source may not contain info → prevents hallucination
- `"unclear"` enum value for ambiguous cases
- `"other"` + freeform string for extensible categorization

**Batch API (Message Batches):**
- 50% cost savings, up to 24-hour processing
- Use for: overnight reports, weekly audits, latency-tolerant work
- DON'T use for: blocking workflows (pre-merge checks, anything developers wait for)
- Does NOT support multi-turn tool calling within one request

### Domain 5: Context Management & Reliability (15%)

**Progressive summarization trap:** Condensing loses transactional data. Fix: persistent "case facts" block (order numbers, amounts, dates) — never summarize, include in every prompt.

**"Lost in the middle" effect:** Put key summaries at the beginning, not buried in the middle.

**Three valid escalation triggers:**
1. Customer explicitly requests a human (honor immediately, no investigation first)
2. Policy gaps or exceptions
3. Agent cannot make meaningful progress

**Two unreliable triggers (exam will try to trick you):**
- Sentiment analysis (frustration ≠ complexity)
- Self-reported confidence scores (model is often wrong about its own confidence)

**Error propagation:**
- Include: failure type, what was attempted, partial results, alternatives
- Never: silently suppress errors or kill entire pipeline on single failure
- Valid empty result ≠ access failure (don't retry if the answer is "no results")

---

## Appendix: For Non-Coders

### How to Give Instructions That Actually Work

```
Context: [what this is, what it does]
Task: [exactly what you want done]
Constraints: [what NOT to do, tech to use]
Verification: [how you'll know it's done]
```

**Good vs bad:**
- ❌ "Fix the bug" → no context
- ✅ "The login form throws `Error: undefined is not a function` when clicking Submit. Fix it. Don't change the UI. Test with `/ccc-verify` when done."

### Voice Input

- Claude Code has built-in voice mode
- SuperWhisper (polished Mac app) — better local accuracy
- Speak as if to a smart colleague on a phone call
- Claude understands mistranscribed words from context
- Works whispered through earphones in public

### Writing with Claude Code

1. Give full context: "I'm writing a LinkedIn post about X for audience Y, tone: Z"
2. Let it draft
3. Go line by line: "I like this, change that, move this paragraph"
4. Save as Markdown → paste into Notion to convert formats

**Markdown tip:** Paste markdown into Notion first, then copy from Notion into Google Docs / LinkedIn. Notion handles conversion cleanly.

---

---

## Model Selection

> Appendix A: Choose the right model for the task.

| Model | Best For | Cost | When to Use |
|-------|---------|------|-------------|
| **Haiku 5.5** (`haiku`) | Classification, routing, extraction, bulk ops | $ | Hook-side summaries, high-volume worker agents. From $0.10 / $0.50 per MTok. |
| **Sonnet 5.6** (`sonnet`) | Bounded edits, docs, routers, focused reviews | $$ | Writers, fleet workers, quick passes. $2 / $10 per MTok. |
| **Opus 5.6** (`opus`) | Implementation, review, orchestration | $$$ | **Everyday session default** and most specialist agents. Default effort is `medium`; step up to `high` or `xhigh` for demanding agentic work. $4 / $20 per MTok. |
| **Fable 5.2** (`fable`) | Deep multi-angle reasoning | $$$$ | **Escalation tier.** Architecture, migrations, threat models and verification of load-bearing claims; the architect and security-auditor agents run on it. Activate with `/model fable`. $8 / $40 per MTok. Motto: *pay for Fable on the thinking, not the typing.* |

**Adaptive thinking:** thinking is adaptive on every current model and always on for Fable 5.2, Opus 5.6 and Sonnet 5.6. Effort levels are `low`, `medium`, `high`, `xhigh` and `max`; `max` lasts only for the current session in Claude Code. Those three reject `thinking: {type: "disabled"}` at every effort level; lower the effort instead. Do not use `budget_tokens`.

**Aliases over ids:** plugin agents and skills name `fable`, `opus`, `sonnet`, `haiku` or `inherit`; aliases track the newest model in each line. Name a full id such as `claude-opus-5-6` only when the text is about that specific model.

**Smart routing:** `selectModelForComplexity(score)` auto-routes subagents: 0–29 → Haiku, 30–65 → Sonnet, 66–85 → Opus, 86–100 → Fable. Dispatch tiers: `power` = Fable/Opus, `assisted` = Opus/Sonnet, `guided` = Sonnet/Haiku.

**Savings counter:** every dispatch logs estimated cost vs an all-Opus baseline. Check with `ccc --savings` or the `💰sv$X.XX` footer segment. Values are estimates (±30%), not billing data.

---

## Dynamic Workflows + Ultracode

### What Is a Dynamic Workflow?

A dynamic workflow is a script the Workflow tool runs outside your main session context. It spawns many agents **concurrently**, has fresh agents confirm or refute their findings, and returns a synthesized result.

CC Commander ships 6 plugin workflows in `commander/cowork-plugin/workflows/`. Each runs directly as `/commander:<name>`, and the skills in the second column launch them for you:

| Workflow | Also launched by | What it does |
|----------|-------------|--------------|
| `ccc-audit` | `/ccc-xray` | Repo health audit — one finder per dimension, every finding verified, scored scorecard |
| `ccc-deep-review` | `/ccc-review` | Branch review over four weighted dimensions, severity-grouped verdict |
| `ccc-migrate` | `/ccc-ultracode` | Discover every site, transform each in its own worktree, verify each change independently |
| `ccc-fleet-run` | `/ccc-fleet` | Fan-out, sequential pipeline, judge panel or multi-lens debate |
| `ccc-prompt-audit` | `/ccc-ultracode` | Check every skill and agent against the prompt standard |
| `ccc-release-audit` | `/ccc-ultracode` | Run every release gate, return go or no-go with blockers |

`CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` pins every workflow agent's model when you need a fixed tier.

### Ultracode

Ultracode is its own toggle: `/effort ultracode on` makes Claude plan a verified workflow for each substantial task instead of a single-agent pass, and `/effort ultracode off` turns it off. It does not change the reasoning level — that is the separate `/effort xhigh` (or `high`, `max`) dial.

```
/effort ultracode on         # every substantial task becomes a planned workflow
/ccc-ultracode               # explains both dials, launches a bundled workflow
"audit auth as a workflow"   # one task, no toggle
```

**Cost note:** a workflow spawns many agents; a full-repo audit can cost ten to fifty times a single pass. Scope to a path first. The `cost-ceiling-enforcer.js` hook caps tool calls only when you set `CCC_COST_CEILING` (off by default). Check spend with `/ccc-usage`.

**Cost optimization tips:**
- Use Haiku for simple subagent work such as search, classification and extraction
- Lower `/effort` for routine work
- Compact within 5 min of last message (cache still warm = cheaper re-read)
- Add `.claudeignore` to exclude node_modules, .git, build artifacts (30-40% context savings)
- Context at 70% = precision loss begins → plan handoff to fresh session

```mermaid
graph TD
    A[New Task] --> B{Complexity score}
    B -->|0-29 Simple/Bulk| C[Haiku 5.5 - $]
    B -->|30-65 Standard Dev| D[Sonnet 5.6 - $$]
    B -->|66-85 Architecture/Research| E[Opus 5.6 - $$$]
    B -->|86-100 Deep Reasoning| F[Fable 5.2 - $$$$]
    C --> G{Subagent?}
    D --> G
    E --> G
    F --> G
    G -->|Yes| H[Spawn with desired model]
    G -->|No| I[Use current session model]
```

**Rule:** Never change models mid-session. Spawn a subagent with the desired model instead. Fable 5.2 is the escalation tier — use Opus 5.6 for everything else.

---

## Contributor Credits

> Appendix B: Every source that contributed to this Bible.

### Primary Sources
| Source | Contribution |
|--------|-------------|
| **ykdojo** | 45 Claude Code tips — the original viral thread |
| **hooeem** | Claude Certified Architect Guide — domain-driven architecture |
| **aiedge_** | Skills 2.0 Guide — skill creation, CCC domain patterns |
| **dr_cintas** | Cowork Complete Guide — session management, context optimization |
| **MichLieben** | Vibe Marketing ($7M B2B) — marketing skill suite foundation |
| **coreyganim** | Cowork Plugins Guide — plugin architecture, hook lifecycle |
| **GriffinHilly** | Weekly Loop/COMP System — CLAUDE/ORIENT/MEMORY/PLAN convention |
| **bekacru** | Agent Auth Protocol — Better Auth integration patterns |
| **chddaniel** | Mobile Dev — cross-platform Claude Code usage |

### Framework Integrations
| Framework | Stars | What We Integrated |
|-----------|-------|-------------------|
| **[gstack](https://github.com/garrytan/gstack)** (Garry Tan) | 40K | `/ccc-office-hours` product validation, `/ccc-retro` productivity stats, `/ccc-qa` diff-aware QA |
| **[Compound Engineering](https://github.com/EveryInc/compound-engineering-plugin)** (Every.to) | 10K | `/ccc-compound` post-task learning capture, compounding productivity methodology |
| **SuperClaude Framework** | 22K | Confidence checking, Four-question validation, Parallel execution |
| **Everything Claude Code (ECC)** | 100K | Lifecycle hooks, developer profiles, agent definitions |
| **anthropics/claude-plugins-official** | 15K | Plugin manifest format |

### How Commander Extends ECC

ECC is the **harness** (156 skills, 72 commands, 38 agents, lifecycle hooks). CC Commander is the **PM/orchestration UX layer** on top — it does **not** replace ECC.

- **ECC owns** raw breadth: skills, commands, agents, hook lifecycle.
- **Commander owns** curation + guidance + memory: click-first `/ccc-*` chip pickers (AskUserQuestion), `/ccc-suggest` routing, brain/hands pattern, The Kevin Z Method.
- **On top of ECC** Commander adds the 84-skill `/ccc-*` front door, six plugin workflows (`/commander:ccc-audit`, `ccc-deep-review`, `ccc-fleet-run`, `ccc-migrate`, `ccc-prompt-audit`, `ccc-release-audit`), `/ccc-suggest` (names ECC when it's the right tool), `/ccc-ecc` for selective skill/agent/hook loading, session memory/compounding, and vendor aggregation (ECC is one of the packages in `vendor/`, scored by the Smart Orchestrator).
- **ECC-sourced parts are labeled** under `vendor/everything-claude-code/`; Commander ports a minimal hook/agent set and defers to upstream. Bump the pin with `/ccc-upgrade`.

### Further Reading
| Source | Topics |
|--------|--------|
| **michielhdoteth/claude-bible** | Ethics, security philosophy, prompt engineering |
| **4riel/cc-bible** | Community best practices |
| **Trail of Bits** | Security configuration patterns |
| **Boris Cherny** (Claude Code creator) | Context window management, cost optimization |
| **David Ondrej** | Comprehensive methodology, session management |
| **Anthropic Official Docs** | CLAUDE.md conventions, hooks API, settings schema |
| **hesreallyhim/awesome-claude-code** | Curated list of Claude Code resources and best practices |
| **VoltAgent/awesome-openclaw-skills** | Curated OpenClaw skills and agent patterns |
| **ClawTeam (HKUDS)** | Multi-agent team orchestration patterns |
| **get-shit-done** | [Pragmatic productivity skills for Claude Code](https://github.com/gsd-build/get-shit-done) |
| **mgechev/skills-best-practices** | Skills 2.0 design patterns and architecture |

200+ articles from X/Twitter, Reddit, Medium, YouTube, and GitHub were reviewed.

---
## Built on Claude Agent SDK

> *v8.4.1* — CC Commander's sub-agent architecture is built on the brain/hands pattern described in Anthropic's Claude Agent SDK.

### Brain / Hands

CC Commander follows a **brain/hands** separation:

- **Brain (Claude):** Your main Claude Code session reads project context, routes intent, and makes decisions.
- **Hands (CC Commander):** 23 specialist sub-agent personas execute the work — scoped, specialized, and disposable. 16 general-purpose personas plus 7 language-specific code reviewers (TypeScript, Python, Go, Rust, Java, Kotlin, C#).

When you run `/ccc-review`, Claude doesn't guess how to do a code review. It loads the `reviewer` persona (Opus, read-only tools, structured severity format) and delegates. When the reviewer finishes, the persona is gone. The next task starts fresh. Context stays clean because each sub-agent operates at full capacity instead of a generalist stretched thin.

This is the same pattern Anthropic describes in their Claude Agent SDK documentation: a parent session orchestrates specialist children, each with a narrow tool allowlist and a fixed turn budget.

### The 22 Sub-Agent Personas

Each persona has a fixed model tier, voice system, and tool allowlist:

| # | Persona | Model | Core responsibility |
|---|---------|-------|-------------------|
| 1 | `architect` | `fable` | System design, tradeoff analysis |
| 2 | `reviewer` | `opus` | Code review (security / perf / correctness / maintainability) |
| 3 | `builder` | `opus` | Feature implementation, TDD |
| 4 | `security-auditor` | `fable` | OWASP audits, threat modeling |
| 5 | `debugger` | `opus` | Root-cause investigation (Iron Law) |
| 6 | `designer` | `opus` | UI/UX critique, accessibility |
| 7 | `qa-engineer` | `opus` | Edge-case hunting, coverage audit |
| 8 | `devops-engineer` | `opus` | Deploy planning, rollback specs |
| 9 | `data-analyst` | `opus` | Signal extraction, statistical honesty |
| 10 | `content-strategist` | `sonnet` | Brand voice, messaging, copy |
| 11 | `product-manager` | `opus` | User stories, acceptance criteria |
| 12 | `performance-engineer` | `opus` | p99 benchmarking, hotpath analysis |
| 13 | `researcher` | `opus` | Deep research, citation management |
| 14 | `technical-writer` | `sonnet` | Documentation, clarity audits |
| 15 | `fleet-worker` | `sonnet` | Parallel batch execution |
| 16 | `typescript-reviewer` | `opus` | Type safety, async correctness, ESM/CJS hygiene |
| 17 | `python-reviewer` | `opus` | PEP 8, type hints, async/await, pytest quality |
| 18 | `go-reviewer` | `opus` | Effective Go idioms, gofmt, race conditions, channels |
| 19 | `rust-reviewer` | `opus` | Ownership/lifetimes, unsafe blocks, clippy, tokio patterns |
| 20 | `java-reviewer` | `opus` | PMD/Spotless, Spring patterns, NPE prevention |
| 21 | `kotlin-reviewer` | `opus` | Idiomatic Kotlin, coroutines, Android patterns, null safety |
| 22 | `csharp-reviewer` | `opus` | .NET patterns, async/await, LINQ, IDisposable compliance |

Models are aliases: `fable` (Fable 5.2) for `architect` and `security-auditor`, where deep multi-angle reasoning is the bottleneck; `sonnet` (Sonnet 5.6) for `content-strategist`, `technical-writer` and `fleet-worker`, where the work is bounded and well specified; `opus` (Opus 5.6) for everything else. Read-only reviewers carry `disallowedTools` so they cannot edit. The routing follows the Commander Method's Pillar 11 (effort calibration).

### What This Means for Users

You don't configure sub-agents. You don't pick them. The skills route automatically based on task type. `/ccc-review` spawns a reviewer + security-auditor (plus the matching language-specific reviewer when the diff is TypeScript, Python, Go, Rust, Java, Kotlin, or C#). `/ccc-build` spawns a builder. `/ccc-plan` spawns a product-manager for the spec interview. You interact with the result — not the machinery.

---
## CC Commander

> *v8.4.1* — **Primary surface: Claude Code Desktop (aka Cowork Desktop).** 95 plugin skills, 23 specialist sub-agents, 2 bundled MCPs (19 opt-in), 24 lifecycle hooks (43 handlers), the Commander HUD mod, 6 plugin workflows and 14 plugin evals. Click-first via AskUserQuestion. A CLI also exists for power users. Install via Customize → Plugins → Add → Add marketplace → `KevinZai/commander`, then add `commander`; or in one step from the CLI with `/plugin install commander --marketplace KevinZai/commander`.
>
> Cowork Desktop and Claude Code Desktop are the same app, two UI modes. Skills, agents and hooks load in both. The HUD mod runs in Claude Code only. The two bundled MCP servers are commands started on the machine that hosts the session, so a Cowork session that runs off your device does not load them.

### What It Is

CC Commander is a Claude Code plugin installed via the marketplace. It ships as plugin skills (plain `/ccc-*` slash commands) driven by the native AskUserQuestion chip picker — click, don't type. No persistent Node process. No separate UI layer. It lives inside your Claude Code session.

```
Claude Code session
  |
  +-- /plugin install commander       (one-time, from marketplace)
  |
  +-- /ccc-build, /ccc-review, ...    (95 plugin skills)
  +-- 23 specialist sub-agents        (architect, reviewer, debugger, typescript-reviewer, go-reviewer, rust-reviewer, ...)
  +-- 2 bundled MCP servers (context7 + sequential-thinking)           (pre-wired: GitHub, Linear, Tavily, ...)
  +-- 24 lifecycle hooks               (SessionStart, Stop, PreToolUse, ...)
  +-- Commander HUD mod               (band above the prompt, /ccc-hud)
  +-- 6 plugin workflows              (/commander:ccc-audit, ...)
  +-- AskUserQuestion chip picker     (click-first — no menu traversal)
```

A `ccc` CLI binary also ships for power users who prefer a terminal dispatcher outside the Claude Code session — but the plugin is the primary product.

### Quick Start

```bash
# From the kit repo
ccc

# Or via npm
npx kit-commander

# Quick stats without TUI
ccc --stats

# Self-test
ccc --test

# Fix corrupt state
ccc --repair
```

### Key Features

| Feature | Description |
|---------|------------|
| **Arrow-key menus** | Navigate with arrows or letter shortcuts |
| **10 themes** | Cyberpunk, Fire, Graffiti, Futuristic (switch anytime) |
| **Spec-driven build** | 3 clarification questions before dispatch |
| **Auto permission mode** | Dispatches run with `--permission-mode auto`; night mode is the only opt-in exception |
| **Auto-compact** | 70% context threshold for compaction |
| **Level-based defaults** | Guided = `sonnet` / $5, Assisted = `opus` / $5, Power = `fable` / $10 |
| **Project import** | Reads local CLAUDE.md without modifying .claude/ |
| **Session tracking** | Persistent history across days/weeks |
| **Skill browser** | Browse all 568+ skills from within Commander |
| **Stats dashboard** | Sparklines, activity heatmap, streak tracking |
| **Progressive disclosure** | Guided → Assisted (5 sessions) → Power (20 sessions) |
| **Rich footer bar** | 12-segment status line with color-coded limits |
| **Desktop-first** | 95 plugin skills, 23 agents, 2 bundled MCPs (19 opt-in), 24 lifecycle hooks (43 handlers) — install via Customize → Plugins → Add → Add marketplace → `KevinZai/commander`, then add `commander`, in the Claude desktop app, claude.ai or Cowork |
| **AskUserQuestion chips** | Click-first UX — no menu traversal, no typing commands |
| **Proactive intelligence** | After every action, suggests 3-4 contextual next steps |

### Adventure Flows

| Flow | What It Does |
|------|-------------|
| **Build something** | Code: web apps, APIs, CLI tools |
| **Create content** | Blog posts, social media, email campaigns, marketing copy, docs |
| **Research & analyze** | Competitive analysis, market research, code audits, SEO |
| **Review work** | Session history, resume, details |
| **Learn a skill** | Browse skills, CCC domains, cheatsheet, recommendations |
| **Check stats** | Dashboard with sparklines, achievements, cost tracking |
| **Settings** | Name, level, cost ceiling, theme, animations, reset |

### Rich Footer Bar

The rich footer bar displays 12 live segments at the bottom of every session:

```
━━ CCC4.0.0│🔥Opus1M│🔑gAA│🧠▐██45%░░▌│⏱️▐██░░▌6%│📅▐██░░▌34%│💰$2.34│↑640K↓694K│⏰8h0m│🎯457│📋CC-150│📂~/project
```

| Segment | What It Shows |
|---------|--------------|
| `CCC4.0.0` | Version |
| `🔥Opus1M` | Active model |
| `🔑gAA` | Auth status |
| `🧠▐██45%░░▌` | Context usage — green <60%, yellow <80%, red ≥80% |
| `⏱️▐██░░▌6%` | Rate limit usage % (sourced from ClaudeSwap failover data) |
| `📅▐██░░▌34%` | Daily budget usage % |
| `💰$2.34` | Session cost |
| `↑640K↓694K` | Token counts (in/out) |
| `⏰8h0m` | Session duration |
| `🎯457` | Total CLI-visible skills installed |
| `📋CC-150` | Active Linear ticket |
| `📂~/project` | Current working directory |

<a id="cli-only-commands-cli-power-user"></a>
### CLI-Only Commands (CLI power user)

The `ccc` binary ships a handful of commands that only make sense outside a Claude Code session — local-service dispatch, parallel agent pools, and cost dashboards. These are optional power-user tools and are NOT required for the plugin experience.

| CLI command | Action |
|-------------|--------|
| `ccc fleet` | Fleet Commander — parallel agent dispatch (CLI-only) |
| `ccc cost` | Real-time cost dashboard (CLI-only) |
| `ccc ao` | Composio AO parallel agents (CLI-only) |
| `ccc detect` | Probe local services + CLIs available on this machine |

If you only use the plugin, you never need any of the above.

### Proactive Intelligence Protocol

After every action, CCC suggests 3-4 contextual next steps via `AskUserQuestion`. The recommendations are context-aware — based on what was just completed.

**Override modes:**
- Say `"skip"` — skip all proactive suggestions this session
- Say `"just do it"` — execute the top suggestion without confirming
- Say `"auto"` — auto-execute top suggestion for all subsequent actions

### Backwards Compatibility

CC Commander is an OVERLAY. It never modifies your `.claude/` directory:

- **Reads** CLAUDE.md and `.claude/` for context (skills, settings, agents)
- **Passes** that context to dispatched sessions via `--append-system-prompt`
- **Stores** its own state in `~/.claude/commander/` (separate from `.claude/`)
- **Your existing Claude Code setup works unchanged** — Commander is additive

If you stop using Commander, nothing breaks. Your `.claude/`, `CLAUDE.md`, skills, hooks — all untouched.

### Dispatcher Flags

Every dispatch from Commander uses the full Claude Code CLI:

```
claude -p "task" \
  --bare \                    # Clean scripted execution
  --output-format json \      # Structured output
  --permission-mode plan \    # Plan first, always
  --effort medium \           # Auto-set per user level
  --max-budget-usd 2 \       # Cost ceiling per level
  --model sonnet \            # Model per level
  --fallback-model sonnet \   # Resilience
  --name ccc-session-name \    # Named for easy resume
  --max-turns 30              # Safety limit
```

Environment: `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=70` for auto-compaction.

### State Files

```
~/.claude/commander/
├── state.json          # User prefs, active session, theme
├── sessions/           # One JSON per session
│   └── ccc-*.json      # { id, task, cost, duration, outcome }
└── history.json        # Append-only completed session log
```

### Without Commander

Everything in CC Commander works without the CLI. The skills, hooks, commands, and prompt templates are all standalone. Commander is one way to access them — not the only way. You can always:

- Use skills directly: `/@skill-name` in Claude Code
- Use commands: `/command-name` in Claude Code
- Use hooks: they run automatically via `.claude/settings.json`
- Use the CHEATSHEET.md as a daily reference

Commander adds session management, guided menus, and visual flair on top.

### CCC Domain Breakdown

Each CCC domain is a domain router. One command, and it dispatches to the right specialist.

#### ccc-design (39 sub-skills)
UI/UX, responsive design, accessibility, animations, motion design, canvas, SVG animation, generative backgrounds, particle systems, WebGL shaders, interactive visuals, retro pixel art, design systems, Tailwind v4 patterns, shadcn/ui components, theme factory, colorize, typeset, frontend slides, brand guidelines, design consultation, design review, plan-design-review.

#### ccc-marketing (45 sub-skills)
Content strategy, content creation, CRO (form, signup, paywall), email sequences (SendGrid), ad creative, analytics (conversion, product, business), landing page builder, bulk page generation, cold email, guest blogging, backlink audit, competitor alternatives, free tool strategy, social integration, video gallery, referral programs, churn prevention, monetization strategy, SEO content briefs, SERP analysis, marketing pack, c-level pack.

#### ccc-saas (20 sub-skills)
Better Auth, Stripe subscriptions, API design, database designer, database migrations, PostgreSQL patterns, Redis patterns, Drizzle+Neon, backend patterns, FastAPI, JPA patterns, billing automation, metrics dashboard, SaaS metrics coach, experiment designer.

#### ccc-testing (15 sub-skills)
TDD workflow, E2E testing (Playwright), webapp testing, Python testing, AI regression testing, verification loop, test coverage, eval harness, benchmark, quality gate.

#### ccc-devops (20 sub-skills)
Docker development, GitHub Actions (reusable workflows, security), AWS (Lambda, S3, IAM, CloudFront, solution architect), container security, Prometheus configuration, Grafana dashboards, PromQL alerting, infrastructure runbook, deploy, senior DevOps, setup-deploy.

#### ccc-seo (18 sub-skills)
SEO optimizer, AI SEO, AEO audit, SERP analyzer, search console, backlink audit, site architecture, bulk page generator, free tool strategy, SEO content brief, competitor alternatives.

#### ccc-security (9 sub-skills)
Pentest checklist, container security, GitHub Actions security, PCI compliance, GDPR data handling, AWS IAM security, harden, guard.

#### ccc-research (8 sub-skills)
Mega-research router, investigate, brainstorming, competitive intelligence, business analytics, trading analysis, iterative retrieval, dialectic review.

#### ccc-mobile (8 sub-skills)
Vue/Nuxt, React patterns, multi-frontend, multi-backend, multi-plan, multi-execute, multi-workflow.

#### ccc-data (8 sub-skills)
Data analysis, data visualization, SQL queries, statistical analysis, explore data, validate data, build dashboard, data context extractor.

**Total: 190 verified sub-skills across the 10 counted CCC domains** (design 39 + marketing 45 + saas 20 + devops 20 + seo 18 + testing 15 + security 9 + research 8 + mobile 8 + data 8) **+ ccc-makeover** (`/xray` audit + `/makeover` swarm + report generation, routed from a single SKILL.md) **= 11 CCC domains total.**



---

## Intelligence Layer Deep Dive

> *Appendix: v8.4.1 — How CCC thinks before it acts.*

CC Commander's Intelligence Layer is four modules that run silently on every dispatch. Together they answer the question: **"What's the right way to handle this task right now?"**

---

### Module 1: Weighted Complexity Scoring

**File:** `commander/dispatcher.js`

Before dispatching any task, CCC scores it 0–100 using three inputs:

1. **47 keyword signals** — words like "fix", "typo", "rename" pull the score down; "build", "architect", "integrate", "SaaS", "platform" push it up
2. **Word count** — longer task descriptions imply more scope
3. **Fuzzy regex matching** — partial matches catch related concepts ("refact" matches "refactor")

File scope estimation adds 0–20 bonus points based on how many project files are likely to be touched.

The final score maps to model + turns + budget:

| Score | Label | Model | Turns | Budget |
|-------|-------|-------|-------|--------|
| 0–20 | Trivial | Haiku | 10 | $1 |
| 21–40 | Simple | Sonnet | 20 | $3 |
| 41–60 | Moderate | Sonnet | 35 | $6 |
| 61–80 | Complex | Opus | 45 | $8 |
| 81–100 | Epic | Opus | 50 | $10 |

You can override with `--model`, `--max-turns`, `--budget` flags. But you usually won't need to.

---

### Module 2: Stack Detection

**File:** `commander/project-importer.js`

Runs once per project on first dispatch (cached after that). Scans:

- `package.json` → detects nextjs, react, vue, testing frameworks, billing (Stripe), ORM (Prisma, Drizzle)
- `Dockerfile`, `docker-compose.yml` → docker flag
- `go.mod`, `requirements.txt`, `Cargo.toml` → language detection
- `.github/workflows/` → github-actions flag
- `package.json` workspaces, `lerna.json`, `turbo.json`, `nx.json` → monorepo detection

Also reads:
- Current git branch name
- Last 5 commit messages → extracts recurring themes (what work is currently in flight)

This context is passed to the skill recommender and the dispatcher, so relevant skills surface first and model selection accounts for project complexity.

---

### Module 3: Skill Recommendations

**File:** `commander/skill-browser.js`

`recommendSkills(task, techStack)` ranks all 568+ skills using three signals:

```
Stack match:    +10 pts per matching technology
                (e.g., next.js project + "pages" task → nextjs-app-router +10)

Keyword match:  +2 pts per keyword hit between task description and skill metadata
                (e.g., "auth" task → auth, jwt, better-auth all get hits)

Usage boost:    Skills you've used successfully in past sessions rank higher
                (stored in ~/.claude/commander/state.json)
```

**Trending skills** (`getTrendingSkills(7)`) surface skills with increasing usage over the last 7 days — useful for discovering what's working in your current workflow.

Usage tracking is automatic. Every time you run a skill, the outcome is recorded. Skills that led to successful sessions compound their ranking advantage over time.

---

### Module 4: Knowledge Compounding

**File:** `commander/knowledge.js`

Every completed session extracts a lesson and stores it in `~/.claude/commander/`. Before the next dispatch, relevant lessons are searched and surfaced.

**What a lesson contains:**
- Keywords from the task
- Category (frontend, backend, testing, etc.)
- Tech stack at the time
- Error patterns encountered
- Success patterns that worked

**Relevance scoring with time decay:**

```
< 7 days old:   2.0x multiplier  (recent = highly relevant)
< 30 days old:  1.5x multiplier
older:          1.0x multiplier  (still useful, lower priority)
```

**Fuzzy matching:** Partial keyword matches score 0.5 (vs 1.0 for exact). This catches related concepts — "auth" catches "authentication", "authorize", "oauth".

**Cross-domain boosts** — related categories get a relevance bump even without keyword overlap:

| Category A | Category B | Boost |
|-----------|-----------|-------|
| web | react | +0.5 |
| api | backend | +0.5 |
| testing | bugfix | +0.3 |

**Smart retry** handles the three most common dispatch failures:
- Rate limit hit → wait 60s, retry with same parameters
- Context overflow → reduce `max-turns` to 60%, retry
- Budget exceeded → surface clear error with suggested next steps (don't silently fail)

---

### Putting It Together

A typical dispatch goes through all four modules in sequence:

```
1. project-importer.js  reads package.json, git branch, recent commits
2. dispatcher.js        scores task complexity (0–100) → selects model + budget
3. knowledge.js         searches past lessons for relevant context
4. skill-browser.js     ranks skills for this task + stack combination
5. dispatcher.js        fires: claude -p "task" --model X --max-turns N --budget Y
                        with top-ranked skill pre-loaded
```

Total overhead: ~50ms. Completely invisible. Just better results.

## Community Insights (v5.1.0 Research Pass)

Insights distilled from 40+ community repos and articles, April 2026.

### Skill Design Patterns

- **`disable-model-invocation: true`** — Add this to SKILL.md frontmatter for any skill with side effects (file writes, git commits, API calls). Prevents Claude from auto-invoking it — the user must explicitly trigger it. Audit all workflow skills for this flag.

- **Path-based rule filtering** — Use `paths:` in SKILL.md frontmatter (e.g., `paths: ["src/app/api/**/*"]`) to load rules only when Claude is editing matching files. Prevents context bloat from irrelevant domain rules. Use for stack-specific skills like database patterns or API design.

- **Progressive disclosure memory** — Don't load all memory at once. Retrieve in layers: (1) one-line summaries of relevant lessons, (2) expand to full detail only on demand, (3) show token cost at each layer. This is the correct model for session memory at scale.

### Workflow Patterns

- **`/btw` for overlay questions** — `/btw` questions never enter conversation history. Use for quick lookups, version checks, or side questions during deep implementation. The most underused context preservation technique.

- **Writer/Reviewer parallel sessions** — Session A implements. Session B reviews code it didn't write. Self-review in a single session carries context bias — the model remembers its own reasoning and is less likely to catch its own mistakes. Use two separate Claude Code sessions for critical code review.

- **RARV cycle for autonomous loops** — Reason → Act → Reflect → Verify. Named loop from loki-mode. Each iteration has an explicit reflection step before the next action. Better than ad-hoc "keep trying" loops. Apply to: YOLO mode, overnight runner, daemon tick loops.

- **`cat error.log | claude` piping** — Pipe any text directly into Claude Code for analysis. Under-documented CI integration primitive. Combine with `--output-format stream-json` for real-time processing in pipelines.

### Mental Models

- **Agent Workspace Model** — A repository is a self-contained environment for ANY domain, not just coding. System admin, health tracking, competitive research, content creation — each gets its own workspace repo with CLAUDE.md, skills, and commands. CCC's `/ccc-init` wizard should offer non-coding workspace templates.

- **Unix philosophy for LLM tools** — Simple composable commands outperform rich interfaces. Prefer piped single-purpose outputs over multi-modal dashboards. When building CCC tools, ask: "Can this be a pipe?" before "Can this be a menu?"

- **The Compound phase** — After each feature, produce a structured agent-readable artifact documenting what failed, what worked, and why. Not prose — queryable JSON. Feeds back into future agent prompts automatically. This is what makes knowledge compounding real, not just aspirational.

## Claude Code v2.191 — What CCC Leverages

CC Commander is designed to take advantage of the latest Claude Code features automatically.

| Feature (v2.189-2.191) | How CCC Uses It |
|------------------------|----------------|
| **500K character output** | Knowledge pipeline ingests full session transcripts in one pass — no chunking needed. |
| **Pause mid-agent** | Confidence-gate hook emits PAUSE (not ABORT) when confidence drops. User can redirect, then resume. Works in YOLO and overnight modes. |
| **Auto-mode boundaries** | Dispatcher defaults to `--permission-mode auto` for unattended runs. The background safety classifier blocks scope escalation without needing `--dangerously-skip-permissions`. |
| **Plugin lifecycle hooks** | 24 lifecycle hooks (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, Notification) — loaded automatically when the plugin is installed. |

> These features require Claude Code v2.189+. Run `claude --version` to check.

## Token Optimization — Save 30-60%

### The Hidden Multiplier
A single Claude Code command = 8-12 internal API calls. Each carries full conversation context.
One hour of active use can exhaust a Pro daily allocation.

### The Optimization Stack (cumulative)

| Optimization | Token Savings | How |
|-------------|--------------|-----|
| `ENABLE_TOOL_SEARCH` | 14K/turn | Deferred tool loading. Add to settings.json env. |
| CLAUDE.md caching | 5-20K/turn | Keep static, stable content first. Cache hits don't count toward limits. |
| `--include` scoping | 50-80% input | Restrict file context to relevant dirs. CCC auto-infers patterns. |
| Session resets | Prevents bloat | Start fresh after completing logical tasks. Context grows exponentially. |
| Subagent delegation | Fresh context | Each subagent starts clean. No accumulated history. |
| Batch dispatch | 50% cost | Use `--stream false` for non-urgent tasks (future: Batch API). |
| Model routing | 3-10x savings | Haiku for simple tasks, Sonnet for standard, Opus for complex, Fable 5.2 for deep-reasoning escalation. CCC auto-selects via complexity score. |

### Cache-Friendly CLAUDE.md Structure
1. Static rules and standards (top) — cached across sessions
2. Project-specific context (middle) — cached within session
3. Dynamic/changing instructions (bottom) — not cached

### Rate Limit Recovery
- Smart retry: CCC waits 60s on 429, reduces turns on context overflow
- Pro plan resets: UTC midnight daily
- Max plan resets: rolling weekly window
- Kill orphan processes: `ps aux | grep claude | grep -v grep`

---

## Chapter: The Wider Claude Skill Ecosystem

CCC is the curated, guided layer over a 67-skill (and growing) Claude Code landscape.

The polydao "Top 67 Claude Skills" thread mapped the public skill ecosystem as of early 2026. It surfaced four key repositories every power user should know. CCC knows about all of them — and deliberately positions above them.

### The Four Repositories

| Repo | Stars | What It Is |
|------|-------|-----------|
| `anthropics/skills` | Official | Anthropic-maintained skills. Theme Factory, Frontend Design, Spec Writer. Production-grade. |
| `mattpocock/skills` | 15K | Matt Pocock's collection. TypeScript-first, developer-focused. Grill Me and Ubiquitous Language are breakout hits. |
| `skillsmp.com` | 66K+ community | The community marketplace. Breadth over depth. Great for discovering niche workflows. |
| `ComposioHQ/awesome-claude-skills` | — | Curated awesome-list of skills across all repos. |

### Alternate Install Format

The skills CLI (`npx skills@latest`) is a popular alternative install path:

```bash
npx skills@latest add anthropics/skills/skills/frontend-design
npx skills@latest add mattpocock/skills/skills/grill-me
npx skills@latest add KevinZai/commander/skills/ccc-design
```

CCC skills are fully compatible with this format. Cherry-pick individual skills or install the full set.

### Notable Skills Worth Knowing (Outside CCC)

| Skill | Repo | What It Does |
|-------|------|-------------|
| **Grill Me** | mattpocock/skills | Relentless clarifying questions before any task. Forces spec clarity. |
| **Ubiquitous Language** | mattpocock/skills | DDD glossary extractor — pulls domain terms and definitions from your codebase. |
| **GitHub Triage** | community | Issue backlog processing — categorize, prioritize, close stale, create epics. |
| **PRD to Plan to Issues** | community | 3-step pipeline: Product Requirements Doc → implementation plan → Linear/GitHub issues. |
| **Theme Factory** | anthropics/skills | Design system token generator — produces cohesive color/type/spacing themes. |
| **Frontend Design** | anthropics/skills | Opinionated UI scaffolding with accessibility and responsive patterns baked in. |

### Why CCC on Top of This Ecosystem

CCC does not replace these skills. It organizes and orchestrates them.

- **Curation:** the 568 ecosystem skills are pre-screened. Low-signal skills are excluded. High-signal ones are cross-wired.
- **Guidance:** The intent classifier reads your message and routes to the right skill automatically. You don't need to know which skill does what.
- **Pre-wired MCPs:** 2 credential-free bundled MCP servers (context7 + sequential-thinking) ship out of the box; 19 more are opt-in via `/ccc-connect` (Tavily, GitHub, Linear, Supabase, Figma, etc.) when you need them.
- **Domain coherence:** 11 `ccc-*` domains group related skills into coherent workflows. `ccc-design` (39 skills) behaves like a single expert, not 39 separate prompts.
- **Session memory:** The knowledge-capture hook learns from every session. Community skills are stateless. CCC accumulates.

The community ecosystem provides the raw material. CCC provides the operating system.

---

## About the Author

**Kevin Zicherman** is the CEO of [MyWiFi Networks](https://mywifi.io), a WiFi marketing platform used by thousands of venues worldwide. He built this kit by scanning 200+ Claude Code articles, plugins, and community resources — testing everything and keeping what worked. Not a researcher. Not a pundit. An operator who ships.

- **Web:** [kevinz.ai](https://kevinz.ai)
- **X:** [@kzic](https://x.com/kzic)
- **GitHub:** [KevinZai](https://github.com/KevinZai)

---

*Last updated: 2026-07-22*
*CC Commander — by Kevin Zicherman*
*Update this file when you learn something new. That's the point.*
