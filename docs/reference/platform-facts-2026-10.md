# Platform facts — verified 2026-10-13, refreshed 2026-11-30, Opus/Sonnet 5.6 added 2026-12-21

Single source of truth for the v8.0.0 revamp. Every model id, event name and
field below was checked on 2026-10-13 against the primary source named in the
section, and re-checked on 2026-11-30 against Claude Code 2.1.332, Agent SDK
0.3.332 (TypeScript) and Codex 0.172.0 (CC-2226). Prefer this file over memory; when it disagrees with a primary doc,
the primary doc wins and this file gets fixed.

Workers: cite this file instead of re-researching. Do not introduce a model id,
hook event, or frontmatter key that is not listed here without adding it here
first with its source.

---

## 1. Anthropic models (Claude API)

Source: platform.claude.com/docs/en/about-claude/models/overview (fetched 2026-10-13; Fable 5.2 row re-fetched 2026-11-09; whole section re-checked 2026-11-30 with /about-claude/model-deprecations, /about-claude/pricing and the release notes; Opus 5.6 and Sonnet 5.6 rows, retirement dates, the alias table and fast mode fetched 2026-12-21 from the overview, /about-claude/model-deprecations, code.claude.com/docs/en/model-config, code.claude.com/docs/en/fast-mode and the Claude Code 2.1.354 changelog).

| Model | API id (also the alias) | Role | Context / max out | Price in/out per MTok | API default effort |
|---|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | Demanding reasoning, long-horizon agentic work | 1M / 128K | $8 / $40 | high |
| Claude Opus 5.6 | `claude-opus-5-6` | Long-running agentic coding and knowledge work; recommended default | 1M / 128K | $4 / $20 | medium |
| Claude Sonnet 5.6 | `claude-sonnet-5-6` | Best speed/intelligence balance | 1M / 128K | $2 / $10 | medium |
| Claude Haiku 5.5 | `claude-haiku-5-5` | High-volume, latency-sensitive: classification, extraction, routing | 1M / 128K | from $0.10 / $0.50 | medium |

- Thinking is adaptive on every current model and **cannot be turned off** on Fable 5.x, Opus 5.6 or Sonnet 5.6: omit `thinking` or send `{type: "adaptive"}`; `disabled`, `between_tools` and `budget_tokens` return 400. Of the legacy pair, Opus 5.5 has the same rule and Sonnet 5.5 still accepts `{type: "between_tools"}` at `high` effort or below. (The older rule, `disabled` refused only at `xhigh`/`max`, is Opus 5's.)
- Effort levels: `low`, `medium`, `high`, `xhigh`, `max`. The table gives the **API** default. In Claude Code, Fable 5.2, Opus 5.5 and later, Sonnet 5.5 and later, and Haiku 5.5 all start at `medium` (code.claude.com/docs/en/model-config, 2026-12-21); an effort level or auto-compact window saved for Opus 5.5 or Sonnet 5.5 does not carry over to 5.6, so set it again. Levels are saved per model in `modelSettings`, and max is session-scoped unless set with `CLAUDE_CODE_EFFORT_LEVEL`.
- Prompt-cache reads: 2.5% of input price on Fable 5.2, Mythos 5.2, Fable 5.1 and Mythos 5.1 ($0.20/MTok on Fable 5.2); 5% on Opus 5.6, Sonnet 5.6, Opus 5.5 and Sonnet 5.5 ($0.20 and $0.10/MTok); 10% elsewhere. Sonnet 5.5 cache reads were cut to $0.10/MTok in Claude Code 2.1.296.
- Haiku 5.5 is priced by prompt length: $0.10 / $0.50 (cache read $0.01) up to 100K prompt tokens, $0.50 / $2.50 (cache read $0.05) above; cache reads and writes count toward the threshold.
- Fast mode (`speed: "fast"`): Fable 5.2 $16 / $80, Opus 5.5 $8 / $40 per MTok. **Not generally available for Opus 5.6 on the Anthropic API**, subscription plans included: with fast mode on, new terminal, VS Code and Agent SDK sessions start on Opus 5.5, and Opus 5.6 picked by hand runs at standard speed. Opus 5.6 runs fast only on Google Cloud (Agent Platform, and Claude Models on Google Cloud (Anthropic managed) at $8 / $40).
- Retirement commitments: Fable 5.2 not before 2027-11-09; Fable 5.1 not before 2027-09-01; Opus 5.6 and Sonnet 5.6 2027-12-21; Opus 5.5 2027-09-22; Sonnet 5.5 2027-09-28; Haiku 5.5 2027-10-07.
- Dateless ids are pinned snapshots from the 4.6 generation on; there is no `-latest` alias to use.
- Claude Mythos 5.2 (`claude-mythos-5-2`) has the same capabilities, pricing and API surface as Fable 5.2 and is available only to approved organizations. Never default to it.
- Fable 5.2 vs 5.1 (GA 2026-11-09): preserved thinking's history-editing check is enforced on every account; no earlier model reads Fable 5.2 thinking blocks; `computer_20251124` returns 400 except on Amazon Bedrock (use `computer_toolset_20260801`); a Fable 5.2 executor accepts only `claude-fable-5-2` or `claude-mythos-5-2` as advisor. Forced `tool_choice` `any`/`tool` and assistant prefill still return 400. Start effort at `high`; use `xhigh` only where a gain is measured. Fable 5.2 reads Opus 5.5, Sonnet 5.5 and Haiku 5.5 thinking blocks (Claude API and Google-managed Cloud); its own thinking blocks work only in the account that produced them or a linked one. It requires 30-day data retention (not available under zero data retention without Anthropic's approval). Source: release notes 2026-11-09.
- Opus 5.6 and Sonnet 5.6 vs 5.5 (GA 2026-12-21, same prices; Claude Code 2.1.354 or later): structured outputs and strict tools can end with `stop_reason: "schema_enforcement_failed"` (HTTP 200; on Amazon Bedrock a 400 or a stream `error` event; discard the response and run none of its tool calls); preserved thinking's history-editing check returns 400 by default on every account; no earlier model reads their thinking blocks, and Sonnet 5.6 does not read Opus 5.6's; most JSON Schema keywords outside the standard, such as `nullable`, return 400; some MCP server names, such as `localhost:8080`, return 400; `computer_20251124` returns 400 on Amazon Bedrock too; no 300K batch output beta. A Sonnet 5.6 executor rejects an earlier Sonnet, a Haiku or an Opus 4.x as its advisor. **Opus 5.6 requires 30-day data retention** (Sonnet 5.6 does not): keep `claude-opus-5-5` under zero data retention unless Anthropic has approved the organization. Start effort at `medium` and test other levels. Source: Anthropic's `claude-api` skill bundled with Claude Code 2.1.354 (migration guides for both models).

**Legacy, still served (do not recommend as defaults):** Claude Opus 5.5 (`claude-opus-5-5`; still the choice for fast mode on the Anthropic API, for zero data retention, and the default on Enterprise plans until an admin allows 5.6), Claude Sonnet 5.5 (`claude-sonnet-5-5`), Claude Fable 5.1 (`claude-fable-5-1`), Claude Fable 5 (`claude-fable-5`), Opus 5 (`claude-opus-5`), Sonnet 5 (`claude-sonnet-5`), Haiku 4.5 (`claude-haiku-4-5`), Opus 4.8 / 4.7 / 4.6, Sonnet 4.6.

**Deprecated (migrate now):** Opus 4.5 (`claude-opus-4-5`) was deprecated on 2026-11-23 and retires from the Claude API on 2027-01-22. Sonnet 4.5 (`claude-sonnet-4-5-20250929`) was retired from the Claude API on 2026-11-30; Bedrock sets its own dates. Source: /about-claude/model-deprecations (fetched 2026-12-21).

**Claude Code model aliases** (subagent `model:` frontmatter, `/model`, Agent tool): `fable`, `opus`, `sonnet`, `haiku`, `inherit`, or a full id such as `claude-opus-5-6`. Also `best` (same model as `opus`), `opusplan` (opus in plan mode, sonnet to execute), `default`, and a `[1m]` suffix (no effect on 5.x models, which are 1M already). Prefer aliases in plugin frontmatter and name the full id only in prose that is about a specific model.

Aliases resolve **per provider** (code.claude.com/docs/en/model-config, fetched 2026-12-21; Claude Code 2.1.354 or later, older versions still resolve to 5.5 or earlier):

| Provider | `opus` | `sonnet` | `haiku` |
|---|---|---|---|
| Anthropic API | Opus 5.6 | Sonnet 5.6 | Haiku 5.5 |
| Claude Platform on AWS | Opus 5.6 | Sonnet 5.6 | Haiku 4.5 |
| Claude Models on Google Cloud (Anthropic managed) | Opus 5.6 | Sonnet 5.6 | Haiku 4.5 |
| Amazon Bedrock | Opus 5.6 | Sonnet 5.6 | Haiku 4.5 |
| Google Cloud's Agent Platform, Microsoft Foundry | Opus 5.6 | Sonnet 5.6 | Haiku 4.5 |

Exceptions: on Enterprise plans 5.6 is off until an admin allows it and the default stays Opus 5.5; the Claude apps gateway sets its own versions; Bedrock keeps an older Opus and Sonnet in the EU, Japan and Australia while they have no 5.6 profile; the Mantle endpoint does not have the 5.6 models yet (2.1.354 changelog). A full `claude-opus-5-5` or `claude-sonnet-5-5` id in a settings file is not moved to 5.6.

`fable` is Fable 5 in Claude apps gateway sessions and Fable 5.2 everywhere else. Pin a provider's model with `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL`.

### Commander routing (v8 default)

| Tier | Claude | Use |
|---|---|---|
| Deep | `fable` (Fable 5.2) | architecture, migrations, threat models, verification of load-bearing claims |
| Default | `opus` (Opus 5.6) | implementation, review, orchestration |
| Fast | `sonnet` (Sonnet 5.6) | bounded edits, docs, routers, focused reviews |
| Bulk | `haiku` (Haiku 5.5) | classification, routing, extraction, hook-side summaries |

---

## 2. Claude Code (CLI 2.1.332, 2026-11-25)

Sources: code.claude.com/docs/en/changelog, /hooks, /sub-agents, /skills, /plugins-reference, /plugins/mods, /workflows, /plugin-evals (all fetched 2026-10-13; re-fetched 2026-11-30 together with /code-mode, /model-config, /plugins/manifest-reference and the GitHub CHANGELOG for 2.1.328-2.1.332).

### 2.1 Features that landed since Commander 7.4.2 (2026-08-01)

| Version | Change Commander must know about |
|---|---|
| 2.1.265 | `--plugin-dir` accepts a folder of plugins |
| 2.1.271 | `userConfig` fields accept `options` (fixed-choice picker); workflow runs pause on usage limits |
| 2.1.283 | `/doctor prompt-audit` audits CLAUDE.md, skills, agents and commands for older-model prompting patterns; `availableModelsMatch`, `deniedModels` managed settings |
| 2.1.284 | Claude Sonnet 5.5 default Sonnet; `/effort ultracode [on|off]` is its own toggle (no longer forces xhigh); interactive sessions start in **auto** permission mode when none is configured; `/mcp reconnect all` |
| 2.1.285 | `claude plugin configure <plugin>`; `claude plugin install --config`; `claude --desktop`; background Bash time limit (30 min default, 2 h max) |
| 2.1.286 | `--bare` connects only named MCP servers; `/hooks` lists configured hooks by event; plugin npm sources that are git repos/folders are refused |
| 2.1.287 | **Claude Mods** (plugins can change deeper behavior); `cc-plugin-you-should-know` built-in mod; PreToolUse/PermissionRequest hooks block when matching fails; Opus 4.7+/Fable default to 1M context on Bedrock/Vertex/Foundry |
| 2.1.288 | `/code-review --max-findings <n>|all`; `claude purge`; auto mode ignores a Sonnet 5.5/Opus 5.5 pin for `ANTHROPIC_DEFAULT_SONNET_MODEL` |
| 2.1.289 | Mods: `agent.spawn` for teammates, one agent id across plugin hook events |
| 2.1.290 | Plugin hooks `turn.step` carry `serverToolUses`; `tool.check` carries `agentId` and `ceiling`; `claude plugin validate` lists gating hooks; `claude attach|logs <name>`; TeammateIdle hooks no longer fire from subagents |
| 2.1.292 | `claude plugin install --marketplace <source>`; **Agent tool `effort` parameter**; MCP protocol 2026-07-28; routines publish private artifacts without asking |
| 2.1.293 | Claude Haiku 5.5 (`claude-haiku-5-5`) default Haiku; `agentType` in `subagentStatusLine`; mods `$.tool.register` accepts `isDeferred` |
| 2.1.295 | Hooks: `onFailure: "block"` for command and HTTP hooks; mods `$.ui.notify`; subagents preload at most 32 skills; `claude plugin validate` prints the README install line |
| 2.1.296 | Subagent `autoCompactWindow`; `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL`; Read `allow_large`; `/plugin` notes dropped hooks on plugin-name collisions |
| 2.1.323 | Plugin manifest `engines`; plugin `settings.json` `agent` deprecated (warns) and the `subagentStatusLine` setting removed |
| 2.1.327 | `/status` lists broken agent, skill, command and output-style files, ignored permission settings and hook matchers that never match |
| 2.1.328 | Code Mode no longer runs `UserPromptSubmit` hooks on script output (use a PostToolUse hook with `updatedToolOutput`); `onFailure: "block"` on `mcp_tool` hooks; manifest `network` |
| 2.1.329 | A PreToolUse hook that errors no longer refuses a Code Mode tool call (a timeout still does unless `onFailure` says otherwise); Code Mode starts with OpenTelemetry events and metrics on, and with feature-flag fetching off; built-in `/code-review` reports only bugs and CLAUDE.md violations, labelled Important, Pre-existing or Nit (`/simplify` takes cleanups) |
| 2.1.330 | A skill's `model` setting no longer applies to subagents, forks, compaction or `/recap` (except `context: fork` skills) |
| 2.1.331 | Code Mode on Amazon Bedrock, Google Cloud's Agent Platform, Microsoft Foundry and Claude Platform on AWS; plugin manifest `optionalDependencies`; `PermissionDenied` `retry: true` wording changed |
| 2.1.332 | **`PreSkillShellCommand` hook event** (34 events; on 2.1.331 and older a settings file naming it opens a dialog at start); skills from MCP servers (beta, shown as `server:skill`; the skills doc says 2.1.331); `sonnet` alias moves to Sonnet 5.5 on Agent Platform and Foundry; `/schedule` says "cloud scheduled task" instead of "routine" (`/routines` still works); `computer-use` is a reserved skill name on Macs with computer use on |
| 2.1.335 | `Interrupt` hook event (a 35th event). Not in §2.2 or in Commander's event lists yet, and Commander does not register it |
| 2.1.347 | **Breaking:** with `CLAUDE_CONFIG_DIR` set, `~/.claude` instructions no longer load; add `@~/.claude/CLAUDE.md` to that folder's `CLAUDE.md` and link its `rules` |
| 2.1.349 | Default limit on subagents running at once goes from 20 to 64 (32 with 4 GB of memory or less); `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` overrides it |
| 2.1.354 | Claude Opus 5.6 and Claude Sonnet 5.6 become what `opus` and `sonnet` resolve to; both start at `medium` effort; `CLAUDE_CODE_EXTRA_BODY` that sets thinking to `disabled` or `between_tools` now fails on `sonnet` |

Rows after 2.1.332 are the entries that matter to Commander from the 2.1.333-2.1.354 changelog (read 2026-12-21); §2.2 onward was not re-verified on that date.

Also current: Workflow tool (dynamic workflows, `/workflows`, `/deep-research`), cloud scheduled tasks (formerly Routines; `/schedule`), `/loop`, Remote Control, Claude Code on the web (cloud sessions), the Artifact tool (publish, `capabilities`, shared `db` via ArtifactData, comments, Artifact types via `quickstart`), Claude Docs, `ReportFindings`, `/code-review ultra`, Claude Approvals check, auto permission mode, `/effort` slider.

### 2.2 Hook events (34)

`SessionStart`, `Setup`, `UserPromptSubmit`, `UserPromptExpansion`, `PreToolUse`, `PermissionRequest`, `PermissionDenied`, `PostToolUse`, `PostToolUseFailure`, `PostToolBatch`, `Notification`, `MessageDisplay`, `SubagentStart`, `SubagentStop`, `TaskCreated`, `TaskCompleted`, `Stop`, `StopFailure`, `TeammateIdle`, `InstructionsLoaded`, `ConfigChange`, `CwdChanged`, `DirectoryAdded`, `FileChanged`, `WorktreeCreate`, `WorktreeRemove`, `PreCompact`, `PostCompact`, `PreModelSwitch`, `PostModelSwitch`, `Elicitation`, `ElicitationResult`, `SessionEnd`, `PreSkillShellCommand`.

New since Commander's 23-event set: `PermissionDenied`, `MessageDisplay`, `TeammateIdle`, `CwdChanged`, `DirectoryAdded`, `FileChanged`, `WorktreeCreate`, `WorktreeRemove`, `PreModelSwitch`, `PostModelSwitch`, `PreSkillShellCommand` (2.1.332: fires before a skill or command's inline `` !`cmd` `` or ```` ```! ```` shell command runs and can only refuse it; matches `Bash` or `PowerShell`; input adds `command_name`, `command_source`, `invoked_by`). Commander does not register `PreSkillShellCommand`: on 2.1.331 and older a settings file naming it opens a dialog at start, and no Commander skill uses inline shell.

Handler types: `command`, `http`, `mcp_tool`, `prompt`, `agent`.

Handler fields (code.claude.com/docs/en/hooks, fetched 2026-11-30):
- All types: `type` (required); `if`; `timeout`; `statusMessage`; `once` (skill frontmatter only).
- `if` takes one permission rule and applies only on `PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionRequest`, `PermissionDenied` and `PreSkillShellCommand`. **On any other event a hook with `if` set does not run at all.**
- `timeout` defaults: 600 for command/http/mcp_tool, 30 for prompt, 60 for agent; command/http/mcp_tool drop to 30 on UserPromptSubmit/PreModelSwitch/PostModelSwitch and 10 on MessageDisplay. Not enforced on a plain `async` command hook; enforced on `asyncRewake`.
- `command`: `command`, `args` (exec form, no shell), `async`, `asyncRewake`, `shell` (`bash`|`powershell`). `http`: `url`, `headers`, `allowedEnvVars`. `mcp_tool`: `server` (a plugin's server is `plugin:<plugin>:<server>`), `tool`, `input` (`${path}` substitution). `prompt`/`agent`: `prompt` (`$ARGUMENTS`), `model`.
- `onFailure` (`continue` default | `block`) on command and http hooks (2.1.295+) and mcp_tool hooks (2.1.328+). A failure is: cannot start, an exit code other than 0 or 2, HTTP non-2xx, an MCP error, a timeout or invalid output. It has no effect on Stop, SubagentStop, TaskCompleted, TeammateIdle or async/asyncRewake hooks. On PermissionRequest a failure with `block` denies the request.
- Limits: at most 12 prompt/agent hooks run at once. SessionStart runs only command and mcp_tool hooks (mcp_tool is skipped at launch); Setup runs only command hooks. **SessionEnd hooks share a 1.5 s budget**: a per-hook `timeout` in a settings file raises it (up to 60 s), a timeout on a plugin hook does not; `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS` overrides it.

Matchers: letters, digits, `_`, `-`, space, `,` and `|` match exactly (`,` or `|` separates a list); anything else is an unanchored JavaScript regex. FileChanged and StopFailure accept only letters, digits, `_` and `|`. A matcher on CwdChanged, UserPromptSubmit, PostToolBatch, Stop, TeammateIdle, TaskCreated, TaskCompleted, WorktreeCreate, WorktreeRemove or MessageDisplay is silently ignored. Plugin MCP tools are named `mcp__plugin_<plugin>_<server>__<tool>`. On PreToolUse and PermissionRequest a `Bash` matcher also catches Monitor commands (2.1.314+). SessionStart sources include `fork`.

`hookSpecificOutput.hookEventName` accepted values and their fields:

| Event | Fields |
|---|---|
| PreToolUse | `permissionDecision` allow/deny/ask/defer (precedence deny > defer > ask > allow), `permissionDecisionReason`, `updatedInput`, `additionalContext`; top-level `approve`/`block` are deprecated |
| PreSkillShellCommand | `permissionDecision` (refuse only), `permissionDecisionReason` |
| PermissionRequest | `decision: {behavior, updatedInput?, updatedPermissions?, message?, interrupt?}`; exit 2 is not read as a decision |
| PermissionDenied | `retry: true` |
| PostToolUse | `updatedToolOutput`, `updatedMCPToolOutput` (MCP only), `classifierContext` (2.1.236+), `additionalContext` (+ top-level `decision: "block"`, `reason`) |
| UserPromptSubmit | `additionalContext`, `sessionTitle`, `suppressOriginalPrompt` (+ top-level decision/reason) |
| PostToolUseFailure, PostToolBatch, UserPromptExpansion | `additionalContext` (+ top-level decision/reason; on PostToolBatch `decision: "block"` or `continue: false` stops the loop) |
| Stop, SubagentStop | top-level `decision: "block"`, `reason`; `additionalContext` |
| SessionStart | `additionalContext`, `initialUserMessage`, `sessionTitle`, `watchPaths` (absolute paths), `reloadSkills` |
| SubagentStart, PostModelSwitch | `additionalContext` |
| PreModelSwitch | `permissionDecision` allow/deny/ask (deny > ask > allow; no defer, no additionalContext; `ask` only for interactive `/model`), `permissionDecisionReason`; top-level `decision: "block"` also cancels; **a timeout blocks the switch**; `systemMessage` is shown regardless |
| Elicitation, ElicitationResult | `action` accept/decline/cancel, `content` (read only on exit 0); top-level `decision: "block"` declines |
| MessageDisplay | `displayContent` |
| CwdChanged, FileChanged | no decision control; top-level `watchPaths` (absolute paths; replaces the dynamic watch list) and `systemMessage` are read, `continue` is discarded |
| DirectoryAdded | no decision control; `systemMessage` only (delivered to Claude for `slash_command`, debug log for `register_repo_root`) |
| TaskCreated | top-level `decision: "block"` cancels |
| TaskCompleted, TeammateIdle | exit 2 or top-level `decision: "block"` + `reason` keeps the task open or the teammate working; `{continue:false, stopReason}` lets the teammate go idle (ignored on a TaskUpdate call) |
| PreCompact, ConfigChange | top-level `decision: "block"` (ConfigChange `reason` is accepted but never shown); exit 0 stdout from PreCompact becomes compaction instructions |
| Setup, Notification, SessionEnd, PostCompact, InstructionsLoaded, StopFailure | side effects only (no hookSpecificOutput) |
| WorktreeCreate | **Not a telemetry hook.** Configuring one *replaces* `git worktree` creation: the hook must create the working copy and print its path (http: `hookSpecificOutput.worktreePath`); "if the hook fails or produces no path, worktree creation fails". Commander never registers one |
| WorktreeRemove | **Not a telemetry hook.** Exit 0 "counts as removed" and git cleanup is skipped; JSON output is discarded. Commander never registers one |

`hookSpecificOutput.additionalContext` is read only on SessionStart, SubagentStart, PostModelSwitch, UserPromptSubmit, UserPromptExpansion, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop and SubagentStop; `emit.mjs` gates `emitModel`/`emitBoth` on that list (`ADDITIONAL_CONTEXT_EVENTS`).

Exit codes and output:
- Exit 0 with valid JSON: the fields decide. Valid JSON with exit 1 also counts as success. Exit 2 blocks (with valid JSON too). For Stop, SubagentStop, TaskCompleted, TeammateIdle and a plugin's UserPromptSubmit hook, a blank stdout with "No such file" in stderr turns exit 2 into a non-blocking error.
- `additionalContext`, `systemMessage`, `initialUserMessage` and plain stdout are capped at 10,000 characters; longer text goes to a file and Claude gets the path and a 2,000-character preview.
- Universal fields: `continue`, `stopReason`, `systemMessage`, `terminalSequence` (OSC 0/1/2/9/99/777 and BEL only; still emitted on events that discard other output). `suppressOutput` has no effect.
- **`systemMessage` is discarded** on PreCompact, PostCompact, ConfigChange, InstructionsLoaded, Notification, SessionEnd, Setup and MessageDisplay (and the side-effect-only events). Commander's handlers on those events log to a file and print `emitSilent()`.
- An async hook's `additionalContext` and `systemMessage` go to Claude on the next turn and are not shown to the user.

Input fields: common `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `permission_mode`, `prompt_id`, `scratchpad_dir` (2.1.257+), `effort.level`, and `agent_id`/`agent_type` inside subagents and in-process teammates. SessionStart adds `session_title` and resume-cost fields (2.1.251+); UserPromptSubmit adds `session_title`; PreModelSwitch adds cost fields; Notification carries `message`, `title`, `notification_type`; ConfigChange carries `source`, `file_path`. `CLAUDE_ENV_FILE` is set for SessionStart, Setup, CwdChanged and FileChanged.

Plugin hooks: `hooks/hooks.json` takes an optional top-level `description` and a `modules` key (a plugin with a module is a mod); `hooks/hooks.json` and the manifest `hooks` key both load.

The FileChanged watcher starts only when something names a file to watch: seed it from a SessionStart or CwdChanged hook that returns `watchPaths`, or a FileChanged group whose matcher names a file.

Shell-form `command` strings must quote `"${CLAUDE_PLUGIN_ROOT}"` (Desktop installs live under a path with a space). The docs now prefer exec form (`args`) whenever a path placeholder is used, but Codex does not support `args`; Commander keeps shell form so one `hooks.json` mirrors to Codex.

### 2.3 Subagent frontmatter

Required: `name` (at most 256 characters; no `:`; must not start with `-`), `description`. Optional: `tools`, `disallowedTools`, `model` (`sonnet|opus|haiku|fable|inherit|<full id>`), `effort`, `permissionMode` (`default|acceptEdits|auto|dontAsk|bypassPermissions|plan`, or `manual` as an alias for `default`; ignored for plugin subagents), `maxTurns`, `skills` (first 32 preloaded), `memory` (`user|project|local`), `hooks` (**ignored for plugin subagents**), `mcpServers` (ignored for plugin subagents), `background: true`, `omitClaudeMd: true`, `isolation: worktree`, `color`, `initialPrompt` (ignored for plugin subagents), `autoCompactWindow` (2.1.296; a plain integer of at least 100000), `experimental.cacheTtl` (`5m|1h`). Unrecognized keys are ignored; since 2.1.296 the debug log names up to five of them (Commander's `persona:` is one such key, kept for its own tests).

- A skill with `disable-model-invocation: true` cannot be preloaded through `skills:`; it is skipped.
- `isolation: worktree` in frontmatter does not apply when the agent is spawned as a named teammate in an agent team (code.claude.com/docs/en/sub-agents and /agent-teams, fetched 2026-11-30); the teammate works in the lead's directory unless the spawn itself asks for isolation.

### 2.4 Skill frontmatter (SKILL.md)

`name`, `description`, `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context: fork`, `agent`, `background`, `hooks`, `paths`, `shell`, `metadata`, `license`, `compatibility`. Substitutions: `$ARGUMENTS`, `$ARGUMENTS[N]`/`$N`, `$name`, `${CLAUDE_SESSION_ID}`, `${CLAUDE_EFFORT}`, `${CLAUDE_SKILL_DIR}`, `${CLAUDE_PROJECT_DIR}`, `${CLAUDE_PLUGIN_ROOT}`, `${CLAUDE_PLUGIN_DATA}`. Dynamic context: `` !`cmd` `` at line start. Limits: keep SKILL.md **under 500 lines**; `description`+`when_to_use` truncate at 1,536 chars; compaction re-attaches each invoked skill's first 5,000 tokens (25,000 combined); `compatibility` at most 500 characters. `background` applies only with `context: fork` (default `true` there). Inline `` !`cmd` `` is recognized at line start or after whitespace, and ```` ```! ```` fenced blocks also run. `disable-model-invocation` also blocks preloading into subagents. Skills from MCP servers (beta, changelog 2.1.332, docs 2.1.331) appear as `server:skill`.

### 2.5 Plugin manifest (`.claude-plugin/plugin.json`)

Fields: `$schema` (ignored at load), `name` (required, kebab-case), `displayName`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `metadata`, directory-listing fields (`icon` = path to an image inside the plugin; `documentationUrl`, `supportUrl`, `privacyPolicyUrl`, `termsOfServiceUrl` must be `https://`), `defaultEnabled`, `dependencies`, `optionalDependencies` (2.1.331; install with the plugin and can be disabled on their own; changelog only so far), `engines` (`{"claude-code": "<semver range>"}`, 2.1.323+; versions 2.0.15-2.1.75 reject a manifest that has it), `network` (`{"hosts": [...]}` in `sandbox.network.allowedDomains` syntax, 2.1.328+; informational only: it does not allow or block any host, and `claude plugin validate` lists the hosts), `userConfig` (types string/number/boolean/directory/file; `title` and `description` **required**; keys are letters, digits and `_`, not starting with a digit; `options` (2.1.271+, labels 1-64 chars), `multiple`, `sensitive`, `required`, `default`), `types` (mod `.d.ts`), `channels`, `skills`, `commands`, `agents`, `hooks`, `mcpServers`, `lspServers`, `outputStyles`, `workflows`, `experimental.themes|monitors|evals`. Standard layout adds `workflows/`, `output-styles/`, `themes/`, `monitors/monitors.json`, `bin/` (a plugin with a top-level `bin/` is **not installable from claude.ai or Cowork**), `settings.json` (Claude Code only; its `agent` key is deprecated and warns since 2.1.323, and the `subagentStatusLine` setting was removed). A `CLAUDE.md` at the plugin root is not loaded and triggers a validate warning.

Names: the validator errors on the prefixes `claude-`, `anthropic-`, `anthropics-` and `cc-plugin-`, on the exact names `claude`, `anthropic`, `anthropics`, `claude-code` and `claude-mods`, and on `official` beside `claude` or `anthropic`; it warns when `claude`, `anthropic` or `anthropics` appears as a whole word elsewhere. The directory also blocks the whole names `claude`, `anthropic`, `official`, `plugin`, `mcp` and `test`. `commander` and the mirror's `cc-commander` are unaffected.

`claude plugin` subcommands (2.1.332 `--help`): `configure`, `details`, `disable`, `enable`, `eval` (and `eval init`), `init|new`, `install|i`, `list`, `marketplace add|list|remove|update`, `prune|autoremove`, `restore-set-aside`, `tag`, `test`, `uninstall|remove` (`--keep-data`), `update`, `validate [--strict] [--json] [--profile directory]`. `validate --json` reports `hosts`, `provides`, `modules`, `wasm`, `gatingHooks` and `advice`; `--profile directory` also fails on checks the plugin directory would refuse (the directory runs more checks of its own).

### 2.5a Additions used by Commander 8.2 (verified 2026-11-18, Claude Code 2.1.327)

Sources: code.claude.com/docs/en/plugins-reference, /plugins/components, /mcp, /hooks, /code-mode (fetched 2026-11-18).

- **MCP deferral:** an `.mcp.json` server entry accepts `alwaysLoad` (all server types). `true` loads the server's tools upfront (startup waits up to 5 s); `false` keeps every tool behind tool search, including tools the server marks `_meta["anthropic/alwaysLoad"]` (v2.1.287+). Tool search is on by default, so an unset key already defers unmarked tools.
- **userConfig values at runtime:** exported to hook processes as `CLAUDE_PLUGIN_OPTION_<KEY>` (key uppercased; sensitive values too, from the credential store); `${user_config.KEY}` substitutes in MCP/LSP config, exec-form `args` and skill/agent content (sensitive values become a placeholder there) and is rejected in shell-form hook commands, monitor commands and `headersHelper`. Strict object: unknown field keys fail validation; `min`/`max` for numbers.
- **`${CLAUDE_PLUGIN_DATA}`:** `~/.claude/plugins/data/<id>/`, created on first reference, kept across plugin updates, deleted on uninstall from the last scope (unless `--keep-data`). Exported to hook, MCP and LSP processes.
- **Monitors:** `experimental.monitors` (path or inline array; default `monitors/monitors.json`; a top-level `monitors` key loads with a warning). Entry (strict): `name`, `command`, `description`, optional `when` (`always` | `on-skill-invoke:<skill>`). Stdout lines reach Claude as notifications; not started with `-p`; no `CLAUDE_PLUGIN_OPTION_*` in the environment.
- **`onFailure`:** `continue` | `block` on command, http and (2.1.328+) mcp_tool hooks. Unset, a failed or timed-out hook lets the action go ahead. Exception (code.claude.com/docs/en/code-mode, re-fetched 2026-11-30): for a `PreToolUse` hook on a call from Code Mode code (or any call once code has run in the session), a **timeout** refuses the call; since 2.1.329 any other failure goes on to permission checks as outside Code Mode. `block` refuses both; `continue` lets both through. Commander's safety hooks (`pre-tool-use-dispatcher`, `config-protection`) set `"block"`.
- **Code Mode** (`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`, v2.1.323+, v2.1.326+ with agent teams): interactive terminal sessions only (not `-p`, SDK, Desktop, VS Code, cloud), Opus 5.5 / Sonnet 5.5 / Haiku 5.5 / Fable 5.2. Since 2.1.329 it starts with OpenTelemetry events and metrics on and with feature-flag fetching or nonessential traffic off (tracing still keeps it off); since 2.1.331 it runs on Amazon Bedrock, Google Cloud's Agent Platform, Microsoft Foundry and Claude Platform on AWS. Gateways (`ANTHROPIC_BASE_URL`) and Claude for Government are still excluded. `/ccc-doctor` reports these blockers by installed version. Each tool call from code goes through `PreToolUse` under its usual name; the code itself is a `REPL` tool call with the program in `tool_input.code`; a Bash call can arrive as `cd 'app' && git push`. On 2.1.323-2.1.327 only, `UserPromptSubmit` command/http/mcp_tool hooks also ran on background code output with `source: "poll_event"` and must not block it; from 2.1.328 they no longer receive code output (check it with a PostToolUse hook on `REPL`). Commander keeps its `poll_event` pass-through for the older versions.

### 2.6 Mods

A mod is a plugin whose `hooks/hooks.json` points to a JavaScript/TypeScript hooks module (`register(on)`), run inside Claude Code. Events include `tool.call`, `tool.check`, `turn.step`, `prompt.autocomplete`, `ui.render` (with `{component}` filters such as `Spinner`); API nouns include `$.ui` (panes, bands, buttons, text fields, `notify`, `invalidate`), `$.tool.register` (`isDeferred`), `$.agent` (`list`, `spawn`, `register`), `$.model.complete` (with `cache: true`), `$.http.fetch`, `$.state`. Mods run and draw in the CLI, the Desktop Code tab and the VS Code extension (2.1.299+; 2.1.304+ without feature flags); they run without drawing in `claude -p`, draw in some cloud sessions only, and do not run in WSL or SSH Desktop sessions (code.claude.com/docs/en/plugins/mods, fetched 2026-11-30). Requires 2.1.287+ (Desktop 2.1.286+). `claude plugin validate` lists a mod's `hooks:` and `calls:`. The bundled `plugin-authoring` skill is the authoring reference; Anthropic samples live in `anthropics/claude-code-playground/claude-code/mods`.

### 2.7 Workflows and evals in plugins

- Plugin `workflows/*.js` (or manifest `workflows`) run as `/<plugin>:<meta.name>`. Script API: `agent()`, `parallel()`, `pipeline()`, `phase()`, `log()`, `args`, `workflow()`; `meta` must be a pure literal; `Date.now()`, `Math.random()` and a no-argument `new Date()` throw; `import()` is rejected. `meta` also takes `whenToUse` and `phases`; a `budget` global is available; `agent()` options include `schema`, `label`, `phase`, `model`, `effort`, `isolation`, `agentType`, `stallMs`. `CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL` pins every workflow agent's model. Size guideline `workflowSizeGuideline` (small/medium/large/unrestricted; default medium, small on Pro).
- Workflow limits (code.claude.com/docs/en/workflows, fetched 2026-11-30): up to 16 concurrent agents by default (fewer on fewer CPUs; `CLAUDE_CODE_WORKFLOW_MAX_CONCURRENT_AGENTS` sets 1-256, 2.1.269+); at most 4,096 items per `parallel()` or `pipeline()` call; **a per-run cap of 1,000 on agents started**. Commander's fan-out workflows cap their inputs below that limit.
- Evals: `evals/<case>/case.yaml` (or `prompt.md` + `graders/*.md`), `schema_version: "1.1"`. Six grader types: `regex`, `tool_used`, `tool_order`, `file_exists` (free) and `llm`, `baseline` (call a judge model); graders take `weight` and `arm`; `regex` `target` and `llm` `focus` accept `last_message` (default), `trace` (the session as JSON, one message per line, quotes escaped), `files`, `mock_calls` or `{ source: file, path: <path> }`, and `tool_used` with `min: 0` and `max: 0` asserts a tool was never called (code.claude.com/docs/en/plugin-evals, fetched 2026-12-31); a `mocks/` directory answers MCP tools. Limits: runs 1-50; `max_turns` default 10, at most 200; `timeout_seconds` default 300, at most 3600. `claude plugin eval <target> [--case <glob>] [--tag …] [--runs n] [-j/--concurrency 1-8] [--model] [--judge-model] [--threshold] [--max-cost-usd] [--ablation none|with-without] [--allow-tools …] [--disallow-tools …] [--mocks] [--allow-real-servers] [--json [path]] [--output-dir] [--eval-dir] [--no-publish|--publish-report] [--keep-temp] [--trust-plugin]`; exit codes 0 pass, 1 fail, 2 error. A run pre-approves only read-only tools (`Read`, `Glob`, `Grep`, `Skill`, `Agent`, task tools and a few more); a case that needs `Bash`, `Write` or `Edit` needs `--allow-tools` (put the target first). `claude plugin eval init [--bare <name>]`; manifest `experimental.evals` overrides the directory.

---

## 3. OpenAI Codex CLI (0.172.0, 2026-11-24)

Sources: learn.chatgpt.com/docs/{changelog,models,hooks,config-file/config-reference,agent-configuration/subagents,developer-commands}, developers.openai.com/plugins/build/plugins, github.com/openai/codex/releases, local `codex --help` (all 2026-10-13; re-checked 2026-11-30 against the 0.163.0-0.172.0 release notes, the docs and a local 0.171.0 `codex --help`, `codex exec --help`, `codex features list` and `codex debug models`).

### 3.1 Models

Live probe on 2026-11-30 (`codex exec -m <id> "reply with exactly: OK"`, ChatGPT OAuth): every id below except `gpt-5.5` returned OK.

Update 2026-12-21 (CC-2266): the local 0.179.0 catalog (`~/.codex/models_cache.json`, fetched 2026-12-21) lists `gpt-6.3-astra` at priority 1, and `codex exec -m gpt-6.3-astra "reply OK"` returned OK with ChatGPT OAuth. The other ids were not re-probed that day.

| Id | Positioning | Notes |
|---|---|---|
| `gpt-6.3-astra` | Flagship, most capable | **catalog default since 0.177.3** (0.179.0 checked 2026-12-21); priority 1; default effort `medium`; adds a `persistent` effort level; 272K default context, up to 872K |
| `gpt-6.2-astra` | Previous flagship | added 2026-11-17 (0.171.0 bundled catalog); 272K default context, up to 1M (872K in the 0.179.0 catalog); first fallback for `gpt-6.3-astra` since 2026-12-21 |
| `gpt-6.2-sol` | Balanced: near-Astra at lower cost | catalog default from 0.171.0 until `gpt-6.3-astra` replaced it in 0.177.3 (announced in 0.178.0 for eligible accounts); `codex debug models` priority 1 on 0.171.0, priority 3 on 0.179.0 |
| `gpt-6-astra`, `gpt-6.1-sol` | Previous flagship and default | still served; fallback chain only |
| `gpt-6.1-terra` | Fast, efficient: writing, visual understanding, computer use | added 0.165.0 (2026-10-27); upgrade target for `gpt-5.6-terra`; Commander does not route to it |
| `gpt-6-sol` | Complex coding and agentic work | 2026-09-22; no longer among the public model cards, still served |
| `gpt-6-luna` | Fast, focused, high-volume | 2026-09-22; Free/Go tier model; up to `max` effort, not `ultra` |
| `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna` | Older generation | fallback chain only |

Retired: `gpt-5.5` for ChatGPT sign-in (2026-10-14; the 2026-11-30 probe returns "not supported when using Codex with a ChatGPT account"; API-key sessions unaffected), `gpt-5.4`, `gpt-5.4-mini` (2026-08-31), `gpt-5.3-codex-spark` (2026-09-14), `gpt-5.3-codex`, `gpt-5.2`. No GPT-6.2 Luna, 6.3 or 7 line exists as of 2026-11-30. By 2026-12-21 the 0.179.0 catalog adds `gpt-6.3-astra` only: no 6.3 Sol or Luna.

Reasoning effort (`model_reasoning_effort`): `low`, `medium`, `high`, `xhigh`, `max`, `ultra` (model/client dependent; Ultra uses subagents).

**Commander Codex routing:** deep/verify → `gpt-6.3-astra`; default executor → `gpt-6.2-sol`; bounded implementation → `gpt-6-sol`; mechanical/bulk → `gpt-6-luna`. Fallbacks follow `getFallbackChain()` in `commander/adapters/codex/models.js`: 6.3-astra → 6.2-astra → 6.2-sol → 6-sol → previous generation; 6-luna → 5.6-luna.

### 3.2 CLI surface

Subcommands: `exec` (`--json`, `--output-last-message`, `-m`, `--cd`, `--sandbox read-only|workspace-write|danger-full-access`, `--skip-git-repo-check`, `--remote <addr>` (0.171.0), `--remote-auth-token-env`, `--trust` (0.169.0; saves project trust and persists), `--ephemeral`, `--worktree`, `--output-schema`, `--ignore-user-config`, `--ignore-rules`; `exec resume --last`, `exec fork`, `exec review`; **no `--ask-for-approval`**, which is root only), `review` (`--uncommitted`, `--base`, `--commit`, `--title`), `resume`, `fork`, `agents` (browse agent sessions on the shared app-server daemon), `plugin` (`add`, `list`, `remove`, `marketplace add|list|upgrade|remove`; `--json`), `mcp` (`list|get|add|remove|login|logout`), `remote-control` (`start|stop|pair`, `--json`), `cloud` (`exec|status|list|apply|diff`), `doctor` (`--json`, `--summary`), `update`, `features` (`list|enable|disable`), `sandbox`, `apply`, `queue`, `archive|unarchive|delete`, `app-server`, `completion`, `login|logout`, `migrate-rollouts`, `app`, `debug` (`models|app-server|prompt-input`), `exec-server`, `migrate-nfs-db`. Also `codex doctor --network-only` and `codex queue --resume` (0.166.0), `codex agents --no-daemon` (0.167.0). Global: `-c key=value`, `--enable|--disable <feature>`, `--profile`, `--remote <addr>`, `-a/--ask-for-approval`.

Trust (0.169.0): in an untrusted directory Codex keeps the project's `.codex/config.toml`, its MCP servers and its hooks off, even with `--sandbox workspace-write`. Trust a project once interactively, or pass `--trust` to `codex exec`/`codex review`.

Slash commands: `/model`, `/plugins`, `/hooks`, `/mcp [verbose]`, `/import` (Claude Code or Cursor setup, projects, up to 50 chats), `/review`, `/goal`, `/agent` (`/subagents`), `/worktree`, `/daemon`, `/usage`, `/tui`, `/voice`, `/copy`, `/rename`, `/config`, `/keymap`, `/presets`, `/side`, `/rc`, `/remote`, `/statusline`.

`codex mcp-server` was removed 2026-09-05; the app server (`codex app-server`, experimental) replaces it.

### 3.3 Hooks (14 events)

`PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `SubagentStop`, `Stop`, `PreModelRequest`, `PostModelRequest`, `SessionStart`, `SubagentStart`, `SessionEnd`, `Interrupt`.

`PreModelRequest` and `PostModelRequest` (0.164.0; request ids and attempt numbers in 0.171.0) fire for each model request attempt, take no matcher, and are observe-only: they cannot change context or block. `PostModelRequest` adds `status`, `error`, `token_usage`. Like `Interrupt`, they have no Claude Code source.

Discovery: `~/.codex/hooks.json`, `<repo>/.codex/hooks.json`, `[hooks]` in `config.toml`, plugin `hooks/hooks.json` (or `hooks` in the plugin manifest), managed `requirements.toml`. Non-managed hooks must be trusted via `/hooks`.

Handler fields: `type` (`command` | `mcp_tool`; `prompt`/`agent` parsed but skipped), `command`, `commandWindows`, `timeout` (seconds; default 600; SessionEnd/Interrupt default 1, max 3), `async` (runs in the background from 0.148.0: at most 8 at once per session, cancelled when the session ends, `SessionEnd` always runs synchronously; 0.147.0 and older skip the handler with a startup warning, run 2026-12-21; Commander's adapter keeps the flag), `matcher` (ignored on UserPromptSubmit/Stop/Interrupt), `statusMessage`, `additionalContextLimit` (default 2500 tokens), `server`/`tool`/`input` (mcp_tool). **No `args`, `onFailure`, `if`, `once`.**

Tool names: file edits arrive as one `apply_patch` tool whose input is the raw patch (`*** Begin Patch` … `*** Add|Update|Delete File: <path>` … `*** End Patch`), not as `Write`/`Edit` with `file_path`; shell commands as `Bash`. Commander's edit policies read targets through `hooks/lib/edit-targets.mjs`, which parses the patch (from `tool_input.command`, `patch` or `input`) into paths and added lines.

Env: `PLUGIN_ROOT`, `PLUGIN_DATA`, plus `CLAUDE_PLUGIN_ROOT` / `CLAUDE_PLUGIN_DATA` compatibility aliases. Input: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`, `permission_mode`, `turn_id`, plus event fields. Output: `continue`, `stopReason`, `systemMessage`; `hookSpecificOutput.additionalContext` on SessionStart/UserPromptSubmit/SubagentStart/PreToolUse/PostToolUse; `permissionDecision` allow/deny on PreToolUse (no `ask`; `allow` with `updatedInput` rewrites the call: for Bash and `apply_patch` it must include a string `command`); `decision {behavior}` on PermissionRequest; top-level `decision: "block"` on UserPromptSubmit/PostToolUse/Stop/SubagentStop.

### 3.4 Subagents (custom agents)

TOML files in `~/.codex/agents/` (personal) or `<repo>/.codex/agents/` (project). Required: `name`, `description`, `developer_instructions`. Optional: `model`, `model_reasoning_effort`, `sandbox_mode`, `mcp_servers`, `skills.config`, other config keys. Built-ins: `default`, `worker`, `explorer`. `[agents]` config: `enabled`, `max_concurrent_threads_per_session`, `default_subagent_model`, `default_subagent_reasoning_effort`, `interrupt_message`.

### 3.5 Config (`~/.codex/config.toml`)

Keys: `model`, `model_reasoning_effort`, `model_provider`, `approval_policy` (`on-request` | `never` | granular), `sandbox_mode` (`read-only` | `workspace-write` | `danger-full-access`), `profiles` (`$CODEX_HOME/<name>.config.toml`, `--profile`), `mcp_servers.<id>` (stdio or HTTP with `auth`), `agents.*`, `hooks`, `notify`, `project_doc_max_bytes`, `shell_environment_policy`, `tui.*`, `plugins."<name>@<marketplace>".enabled`, `marketplaces.<name>`, `model_catalog_json`, `review_model`, `features.*`. Feature flags on by default (`codex features list`, 0.171.0): `apps`, `unified_exec`, `shell_snapshot`, `goals`, `remote_plugin`, `shell_tool`, `enable_request_compression`, `skill_mcp_dependency_install`, `fast_mode`, `tui_workspace`, `cli_daybreak`. `multi_agent` is deprecated (use `[agents] enabled`); `personality` and `worktrees` are removed. Opt-in: `memories`, `code_mode.enabled`, `rollout_budget.enabled`, `instant_interrupt`, `network_proxy`, `prevent_idle_sleep`.

### 3.6 Plugins and marketplaces

Portable manifest: root `plugin.json` (`$schema` agent-plugins.org 1.0.0; `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `extensions.com.openai`). Codex overlay: `.codex-plugin/plugin.json` (used when the root manifest has no `extensions.com.openai`). `extensions.com.openai`: `apps`, `hooks` (default `hooks/hooks.json`), `onboardingSkill`, `interface` (`displayName`, `shortDescription`, `longDescription`, `developerName`, `category`, `capabilities`, `defaultPrompt`, `websiteURL`, `privacyPolicyURL`, `termsOfServiceURL`, `brandColor`, `composerIcon`, `logo`, `screenshots`). Skills at `skills/<name>/SKILL.md`; MCP servers in root `mcp.json`. Plugin hooks apply only to manually installed desktop plugins and are untrusted until reviewed.

Marketplace: `<repo>/.agents/plugins/marketplace.json` (legacy-compatible `.claude-plugin/marketplace.json`), personal `~/.agents/plugins/marketplace.json`. Entry: `name`, `source` (`{source: "local", path}` | `url`/`git-subdir` with `ref`/`sha` | `npm`), `policy` (`installation`: `AVAILABLE` | `INSTALLED_BY_DEFAULT` | `NOT_AVAILABLE`; `authentication`: `ON_INSTALL` | on first use), `category` (required). Additions through 0.172.0 (non-breaking): an `npm` source takes `package`, `version`, `registry` (no lifecycle scripts run; the npm CLI is required); a local `source` may be a plain path string; an unresolvable entry is skipped; marketplace-level `interface.displayName`; config `marketplaces.<name>.ref` and `sparse_paths`; admin `marketplaces.allowed_sources` with `restrict_to_allowed_sources`; marketplace auto-update (0.171.0). Plugins with lifecycle hooks are not eligible for the public Codex Plugins Directory (a listing decision for Kevin, CC-2226 CDX-13). Install cache: `~/.codex/plugins/cache/<marketplace>/<plugin>/<version>/`; on a live Codex 0.162.1 install `<version>` was the plugin's semver for most entries, a short git sha for one git-sourced entry, and `local` for one unversioned entry. Per-project enable: `[plugins."name@marketplace"] enabled = true` in `.codex/config.toml`.

Skill metadata (source: learn.chatgpt.com/docs/build-skills, fetched 2026-10-27): an optional `skills/<name>/agents/openai.yaml` sets `interface` (`display_name`, `short_description`, `icon_small`, `icon_large`, `brand_color`, `default_prompt`: UI metadata in the ChatGPT desktop app), `policy.allow_implicit_invocation` (default `true`; `false` means Codex does not pick the skill from the prompt, while explicit `$skill` invocation still works) and `dependencies.tools` (tool dependencies such as an MCP server). `policy.allow_implicit_invocation: false` is the Codex counterpart of `disable-model-invocation: true`: `scripts/build-codex.js` writes it for every skill whose SKILL.md disables model invocation, keeps a hand-written `openai.yaml` (the tstack-derived skills carry interface metadata too) and fails the build when a hand-written one omits the policy.

---

## 4. Deprecations Commander must stop referencing as current

| Was | Now |
|---|---|
| Claude Fable 5 (`claude-fable-5`) or Fable 5.1 (`claude-fable-5-1`) as deep tier | Fable 5.2 (`claude-fable-5-2`, alias `fable`) |
| Claude Opus 5 or 5.5 as default | Opus 5.6 (`claude-opus-5-6`, alias `opus`) |
| Claude Sonnet 5.5 / 5 / 4.6 as fast tier | Sonnet 5.6 (`claude-sonnet-5-6`, alias `sonnet`) |
| Claude Haiku 4.5 as bulk tier | Haiku 5.5 (alias `haiku`) |
| GPT-5.6 Sol / Terra / Luna, or GPT-6 Astra / GPT-6.1 Sol / GPT-6.2 Astra, as Codex tiers | GPT-6.3 Astra / GPT-6.2 Sol / GPT-6 Sol / GPT-6 Luna |
| `gpt-5.5`, `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.3-codex*` | retired; fallback-chain history only |
| Codex "10" or "12 hook events" | 14 (adds `SessionEnd`, `Interrupt`, then `PreModelRequest`, `PostModelRequest`) |
| Claude Code "23" or "33 hook events" / "20-event hookSpecificOutput union" | 34 events; see §2.2 for the union |
| Claude Opus 4.5 as legacy, still served | deprecated 2026-11-23, retires 2027-01-22 |
| "Aliases always track the newest model" | true on the Anthropic API only; see the provider table in §1 |
| Plugin `settings.subagentStatusLine` | removed (2.1.323) |
| `codex mcp-server` | removed; `codex app-server` |
| Ultracode "forces xhigh" | `/effort ultracode` is a separate toggle (2.1.284) |
| Plan mode as the default posture | auto permission mode is the interactive default (2.1.284); plan mode on request |
