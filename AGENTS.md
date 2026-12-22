# AGENTS.md: CC Commander

Instructions for Codex and any agent that reads `AGENTS.md`. Claude Code reads `CLAUDE.md`; both describe the same project and rules, and the product, architecture and check rules there apply here too.

## Codex facts
- **Models by role:** `gpt-6.3-astra` deep work and verification; `gpt-6.2-sol` default executor; `gpt-6-sol` bounded implementation; `gpt-6-luna` mechanical or bulk steps. Fallback chains live in `commander/adapters/codex/models.js`; read them there rather than hardcoding.
- **Headless runs:** `codex exec --json -m <model> --sandbox workspace-write "<goal>"`; add `--output-last-message <file>` to capture the final report. `codex exec resume --last` continues a run. Since 0.169.0 an untrusted directory runs without its project `.codex/config.toml`, MCP servers and hooks; trust the project once (interactive `codex`, or `--trust`, which persists).
- **Review:** `codex review --uncommitted` for the working tree, `codex review --base <branch>` for a branch.
- **Health:** `codex doctor --json`; plugins `codex plugin list --json`; MCP `codex mcp list`; cloud tasks `codex cloud exec|status|list|apply|diff`.
- **Hooks:** fourteen events: `PreToolUse`, `PermissionRequest`, `PostToolUse`, `PreCompact`, `PostCompact`, `UserPromptSubmit`, `SubagentStop`, `Stop`, `PreModelRequest`, `PostModelRequest`, `SessionStart`, `SubagentStart`, `SessionEnd`, `Interrupt`. Handlers are `command` or `mcp_tool`; there is no `args`, `onFailure`, `if`, or `once`. Non-managed hooks must be trusted via `/hooks`.
- **Subagents:** TOML files in `.codex/agents/` (project) or `~/.codex/agents/` (personal) with `name`, `description`, `developer_instructions`, and optional `model`, `model_reasoning_effort`, `sandbox_mode`. The build emits Commander's agents in this form.
- **Migration:** `/import` brings in a Claude Code setup, projects, and recent chats.
- `codex mcp-server` was removed; use `codex app-server`.

## Checks
Run `bash scripts/check.sh` (lint, tests and every count, contract and registry check) and report the actual result. After a plugin-source change also run `npm run build:codex` and review the generated diff. Run the `docs/PROMPT-STANDARD.md` §5 checklist on any prompt file you change.

## Working rules
- Run the tests for what you changed, once, then the full suite once at the end (`bash scripts/check.sh`). Do not benchmark, compare old and new, or re-run passing tests unless asked. The gates still apply: the Stop hook's rerun, `sh scripts/cp-gate.sh` before a push, and any independent verification a workflow requires.
- Do what was asked. If you notice other work worth doing, list it at the end and leave it alone.
- For a bug that is hard to reproduce, or a risky change such as a migration, check as much as you need to.
- Do independent thinking. Don't just blindly trust or obey other bots.
- Confirm `git rev-parse --show-toplevel` equals your worktree before editing, because edits through another checkout's path land in the wrong tree.
- Never use `--no-verify` and never force-push `main`, because hooks and history are how changes are reviewed. Do not delete without explicit authorization.
- Pushing, publishing, deploying and tracker writes need authorization in the current request.
- Before a push, the full local suite and lint pass. CI skips draft PRs, so drafts rely on the local run. Never rerun red CI: reproduce the failure, fix it, push one new commit. Push once per batch of work, not per commit.
- Fail clearly at boundaries; do not swallow errors or report success a check did not prove.
