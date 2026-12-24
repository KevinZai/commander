# Plugin directory submission

Status (2026-12-24): not submitted. The listing build passes the local checks below. The public repository `KevinZai/cc-commander-plugin` was created on 2026-12-24 and holds only a placeholder README. Only the account owner can run the portal's Validate, answer its questions and submit. The rules move: re-read the [checklist](https://claude.com/docs/plugins/pre-submission-checklist) before submitting.

## Owner steps, in order

1. Done 2026-12-24: the public repository `KevinZai/cc-commander-plugin` exists with one commit on `main`, which the publish workflow needs.
2. Add the secret `MIRROR_PUSH_TOKEN` to `KevinZai/commander`: a fine-grained token with contents read and write on the mirror repository only. Then set the repository variable `DIRECTORY_MIRROR_ENABLED` to `true`.
3. Approve a release that contains this listing build. Do not publish from `v8.3.1` or earlier: those tags build the old listing. A green Release run publishes the mirror. <!-- parity-ignore -->
4. Connect GitHub on claude.ai. Submitting needs a paid plan; on Team or Enterprise, an Owner or a role with the Directory permission.
5. Open claude.ai/directory/manage, Submit new, Plugin bundle, repository `KevinZai/cc-commander-plugin`, plugin path empty, branch `main`. Press **Validate** only, and fix every Blocks finding in this repository first.
6. Answer the data-handling questions (below), read and tick the four policy acknowledgements, choose whether later versions publish by themselves, and submit. A first submission that fails the security scan is rejected.

## Before each release that publishes the listing

```bash
node scripts/build-directory-mirror.js --out <dir>
claude plugin validate <dir> --profile directory --strict
node --test tests/directory-mirror.test.js tests/directory-mirror-privacy.test.js
```

Then scan `<dir>` for secrets. After publishing, confirm that a clone of the mirror matches the local build (the publisher removes the `.cc-commander-mirror` marker file).

## Decisions behind the listing build

How the build works is in [DIRECTORY.md](../DIRECTORY.md). Why it differs from the GitHub install:

| Official rule (read 2026-12-24) | What the listing does |
|---|---|
| Running npm or PyPI packages is tied to Verified status; pinned `npx` is also listed as held for a reviewer | No MCP server is bundled. `/ccc-connect` offers them as optional setup, without unpinned `npx` server commands |
| `claude-plugins-community` is deprecated (Dec 8) and "will be archived and then deleted" | Install text says Customize → Plugins and `cc-commander@synced` |
| A credential read from the environment and sent to a server is held for review | Skills that did this are left out; `mcp_url` and `mcp_token` are removed |
| Undisclosed data handling is flagged | Hooks store lengths and labels, not prompt, reply or notification text; the README lists the rest |
| Policy 4.C: no advertising or sponsored content | No affiliate, UTM, sponsor, consulting or course text |
| Policy 2.B: claims must match behavior | Counts come from the built tree; the usage-limit and token claims are gone |
| Hook scripts and mods are always read by a reviewer | Nothing to change. The README explains what the hooks do |

Left out of the listing, still in the GitHub install: `/ccc-yolo-setup`, `/ccc-nightwatch`, `/ccc-hermes`, `/ccc-tuneup`, `/ccc-doc-sync`, `/ccc-ecc`, `/ccc-upgrade` and the release-audit workflow.

A lockfile at the plugin root is the other official route to npm packages. It limits a skill's `allowed-tools` to Read, Grep, Glob and LS, and many Commander skills use Bash, so it is not used.

## Data-handling answers

Keep these identical to the "Data and network" section of [`commander/adapters/directory/README.md`](../../commander/adapters/directory/README.md).

| Question | Answer |
|---|---|
| Reads or stores personal data | On the user's machine only, in `<config dir>/commander/`, `${CLAUDE_PLUGIN_DATA}`, `~/.claude/sessions/` and, with telemetry on, `~/.commander/anon-id`: session records, tool-call counts, skill, agent and team names, timings, token counts, model names, test, lint and audit outcomes, edited file paths, folder names, git branch and commit id, project type, names of changed settings files, prompt length and whether a prompt holds code or a link, notification type and length, skills offered, accepted or declined with scores, permission decisions with tool names, short labels (task titles, task and agent task descriptions, permission request summaries), one-way hashes of agent task text and of a phrase that suggested separate work, program names of denied or queried shell commands, MCP server names, error messages, denial reasons, and what the user asks to save. Not stored by hooks: prompts, Claude's replies, notification text. Four hooks read session transcripts and keep numbers and skill names only: `context-guard.js` (end of the current one, each prompt), `intent-classifier.js` (end of the current one, each turn), `agent-run-logger.js` and `subagent-stop.js` (a finished subagent's, or the session's when it has none). `/ccc-recall`, `/ccc-console` and `/ccc-usage` read past session files when the user runs them. |
| Sends data to other services | Nothing by default. With telemetry turned on: a random install id, event, hook and skill names, suggestion score, tier and choice, event times, timings (including a once-per-install `first_result` event), host app, Commander version, operating system and Node.js version, to `mcp.commanderplugin.com` with `commander-mcp.fly.dev` as backup. With `CCC_CI_TICKER=1`: `gh run list` through the user's own login. |
| Credentials | Hooks read none. `/ccc-connect` helps the user save a key for a service they choose; the user types it in their own terminal. |
| Retention | None on the server. The endpoint adds telemetry to in-memory counters that hold no device id and reset when the process restarts; the rate limiter keeps the install id and batch times in memory for up to an hour (`apps/mcp-server-cloud/src/routes/events.ts`). Local state stays until the user deletes it. |
| Intended for people under 18 | No; a developer tool. |

## Checks

| Check | State on 2026-12-24 |
|---|---|
| `claude plugin validate <dir> --profile directory --strict` | Passes on Claude Code 2.1.358 |
| Size limits (50 MiB, 512 files, 256 KiB a text file) | 347 files, 2.3 MB, no symlinks |
| `plugin.json`, README, LICENSE, icon, support, docs, privacy and terms URLs | Present |
| Name | `cc-commander` breaks no published name rule. A look-alike hold is possible (Desktop Commander is already listed). The name is permanent once published |
| Hook privacy test | Passes: every registered hook, made-up payloads |
| Portal Validate, security scan, mod rules, name availability | Not run; portal only |
| Install in a live Claude session, `claude plugin eval` | Not run on the listing build. 13 eval cases exist under `commander/cowork-plugin/evals/`; a run spends model usage |
| Screenshots | Optional. The listing README has none |

Expect reviewer holds for the hook scripts and the HUD mod. Review time is not fixed. The directory has no paid listing or revenue share; see [revenue.md](revenue.md).

## License note for the reviewer

The plugin is plain MIT. The Commons Clause in the repository covers four CLI files that are not in the listing (see [LICENSE-INTELLIGENCE.md](../LICENSE-INTELLIGENCE.md)).

Sources: [Publish and distribute a plugin](https://code.claude.com/docs/en/plugins/publish), [pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist), [Submit your plugin](https://claude.com/docs/plugins/submit), [Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy).
