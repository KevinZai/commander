# CC Commander

CC Commander gives Claude a guided way to plan, build, review and ship software. You pick from short menus, specialist agents do the work, and a separate agent checks the result before anything is called done.

Independent project, not affiliated with or endorsed by Anthropic.

## Install

1. In the Claude desktop app or on claude.ai, open **Customize → Plugins**.
2. Search for `cc-commander` and click **Add**.
3. Start a new session. In Claude Code the plugin loads as `cc-commander@synced`.

It works in Claude Code and in Cowork in the Claude desktop app. The Commander HUD (a status band above the prompt) works in Claude Code only.

## Start here

Type `/ccc-start`. It asks one question and gives you one finished result: a health check of your project, or a plan for something new.

Then try:

```
/ccc what should I do first in this project?
/ccc-plan turn this idea into a plan with acceptance criteria
/ccc-review review this branch before I open the pull request
/ccc-xray score the health of this repo
```

New to Claude Code? `/ccc-beginner` teaches it in six short steps.

## What's inside

| Part | What it does |
|---|---|
| {{skills}} skills | `/ccc-*` workflows. Claude loads most of them only when you ask for them |
| {{agents}} agents | Specialists: architect, builder, reviewers, debugger, verifier and more |
| {{hooks}} lifecycle hooks | Small local scripts that suggest a next step and guard risky actions (below) |
| {{workflows}} workflows | Multi-agent runs such as a repo audit or a deep branch review, `/cc-commander:<name>` |
| Commander HUD | A read-only status band. `/ccc-hud` turns it on or off |

No MCP server is bundled. `/ccc-connect` helps you add the ones you choose.

## What the hooks do

Every hook is a readable Node.js script in `hooks/`. They run on your machine and install nothing.

- **Suggest:** match your prompt to a skill and offer a next step.
- **Show:** once you have some activity, a new session asks Claude to show your local activity panel in the chat. `CCC_NO_AUTOCONSOLE=1` turns this off.
- **Guard:** ask or refuse before force-pushes, before config files are weakened, and when a secret appears in a command or file.
- **Record:** keep local logs of agent runs, tasks and tool counts, so `/ccc-console`, `/ccc-resume-session` and the HUD have something to show.

Programs they start, all on your machine: `git`, to read the branch and whether files changed; `gh`, only with `CCC_CI_TICKER=1`; and `ccc checkin`, only if you have the separate `ccc` command and ask about a fleet.

The first time you run `/ccc-fleet` in a session, a small watcher (`monitors/fleet-watch.mjs`) starts and runs until the session ends. It reads the run's local status files and tells Claude when a worker finishes or fails. It writes nothing and sends nothing.

To turn every hook off, set `"disableAllHooks": true` in your Claude Code settings.

## Data and network

**Stored on your machine only**, in `<Claude config folder>/commander/` (`~/.claude/commander/` by default), the plugin's data folder, `~/.claude/sessions/` (a small marker file when the context is almost full, and sessions you save) and, once you turn telemetry on, `~/.commander/anon-id` (the random install id):

- session records, tool-call counts, skill, agent and team names, timings, token counts, model names, and whether test, lint and audit commands passed
- paths of files you edited, working folder names, the git branch and commit id, and the kind of project (for example Node.js), and the names of settings files that changed
- the length of each prompt, and whether it holds code or a link; the type and length of each notification
- which skills were offered, accepted or declined, with scores, and permission decisions with the tool name
- short labels: task titles, task and agent task descriptions and permission request summaries, up to 200 characters, with key-shaped text removed
- one-way hashes: of the text of agent tasks, and of a phrase in your prompt that suggested separate work, so the same suggestion is not repeated
- for a shell command that was denied or that you were asked about: the program name only, such as `git`
- names of MCP servers that asked for input or had a call denied
- error messages from failed tool calls and failed requests, and the reason a permission was denied
- notes, plans and sessions you ask Commander to save

Commander's hooks do not store your prompts, Claude's replies or the text of notifications.

**Read, not copied:** four hooks read session transcripts on your machine. `context-guard.js` reads the end of the current one on each prompt to estimate how full the context is. `intent-classifier.js` reads the end of it when Claude finishes a turn, to see which skill ran and whether to offer a next step. `agent-run-logger.js` and `subagent-stop.js` read a finished subagent's transcript (or the session's, when the subagent has none) to add up its tokens. They keep numbers and skill names, not the text. `/ccc-recall`, `/ccc-console` and `/ccc-usage` read past session files when you run them.

**Sent anywhere:** nothing by default. Two switches are off until you turn them on:

| Switch | What it sends |
|---|---|
| `telemetry` setting, or `CCC_TELEMETRY=1` | To `mcp.commanderplugin.com` (backup `commander-mcp.fly.dev`): a random install id, event, hook and skill names, suggestion score, tier and whether you took it, the time of each event, timings, host app, Commander version, operating system and Node.js version. The server adds up counts in memory and discards the events |
| `CCC_CI_TICKER=1` | Runs `gh run list` with your own GitHub login to show the latest CI result |

`CCC_OFFLINE=1`, or the `offline` setting, blocks both.

**Credentials:** hooks do not read your credentials. `/ccc-connect` can help you add a service that needs a key: you type the key in your own terminal, and it is saved in a file that only your account can read.

**Settings:** `claude plugin configure cc-commander` sets `telemetry`, `offline` and `cost_ceiling` (an optional limit on tool calls per session).

Privacy policy: [commanderplugin.com/privacy](https://commanderplugin.com/privacy)

## Help

- `/ccc-doctor` checks the install and prints a report you can paste into an issue.
- Report bugs in [GitHub issues](https://github.com/KevinZai/commander/issues).
- Documentation: [docs.commanderplugin.com](https://docs.commanderplugin.com)

## License

MIT. By [Kevin Zicherman](https://kevinz.ai). Source: [github.com/KevinZai/commander](https://github.com/KevinZai/commander)
