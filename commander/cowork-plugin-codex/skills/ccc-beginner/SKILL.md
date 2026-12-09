---
name: ccc-beginner
description: "Beginner mode: a six-step wizard that teaches Claude Code by doing it with you: install, CLAUDE.md, MCP tools, a skill, agents and a scheduled run, each linked to a free ReadyIQ lesson. Use when someone is new to Claude or asks how to use it."
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Skill
  - AskUserQuestion
argument-hint: "[1-6 | status | reset]"
disable-model-invocation: true
---

# $ccc-beginner — build your first agent in six steps

**CC Commander** · $ccc-beginner · beginner mode: learn Claude Code by building a working agent, one step at a time.

This is a separate mode for people who have never used Claude Code. It does not replace `$ccc-start`, which stays the fast first-run path for developers. Speak in plain English, one idea at a time, no jargon without a one-line definition. Every step ends with something the person made, not something they read.

On Codex, AskUserQuestion becomes a plain-text question with the same options and skills are invoked as `$ccc-<name>`. Scripts use `${CLAUDE_PLUGIN_ROOT}`; in a repo checkout use `commander/cowork-plugin/scripts/…`.

## When to use / when not to

- Use when someone is new to Claude or Claude Code, asks "how do I use this", or wants to build a first agent without writing code.
- Use `$ccc-start` for a developer's first run in a repository, `$ccc-onboard` for a contributor joining a repo, and `$ccc-learn` to explore Commander's skill domains.

## Rules for every step

- Ask before writing any file in the home folder. Show the exact text first, then write only after a "Yes" on the picker.
- Never overwrite an existing `~/.claude/CLAUDE.md`, skill or agent. Add to it, or pick a new name.
- Never put a password, API key or token in CLAUDE.md, a skill or an agent, and never ask the person to paste one into the chat. Sign-ins happen in the browser window the tool opens; for a tool that needs a key, ask the person to type `$ccc-connect` (it is not invocable from here).
- One AskUserQuestion per decision, at most four options, with the recommended option first.
- Each step teaches in at most three short sentences, then does the work together, then links to the ReadyIQ lesson for anyone who wants the longer version.

## ReadyIQ lessons

Each step links to a free lesson in the ReadyIQ Claude Code course. These are links for the person to open; the skill never fetches them.

| Step | Lesson |
|---|---|
| 1 | https://www.readyiq.ai/learn/modules/claude-code/setup |
| 2 | https://www.readyiq.ai/learn/modules/claude-code/best-practices |
| 3 | https://www.readyiq.ai/learn/modules/claude-code-mastery/mcp-servers |
| 4 | https://www.readyiq.ai/learn/modules/claude-code/skills |
| 5 | https://www.readyiq.ai/learn/modules/claude-code/agents |
| 6 | https://www.readyiq.ai/learn/modules/claude-code/advanced-patterns (general patterns; there is no scheduling lesson yet, so say so when sharing it) |
| Certificate | https://www.readyiq.ai/learn/certificate/claude-code |
| Done-for-you | https://www.readyiq.ai/book |

## What happens

### 1. Arguments and progress (one Bash call)

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/beginner.mjs" status
```

It prints JSON: `steps[]` (each with `n`, `title`, `done`, `seen`, `detail`) and `next`. `seen: true` means the machine already shows the step's result (for example a skill exists in `~/.claude/skills`). If `node` fails, start at step 1 and keep progress in the conversation.

- `status` → show the progress card (below) and stop.
- `reset` → run `node "${CLAUDE_PLUGIN_ROOT}/scripts/beginner.mjs" reset`. Say progress is cleared only if it exits 0 with `"ok":true`; otherwise show its `error` and say progress was kept. Then stop.
- `1`–`6` → jump to that step.
- No argument → show the progress card, then go to step `next` (or the finale when every step is done).

Progress card:

```markdown
**Beginner mode** · <completed>/6 done
✅ 1 Install Claude Code
▶️ 2 Build your context  ← next
○ 3 Connect your tools
○ 4 Build a skill
○ 5 Build agents
○ 6 Run on autopilot
```

When a later step shows `seen: true` but is not done, add "(looks like you already have one)" and offer to mark it done instead of redoing it.

After each step, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/beginner.mjs" done <n>`, show one line ("Step n done. <what they now have>."), and ask one AskUserQuestion (header "Next"): **Next step (Recommended)** · **Read the lesson** (print the step's link from the ReadyIQ table) · **Stop here** (say `$ccc-beginner` picks up where they left off).

### Step 1 · Install Claude Code

Teach: Claude Code is Claude that can read your files, run commands and use your apps. It comes as a terminal app, a desktop app and a VS Code extension; all share one login.

Do: if `detail` from status shows a Claude Code version, the CLI is installed; show it. If it shows none (for example when this wizard runs inside Codex), ask (header "Have it?"): **I use the Claude Desktop app** · **I use the Claude Code extension in VS Code** · **Not yet**, and on **Not yet** treat "Keep what I have" as unavailable. Mark step 1 done only after a detected CLI, a confirmed Claude Desktop app, or a confirmed Claude Code extension in VS Code (VS Code alone does not count). Offer the surfaces they do not have yet, as one picker (header "Surface"): **Keep what I have (Recommended)** · **Terminal** · **Desktop app** · **VS Code**.

- Terminal: `curl -fsSL https://claude.ai/install.sh | bash` on macOS or Linux; on Windows PowerShell, `irm https://claude.ai/install.ps1 | iex` (other options on https://code.claude.com/docs/en/setup). Print the command for them to run; do not run an installer yourself.
- Desktop app: https://claude.ai/download
- VS Code: search "Claude Code" in the Extensions panel.

### Step 2 · Build your context (CLAUDE.md)

Teach: `~/.claude/CLAUDE.md` loads at the start of every session, in every folder. It holds who you are and every lesson Claude learns, so you stop repeating yourself.

Do: interview them one question at a time, four questions, each as a short free-text prompt (offer an example answer):

1. **Role:** what you do and who you do it for.
2. **Voice:** how you like answers written (short? friendly? formal?), and words you never want used.
3. **Rules:** defaults Claude should always follow (time zone, currency, tools you use, what needs your OK first).
4. **Lessons:** start empty; explain that when they correct Claude, Claude adds the fix here.

Draft:

```markdown
## Role
…
## Voice
…
## Rules
…
## Lessons
- (Claude adds corrections here)
```

Show the draft, then ask (header "Save"): **Save it (Recommended)** · **Change something** · **Skip**. If the file exists, read it and append only the missing sections. Afterward, tell them `/memory` shows the memory files Claude loaded so they can see it working.

### Step 3 · Connect your tools (MCP)

Teach: an agent is only as useful as what it can reach. MCP is the plug that lets Claude act inside apps like Gmail, Google Drive, Notion, Slack or HubSpot.

Do: ask (header "Workflow") which job they want help with first: **Email and calendar** · **Docs and notes** · **Sales and CRM** · **Something else**. Recommend the two or three servers that job needs. On claude.ai and the Desktop app, many apps are one click in Settings → Connectors; prefer that path and say so. For the terminal, add each with `claude mcp add --scope user` (so it works in every folder) only after a "Yes", prefer servers that sign in through the browser over ones that need a pasted key, then tell them to restart Claude Code (or open `/mcp`) so the new tool loads, run one harmless read action per tool (list, search) to prove it works, and list which ones still need a browser sign-in. For a guided picker with more services, offer `$ccc-connect`.

### Step 4 · Build a skill

Teach: a skill is a saved workflow you start with one slash command, so you never retype a 200-word prompt.

Do: ask what they do every week that takes a long prompt (or reuse the step 3 job). Do it once together, live. Then turn it into `~/.claude/skills/<name>/SKILL.md` with a `name`, a one-line `description` that says when to use it, the inputs it needs, the steps, and the output. Ask anything unclear first. Show the file, save it after a "Yes", then tell them to type `/<name>` to run it.

### Step 5 · Build agents

Teach: an agent is one file with one job. A good team: a strategist (Opus) that thinks, a builder (Sonnet) that does the work, and a reviewer that scores the result. Agents don't call each other; your skill runs them in order.

Do: take the step 4 workflow and create three subagents in `~/.claude/agents/`: `<name>-strategist.md` (`model: opus`), `<name>-builder.md` (`model: sonnet`) and `<name>-reviewer.md` (`model: opus`), whose instructions score the work out of 100 and list fixes when the score is under 95. Each file has frontmatter `name`, `description` and `model`, then a short system prompt. Then add the loop to the step 4 skill (after a "Yes"): use the strategist, then the builder, then the reviewer, and send the reviewer's fixes back to the builder until the score is 95 or more (at most three rounds). Show every file, save after a "Yes", and explain `/agents` lists them.

### Step 6 · Run on autopilot

Teach: a scheduled task runs your skill on a timer without you typing anything. A local task in the Claude Desktop app runs on this computer, so it can use the skill, agents and tools you just made, but only while the app is open and the computer is awake. A cloud task runs in Anthropic's cloud even with your laptop closed, but it can't see anything in `~/.claude`: the skill must be committed to a GitHub repository, and its tools must be claude.ai connectors.

Do: ask (header "Where"): **This computer (Recommended)** · **Anthropic's cloud** · **Skip for now**.

- **This computer:** in the Claude Desktop app, open Scheduled tasks, add a task with "Only on this computer", pick a folder, set the prompt to `/<skill>` and the time (for example Weekdays at 8am). Walk them through it; the app does the scheduling. If they only use the terminal, offer `$ccc-loop` for a loop while a session stays open.
- **Anthropic's cloud:** needs a Pro, Max, Team or Enterprise plan and a claude.ai login. First copy the skill and agents into a repository they choose (`.claude/skills/<skill>/SKILL.md`, `.claude/agents/`), after a "Yes", and have them commit and push it; check the tools it uses are connected under claude.ai Settings → Connectors. Then ask (header "When"): **Every weekday at 8am (Recommended)** · **Every Monday** · **Pick a time**, and where the result goes. Write the exact command for them to confirm, for example:

```text
/schedule Run /<skill> in <owner>/<repo> every weekday at 8am. Post the result to Slack and message me only if something fails.
```

Creating a schedule is the person's call. Ask (header "Schedule"): **Create it (Recommended)** · **I'll paste it later**. Run it only on **Create it**; otherwise leave the command for them to paste. Mention that claude.ai/code/routines lists cloud schedules.

Either way, before marking step 6 done (never on **Skip for now** or **I'll paste it later**; those leave it open), run the task once now (Desktop "Run now", or the cloud task's run button) and check it finished. If it failed, fix it together or keep the step open.

### Finale

When all six are done, show the full progress card, then:

```markdown
You built a working agent: context, tools, a skill, a team and a schedule.

- Take the free ReadyIQ Claude Code course and get your certificate (a free ReadyIQ sign-in is needed): <Certificate link>
- Want this built for your business? ReadyIQ maps your processes and runs the agents for you: <Done-for-you link>
```

Use the Certificate and Done-for-you links from the ReadyIQ table. Then offer `/ccc` for the main Commander menu.

## Done when

- Every completed step left a real result: a saved file, a connected tool or a schedule that ran once successfully. If they skip scheduling or keep the command to paste later, step 6 stays open.
- Nothing in the home folder was written or changed without a "Yes" on a picker.
- Progress is saved, so `$ccc-beginner` resumes at the next step.

---

> ⚙️ **Fable contract:** plan before build · verifier ≠ worker · prove before alarm · loops need gates · leave durable state — `rules/fable-method.md`

> (On Codex, present these options as a numbered list and ask the user to reply with a number — AskUserQuestion is Claude-only.)
