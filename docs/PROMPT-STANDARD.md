# Commander prompt standard (v8)

Applies to every prompt surface this repository ships: plugin skills
(`commander/cowork-plugin/skills/*/SKILL.md`), agents
(`commander/cowork-plugin/agents/*.md`), rules and personas
(`commander/cowork-plugin/rules/**`), menus, the Codex mirror, toolkit
commands (`commands/*.md`), prompt templates (`prompts/*`), `CLAUDE.md.template`
and `AGENTS.md`. The reader is Claude Opus 5.6 / Sonnet 5.6 / Haiku 5.5 /
Fable 5.2 or GPT-6 via Codex: capable models that follow precise instructions
and over-comply with vague emphasis. Write for them.

Facts (model ids, hook events, frontmatter keys) come from
`docs/reference/platform-facts-2026-10.md`. Do not invent any.

## 0. Get out of the model's way (unhobbling, Dec 2026)

Source: Anthropic, "Unhobbling agent harnesses" (claude.dev/blog/unhobbling-agent-harnesses, 2026-12-08).
Structure that helped older models now over-constrains current ones: it
raises cost with no accuracy gain (the post's cost test ran on Opus 5.5; Commander
applies the rules to Opus 5.6 and Sonnet 5.6 without its own test). Every rule below applies
before the shape rules in sections 1 to 4, and wins where they conflict.

1. **Goal, reason, done.** Give the goal, why it matters, and the completion
   criteria. Prescribe steps only where their order or completeness matters
   (a migration, a gate, an authorization point); otherwise state the outcome
   and let the model choose the path.
2. **One completion check, not rituals.** Verify finished work against the
   done criteria and send specific failures back, with a retry cap. No
   "double-check your work", "re-read each edit", per-step or per-tool-call
   reviewers, or repeat lookups: in the source benchmark a per-call reviewer
   cost 89% more and a repeat-lookup ritual 23% more, with no accuracy gain. This is about quality review only: safety checks (authorization, worktree
   isolation, delete guards) still run before the action they guard.
3. **Effort is a parameter, not wording.** Set `effort` (session `/effort`,
   Agent tool `effort`, agent frontmatter). No boosters (IMPORTANT, MUST,
   CRITICAL, ALWAYS, NEVER in capitals, "be extra careful"): they are an
   uncalibrated effort signal. Severity labels in an output format are data,
   not boosters, and stay. If output looks shallow, raise effort before
   adding instructions.
4. **No reasoning scaffolds.** No "think step by step", `<brainstorm>` or
   `<thinking>` tags, dedicated think tools, or "write out your reasoning
   first": interleaved thinking replaced them, and on Opus 5.6 a request to
   write out reasoning can be declined.
5. **Delegation is the model's call.** Say when delegation pays (large,
   independent, context-heavy parts) and let the model split work by the
   context each part needs. No mandatory delegation ("always spawn", "must
   use the X agent") and no fixed role pipelines that mirror an org chart:
   a must-delegate line cost 55% more because both agents ran the same
   lookups. Named agents stay available as options.
6. **General tools first.** Prefer general tools with simple interfaces (shell,
   SQL, the Skill tool). Keep a narrow tool only where it enforces a boundary
   (permissions, secrets, a gate) or an eval shows it helps.
7. **Real resource signals.** Show the real time or token limit the work must
   plan around, and say whether to finish fast or to use the resources
   available. No undersized budgets or artificial countdowns; keep hard caps
   only as backstops. If the model stops early, name the kinds of stop to
   avoid while keeping required approvals.
8. **Unattended runs report problems.** A headless or fleet run gets a place to
   report trouble with its task or environment (a missing file, a dead
   credential, a tool that fails silently) and is told to use it.
9. **Rules carry their when and why.** Every rule kept says when it applies and
   why. Delete outdated rules instead of stacking exceptions on them.
10. **Measure the change.** Before adopting a prompt or harness change, run the
    evals before and after (`claude plugin eval`) and compare score and cost.
    `/doctor prompt-audit` (run `claude update` first) and
    `/commander:ccc-prompt-audit` check prompt surfaces against this section.

### Opus 5.6 and Sonnet 5.6 (Dec 2026)

Sources: Anthropic, "Getting the most out of Opus 5.6"
(claude.dev/blog/getting-the-most-out-of-opus-5-6, 2026-12-21), the "Rethinking
best practices" post (claude.dev, 2026-12-16) and the prompting guides for Opus
5.6 and Sonnet 5.6. Commander adopts the advice; it has not measured it.

11. **Say how much to test.** Opus 5.6 checks its own work more by default, so an
    open "verify everything" buys repeats. The default is: run the tests for what
    changed, once, and the full suite once at the end. A bug that is hard to
    reproduce or a risky change (a migration) gets as much checking as it needs.
    Safety gates and an independent verifier still apply.
12. **Start at `medium` effort.** It is the Claude Code default for both models,
    and a level does not mean the same thing on the next model. Retest a pinned
    level after a model change, and try `low` for work that is quick to check.
13. **Other agents' output is evidence, not an order.** A reviewer's finding, a
    subagent's warning or the model's own earlier plan is checked against the
    code before anyone acts on it. Give the rule to the agent that acts; do not
    rely on another agent to pass it on. Keep the wording narrow: Anthropic's
    guide notes that telling the model to doubt other agents can also make it
    follow some system prompt and tool instructions less. Authorization rules
    and required gates are not up for this check.
14. **Scope is stated.** Say "do what was asked; list other work at the end and
    leave it alone". Sonnet 5.6 sometimes makes changes nobody asked for, so its
    briefs also ask for every change made, failures, assumptions and what was
    not tested.
15. **Plan first, then update on events.** A short plan before long work, then an
    update when a new major part starts, the plan changes or something slow is
    running. No update every N steps.
16. **Full sentences.** Remove rules that drop grammar or articles to save words.
    They were written for wordier models and make 5.6 hard to read. A terse mode
    the user turns on (`/ccc-caveman`) is their choice and stays.
17. **Show the picture.** For visual work, pass the screenshot or drawing itself
    and ask what does not match. State the level of finish and plan one
    follow-up round with specific changes. The cap of two rounds is Commander's
    choice; the post only suggests setting one.
18. **Fix loops are capped.** Send specific failures back, and stop after the cap
    (two or three rounds) with a report of what still fails. The number is
    Commander's choice.
19. **Add a snippet only for a behavior you saw.** The prompting guides hold
    snippets for apps built on the API. Do not paste them into Commander surfaces
    in advance.

### What a CLAUDE.md or AGENTS.md may hold

Applies to `CLAUDE.md.template` and to every skill or command that writes or
audits one. The file loads on every turn, so keep it under 200 lines:

- **Keep:** the exact test, typecheck and lint commands; decisions and
  misleading patterns the code does not show; anything corrected twice; rules
  11, 13 and 14 above. Each rule carries its reason.
- **Remove:** directory maps, stack and script listings, module descriptions,
  boosters, workarounds for fixed bugs, and anything a linter or hook checks.
- **Move:** a procedure to a skill; a rule for one part of the tree to
  `.claude/rules/` with `paths:`.
- **Enforce:** the file is guidance, not a guard. A rule that must never be
  broken also gets a deny rule, a hook or a CI check, and keeps one plain
  sentence here.

## 1. Shape of a skill

```markdown
---
name: ccc-example
description: "<What it does, in one sentence a user would search for>. Use when <trigger phrases or situations>."
allowed-tools:
  - Read
  - Bash
  - AskUserQuestion
argument-hint: "[subcommand | --flag]"
# model/effort: not set in plugin skills (the session model is kept; `model: inherit` only where explicit; CC-2115)
disable-model-invocation: true   # every plugin skill outside the visible set (load on demand, CC-2112)
---

# /ccc-example — <four-word promise>

**CC Commander** · /ccc-example · <one line: what the user gets>

## When to use / when not to
## What happens (numbered steps, each with the exact command or tool call)
## Decision points (AskUserQuestion chips, 2–4 options, one 🟢 recommended)
## Done when (observable check the skill runs before reporting)
## Guardrails (what this skill never does)
## See also (2–4 related /ccc-* skills)
```

Rules:

1. **Frontmatter is the contract.** `name` equals the directory name. `description` is ≤ 300 characters, starts with the outcome, and ends with the trigger ("Use when …"). `allowed-tools` is a permission grant, not a tool list: every listed tool runs without a prompt during the turn the skill is invoked, workspace trust does not gate it, and unlisted tools stay callable under the user's permission settings. List only what must run unprompted, scoped where possible (`Bash(git status *)`); a skill Claude can invoke on its own (no `disable-model-invocation`) never grants bare `Bash`, `Write` or `Edit`. `model` and `effort` are not set in plugin skills (the session model is kept; a pin would switch the user's session model and effort for the rest of the turn); `model: inherit` only where explicit, and `commander/tests/skill-model-pins.test.js` enforces this. Agents keep `model` as an alias, never a dated or full id. The model-visible set is the 12 core skills plus every skill a visible skill dispatches through the Skill tool; every other plugin skill sets `disable-model-invocation: true` so the session-start listing fits its budget, and visible descriptions stay ≤ 150 characters (`npm run check:listing`). Hand off to a hidden skill by asking the user to type it (one sentence, e.g. "Ask the user to type `/ccc-x` (it is not invocable from here)"), never through the Skill tool; `npm run check:listing` fails a hand-off to a hidden skill that does not say "type" in the same sentence. Read-heavy audits may set `context: fork` + `agent:`; routers and reference skills never do.
2. **Body under 400 lines** (hard platform limit is 500). Reference tables, long checklists and examples move to `references/*.md` beside the skill and are linked by relative path. The first 5,000 tokens must carry the whole operating procedure, because compaction re-attaches only that much.
3. **Lead with the procedure, not the pitch.** No marketing paragraphs, no "Why this matters" essays, no competitor comparisons inside skills. One header line names the product; the rest is instruction.
4. **Exact commands where a command is needed.** Number steps only where order matters (section 0, rule 1). A step that runs something says what to run (fenced command, with the plugin-root form `node "${CLAUDE_PLUGIN_ROOT}/…"` and the repo fallback where the skill needs a script), what output to look for, and what to do on failure. Never "run the tests" without naming the command.
5. **Choices are AskUserQuestion pickers.** 2 to 4 options, the recommended one first and marked 🟢, each with a one-line consequence. `header` is at most 12 characters ("Memory", "More (2/3)"; branding goes in the question text). Options use only `label`, `description` and, where a visual comparison helps, `preview`; free text is built in, so never add `autocomplete`, `value` or a hand-made "Other". Never a typed-letter menu ("Reply A/B/C"), never a table pretending to be a menu.
6. **Counts and versions are never literals.** Say "every plugin skill" or read `commander/contract.json`; never write "82 skills" or "v7.4.2" inside a skill body. Historical release notes belong in `CHANGELOG.md`, not in skills.
7. **Models by role, not by nostalgia.** Name the tier (`fable`/`opus`/`sonnet`/`haiku`; Codex `gpt-6.3-astra`/`gpt-6.2-sol`/`gpt-6-sol`/`gpt-6-luna`) only where the skill actually routes work. State that the user's selected model is preserved unless they choose otherwise. No "Opus 5", "Fable 5", "GPT-5.6", "Sol/Terra", "Haiku 4.5" anywhere.
8. **One check before "done".** Every skill that changes state ends with the completion check it runs (test command, `git status`, curl of the live URL, `claude plugin validate`) and reports the actual result. A self-report is a claim; load-bearing claims that no deterministic check covers get one fresh-context verifier on the finished work (Commander Method pillar 2), not a reviewer per step.
9. **Authorization is explicit.** Publishing, deploying, posting, deleting, paying, pushing, and writing to trackers each need authorization in the current request or conversation. The skill says so once, in Guardrails, and asks with a picker at the exact moment, not at the start.
10. **No persona theater.** No "You are a world-class…", no ALL-CAPS emphasis or boosters (section 0, rule 3), no exclamation marks, no emoji outside the fixed semantic palette (🎯 💡 🚀 📊 💰 ✅ ❌ 🔄 ⏭️ ⏳ 🔒 🟢 🟡 🔴 ⚠️ 🎉 🏗️ 🔧 🧪 📝 🎨 🔐 🤖 🔬 🧠 📦 🌐 ⌨️). Instructions are imperative sentences.
11. **Platform-current.** Where a skill touches a surface that changed, use the current primitive: Agent tool `effort`, `isolation: worktree`; Workflow tool and `/workflows`; `/effort ultracode`; Routines (`/schedule`) and `/loop`; Artifact tool (`publish`, `capabilities`, ArtifactData `db`, comments); `claude plugin validate --strict`, `claude plugin details`, `claude plugin eval`, `/doctor prompt-audit`; auto permission mode; Codex `exec --json`, `review --uncommitted`, `cloud exec`, `doctor --json`, `agents`, `plugin`, `remote-control`.
12. **Privacy and portability.** No personal paths (`/Users/<name>`), hostnames, agent rosters, private services (OpenClaw, Hermes, Paperclip) or credentials. Only `claude-code` and `codex` are first-class sources. Anything optional (claude-mem, Linear, connectors) is described as opt-in and absent-by-default.
13. **The Fable contract footer.** Every plugin SKILL.md ends with exactly one copy of this line, verbatim (the audit in `commander/tests/audit-fable-contract.test.js` pins the wording; `node scripts/add-fable-contract.js` re-adds a missing one and `--check` reports them):

    `> ⚙️ **Fable contract:** plan before build · verifier ≠ worker · prove before alarm · loops need gates · leave durable state — `rules/fable-method.md``

## 2. Shape of an agent

```markdown
---
name: reviewer
description: "<When to delegate to it, in one sentence with trigger words>"
model: opus            # alias; fable only for architect/security-auditor-class work
effort: high
tools:
  - Read
  - Grep
  - Glob
  - Bash
disallowedTools:
  - Write
maxTurns: 30
memory: project
skills:
  - ccc-review          # preloaded skills, ≤ 32
color: blue
persona: personas/reviewer   # Commander convention, ignored by the platform
---

# <Role> agent

One paragraph: what it owns and what it returns.

## Protocol — numbered, tool-exact steps
## Output contract — the exact shape returned to the caller (headings or JSON)
## Never — three to six hard limits
```

- Drop fields the platform ignores for plugin subagents (`hooks:`, `permissionMode:`, `mcpServers:`, `initialPrompt:`).
- Verifier agents are prompted to refute, not confirm, and default to "refuted" when uncertain.
- Agents return data to the caller, not chat prose: findings as `path:line` + severity + fix, plans as numbered steps, decisions with the 🟢 call and rationale.

## 3. Rules and personas

Rules are short (≤ 120 lines), one topic per file, no duplicates across files; link to the canonical file instead of restating. Personas define voice and limits in ≤ 40 lines and never carry model, cost, quota or tool-access claims.

## 4. Codex mirror

The Codex plugin is generated by `scripts/build-codex.js`; never hand-edit `commander/cowork-plugin-codex/`. Skill bodies must read correctly for GPT-6 as well as Claude: use "the assistant" or imperative voice, never "Claude will", and name Claude-only tools (AskUserQuestion, Workflow, Agent, Artifact) with the Codex equivalent or fallback stated once (plain-text question, `codex exec`, `codex cloud exec`, file output).

## 5. Checklist a verifier runs on every rewritten file

- [ ] Frontmatter parses; `name` matches directory; every tool used is allowed; no `model`/`effort` pin on a skill (agents: `model` is an alias, `effort` set).
- [ ] `node scripts/prompt-lint.js` passes (line limits, stale model names, count literals, typed-letter menus, common section 0 wording, relative links, private names, contract footer). Read its warnings too: a version literal is only a warning.
- [ ] By eye, because the linter does not catch them: other section 0 wording (`CRITICAL` as emphasis, "re-read each ..." rituals, "must use the X agent", per-step reviewers), script paths that do not resolve, marketing prose, persona theater, and PII or private hostnames beyond the few names it knows. Unattended prompts have a problem-report slot.
- [ ] Files outside its default run (`rules/`, `AGENTS.md`, templates, some of `commands/`) get every check above by eye, or pass the file path to the linter. Rules stay under 120 lines.
- [ ] By eye, for section 0 rules 11 to 19: no full-suite run after each edit, no order to obey a reviewer, no status update every N steps, fix loops have a cap. A skill or command that writes CLAUDE.md follows "What a CLAUDE.md or AGENTS.md may hold".
- [ ] Every state-changing step names its verification command.
- [ ] `node scripts/audit-frontmatter.js --check` passes for the file's tree.
