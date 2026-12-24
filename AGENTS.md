# AGENTS.md: CC Commander

Shared instructions for every coding agent in this repository. Claude Code loads this file through the import in `CLAUDE.md`; put Claude-only notes there.

CC Commander is a PM and orchestration layer over Claude's agent capabilities. The primary product is the Desktop plugin in `commander/cowork-plugin/`; the CLI toolkit (`commander/`, `bin/`) and the generated Codex plugin are the other supported surfaces. Core skills, agents, hooks, mods, workflows and connectors stay free, so keep the public product portable and its integrations opt-in.

## Sources of truth
- Version: `package.json`. History: `CHANGELOG.md`. Counts: `commander/contract.json`. Connectors: `commander/cowork-plugin/CONNECTORS.md`. Do not copy counts into prose, because the parity, contract and doc-sync checks fail when one drifts.
- Platform facts (model ids and routing, hook events, frontmatter keys, the Codex CLI) live in `docs/reference/platform-facts-2026-10.md`: section 2 covers Claude Code, section 3 Codex. Do not introduce one that is not there.
- Codex model ids and fallback chains: `commander/adapters/codex/models.js`.
- Every prompt surface follows `docs/PROMPT-STANDARD.md`. Run its section 5 checklist on any prompt file you change.

## Checks
- `bash scripts/check.sh` runs lint, the full test suite and the count, contract, registry, routing and parity checks (about 2 minutes). Run it before you call work done.
- `sh scripts/cp-gate.sh` is the full gate to pass before a push. CI skips draft PRs, so a draft relies on this local run.
- After a plugin-source change, run `npm run build:codex` and review the generated diff. Never hand-edit `commander/cowork-plugin-codex/`, because it is generated from the Claude plugin and `commander/adapters/codex/`.
- `npm run check:codex-models` probes the real Codex CLI and is not part of CI. `claude plugin eval ./commander/cowork-plugin --case <name> --runs 3` scores a skill's behavior (add `--allow-tools Write Bash` for cases that need them).
- Do not run the installer, updater, release script or a deployment as a check, because they change the machine or publish.

## Architecture rules
- Desktop workflows are skills in `commander/cowork-plugin/skills/`, exposed as `/ccc-*`. Keep them as skills rather than plugin commands or namespaced UX, because the menus and docs address them that way.
- Menus use AskUserQuestion pickers (`commander/cowork-plugin/menus/`). Published decks use the templates in `commander/cowork-plugin/lib/` and follow the Artifact tool contract.
- Hook commands stay in quoted shell form (`node "${CLAUDE_PLUGIN_ROOT}/hooks/x.js"`), because one `hooks.json` is mirrored to Codex, which has no exec-form hooks. Never register WorktreeCreate or WorktreeRemove, because they replace git's worktree handling. The HUD mod (`commander/cowork-plugin/mods/commander-hud/`) only observes.
- Plugin frontmatter uses model aliases (`fable`, `opus`, `sonnet`, `haiku`), never dated ids, because aliases track the newest model.
- CLI state is per lane under `<config dir>/commander/` (`commander/lib/lane.js`: `CCC_CONFIG_DIR` > `CLAUDE_CONFIG_DIR` > `~/.claude`), reading the legacy `~/.claude/commander/` copy until the lane writes its own; plugin hooks still write `~/.claude/commander/`.
- `skills/ccc-*/` are domain routers: load the matching router, not the whole catalog.
- Shipped files hold no personal paths, hostnames, credentials or private services; personal overlays stay out of the public installer. Only Claude Code and Codex are first-class integrations (`commander/service-detector.js`); everything else is opt-in.
- `claude-mem` stays an external opt-in. Bundling it needs a maintainer decision and Apache-2.0 attribution in `NOTICE.md`.
- Shell UI sources `lib/terminal-art.sh` and JavaScript hooks use `lib/terminal-art.js`; keep `CC_NO_COLOR`, `CC_NO_ANIMATION` and CI behavior working.

## Working
- Confirm `git rev-parse --show-toplevel` equals your worktree before editing, because edits through another checkout's path land in the wrong tree. Stage only the files you own.
- Pushing, publishing, deploying, tracker writes, messages, credential changes and deletions need authorization in the current request.
- Markdown changes do not fix runtime behavior: say so instead of claiming a fix.
