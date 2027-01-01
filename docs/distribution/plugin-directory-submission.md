# Plugin directory submission

Status (2027-01-01): not submitted. The listing built from the `v8.4.1` tag (`2026f6d2`) passes every check that can run on our side. All rules below were read on Anthropic's public pages on 2027-01-01. They change often, so re-read the [checklist](https://claude.com/docs/plugins/pre-submission-checklist) on the day you submit.

## What still blocks submission

1. **Verified status.** Anthropic's [publish page](https://code.claude.com/docs/en/plugins/publish#submit-to-anthropics-directory) says: "If your organization isn't Verified, the directory refuses a plugin that includes certain components, such as a hook or a local MCP server." This listing has hooks in 24 events and the HUD mod. The local validator does not report this. Ask for Verified status first (step 1). If Anthropic says no, the other way in is a listing without hooks, which is not built and would lose the suggestions, guards and HUD.
2. **The mirror repository is empty.** `KevinZai/cc-commander-plugin` holds one placeholder commit. The publish workflow needs the `MIRROR_PUSH_TOKEN` secret, which is not set.
3. **The contact address gets no mail.** The privacy page gives `hello@commanderplugin.com`, but the domain had no MX records on 2027-01-01. The policy asks for verified contact information (3.B). The plugin's support link, GitHub issues, works.

## What Kevin clicks, in order

1. **Ask for Verified status.** Open the [developer portal](https://claude.ai/directory/manage) from the Claude organization that should own the listing for good. On **Submissions**, select **Help and appeals**, then **Request verified**. It needs a paid plan and a proven domain, and a person at Anthropic decides. Anthropic's directory pages do not say how a domain is proven (read 2027-01-01), so follow what the request form asks for. On a Team or Enterprise plan, use an Owner account. Steps 2 to 7 can go ahead while you wait.
2. **Make the contact address work.** In [Cloudflare](https://dash.cloudflare.com), open `commanderplugin.com`, then Email Routing. Turn it on and forward `hello@commanderplugin.com` to an inbox you read. Send it a test message.
3. **Make the token.** Open [new fine-grained token](https://github.com/settings/personal-access-tokens/new). Resource owner: `KevinZai`. Repository access: only `cc-commander-plugin`. Permission: **Contents**, read and write. Generate it and copy it.
4. **Save the token.** Open [new secret](https://github.com/KevinZai/commander/settings/secrets/actions/new) on `KevinZai/commander`. Name: `MIRROR_PUSH_TOKEN`. Paste the token and save.
5. **Publish the mirror.** Merge the pull request that carries this page, so the listing README fix is included. Then open [Publish directory mirror](https://github.com/KevinZai/commander/actions/workflows/publish-directory-mirror.yml), select **Run workflow**, keep branch `main`, and run it. When it is green, [the mirror](https://github.com/KevinZai/cc-commander-plugin) shows the CC Commander README.
6. **Validate.** In the [developer portal](https://claude.ai/directory/manage), select **Submit new**, then **Plugin bundle**. Repository: `KevinZai/cc-commander-plugin`. Leave the plugin path empty. Branch: `main`. Select **Validate**. If it asks, select **Connect GitHub** and use an account that can push to the mirror.
7. **Stop and read the report.** Anything marked **Blocking** or **Will be refused** gets fixed in `KevinZai/commander` first. Then repeat step 5 and select **Re-validate**. **Policy hold** is expected for the hook scripts and the HUD mod.
8. **Go on only once you are Verified.** Check the **Listing details** step, then fill in **Data handling** from the [answers below](#data-handling-answers).
9. **Compliance.** Check that the contact email is one you read, read the [terms](https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms) and the [policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy), and tick the four acknowledgements.
10. **Review and submit.** Choose how new versions arrive and whether passing versions publish by themselves. Select **Submit for review**. A first submission that fails the security scan is rejected.
11. **Publish.** When the version passes, select **Publish** on the plugin's page.
12. **For later releases:** set the [repository variable](https://github.com/KevinZai/commander/settings/variables/actions/new) `DIRECTORY_MIRROR_ENABLED` to `true`. Each green release then updates the mirror. Until then, use step 5.

## Before each release that publishes the listing

```bash
node scripts/build-directory-mirror.js --out <dir>
claude plugin validate <dir> --profile directory --strict
node --test tests/directory-mirror.test.js tests/directory-mirror-privacy.test.js
```

Run the tests with `TMPDIR` set to a path without spaces: the privacy test fails on a path that has one. Then scan `<dir>` for secrets. After publishing, confirm that a clone of the mirror matches the local build (the publisher removes the `.cc-commander-mirror` marker file).

## Decisions behind the listing build

How the build works is in [DIRECTORY.md](../DIRECTORY.md). Why it differs from the GitHub install:

| Official rule (read 2027-01-01) | What the listing does |
|---|---|
| Running npm or PyPI packages is tied to Verified status; pinned `npx` is also listed as held for a reviewer | No MCP server is bundled. `/ccc-connect` offers them as optional setup, without unpinned `npx` server commands |
| A listed plugin loads in Claude Code as `<name>@synced` | Install text says Customize → Plugins and `cc-commander@synced` |
| A credential read from the environment and sent to a server is held for review | Skills that did this are left out; `mcp_url` and `mcp_token` are removed |
| Undisclosed data handling is flagged | Hooks store lengths and labels, not prompt, reply or notification text; the README lists the rest |
| Policy 4.C: no advertising or sponsored content | No affiliate, UTM, sponsor, consulting or course text |
| Policy 2.B: claims must match behavior | Counts come from the built tree; the usage-limit and token claims are gone |
| A plugin with hooks is refused unless the organization is Verified | Hooks stay in, so Verified status comes first (above) |
| A hook that runs a non-shell file is held for a reviewer | Accepted: the hooks are Node.js scripts. The README explains what they do |
| The README should describe everything the plugin runs, sends or fetches | It lists the hooks, the `/ccc-fleet` watcher, the programs that hooks and commands start, and what those programs send |
| Policy 1.E and 1.G: no extra conversation data, no reading of chat history to build profiles | Hooks keep numbers and names. `/ccc-recall`, `/ccc-console` and `/ccc-usage` read past session files on the user's machine, only when run. A reviewer may still question this |

Left out of the listing, still in the GitHub install: `/ccc-yolo-setup`, `/ccc-nightwatch`, `/ccc-hermes`, `/ccc-tuneup`, `/ccc-doc-sync`, `/ccc-ecc`, `/ccc-upgrade` and the release-audit workflow.

A lockfile at the plugin root is the other official route to npm packages. It limits a skill's `allowed-tools` to Read, Grep, Glob and LS, and many Commander skills use Bash, so it is not used.

## Data-handling answers

Keep these identical to the "Data and network" section of [`commander/adapters/directory/README.md`](../../commander/adapters/directory/README.md).

| Question | Answer |
|---|---|
| Reads or stores personal data | On the user's machine only, in `<config dir>/commander/`, `${CLAUDE_PLUGIN_DATA}`, `~/.claude/sessions/` and, with telemetry on, `~/.commander/anon-id`: session records, tool-call counts, skill, agent and team names, timings, token counts, model names, test, lint and audit outcomes, edited file paths, folder names, git branch and commit id, project type, names of changed settings files, prompt length and whether a prompt holds code or a link, notification type and length, skills offered, accepted or declined with scores, permission decisions with tool names, short labels (task titles, task and agent task descriptions, permission request summaries), one-way hashes of agent task text and of a phrase that suggested separate work, program names of denied or queried shell commands, MCP server names, error messages, denial reasons, and what the user asks to save. Not stored by hooks: prompts, Claude's replies, notification text. Four hooks read session transcripts and keep numbers and skill names only: `context-guard.js` (end of the current one, each prompt), `intent-classifier.js` (end of the current one, each turn), `agent-run-logger.js` and `subagent-stop.js` (a finished subagent's, or the session's when it has none). `/ccc-recall`, `/ccc-console` and `/ccc-usage` read past session files when the user runs them. `ccusage`, if installed, reads Claude Code and Codex session logs to work out cost. |
| Sends data to other services | Commander itself: nothing by default. With telemetry turned on: a random install id, event, hook and skill names, suggestion score, tier and choice, event times, timings (including a once-per-install `first_result` event), host app, Commander version, operating system and Node.js version, to `mcp.commanderplugin.com` with `commander-mcp.fly.dev` as backup. With `CCC_CI_TICKER=1`: `gh run list`, through `/bin/sh` and the user's own login. Other programs it starts: `ccusage`, only if the user has installed it, downloads model prices, and its official releases send their own usage ping at most once a day (version, operating system, processor type, command name, random id; nothing from the logs). The activity panel at session start can start it, as can `/ccc-console`, `/ccc-usage`, `/ccc-mission-control` and publishing from `/ccc-safety`. `CCC_OFFLINE=1`, or `"offline": true` in `~/.commander/config.json`, stops both; the `offline` setting does so only for the activity panel at session start, not for those commands. `/ccc-babysit-pr` runs a `python3` script that watches a pull request through `gh`. `codex` and `claude` send the prompt and the files they read to OpenAI and Anthropic, only when a command that uses them runs, never from a hook. Commands such as `/ccc-ship`, `/ccc-deploy` and `/ccc-research` contact GitHub, hosting providers, websites and connected services. Pages go to claude.ai only after the user agrees. |
| Credentials | Hooks read none. `/ccc-connect` helps the user save a key for a service they choose; the user types it in their own terminal. |
| Retention | None on the server. The endpoint adds telemetry to in-memory counters that hold no device id and reset when the process restarts; the rate limiter keeps the install id and batch times in memory for up to an hour (`apps/mcp-server-cloud/src/routes/events.ts`). Local state stays until the user deletes it. |
| Intended for people under 18 | No; a developer tool. |

## Checks

Run on 2027-01-01 against the build from the `v8.4.1` tag.

| Check | Result |
|---|---|
| Version and contents | 8.4.1: 88 skills, 23 agents, hooks in 24 events, 1 HUD mod, no MCP server | <!-- parity-ignore -->
| `claude plugin validate <dir> --profile directory --strict` | Passes on Claude Code 2.1.358. It runs only part of the directory's checks |
| Size limits (50 MiB, 512 files, 256 KiB a text file) | 350 files, 2.4 MB, largest text file under 256 KiB, no symlinks |
| Listing and hook privacy tests | 32 of 32 pass |
| Secret scan (`gitleaks`) | No leaks found |
| `plugin.json`, README, LICENSE, icon | Present |
| Docs, privacy and terms pages | All three load |
| Name | `cc-commander` breaks no published name rule. A look-alike hold is possible (Desktop Commander is already listed). The name is permanent once published |
| Portal Validate, security scan, name availability, Verified status | Not run; portal only |
| Install in a live Claude session, `claude plugin eval` | Not run on the listing build. 14 eval cases exist under `commander/cowork-plugin/evals/`; a run spends model usage |
| Screenshots | The listing README has none |

Review time is not fixed. The directory has no paid listing or revenue share; see [revenue.md](revenue.md).

## License note for the reviewer

The plugin is plain MIT. The Commons Clause in the repository covers four CLI files that are not in the listing (see [LICENSE-INTELLIGENCE.md](../LICENSE-INTELLIGENCE.md)).

Sources: [Publish and distribute a plugin](https://code.claude.com/docs/en/plugins/publish), [pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist), [Submit your plugin](https://claude.com/docs/plugins/submit), [Publish to the directory](https://claude.com/docs/directory/publish), [Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy).
