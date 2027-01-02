# Changelog

## [Unreleased]

### Changed
- **The plugin directory submission page is current for 8.4.1.** It has the new check results and the exact clicks in order, and names what blocks submission: the directory refuses a plugin with hooks unless the organization is Verified. The listing README now also names the local programs the hooks start and the `/ccc-fleet` watcher. Nothing is submitted yet.
- **The directory listing README says what outside programs send.** `ccusage`, when installed, downloads model prices and can send its own usage ping, and the activity panel can start it at session start. The README now says so, names `codex`, `claude` and `/bin/sh`, and drops a marker file that 8.4.1 stopped writing.

### Fixed
- **`/ccc-console --no-recompute` no longer starts `ccusage`.** The Mission Control part started it anyway. It now shows the stored costs, as the Usage tab does, and writes nothing.
- **The `offline` setting now reaches the activity panel at session start.** The panel's command gets a new `--offline` flag, so `ccusage` uses its cached prices. Commands such as `/ccc-console` and `/ccc-usage` still need `CCC_OFFLINE=1` or `"offline": true` in `~/.commander/config.json`. The listing README and submission page say so, and now name `python3`, which `/ccc-babysit-pr` uses.
- **`sprint-contract.mjs new` refuses invalid input, as `from-plan` does.** It used to write the contract even when a criterion was too short, moving a good one to the archive, and it turned an empty check (`text :: `) or a criterion over two lines into a manual criterion. Now it writes nothing, names each bad criterion and exits 1. A criterion with no `::` is still a manual one. `/ccc-build` says what to do when it refuses.
- **A title or source over two lines can no longer fake a contract's status (CC-2283).** A line break in `--title` or `--source` put a second line above the real `Status: open`, and the contract then read as verified. `sprint-contract.mjs new` now refuses such a value and writes nothing, and a contract is always written with its title and source on one line each, so a plan heading cannot do it either.
- **A criterion with `::` twice keeps its whole check.** `new` cut the check command at a second ` :: ` and dropped the rest without a word. Only the first ` :: ` splits now.
- **A criterion split by a Unicode line or paragraph separator is named in the refusal.** `new` refused it as having no acceptance criteria; it now says the criterion text must be one line.
- **The `ccc-plan-contract` eval no longer credits a contract made from invalid input.** It grades the contract file and the script's own answers, not how the call was typed.
- **Hosted session diagnostics report a failed run even when you filter by category.** The response also keeps server exception details private.
- **Hosted `commander_session_diagnose` tells you to run `/ccc-doctor` on your own machine.** It failed on every call, because the server image does not include the doctor. The server cannot see your setup, so it now says that no checks were run and gives the commands. A server run from a checkout still runs the checks, and writes the cause of a failed run to its log.
- **Hosted `commander_tasks_push` no longer says it created a task.** It saved nothing, here or in Linear. Its result, its description and the `commander_plan_integrate` message now say so, and no longer promise setup help or Linear issues. Its tests now run with the hosted server's suite.
- **Resuming or completing a session checks its saved record first.** A malformed record, one saved under another session's ID, or an ID that looks like a path is now treated as not found, as the session list already did.
- **Cancelling an async dispatch stops its retries.** `dispatchAsync` kept retrying after its cancel signal fired. Nothing in Commander passes that signal yet, so this affects only code that calls it directly.

## [8.4.1] - 2027-01-01

A fix release. No skill, agent or hook was added or removed.

### Changed
- **No more tool-call budget messages you did not ask for (CC-2279).** Commander showed a message on every tool call past 700, and another past 1,000, with no way to turn it off. Both are gone. Calls are still counted, and a ceiling you set (`CCC_COST_CEILING`, the `cost_ceiling` option or `costCeiling`) still warns once, then blocks.
- **The vendored gstack moves to v1.116.0.0, and the build pipeline no longer offers gstack skills that do not exist.** gstack removed its `/qa` skill, so the test step now uses the next tool available; its shipping skill is listed under its real name, `/gstack-ship`. Each gstack skill is offered only when it is installed, under the name it has there (`/office-hours` or `/gstack-office-hours`), and a `review` skill of your own no longer counts as gstack when no other plain-named gstack skill is installed. `/ccc-qa` is unchanged. A test now fails when a listed gstack skill is missing from the pinned copy.
- **Dependency updates.** `minimatch` 11.0.31 in the root development dependencies and in the site, and newer pins for seven vendored packages: `acpx`, `claude-code-best-practice`, `compound-engineering`, `everything-claude-code`, `graphify`, `mattpocock-skills` and `repomix`.

### Removed
- **The internal `marketing/` folder is no longer tracked.** Its 21 files (17.5 MB, mostly launch screenshots) were public although `.gitignore` says never to push them, and nothing used them; old copies stay in git history.

### Fixed
- **The 95% context message no longer claims your work was saved (CC-2285).** It said the state was written for `/ccc-resume-session`, but the file held only a time stamp and that skill cannot read it. It now tells you to run `/ccc-save-session` or `/ccc-handoff`, and writes no file.
- **`/ccc-doctor` and `/ccc-update` find the plugin when `CLAUDE_CONFIG_DIR` is set.** They looked only in `~/.claude`. The repair commands the doctor prints use the same folder.
- **The doctor describes the secret guard correctly.** With a missing or broken patterns file the guard blocks the calls it scans; the doctor said it let them all through. It also names an allowlist that is not a list.
- **`ccc doctor --auth` runs the sign-in checks.** It ran the normal doctor. It also reports 1Password as signed in only when `op whoami` works, and no longer mentions a `--fix` option that does not exist.
- **`install.sh --verify` no longer calls a valid `settings.json` invalid when `python3` is missing or broken.**
- **The plugin schema test checks the hook script paths.** It found none in quoted commands, so it passed without looking.
- **The plugin has one display name, "Commander", on Claude and Codex (CC-2282).** The Codex plugin showed "CC Commander".
- **The plugin README lists both `SubagentStart` handlers (CC-2282).** It left out `subagent-skill-router`, so its rows added up to 42, not 43. A test now compares the table with `hooks.json`.
- **The build pipeline offers Superpowers skills by their real names.** It listed `/plan`, `/tdd`, `/code-review` and `/verify`, which Superpowers does not ship, so an installed Superpowers was missed and your own skill with one of those names counted as it. It now lists `/writing-plans`, `/test-driven-development`, `/requesting-code-review` and `/verification-before-completion`, and a test checks them against the pinned copy.
- **Two plugin evals grade what the sprint-contract script did, not how the call was typed (CC-2283).** `ccc-build` and `ccc-plan-contract` missed a correct call through a quoted path or a shell variable. They now check the script's answer and the contract file it wrote.

## [8.4.0] - 2026-12-26

A new skill, `/ccc-consensus`, and safer plans in `/ccc-plan`. Most of the fixes are for the hosted server, whose billing stays off.

### Added
- **`/ccc-consensus`: models from two providers judge one major decision before you commit.** Opus, Fable and GPT-6.3 Astra each decide alone, a separate chair checks every objection against the evidence, and in a standard run every seat confirms or contests the fixes (quick mode skips that round). The outcome comes from open objections, never a vote, and a missing seat or answer, or any call that was not clean the first time, never counts as agreement. Claude may offer it before you approve a plan or choice that is hard to undo (`/ccc-plan` does), and never starts it unasked. Seats can read files and search the web, but not change files or send messages; what they read and search goes to their provider, and you are told so before a run. The engine, `scripts/consensus.mjs`, has no dependencies and also runs outside Claude Code: `node consensus.mjs brief.json`. No test shows yet that a panel beats one strong model on real decisions; the method page says so.

### Changed
- **Security patches for development dependencies.** `semver` 7.8.6, `fflate` 0.7.5 in the site, and overrides that give the coverage tool's `glob` and `minimatch` patched versions. `npm audit` and `pnpm audit` report nothing at moderate or above.
- **The Anthropic directory build is a trimmed version made for review (CC-2270).** `scripts/build-directory-mirror.js` now leaves out the bundled `npx` servers, seven skills and the promotion, uses its own README, `/ccc-doctor` and `/ccc-update`, and stores labels instead of prompt, reply or notification text in hook logs. New tests run every hook of that build, with prompts that make hooks react to their wording. Nothing is submitted yet, and the GitHub install does not change.
- **Contributor agent instructions are shorter and shared.** `AGENTS.md` now holds the instructions for every coding agent, and `CLAUDE.md` imports it and adds only Claude Code notes. Codex CLI details are read from `docs/reference/platform-facts-2026-10.md` instead of a copy. No product change.
- **Unattended sessions in `ask` mode check their skill list too.** With `CCC_HEADLESS=1` or under CI, a work request that matched no skill by keyword got no hint. It now gets one line: load a `/ccc-*` skill that clearly fits, say which and why, and don't ask. The line names the visible side-effect skills (such as `/ccc-fleet` and `/ccc-makeover`) and, in Claude Code, the bundled workflows (such as `/commander:ccc-migrate`), which start groups of agents, as ones never to load, along with any that deploy, push, publish, send messages or write to a tracker, and says to skip and report steps that need approval. Attended sessions are unchanged.

### Fixed
- **The hosted server no longer asks for a survey that cannot be answered.** With the `surveys` table in place, every 20th call of any plan was refused until a survey was answered. No page takes surveys and nothing records them, and a refused call did not count, so the user stayed blocked until the next month. The gate is now off unless `SURVEY_GATE_ENABLED=1` and `SURVEY_URL` are both set, and links to the missing page are gone.
- **License keys for the hosted server can be revoked, and only HS256 signatures are accepted (CC-2199).** Raising `key_version` on a user refuses every key issued before. This needs migration 005, which is not applied by a merge or deploy; without it, keys work as before.
- **`get_effective_cap` and `increment_usage` are server-only in the repo's SQL (CC-2199).** Anyone with the project's public key could call them for any user id. An existing database changes only when migration 005 is run on it.
- **A configured MCP server that does not answer is no longer silent in the skill browser's opt-in lookup.** `mcp-passthrough` has a new `callWithSource()`, which says whether the server or the local fallback answered, and why. `call()` works as before.
- **`docs/stats.json` no longer reports 0 weekly installs as a measurement.** The hosted server discards opt-in events, so the daily refresh has nothing to count. The file now says `available: false` with the reason, and `weekly_active_installs` is null.
- **The site's creator click route no longer logs a visitor's IP address, browser or referrer, and creator signup is closed by default.** Neither clicks nor signups were stored, so signup now answers 503 unless `CREATOR_PROGRAM_ENABLED=1`.
- **The creators table is no longer publicly readable (CC-2203).** `creators-schema.sql` gave everyone read access to `public.creators`, including email, affiliate id and commission totals. It now drops that policy and revokes public access, and a test scans the repo's SQL for a policy or grant that opens the table again. An existing database is closed only when the SQL is run on it.
- **The Stripe webhook acknowledges a purchase only once it is applied (CC-2200).** A failed database write, or a Pro subscription or paid Founders checkout that matches no user, now answers 500 so that Stripe retries it. Once a subscription's user is known, late and repeated events give the same tier as in-order delivery, except when opposite changes share the same second. Prices no longer sold can stay valid through `CCC_STRIPE_PRICE_PRO_RETIRED`. A purchase goes to the account it names, never to one matched by email. A subscription event with no account in its metadata waits for its checkout. Subscription events need migration `003_stripe_subscriptions.sql`, which is not applied; until it is, they answer 500 and write nothing. The webhook stays off by default.
- **Founders is granted only on a paid checkout, and no subscription event removes it (CC-2201).** Starting a subscription used to turn Founders into Pro, and cancelling it then left the owner on Free.
- **The site's checkout route is off by default and no longer takes a price from the caller (CC-2202).** It needs `CCC_CHECKOUT_ENABLED=1`, a signed-in user with a linked CC Commander account and one of two Pro plans. No account link exists yet, so it refuses every request even when enabled. The page it returns to, `/thank-you`, now exists.
- **An OAuth token no longer opens an account by email (CC-2205).** `/mcp` accepts a token only when its issuer and subject are stored as a link to the account. The links need migration `004_oauth_identities.sql`, which is not applied; until it is, every OAuth token is refused. OAuth stays off by default and license keys work as before.
- **Docs site: wrong commands, counts and settings corrected (CC-2271).** About 40 pages were corrected against the 8.3.1 plugin and CLI code.
- **`/ccc-plan` no longer changes acceptance criteria you approved.** The criteria are now checked before you approve the plan (`sprint-contract.mjs check-plan`, which writes nothing). If one still has to change afterwards, you see the old and new text and decide. An invalid plan also no longer replaces a valid `tasks/sprint-contract.md`.
- **Blog and creator preview images in `site/` render again.** Their routes read the page address before it was available, so the blog image answered 500.
- **The guide's PDF script works again**, and links in the PDF open the live site.
- **The test suite gives the same result inside a budgeted session.** A `CCC_COST_CEILING` set in the shell made the guard hooks refuse calls under test.

## [8.3.1] - 2026-12-23

Fixes only. The Desktop plugin's skills, agents and hooks are the same as in 8.3.0.

### Fixed
- **The docs FAQ page builds again, and old docs addresses redirect.** A quoted question title used `\"`, which MDX rejects, so Mintlify skipped the page. The 19 page addresses that stopped working when the docs site moved to `mintlify-docs/` now redirect to the matching or closest page.
- **The database migration no longer lets users change their own tier (CC-2204).** `20260417000000_beta_v4.sql` created `users_update_own`, which let a signed-in user write their own `tier` and `license_key`. It is removed, and a test scans the SQL under `supabase/` and the cloud server's `src/db/` for policies that would let users write `users`. The test does not cover views or functions. Databases that already ran the old file are not changed by this.
- **The hosted `commander_install_skill` and `commander_compatibility_check` find catalog skills (CC-2206).** In the container image both looked for the catalog outside the bundle and answered "not found". They now read the bundled copy. The image also carries the licence and notice files that cover the bundled skills, and its build fails unless get, invoke, install and the compatibility check work on a known skill. `commander_install_skill` no longer returns a command for a catalog entry that is not a skill folder, such as an agent.
- **A split-mode task is no longer lost when a pane closes during launch (CC-2268).** If the last tmux pane closed between counting the panes and opening the new one, the launch failed without starting the task. It now counts again and retries, three attempts in all, only when tmux says the pane is gone and has not already opened the new one.
- **The weekly discovery scan stops opening near-identical issues (CC-2269).** It now leaves out repos Commander already uses, removed or turned down (`commander/ingestion/reviewed-repos.json`), and updates one open issue instead of opening a new one each week. Tooling only; no product change.
- **The interactive menu shows the right vendor count.** It counted `vendor/LICENSE` as a vendor and showed 17 instead of 16. It now uses the same count as `ccc --status` (`countVendors` in `commander/vendor-scanner.js`).
- **The licence gate looks inside vendor subfolders.** `audit-licenses.js --check` read one licence file at the top of each vendor and did not fail on it, so `rtk`'s Business Source folders passed. It now reads every licence file in each checked-out vendor and fails on Business Source, EPL, GPL, AGPL, LGPL or MPL terms. It names vendors that are not checked out, because it cannot scan those.

## [8.3.0] - 2026-12-22

### Added
- **Docs: Commander pairs with Anthropic's `claude-code-setup` (CC-2208).** The README, `/ccc-start` and `/ccc-onboard` say when to use each, and `docs/compat/claude-code-setup.md` compares them.
- **Full local gate `scripts/cp-gate.sh` and `paseo.json` (CP-GIT-007).** `scripts/cp-gate.sh` runs `scripts/release-gate.js --require-plugin-validate`, the checks only `ci.yml` runs (shell and JS syntax, JSON, Code Mode smoke, secret and PII scans of tracked files, skill structure, `release.json`) and the `apps/mcp-server-cloud` typecheck, tests and build; it reports every step as PASS or FAIL and exits nonzero if any failed. Because the repo now tracks the script, the control plane's pre-push refuses a push without a green `cp-gate-run` receipt for that commit. `paseo.json` installs both lockfiles in a new worktree (falling back to a temp npm cache when the default one is unusable, e.g. a dangling `~/.npm` symlink) and runs the gate as its `test` script. The secret and PII scans pass only when `git grep` finds nothing (exit 1); a match or a scan that could not run fails, and they print file names, never the matched text (`tests/cp-gate.test.js`). The step functions live in `scripts/cp-gate-lib.sh`, which defines functions only, so no environment setting can make the gate exit before its steps. Tooling only; no product change.

### Changed
- **Contributor agent setup.** `CLAUDE.md` and `AGENTS.md` keep only what the code does not show, each rule with its reason. New `scripts/check.sh` runs lint, the tests and every count, contract and registry check in one command; a Stop hook (`.claude/hooks/on-stop.sh`) reruns it at the end of cloud sessions and lets Claude stop on the 3rd failed check in a row, with only a fail counter, private to you and to this project, and it lets Claude stop on any unsafe or unknown state (the canonical hook shared across repos; `scripts/check.sh` runs `.claude/hooks/tests/stop-hook-test.sh`); a `verify` skill and `REVIEW.md` describe how to exercise and review a change. Both rule files also carry working rules for Claude Opus 5.6: test once, stay in scope, and think independently. No product behavior changes.
- **Vendor packages updated.** Eleven moved in #384. `oh-my-claudecode`, `everything-claude-code` and `gstack` follow after a licence review: the changes add MIT notices, plus a notice in `oh-my-claudecode` for `elkjs` (EPL-2.0), whose code is not in the pinned commit.
- **Prompts follow Anthropic's Opus 5.6 and Sonnet 5.6 guidance.** `docs/PROMPT-STANDARD.md` gains rules 11 to 19 from Anthropic's posts of 2026-12-16 and 2026-12-21 and the 5.6 prompting guides: say how much to test, start at `medium` effort, treat another agent's finding as a claim to check, state the scope, update on events instead of step counts, cap fix rounds. The plugin rules, the reviewer and designer agents and nine skills were edited to match. The effect on model behavior has not been measured.
- **CLAUDE.md text that Commander writes is shorter.** `CLAUDE.md.template` goes from 155 lines to 53. The template, `/ccc-adopt`, `/ccc-claudemd`, `/ccc-init`, `/ccc-refresh` and the toolkit skills that write or audit a CLAUDE.md now keep only what Claude cannot see from the code. They no longer add stack lists or directory maps, and a refresh lists missing template sections instead of adding them. A refresh can now propose removing a section an older template wrote: it prints the exact text first, keeps lines the user added, and backs up a file that is untracked or has uncommitted changes.
- **`builder` and `reviewer` agents run at `medium` effort on Claude.** Anthropic suggests `medium` as the start for Opus 5.6. In 50 test runs (25 per level, six JavaScript tasks: three reviews with planted bugs, one review of a correct change, two builds with hidden tests) both levels got the same top score on every task, and `medium` cost 12 to 25% less. That shows no loss on tasks of this size; harder ones may differ. The other agents keep their level because they were not tested, and the Codex versions of both stay at `high`.
- **Cloud MCP server dependencies.** `hono` moves to 4.13.28 and `semver` to 7.8.6 (#391, #370).

### Fixed
- **`ccc --status` counts registered vendors only.** A removed vendor's leftover folder, such as `vendor/rtk` after an update, no longer adds to the count.
- **`/ccc-tuneup` no longer recommends `MAX_THINKING_TOKENS=10000`.** Current Claude models use adaptive reasoning, where that budget has no effect; the probe now flags a leftover value. The effort row now reads the levels saved per model in `modelSettings` and suggests `/effort medium` for one saved at `xhigh`, because Claude Code ignores a top-level `effortLevel` in user settings for current models. `/ccc-settings` points to `/effort` for the same reason instead of writing that key.
- **`hooks/claude-md-staleness.js` checks real problems.** It looked for sections no current template has and suggested a command that does not exist. It now reports a missing or unreadable user-level file, more than 200 lines, or 30 days without a change, and reads `CLAUDE_CONFIG_DIR`. The hook is still not registered by default.
- **Weekly vendor update works without the blocked setting.** The organization does not let GitHub Actions open pull requests, so each run failed. It now pushes one rolling branch and keeps one issue with the report and a link that opens the pull request.
- **`/ccc-doctor` checks the effort level Claude Code uses.** It reported a top-level `effortLevel` in user settings as fine, although current models ignore that key. It now reads the level `/effort` saves per model and warns about a leftover top-level key. `/ccc-tuneup` reports the leftover key also when a model is saved at `xhigh`.
- **A repeated suggestion no longer returns when the clock minute changes.** `suggest-lightweight.js` compared clock minutes, so the same suggestion could show again seconds later, and its test failed at that moment. It now waits 60 seconds after the last one, as long as the project state file has not been rewritten in between; a rewrite, which a new prompt can cause after 30 seconds, still lets it show again.
- **The `/ccc-fable` and `/ccc-codex` evals reach their skills.** Both skills are user-typed only, so the evals could never see a Skill call. They now type the slash command, and a test rejects an eval that expects a Skill call to a user-typed skill.

### Removed
- **`rtk` is no longer a vendor package (17 to 16).** Its `engine/`, `proxy/` and `plugin/` folders are under the Business Source License 1.1, which does not fit the MIT-or-permissive rule. Nothing in Commander ran the vendored copy. The optional RTK hook still works if you install `rtk` yourself. After an update, `install.sh` names a leftover `vendor/rtk` folder.

## [8.2.2] - 2026-12-21

### Changed
- **Four hook registrations removed (CC-2241).** The plugin no longer registers PreCompact, PostCompact, InstructionsLoaded or PreModelSwitch, so it now has 24 hook events and 43 handlers (was 28 and 47). The PostCompact and InstructionsLoaded handlers printed nothing and did nothing; the message after a compaction and the stale-CLAUDE.md nudge still come from SessionStart. The PreCompact handler wrote `handoff-<session>.json`, which nothing in Commander read; that file is no longer written, and copies already on disk are left alone. The PreModelSwitch logger could block `/model` when it timed out; completed switches are still logged on PostModelSwitch, but a switch that is requested and then refused no longer is.
- **Background hooks stay in the background on Codex (CC-2242).** The Codex mirror keeps `"async": true` on the eight handlers that have it, instead of running them synchronously. Codex 0.148.0 is the first release that runs such handlers; on 0.147.0 and older they are skipped with a startup warning, so activity logging, the update nudge, console auto-open and the PR link need 0.148.0 or later. Codex cancels a background handler that is still running when the session ends. No guard is among the eight.
- **Models: the default and fast tiers move to Claude Opus 5.6 and Claude Sonnet 5.6.** Commander's agents and skills route by alias, so on the Anthropic API with Claude Code 2.1.354 or later `opus` and `sonnet` already resolve to 5.6. This release brings the rest into line: routing tables, the plugin rules, docs, the advisor and `claude-api` toolkit skills, price notes and tests. Prices are unchanged ($4 / $20 and $2 / $10 per MTok). `/ccc-doctor` accepts the 5.6 ids and lists agents pinned to `claude-opus-5-5` or `claude-sonnet-5-5` as upgrade candidates; the prompt lint, the prompt and release audits and three evals now flag 5.5 names. Worth knowing: Opus 5.6 needs 30-day data retention, has no fast mode on the Anthropic API (fast sessions stay on Opus 5.5) and is off on Enterprise plans until an admin allows it; Sonnet 5.6's API default effort is `medium`, not `high`. Agent effort settings are unchanged.
- **Claude review workflow** uses the `sonnet` alias instead of a pinned id. Its pinned action installs an older Claude Code, where the alias still means Sonnet 5.5; it moves to 5.6 when the action pin is bumped to a release with Claude Code 2.1.354 (v1.0.298, the newest on 2026-12-21, has 2.1.345).
- **Models: Codex deep tier moves to GPT-6.3 Astra (CC-2266).** The Codex registry (`commander/adapters/codex/models.js`) now routes deep work and verification to `gpt-6.3-astra` (family `6.3`, in the Codex 0.179.0 catalog, `codex exec -m gpt-6.3-astra "reply OK"` returned OK with ChatGPT OAuth on 2026-12-21). `gpt-6.2-astra` becomes a legacy fallback and is the first step of the new chain: 6.3 Astra, 6.2 Astra, 6.2 Sol, 6 Sol, then the previous generation. Both plugins follow: the Codex deep-reasoning nudge, `/ccc-codex` model picker and review commands, the models and config references, `/ccc-council`, `/ccc-orchestrate` (executor id `codex-gpt-6.3-astra`), `/ccc-plan-exec`, `/ccc-research`, `/ccc-triage`, `/ccc-adopt`, the performance rule, the plugin README, the three `fable` agent TOMLs and the Codex manifest description. Outside the plugins, the routing guidance in AGENTS.md, CLAUDE.md, CLAUDE.md.template, BIBLE, CHEATSHEET, `commands/`, `prompts/meta/`, the Mintlify pages, the prompt standard, platform facts §3.1 and §4, the `codex` toolkit skill and the default model in `hooks/codex-review-gate.sh` follow too (`CODEX_REVIEW_MODEL` still overrides it). There is no 6.3 Sol or Luna, so `gpt-6.2-sol`, `gpt-6-sol` and `gpt-6-luna` keep their roles, and the Claude aliases are unchanged. A plugin-source test now fails on any live `gpt-6.2-astra` reference.
- **Site dependencies.** Removed four unused packages from the site install. Checkout still uses the server-side Stripe SDK.

### Fixed
- **Console tabs, suggestions and the auto-open nudge follow the profile rule.** On a non-default profile, opening the console wrote `metrics.jsonl` and then left Safety and History empty although `~/.claude/commander` had activity. Usage lost its savings the same way, and a suggestion dismissed there could come back. These readers now keep legacy activity until the profile has its own. The nudge fires again when the legacy folder holds only savings, permission or metrics data.
- **Site lint runs again.** `pnpm lint` in `site/` now checks TypeScript and TSX with ESLint. Next.js 16 treated the old `next lint` command as a directory name and stopped before checking any files.
- **Codex no longer rejects Commander's tool hooks (CC-2251).** Codex fails a PreToolUse, PermissionRequest or PostToolUse hook whose output carries `suppressOutput: true`, so Commander's hooks showed as failed on every tool call they passed silently (7 failed of 15 hook runs across four shell calls with Codex 0.178.0). Denies were not affected: the secret guard blocked before and blocks now. The Codex build now runs those handlers through `hooks/lib/codex-output.mjs`, which removes the field and keeps the decision, the reason and the exit code. Claude Code output is unchanged.
- **`ccc --status` docs (CC-2250).** BIBLE.md and the plugin install page no longer call `--status` a health check; they point to `ccc doctor` and `/ccc-doctor`. `ccc --help` says the same.
- **Site install section (CC-2243).** The CLI tab on the marketing site no longer shows `curl .../main/install-remote.sh | bash`. It shows the release-pinned download, a read step and `bash install-remote.sh`; `bump-version.js` rewrites the tag on release and the installer pin test now covers `site/`.

## [8.2.1] - 2026-12-15

### Changed
- When Claude Code Desktop fails to open, the VS Code extension now reports whether copying succeeded and keeps the prompt visible if the clipboard write fails.
- **Sprint contract verification stays tied to the code checked.** A PASS on staged, unstaged or untracked changes stays local even after those changes are removed. `/ccc-ship` requires a clean checkout and fresh verification for older records that lack clean-tree evidence.
- **Builds scan for plugins once.** Commander shows the same Build Pipeline and plugin credits without scanning again when it prepares the system prompt.
- CLI skill discovery, plugin detection and status-line skill counts now follow the selected profile. Skill usage reads legacy history until the first write and saves only to the selected profile.

### Fixed
- **Flaky changelog generator test.** `scripts/generate-changelog.js` treated a not-yet-written stdin pipe (EAGAIN) as no input and fell back to the real git log, so a piped fixture was sometimes ignored under load. It now waits for the data (up to 2 s without `--stdin`, until EOF with it).
- **Release tag gate accepts an empty `[Unreleased]` heading.** The tag check skips an `## [Unreleased]` heading with nothing under it, so a release no longer fails as v8.2.0 did. An `[Unreleased]` section that still lists changes fails as before.
- **Daemon start messages and a three-starter race (#341 follow-ups).** `ccc --daemon` now says when a recorded PID's identity could not be read instead of calling it an older CC Commander. A starter that replaces a stale PID file now puts back a record another starter wrote meanwhile instead of deleting it.
- **CLI session history counts only usable sessions.** Plugin counters, hook records and malformed files no longer crowd recent tasks out of the resume menu or `ccc --list-sessions`. Older session IDs still work, and the selected profile’s copy takes precedence.
- **Snapshot, Cockpit and console auto-open keep showing legacy activity.** These readers now use the profile rule that Mission Control uses. Activity logs, not generated files such as `metrics.jsonl` or the auto-open marker, end the fallback to `~/.claude/commander`. The `/ccc-mission-control` snapshot no longer empties after its first read. The Cockpit no longer goes blank once another tool has written to the profile. The console nudge no longer stops after the first session. A profile with its own activity logs is still read on its own.
- **Mission Control keeps showing activity after the first refresh.** The dashboard reads legacy logs until the active profile has its own activity logs. Saving metrics no longer hides the feed, and each profile keeps its own metrics.
- **Codex plugin catalog** now shows the installed version and TOML agents in Cockpit, Browse and guided setup. Claude continues to use Markdown agents.
- **Narrow terminals no longer crash the CLI.** The cockpit status panel, banner, compact header and separator now render even when the terminal is only one to five columns wide.
- **CLI sessions can finish after history is damaged.** If `history.json` is truncated or contains a non-array value, Commander saves the original local bytes in `history.json.corrupt-*` before starting a new history. A profile using shared history leaves the shared file untouched. Retrying a failed write keeps the first outcome and counts each session once.
- **VS Code Dispatch Task** now prompts for a task and passes it to `ccc` as one literal argument, even when it starts with `-`. Cancelling or leaving the task blank opens no terminal.
- The VS Code agent picker and sidebar now include Verifier and use the shipped agent ID in prompts. Selecting C# Reviewer sends `@csharp-reviewer`. Both views use a catalog generated from the plugin's agent definitions.
- **The SessionStart benchmark now reads hook timeouts in seconds.** If a hook fails or times out, the benchmark excludes failed timings from percentiles, writes the JSON report and exits with status 1.
- `/ccc-release-audit` now compares the Codex mirror with a temporary build. Drift blocks release without overwriting local edits or removing untracked files.
- **Build cancellation (#347).** Ctrl+C, q and Escape stop a running build or pending retry, record cancellation and leave the next menu prompt ready for input.
- **CLI dispatch preserves streamed text, session IDs and costs across split writes (#348).** Empty answers stay empty. Missing or failed results now fail the run even when the CLI exits with code 0.

### Added
- **Browse every skill in the CLI.** The picker now shows ten skills per page with Next page and Previous page controls. Back from a preview returns to the same page.
- **Deep review covers uncommitted changes.** Reviewers, verifiers and the report now use the same tracked diff from the merge base through staged and unstaged edits. Untracked files are counted without opening them. Excluded files or a failed scope command prevent approval.

### Tests
- The intent classifier test now checks the full path to the standup skill and passes when the checkout path contains spaces.

### Documentation
- **Contributor and VS Code docs** now describe skills, agents, and hooks without hard-coded totals. The contributor guide shows how to isolate a test run, and the parity check catches stale counts in agent persona descriptions, the VS Code README, and the extension listing.

## [8.2.0] - 2026-12-09

### Added
- **`/ccc-beginner`: beginner mode for people new to Claude Code.** A six-step wizard that builds a first agent with the person: install, `~/.claude/CLAUDE.md` (Role, Voice, Rules, Lessons), MCP tools, a personal skill, a strategist/builder/reviewer agent team, and a `/schedule` cloud run. Each step teaches in three sentences, does the work together, asks before writing any file in the home folder, and links to the matching free lesson in the ReadyIQ Claude Code course; the finale links the ReadyIQ certificate. Separate from `/ccc-start`, which is unchanged; `/ccc beginner` routes to it. Progress is kept in `~/.claude/commander/beginner.json` by `scripts/beginner.mjs`, which counts local files and MCP server names without printing their contents and makes no network calls (`commander/tests/beginner.test.js`). On demand: plugin skills 93 to 94, model-visible stays 29.

### Changed
- **Prompts get out of the model's way (Anthropic "Unhobbling agent harnesses", 2026-12-08).** `docs/PROMPT-STANDARD.md` gains section 0, which wins over the older shape rules: give the goal, the reason and the done criteria and prescribe steps only where order matters; one completion check on finished work instead of verification rituals or per-step reviewers; effort through the `effort` parameter, not booster words; no reasoning scaffolds or think tools; delegation is the model's call, split by context, never mandated or fixed to org-chart roles; real time and token limits instead of undersized budgets; unattended runs get a place to report task or environment problems; evals before and after a harness change. Applied: the `fleet-worker` agent drops its restate and re-read rituals and its report gains "Problems with the task or environment"; `ccc-fleet-run` fan-out slices report problems too; `/ccc-fleet` briefs state the goal, the done criteria and the real limits; `/ccc-plan-exec` runs each step's command check but spawns a refuting agent only for an unchecked step later steps build on, and once on the finished loop (was: a reviewer per step); `rules/fable-method.md` checks its gates on finished work and makes delegation a judgment, and `rules/workflow-first.md` says one agent with the right skill often beats a fixed specialist team; `/commander:ccc-prompt-audit` gains an `unhobbled` check; the legacy `commands/ccc.md` acts on a clear, reversible next step and asks only for real choices and irreversible steps (was: a menu after every action, "never proceed without asking"); booster capitals removed from it and from the voice hook. Prompt text only: no hook or routing behavior changes.
- **Dependencies updated to latest (December 2026).** Root: c8 10.1.3 -> 12.0.0, js-yaml 4.3.2 -> 5.5.1 (YAML 1.2 core schema: unquoted frontmatter dates load as strings; the vscode skill catalog is byte-identical), playwright 1.62.1 -> 1.65.2, figlet 1.11.4 -> 1.13.0, and a transitive cross-spawn fix. The hosted server (`apps/mcp-server-cloud`) and `site` dependency bumps are split out, because any change there deploys production on merge. `vscode-extension` and `extension`: TypeScript 7 with node16 resolution and explicit `types`; @vscode/test-electron 2 -> 3. Bundled MCP: `@upstash/context7-mcp` 4.3.0 -> 4.9.8. Deferred: eslint stays 9.x (10.x requires Node ^22.13, and strict installs on the supported 22.12 fail with EBADENGINE); `@modelcontextprotocol/server-sequential-thinking` stays 1.0.0 (2.x declares Node >=24, above the supported `^20.19.0 || >=22.12.0`); `@types/node` stays 20.x (VS Code extensions); `@types/vscode` ranges stay at `engines.vscode`.
- **Routing asks before it runs a skill: new default `ask` mode (fleet#473).** Every prompt is scored against the routing index (`hooks/lib/ccc-routes.json`: every skill except the three aliases, whose canonical skill is scored, plus agents). Any route scoring 0.3 or more is proposed as a top pick plus an optional runner-up, each with a one-line reason built from the route vocabulary that matched, and the model asks once (AskUserQuestion, Codex `request_user_input` with a numbered-list fallback, or a numbered list with `CCC_ROUTE_MENU=list`) before running it. Each option carries its own action (skill call, agent, or the full SKILL.md path of an on-demand skill), so a runner-up pick never runs the top pick; reasons are shortened before an action is ever cut. On-demand (`disable-model-invocation`) and side-effect skills are proposed too. "No, just answer" declines: the hook reads it from the structured picker answer to that exact question (Claude `toolUseResult` or its `"question"="answer"` pairs, Codex `function_call_output` answers by question id), where it wins over any earlier run of the skill, or from a typed reply of the label or its list number on the very next prompt after a reply that showed that menu as text (every option name plus the decline label; Claude or Codex), and the declined routes are not proposed again in that session. Open questions are tracked per question (each Fleet intent has its own), only the options actually rendered are remembered, a skill run counts as acceptance only when it started after the offer, and an unanswered offer stays open for 30 minutes. Each session's state update runs under a `mkdir` lock with an owner token: a hook that cannot take it within 1.5 s still routes but writes no state, a lock older than 6 s (past any hook's timeout) is reclaimed, and a holder that lost its lock writes nothing. State pruning handles each entry on its own and leaves the subagent router's queues alone. Without a session id no decline state is kept, and ids that are not plain file names get a hashed state file. An interactive work request that matches nothing gets a one-line note to check the skill list and ask first (naming routes declined this session); once every match was declined, nothing is offered. Headless sessions (CI, `CCC_HEADLESS=1`) get no menu: the pick and a content-free reason (signal counts and score, no terms) go to `route-events.jsonl` as a `picked` event, and the model uses the pick only when that line was written and the pick is a visible skill without side effects; on-demand, side-effect and agent picks are recorded and not run, and a headless prompt with no match gets no routing. Fleet control-plane prompts offer the Fleet skill with the same ask and decline handling; headless, an installed Fleet skill is recorded and directed, and a checkout-only copy is never offered. `npm run eval:routes` adds an ask-mode gate on "none" prompts (one known proposal allowed). Subagent hints treat `ask` like `auto`, since a worker cannot answer. `auto`, `always`, `suggest` and `off` are unchanged; set `routeMode` in `/ccc-settings` or `CCC_ROUTE_MODE=auto` for the previous default. Not enforced by a hook: the ask is an instruction to the model, so a model that ignores it can still run a skill without asking.

### Fixed
- **CLI cost gate asks instead of refusing every power-level build; a failed run is no longer rerun from scratch (CC-2257).** The pre-run estimate for a power-level build (Fable, 50 turns) is about $2.32, over the default $2 `costBlockThresholdUsd`, so simple mode refused every one before it started, naming a `--cost-ceiling` flag that does not exist. In the menu, a build whose estimate is over the ceiling now shows the estimate and the ceiling and asks "Run it" or "Cancel"; a yes covers that estimate, once. With no terminal to ask in it is refused, with the estimate, the file that holds the threshold and the real ways to run it. The operator's threshold wins over any budget picked for the run (level default, complexity score). A budget the person typed (`ccc --dispatch --budget N`) is their go-ahead and lifts the ceiling to N. A ceiling passed by the caller is always enforced, and `costCeiling: 0` allows no run, haiku and sub-$0.10 runs included. A zero, negative or non-numeric budget or ceiling is refused (`--budget 0`, `--budget abc` and a bare `--budget` used to start the run with no dollar cap), and `ccc --dispatch` prints a refusal as one line instead of a stack trace. Retries: any non-zero exit reran the whole task up to twice, each time with the full budget again, the reason guessed from words such as `rate`, `limit` and `context` in the last lines of output. `dispatcher.js` now classifies a failure from one source, in order: the CLI result's `subtype` and `api_error_status`, then the error text the result reports, and only when the result names no cause the last line of stderr (an earlier connection warning the run recovered from no longer makes a permanent failure look transient). Only a rate limit (60 s wait), a 5xx or overloaded API (30 s) or a network error (5 s) is retried, and only when the failed attempt reported what it spent: the retry gets what is left of the task's budget, and none is made when nothing is left or the spend is unknown. A run that hit its turn limit or budget, a refused cost gate, a missing CLI, the 10 minute batch timeout and every other failure are reported once, with the reason; the reduced-turns "context" retry is gone.
- **CLI daemon runs a queued task where it was queued, with the permission mode recorded then (CC-2258).** `ccc --queue` saved only the task text, and the daemon ran it in its own working directory with `--permission-mode auto`. A queued task now records the real path and filesystem identity of the directory it was queued from and a permission mode, and `ccc --queue` prints them. The mode is `--permission-mode plan|default|dontAsk|acceptEdits|auto` when given; otherwise `auto` from a terminal (the same as `ccc --dispatch` there) and `default` when queued from inside a Claude Code session, whose own mode cannot be read and may be narrower. `bypassPermissions` is refused. The record (task id, text, directory and mode) is signed with a key in `~/.claude/commander/queue-signing.key`, created mode 600 beside the queue directory; the queue directory is created mode 700 and items mode 600. Before it claims a job, and again at dispatch, the daemon checks the signature, that the key is a private file of the same user, and that the directory at that path is still the one the task was queued from. An item whose directory, mode or text was edited (to another existing directory or another allowed mode included), a directory that was replaced or became a link, an unsigned item from an older version and a missing or shared key all fail the item with the reason, unclaimed; nothing is run somewhere else. Queue such a task again from its project directory. The key stops writers of the queue files who cannot read the user's private files; a process running as the same user is outside what it covers.
- **Secret guard no longer reads ordinary hex as a Twilio Account SID (CC-2259).** The guard matches its patterns case-insensitively, so `AC[0-9a-f]{32}` matched `ac` + 32 hex inside any long hex string (a hash, a hex blob, an object id) and the tool call was denied; only full 40- and 64-character digests were exempt. The pattern now follows the format Twilio documents, `^AC[0-9a-fA-F]{32}$`: uppercase `AC`, then 32 hex digits in either case, standing alone (no letter or digit on either side). It is marked `caseSensitive`, which `secret-leak-guard.js` honours for that pattern only, so the prefix must be uppercase. A SID is still blocked in a variable, a quoted string or an API URL, with lowercase, uppercase or mixed-case hex, and the check stays linear on long hex runs. A 34-character token that is exactly `AC` + 32 hex is a SID by shape and is blocked. Both copies of `secret-patterns.json` and the Codex build carry the change.
- **Docs match the CLI (FLT-646, from the FLT-539 docs-vs-code audit; re-checked against 8.1.9).** Removed commands that do not exist: `ccc --skills browse` and `search` (now `list` and `available`) and `ccc --dashboard` (the local inspector starts with `node dashboard/server.js` and does not open a browser). `ccc --test` is described as a module self-test with no fixed count and `ccc --status` as inventory JSON that runs no tests (use `ccc doctor`). CONTRIBUTING launches the CLI with `node bin/kc.js --simple`; `tests/README.md` names `npm test` as the full suite. `/ccc-doc-sync` lists all eight template variables `sync.js` exports and says a `MISSING` file does not fail `--check`. `ccc --split` is kept in the docs: CC-2211 restored it. Text only; no behavior change.
- **Hosted server: request bodies are capped before they are read (CC-2254, Dec 7 cloud audit).** `POST /v1/events` parsed the whole body before its size check, so a 40 MB unauthenticated POST raised memory from 82 MB to 443 MB on the 512 MB VM. Every route that reads a body now mounts `bodyLimit` from `hono/body-limit`: 64 KB on `/v1/events`, 1 MB on `/webhooks/stripe`, `/v1` and `/mcp`. A request whose Content-Length is over the cap gets a JSON 413 with no body bytes read; a chunked request is read up to the cap and no further. On `/v1` and `/mcp` the cap runs after auth and the rate limit, so an unauthenticated request still gets 401 without its body being read.
- **Hosted server: registry `path:` entries cannot leave the registry root (CC-2255).** The registry can be fetched from GitHub main at runtime and the container's repo root resolved to `/`, so an entry such as `path: proc/self/environ` could be read back through `commander_get_skill`. Entries whose path is absolute or contains `..` are now dropped when the registry loads, every read resolves symlinks and must stay inside the root, the filesystem root is never accepted as a root, and the container serves registry files only from its bundled `data/` directory. That directory used to ship empty, so the hosted server listed skills but answered every `commander_get_skill` with "Skill file unavailable". `scripts/bundle-catalog.mjs` now copies the registry and every file it references into the Fly build context with a SHA-256 manifest, both deploy workflows and `scripts/deploy.sh` run it before `flyctl deploy`, the image build fails when the bundle is missing, incomplete or altered, and its last step fails unless the built server returns a known skill with `fetch` disabled. The hosted server no longer fetches the registry from GitHub `main` at runtime: a skill added on `main` reaches it on the next deploy.
- **Deploy workflows: actions pinned by commit SHA, MCP deploy behind `production` (CC-2256).** `deploy.yml` and `deploy-mcp.yml` referenced `actions/checkout@v4`, `actions/setup-node@v4`, `pnpm/action-setup@v4` and `superfly/flyctl-actions/setup-flyctl@master`. Each is now pinned to the full commit SHA it resolved to, with the version as a trailing comment, and the `deploy` job in `deploy-mcp.yml` declares `environment: production` like the jobs in `deploy.yml`. A test fails if a deploy workflow gains an unpinned action. No secret changed.

## [8.1.9] - 2026-12-03

### Added
- **Hook-free Codex build for the plugin directory (CC-2228).** `npm run build:codex:directory` writes `dist/codex-directory/`: the Codex build without `hooks.json`, the manifest `hooks` entry or the `hooks` capability, since the Codex public directory does not list plugins with lifecycle hooks. It ships the MIT `LICENSE` and never deletes: it refuses an output directory that already exists. The committed mirror keeps its hook subset. Tested by `tests/codex-hook-free-build.test.js`.
- **Plugin icon declared in the manifest (CC-2233).** `plugin.json` gains `"icon": "./.claude-plugin/icon.png"`, the 1024×1024 PNG the plugin already shipped, so the plugin directory listing shows it. `claude plugin validate --strict` resolves the path, and `commander/tests/manifest-schema.test.js` fails if the file goes missing or does not start with the PNG signature.

### Removed
- **Vendors that ship OFL fonts removed: `mengto-skills` and `ui-ux-pro-max-skill`.** Both are MIT but carry SIL OFL-1.1 font files (21 demo fonts and 54 canvas fonts) that the installer's submodule checkout put on users' machines. The submodules, their registry and `vendor/LICENSE` entries, the `ccc-design/looks` and `ccc-design/capture` routers (which read MengTo specs from the vendor checkout) and the `ui-ux-pro-max` wrapper skill are gone, along with their design-router rows and the `/ccc-suggest` recommendation. Vendor packages 19 to 17; ecosystem skills 579 to 576. Git can leave a dropped vendor's folder on disk after an update: `install.sh` now names any such folder so the user can delete it (`scripts/retired-vendor-notice.sh`; it deletes nothing), and when `.gitmodules` lists vendor paths the vendor scanner reads only those folders. `vendor/LICENSE` and `docs/UPSTREAMS.md` list the few files inside kept vendors that carry other terms. The notice matches `.gitmodules` path values only (any submodule name), never prints a path that contains a control character, and ships in the npm package.
- **Licences recorded for 16 ecosystem skills that were marked `source: community`; 8 with no verifiable licence removed (CC-2235).** All 24 came through the aggregator sickn33/agentic-awesome-skills, which names no origin for them. Sixteen were traced to the repository that first published them (wshobson/agents, vudovn/ag-kit, zebbern/claude-code-guide and coreyhaines31/marketingskills under MIT; google-labs-code/stitch-skills and ComposioHQ/awesome-claude-skills under Apache-2.0) and now carry the upstream `LICENSE.txt`, a Source section with the pinned commit, a `source:` naming the upstream, a row in `commander/scripts/copied-content.json` and attribution in `NOTICE.md`. The five Composio skills rest on the licence declared in the upstream README; upstream shipped no LICENSE file. Removed, because they could not be traced in full to an origin with a licence: accessibility-compliance (about half of its playbook matches the MIT accessibility audit in wshobson/agents; the rest has no verifiable origin, see `NOTICE.md`), the top-level ab-test-setup (`ccc-marketing/ab-test-setup` stays), analytics-product, chat-widget, firecrawl-scraper, web-scraper, whatsapp-cloud-api and remotion-best-practices (upstream remotion-dev/skills publishes no licence). With the vendor removal above the ecosystem catalog is now 568 skills (579 less 3 and 8); the SEO domain is 18. The surviving A/B testing skill's registry id is now `ab-test-setup`; the local MCP server still resolves the earlier `ecosystem/ccc-marketing/ab-test-setup` by its directory, as it does `ecosystem/<dir>` and `plugin/<dir>` ids while the shipped registry is readable. Four skills pinned at wshobson/agents `65e5cb09` carry that commit's licence text as published ("Copyright (c) 2024"); all 16 carry the upstream body at the pinned commit (unchanged, except that two of them keep this repository's `\$` escape in front of digits), without the sections, the wrapper and playbook split and the other edits the aggregator had made (`network-engineer` is pinned at `c7ad3813`, the revision of the upstream subagent its body matches); and `copied-content.json` also lists the i18n checker script, which matches an earlier upstream revision than its folder.
- **MIT-only sweep: removed OFL fonts, CC-BY-SA guide submodule, Elastic-licensed context-mode wrapper, Remotion video project; Google Fonts replaced with system fonts.** Third-party content in Commander's own tree now stays under MIT or permissive licences (Apache-2.0, BSD, ISC, CC0, Zlib). `skills/ccc-design/canvas-design/canvas-fonts/` (54 SIL OFL-1.1 fonts) is gone and the skill uses system or user-supplied fonts, with the local change noted per Apache-2.0 §4(b). The `vendor/claude-code-ultimate-guide` submodule (CC-BY-SA-4.0) is removed: 19 vendor packages remain, and the vendor workflows' policy hold ships empty. `skills/context-mode` (mksglu/context-mode, Elastic License 2.0), its docs page, the installer's optional global install and the `/ccc-init` MCP mapping are removed: ecosystem skills 580 to 579. `video/` (Remotion License, MPL-2.0 mediabunny) is removed. PRIVACY.html, the screenshot pages and generator, `site/public/videos` and the archived dashboard page use system font stacks instead of Google Fonts. Follow-ups from the Codex review: `theme-factory/theme-showcase.pdf` is removed (it embedded GPL FreeSans/FreeSerif subsets; the skill lists its `themes/` instead); the vendor licence gate also holds bumps that change an OFL licence file named `OFL.txt` or `<name>-OFL.txt`; an upgrade prunes the context-mode MCP entry an earlier install registered; `kc --status` counts vendor directories only.

### Changed
- **One scheduled vendor sync; Fable agent pin documented (CC-2228).** `upstream-sync.yml` runs only on manual dispatch, so `vendor-update.yml` is the single Monday 06:00 UTC vendor sync and the two no longer open duplicate PRs. The plugin README lists `verifier` with the other `fable` agents and says why the three keep the pin and how to move a headless or SDK run to `opus` to avoid usage-credit billing.

### Fixed
- **Pre-run skill pick: follow-ups to #300.** The subagent skill router counts a prompt's pre-run line as a decision only when it ends with the generated worker rules, so a hand-typed prefix no longer passes. A code span's closing backtick is no longer searched for past a line that ends the paragraph (heading, setext underline, bullet, an ordered item numbered 1, rule, blockquote or fence), and worker-task segments are scored without being stripped a second time after their lines are joined. A lock whose owner pid is outside the platform's range, or whose liveness check fails for a reason other than ESRCH or EPERM, is treated as unknown and ages out. A stale lock is removed only after a re-check that it is still the same file with the same contents. CRLF text is split into lines like LF text, and "01." interrupts a paragraph like "1."; a rule needs one marker character repeated (`***`, not `*-_`).
- **Nov 30 check follow-ups: wording sweep, silent SessionEnd save, lint headroom, a test flake (CC-2229).** Docs, prompts, commands and two ecosystem skills now name the current Codex routing targets (`gpt-6.2-astra` for deep work and verification, `gpt-6.2-sol` as default executor) where they still said `gpt-6-astra` and `gpt-6.1-sol`; `hooks/codex-review-gate.sh` defaults its review model to `gpt-6.2-astra` (`CODEX_REVIEW_MODEL` still overrides). "Routine" reads "cloud scheduled task" in CHEATSHEET, `CLAUDE.md.template`, `commands/` and `prompts/`, and the install path reads "Customize → Plugins → Add → Add marketplace" where BIBLE, RUNBOOK, the Mintlify pages, `docs/compat/chatgpt-work.md` and `scripts/rollback.sh` still said "Settings → Plugin Marketplace". `session-save.js` prints silent JSON: Claude Code discards a SessionEnd `systemMessage`, so its "session saved" line never reached anyone. Lint is at 86 of 100 allowed warnings (was 96): the nine auto-fixable ones were fixed and a test now uses an import it had left unused. The in-process lock test now requires the lock, so it no longer loses increments to the 400 ms unlocked fallback on a loaded host. Not done here, by scope: removing the PreCompact, PostCompact, InstructionsLoaded and PreModelSwitch registrations changes the public hook counts, which also live under `site/` (a deploy path); the Codex adapter still strips `async` until a minimum Codex version is chosen.
- **Tool-call count restarts each session, including a resumed one (CC-2238).** Decided Dec 3 2026: the count does not survive a resume. A resumed session keeps its `session_id`, so a counter left from its earlier run (when that run's SessionEnd never ran) carried on, ceiling warning included. The SessionStart orchestrator now calls `resetCount()` in `cost-tracker.js` for every source except `compact`: when that session id has a counter or call journal, it is replaced under the counter's lock by a fresh counter at 0 whose `journaled` mark covers the calls already journaled, so none of them is counted again. A session with no counter yet gets no file. The reset waits past the 2 s stale-lock limit and is tried twice; if it still fails, a session with a tool-call ceiling configured stops at start with the reason (the ceiling would otherwise judge it by the earlier count), and one without a ceiling starts with a visible warning. Tested in `commander/tests/hook-session-key.test.js`.
- **Tool-call counter keeps every call under load (CC-2223).** A call whose `cost-tracker` could not get the counter's lock within 1 s (many parallel tool calls, or a loaded host) threw and its increment was lost; 80 concurrent calls on a loaded 4-core host counted 52. Such a call now appends one byte to `sessions/active-cost-<session>.calls` (an O_APPEND write that needs no lock), and the next locked update folds every journaled call not yet counted into `toolCalls` (recording the journal offset it has read as `journaled`). With a ceiling set, a call that misses the lock is still blocked as before, because the ceiling would read a stale count. `session-save` counts journaled calls that were never folded in and removes the journal with the counter.
- **Installer no longer loses track of the retired context-mode MCP entry without saying so; `--no-hooks` build messages (CC-2238).** From the Codex review of #317. `install.sh` kept no record of the retired `context-mode` MCP entry when `.claude.json` could not be parsed during an upgrade, so the entry stayed registered and nothing said so. The installer now decides and writes from one read of the file, reads it once more just before writing and decides again when another program changed it meanwhile, and no longer drops the claim silently when the file cannot be read: it says so and keeps the claim in a `deferred` list in the manifest that only the installer reads (`uninstall.sh` is unchanged and never acts on it). The claim is advisory. Once the file reads again, an entry with the recorded value may be the old one or one the user registered since, so the installer leaves it, says how to remove it (in a note of its own, outside the ten-line list of skipped entries) and drops the claim. An upgrade also keeps the record of a retired file whose backup is missing, so a later install can still restore it. `build-codex.js --no-hooks`: the "already exists" message no longer claims the build never overwrites, a failed build names the partial directory it left, and the tests now pass a raw `..name/..` path and an existing empty directory. Not in this change: the card's tool-call counter items (session end against a concurrent call, crash between archive and counter removal, parallel calls at the ceiling). Two reworks were reviewed and each still lost or repeated a call under injected faults; this entry leaves the counter code as it was, until its behaviour across SessionEnd and resume is decided.
- **PreToolUse dispatcher: no deny from a slow worker when the environment turns the ceiling off (CC-2225).** After a budget handler stalled and its worker was killed, the dispatcher asked a freshly forked worker whether a ceiling was configured, within 500 ms; on a loaded host the fork missed that limit and the call was denied even with `CCC_COST_CEILING=0`. A ceiling set or cleared by `CCC_COST_OVERRIDE`, `CCC_COST_CEILING` or the `cost_ceiling` option is now read in the dispatcher's own process; only a `config.json` ceiling still needs the worker, and a failed check still counts as configured. The "exits promptly" test now delays every worker's start by 800 ms, so it reproduces the loaded host on every run, and it times from `main()` rather than node startup.

## [8.1.8] - 2026-12-01

### Added
- **Platform facts refreshed to Claude Code 2.1.332, Agent SDK 0.3.332 and Codex 0.172.0 (CC-2226).** `docs/reference/platform-facts-2026-10.md` now lists 34 hook events (`PreSkillShellCommand`, 2.1.332), the six events where `if` applies, `onFailure` on mcp_tool hooks (2.1.328) and its exceptions, the SessionEnd 1.5 s budget, matcher rules, exit codes, the 10,000-character cap, the events that discard `systemMessage`, the corrected TaskCompleted/TeammateIdle row, the 2.1.328-2.1.331 Code Mode changes, manifest `$schema`, `engines`, `network` and `optionalDependencies`, reserved names, required userConfig `title`/`description`, the full `claude plugin` subcommand list, workflow limits (1,000 agents per run, 4,096 items per call, concurrency 1-256), the six eval grader types and flags, Opus 4.5's deprecation, the thinking rule for current models, per-provider aliases, Claude Code's `medium` default effort, GPT-6.2 Codex routing, `gpt-6.1-terra`, `gpt-5.5` retired for ChatGPT sign-in, Codex's 14 hook events, `exec` flags, project trust and feature flags. Sources and fetch dates are cited per section.
- **Plugin manifest declares its hosts (CC-2226).** `plugin.json` gains `network.hosts` (informational, Claude Code 2.1.328+; older versions strip the key): the update check, npm, Context7, opt-in telemetry, the site the release audit checks (`commanderplugin.com`), GitHub, Linear, Telegram and the local mission-control server. `claude plugin validate` lists them as declared, and a test fails when plugin code reaches an undeclared host.
- **Jezweb pack.** `skills/jezweb-pack/` adds three MIT skills from jezweb/claude-skills (pinned `1260fa74`) behind one router: Google Apps Script automation for Sheets, a favicon package generator and custom SVG icon sets. `skills/ccc-design` routes favicon and icon-set requests to it. "CCC safety:" lines cover installs, uploads to online converters, editor replacement, and live email and triggers; the Apps Script archive recipe is copy-only. The ElevenLabs voice-agent skill was left out: its examples needed rewrites throughout (see the pack's DECISIONS.md). Opt-in, not in any default tier. `/ccc-suggest` names Skill_Seekers (MIT, mention only) as an authoring tool, and `docs/addons/skill-hub-scan-2026-11-19.md` records the verdict on each of the nine hubs scanned. Ecosystem skills 576 to 580.

### Changed
- **Vendor submodules: 14 fast-forward bumps; graphify advisory cleared (CC-2226).** acpx, claude-code-best-practice, claude-hud, claude-skills, compound-engineering, everything-claude-code, graphify, gstack, mattpocock-skills, mengto-skills, oh-my-claudecode, repomix, rtk and ui-ux-pro-max-skill move to their upstream heads of 2026-11-30. Each is a fast-forward of the old pin, every licence-like file has the same blob at both commits, and manifest `license` fields are unchanged. graphify goes from v0.9.112 to v0.9.123, out of the GHSA-g6c9-j4vm-mwq4 range (high; graphifyy >=0.9.50 <0.9.115). claude-code-ultimate-guide stays held (CC-BY-SA-4.0 policy). everything-claude-code was renamed upstream to affaan-m/ECC: the `.gitmodules` URL, `vendor/LICENSE`, `/ccc-ecc` (and its Codex copy), `configure-ecc`, `continuous-improvement` and the improvement scan's tracked-repo list use the new name; the submodule path is unchanged. MengTo/Skills now ships Geist demo fonts under SIL OFL-1.1; `vendor/` is not in the npm package, so none ships, and `vendor/LICENSE`, `NOTICE.md` and `docs/UPSTREAMS.md` record it. The ui-ux-pro-max wrapper's counts follow upstream (194 reasoning rules, 141 UX guidelines), and the registry notes for oh-my-claudecode (v5.8.9) and rtk (no NOTICE file upstream) are corrected. Every path Commander references into `vendor/` exists at the new pins.
- **Copied skills: upstream fixes synced into specialist-pack and addyosmani-pack (CC-2226).** Licences re-checked at the new commits (all MIT, `LICENSE` byte-identical). Each changed file was taken with a three-way merge, so Commander's Source and Next step sections and every "CCC safety:" or local fix line stay. specialist-pack: Jeffallan/claude-skills `67c1961b` to `f0bd7caf` (7 of 18 skills changed: dotnet-core-expert now warns that MediatR v13+ is RPL-1.5 or commercial and asks before adding it, embedded-systems fixes the STM32 TIM2 flag clear and clock values, game-developer's Unity examples compile, spark-engineer's partition sizing follows the Spark tuning guide, angular-architect uses `@for` with `track`); wshobson/agents `9c61ab24` to `c96b5f65` (two Godot 4 parse fixes in godot-gdscript-patterns). addyosmani-pack `39b723ce` to `e997ac5b`: floor-guard is upstream's version, which reports `file:line` and never a line's text (checked by a local run), and doubt-driven-development and observability-and-instrumentation ship the skill-local shared references they now link to. Pins updated in every Source section, both DECISIONS.md files, NOTICE.md and `docs/UPSTREAMS.md`.

### Fixed
- **Deps: lockfile-only security bumps outside deploy paths (CC-2226).** Root dev tooling: `@humanfs/node` 0.16.7 to 0.16.8 (with `@humanfs/core` 0.19.2 and its new dependency `@humanfs/types` 0.15.0, the only added lockfile entry). `video/`: `browserslist` 4.28.4 to 4.29.6, `baseline-browser-mapping` 2.10.40 to 2.11.41, `nanoid` 3.3.16 to 3.3.20, and their data packages. No `package.json` range changed. Alerts under `apps/mcp-server-cloud/` and `site/` are left for a separate change because a merge there deploys; `zod` 4, `satori` and `minimatch` 11 need a major-version review.
- **Fleet: marker order, cleanup and FIFOs (CC-2226, ex CC-2207).** `/ccc-fleet-viz` and fleet-watch merge markers oldest first (by `completed_at`/`updated_at`, else file mtime), so a retry's failed hashed completion marker beats an older legacy `w1-complete.json` instead of showing the worker as done. Fleet cleanup decides each worker by the newer of its last progress line and its status marker (a marker newer than the progress file wins; when the order is unknown any non-terminal status keeps the run), so a finished run is no longer kept forever and a restarted worker's run is no longer pruned. Cleanup and the renderer open only regular files, so a FIFO named like a progress file or marker no longer hangs them. `writeCompletionMarker` refuses to replace a marker that belongs to another worker (a legacy id equal to the new hashed stem), and cleanup refuses when the lane's `<config dir>/commander` is a symlink into another profile.
- **Install, uninstall, reset and release scripts (CC-2226, ex CC-2207).** A fresh `settings.json` registers the status line only when `lib/statusline-superfleet.sh`, which `statusline.sh` sources during a Superfleet run, was also written by this install and verifies. `install-remote.sh` installs the Claude Code CLI (`CCC_INSTALL_CLI=1`) only after the tag and `CCC_EXPECTED_COMMIT` checks pass, so a refused release leaves no global package and the refusal no longer says both "nothing was installed" and "the CLI stays installed". `uninstall.sh` does not put a displaced file of yours back while `settings.json` still names its path (an older installer's unconditional guard registration kept by an upgrade); it keeps the entry and the backup and says how to finish. `reset-commander-install.sh --full` refuses a regular file at `~/.claude/commander` in preflight, `--dry-run` included, instead of failing after the plugin purge. `bump-version.js` refuses a version whose tag `v<version>` git rejects (ending in `.lock`) or that exceeds `install-remote.sh`'s 128-character ref limit.
- **Routing: an adverb before the closing verb (CC-2226, ex CC-2207).** "Do not write documentation, write unit tests for my code, or even deploy a release" no longer routes to `/ccc-testing` at 1.0 on the prompt and worker-task paths: an adverb (even, also, just, only, perhaps, maybe, possibly, preferably, ideally, alternatively) between ", or" and a verb is skipped, so the verb still closes the prohibition list, while ", or even in JavaScript" still continues the request. Two eval cases added.
- **CLI: agent dispatch and session binding (CC-2226, ex CC-2207).** `ccc --dispatch --agent <name>` runs Claude Code with `--bare`, which skips subagent discovery, so the named agent could not resolve; a shipped agent's definition (description, prompt, tools, disallowed tools, model, effort, max turns) now travels inline with `--agents`, and an agent that is not shipped is refused in bare mode. Resuming a session saved before project binding that has no Claude session id is refused instead of starting a fresh editable run in the currently active project; "Start fresh with a summary" restarts in the session's bound root; a stored project root that has become a symlink is refused instead of silently rebinding. On Windows `C:repo` imports `C:\work\repo` again when the base is on drive C (another drive is still refused).
- **Split mode and the local MCP store (CC-2226, ex CC-2207).** **Behavior change:** a split-mode dispatch starts Claude Code as the new pane's own process with the task as its argument (`tmux split-window … <claude> --session-id <id> -- <task>`, executed by tmux without a shell), instead of typing the launch line, the task and Enter into the pane's shell as separate steps; Claude exiting at any moment can no longer leave the task text or an Enter for a shell, and the pane closes when Claude Code exits. The local MCP record store breaks an old lock only when its holder's pid is gone (or the lock names none), so a live writer paused for more than 10 seconds keeps its lock and no second writer can acknowledge a record the paused writer's rename would overwrite.
- **Installer docs pin the release (Codex deep audit M10 remainder, CC-2226).** The Mintlify pages (quickstart, introduction, FAQ, compatibility, upgrade, why-ccc), the marketing context file, the video's install line and the `ccc --update` failure hint no longer pipe `main/install-remote.sh` into bash; they download the release-tagged script and run it (`curl -fsSLo install-remote.sh …/commander/v<version>/install-remote.sh && bash install-remote.sh`), as the beginner guide does. `bump-version.js` rewrites those pinned tags on every release, and a test fails on any `commander/main/install-remote.sh` outside `site/` and historical docs. `site/components/install-section.tsx` still pipes `main` and is left for a separate change because a merge under `site/` deploys.
- **Dashboard starts from a path with a space (CC-2210, CC-2226).** `node dashboard/server.js` compared `import.meta.url`, which percent-encodes a space, with a raw `file://` path, so from any checkout or plugin path containing a space it exited silently and `/ccc-mission-control` never got a dashboard. The entry check now compares file paths (`isEntryPoint`, symlinks resolved).
- **CLI: launch mode is read (CC-2211, CC-2226).** `/ccc-settings` saved `launchMode` but nothing read it, the skill called "simple" the default while `ccc` actually starts tmux split mode in a terminal, and the documented `ccc --split` was not a flag. `bin/kc.js` now picks the mode through `commander/lib/launch-mode.js`: `--simple`, `CCC_SIMPLE`, already being in the split session or no terminal give simple; `--split` gives split; otherwise `"launchMode": "simple"` in the lane's `config.json` gives simple and anything else keeps split. The settings skill, its menu and the CLI help now say split is the default and name both flags.
- **Docs: the hosted endpoint does not accept `first_result` (CC-2156 text, CC-2226).** The 8.1.7 entry, the reason in `scripts/refresh-stats.mjs` and the committed `docs/stats.json` said the hosted `/v1/events` endpoint accepts `first_result` and keeps a process-local counter. Its allowlist has no `first_result`, so it answers 400 and nothing is counted; the text now says so. Storage and the server half remain owner decisions (CC-2193, CC-2194).
- **Docs: directory submission checklist (CC-2172, CC-2226).** `docs/distribution/plugin-directory-submission.md` now states the real eval case count (13, not eight), names `${CLAUDE_PLUGIN_DATA}` and the `mcp_token` credential-store value alongside `<config dir>/commander/` in the data-handling answer, lists the opt-in `first_result` event in the telemetry answer, and drops the Code Mode CHANGELOG todo that already shipped. `tests/directory-submission-doc.test.js` guards the count and those answers.
- **CLI: bare dispatch refuses an agent that needs a worktree (CC-2226, review of PR #308).** `--agents` cannot carry `isolation`, so `ccc --dispatch --agent qa-engineer` would have run a Write/Edit/Bash agent in the caller's checkout. A shipped agent whose definition sets `isolation` is now refused in bare mode with a message pointing to the Agent tool or `/ccc-fleet`.
- **CLI: a stored project root must still resolve to itself (CC-2226, review of PR #308).** Roots are saved in canonical (realpath) form, so a session or active project whose saved path now resolves elsewhere (a parent directory swapped for a symlink) is refused instead of resuming in the other project. A non-canonical value saved by an older release (for example `/var/tmp` on macOS) is refused the same way, with a message to re-import the project.
- **MCP server: stale store locks are reclaimed safely (CC-2226, review of PR #308).** Removing a stale `<store>.lock` now happens under an exclusive `<store>.lock.reclaim` guard, and the reclaimer re-reads the lock there, so two writers that both saw the same dead lock can no longer remove each other's fresh lock. The writer's final ownership check and its store rename run under the same guard. A lock records its holder's start time (`commander/lib/process-identity.js`, now shared with the daemon), so a pid reused by an unrelated live process no longer blocks writes forever; when the start time cannot be read the holder is treated as live.
- **Fleet: cleanup compares progress with the newest status marker only (CC-2226, review of PR #308).** With running progress newest, an older running marker and a newer terminal one, visiting the older marker first replaced the progress time, and the terminal marker then won, so a live run could be pruned. The newest status marker per worker is now chosen first and compared with the progress file once, whatever order the markers are read in.
- **CLI: split dispatch reports unconfirmed readiness instead of "not sent", and a trailing ";" survives (CC-2226, review of PR #308).** `split-window` hands the task to Claude Code itself, so when its screen is not seen during the readiness polls the engine now keeps the pane and Claude session ids and says readiness is unconfirmed, instead of reporting the task as unsent and inviting a duplicate retry (`lib/tmux-dispatch.js` `launch()`). tmux reads an argument ending in `;` as a command separator, so a task (or project path) ending in `;` lost it; such an argument now gets one backslash before the final `;`, checked against a real tmux server with an inert receiver.
- **Uninstall: an unreadable settings.json keeps displaced files (CC-2226, review of PR #308).** Only a missing `settings.json` counts as empty. Any other read failure (permissions, a directory in its place) keeps each displaced file's manifest entry and backup and names the error, instead of restoring a script that a surviving hook may still register.
- **CLI: canonical roots ending in a separator or backslash are accepted (CC-2226, review of PR #308).** The stored-root check trimmed trailing separators before comparing with the realpath, which refused a Windows drive root (`C:\`), a UNC share root and a POSIX directory whose name ends in a literal backslash. The stored path is now compared with its realpath as is (case-insensitively on Windows), and the absolute-path test uses the Windows rules on Windows.
- **MCP server: an abandoned lock guard is reported, never removed automatically (CC-2226, review of PR #308).** A breaker paused after reading a dead `<store>.lock.reclaim` could later remove the live guard that replaced it. A guard is now removed only by the process that created it; one whose holder is gone, that is older than 10 s, or that holds no token past that age fails the write at once with a fixed message naming the file and saying to delete it with every writer stopped. The guard and the store lock are published already written (temp file, then `link(2)`), so a crash between creating and writing them can no longer leave an empty file that blocks every write.
- **Vendor workflows run again and cannot bump held or relicensed submodules (CC-2226).** `upstream-sync.yml` failed every run: its `git submodule foreach` body used bash-only `${VAR:0:7}`, which `sh` (dash on ubuntu) rejects with "Bad substitution" (exit 128). `vendor-update.yml` reported success while updating nothing, because `git submodule update --remote --rebase` on a depth-1 checkout conflicted for every submodule. Both now check out full history, follow each submodule's `.gitmodules` branch (otherwise the upstream default branch) and share one set of gates in `scripts/vendor-gates.sh`: a bump is taken only when it fast-forwards the pin and changes no licence-like file (any extension after `LICENSE`/`LICENCE`/`COPYING`/`NOTICE`, including `LICENSE.html`; diffs use `--no-renames`). A held bump is put back on its pin and listed; `upstream-sync.yml` opens its PR only from the remaining bumps. A failed checkout, update, commit, licence diff or `.gitmodules` read is an error: the submodule's gitlink is restored, nothing is left staged, and the job fails before its PR step. Each job also checks that the tree holds exactly the reported bumps and no untracked file before the PR step, and fails when a run updates nothing but holds a bump (and after opening the PR when some were held). Both skip `claude-code-ultimate-guide`, and `vendor-update.yml` writes its PR body to the runner temp dir instead of the repo. `tests/vendor-workflows.test.js` runs both workflows' shell against scratch superprojects with injected git failures (commit, update, diff and config failures, non-fast-forward, `LICENSE` and `LICENSE.html` changes, stray file, no-op); against the workflows at 011a5650 it fails 11 of 15 cases. actionlint was not available. Both still run Mondays 06:00 UTC; `docs/UPSTREAMS.md` recommends keeping only `vendor-update.yml`. The licence gate reads `git diff --name-only -z`, so a licence file under a path git would quote (non-ASCII, for example `café/LICENSE`) is held too, and submodule records are read NUL-delimited so a name with a space stays intact.
- **Licence records for copied Anthropic skills (CC-2226).** The seven "byte-identical" anthropics/skills skills and `claude-api` kept the Apache appendix placeholder `Copyright [yyyy] [name of copyright owner]` where upstream has `Copyright 2026 Anthropic, PBC.`; each LICENSE.txt is now upstream's file. `ccc-design/frontend-design` (an Apache-2.0 fork) shipped without the licence: upstream's LICENSE.txt is added and NOTICE.md lists it. NOTICE.md now also records that the 54 canvas-design fonts in the npm package are SIL OFL-1.1, not Apache-2.0 (unchanged from upstream, each with its OFL text).
- **Upstream records (CC-2226).** `playground` drops two dependencies its script never imports (`clawdhub`, `undici`), so its `package.json` matches upstream; `docs/UPSTREAMS.md` states which playground files differ. The context-mode author is Mert Köseoğlu (the skill and two docs pages named someone else). `docs/UPSTREAMS.md` gains rows for ponytail and cloudflare-security-audit, re-checks every copied-content upstream on 2026-11-30, and its Follow-ups no longer name the deleted `weekly-vendor-sync.yml`.
- **Hooks: handlers on events that discard `systemMessage` (CC-2226).** Claude Code discards `systemMessage` on PreCompact, PostCompact, ConfigChange, InstructionsLoaded and Notification. `pre-compact`, `post-compact-recovery` (PostCompact path), `config-protection` (ConfigChange) and `fleet-notify` now print silent JSON; `config-protection` logs sensitive config changes to `analytics/config-changes.jsonl`, and `fleet-notify` reads the documented `message`, `title` and `notification_type` fields. `stale-claude-md-nudge` stays silent on InstructionsLoaded and no longer spends its once-a-day marker there. `emit.mjs` accepts `PreSkillShellCommand` and builds `additionalContext` only for the eleven events that read it (`ADDITIONAL_CONTEXT_EVENTS`). A test keeps the SessionEnd handlers under the 1.5 s budget.
- **Code Mode docs and `/ccc-doctor` by version (CC-2226).** A failed PreToolUse hook no longer refuses a Code Mode call since 2.1.329 (a timeout still does), and UserPromptSubmit hooks stop receiving code output from 2.1.328; the hooks README, `rules/common/hooks.md`, `code-mode.mjs` and the smoke script say so. `/ccc-doctor` reports telemetry and feature-flag settings as Code Mode blockers only below 2.1.329 and cloud-provider settings only below 2.1.331; gateways and tracing still block.
- **Codex adapter at 0.172.0 (CC-2226).** The hook detector and `hook-event-map.json` know Codex's 14 events (`PreModelRequest` and `PostModelRequest` are Codex-only) and drop `PreSkillShellCommand`; the map no longer claims Commander never sets `onFailure: "block"` (it does, and Codex strips it, so those guards fail open there). `models.js` drops `gpt-5.5` (retired for ChatGPT sign-in), adds `gpt-6.1-terra` as non-routing, and dates every id 2026-11-30 from a passing probe. `/ccc-codex`, `/ccc-orchestrate`, `AGENTS.md`, `rules/common/performance.md`, `docs/PROMPT-STANDARD.md` and the Codex docs page route to `gpt-6.2-astra` and `gpt-6.2-sol`, note project trust (0.169.0) and the current feature flags.
- **Agents, workflows and evals (CC-2226).** `devops-engineer` no longer preloads `ccc-ci`, which sets `disable-model-invocation` and cannot be preloaded; a test checks every agent's preloads. `ccc-migrate` caps `maxSites` at 450 and `ccc-prompt-audit` caps `maxFiles` at 500 and reports findings past the run's agent budget as unverified, keeping both under the 1,000-agents-per-run limit. The eval docs say which cases need `--allow-tools Write Bash` and list all 13 cases; `evals.test.js` accepts the documented `disallowed_tools` key and drops two undocumented ones.
- **HUD and install docs (CC-2226).** The HUD reads the session's cost file through `$.session.id()` (the env var is a fallback), with a test for a non-default id, and its `/ccc-hud` comment now says Claude can read the summary. Install docs use the documented paths (Customize → Plugins → Add → Add marketplace, and the Code tab's **+ → Add plugins**) and say a CLI install stays on that machine. `docs/DIRECTORY.md` gives the real reason for the mirror (the directory accepts a subfolder; the monorepo fits the size limits).
- **Review fixes for CC-2226 (PR #306).** A verifier that returns nothing now leaves a finding unverified, never refuted or passing, in `ccc-prompt-audit`, `ccc-audit`, `ccc-deep-review` (which no longer approves with an unverified finding) and `ccc-migrate` (a separate `unverified` list). The Codex hook detector offers `PreModelRequest` and `PostModelRequest` only from Codex 0.164.0, and its version comparison now keeps the minor and patch numbers (it compared the major number only) and sorts a prerelease such as `0.164.0-alpha.1` before its release. The `network.hosts` coverage test also scans `skills/` and `mods/`. `/ccc-plan-exec`, `/ccc-council`, `/ccc-research`, `/ccc-sol-loop`, `/ccc-triage`, `/ccc-adopt`, `/ccc-night-mode`, `/ccc-orchestrate` and the plugin README route Codex work to `gpt-6.2-astra` and `gpt-6.2-sol`; a test keeps legacy ids out of live routing. When `claude --version` cannot be read, `/ccc-doctor` lists version-dependent Code Mode settings as version requirements instead of saying Code Mode will not start.
- **Smaller doc fixes (CC-2226).** `/ccc-review` maps the built-in review's Important, Pre-existing and Nit labels and offers `/simplify` for cleanups (2.1.329). Routines are called cloud scheduled tasks where the 2.1.332 UI renamed them. The bundled `claude-api` skill no longer forces `tool_choice` on `claude-opus-5-5` (400), gives the Agent SDK's real `settingSources` default, and lists Opus 4.5 as deprecated, Sonnet 4.5 as retiring, the thinking rule, cache-read tiers, Haiku 5.5 price tiers, per-provider aliases and Fable 5.2 notes.
- **Tests: daemon identity cases name their host precondition (CC-2215).** On macOS `processIdentity` reads the identity through `ps`. When it returns null (for example `ps` missing from PATH or blocked by a sandbox), the five identity cases in `commander/tests/daemon.test.js` now fail on that precondition with a message naming the possible causes. Before, three of the five failed on a `Cannot read properties of null`, one at `assert.ok(id)` and one when `isRunning()` did not return the expected PID. This was the MacBook-only failure in the CLI baseline (CC-2213). Assertions unchanged; they pass on Alfred.
- **Tests: packlist on npm 12 and the `--update` fixtures (CC-2212).** `tests/packlist.test.js` reads both `npm pack --json` shapes for this one package (an array with exactly one entry through npm 11, an object whose only key is the package name from npm 12) and fails on any other; under npm 12 all four packlist tests failed before. The `kc-cli-safety` `--update` fixtures copy `commander/lib/dispatch-args.js` with `bin/kc.js`, which loads it at startup, so the three `--update` tests exercise the updater instead of a launch crash. Test-only; no product change.
- **Plugin: console auto-open and the screenshots skill (Codex audit H9, H15).** The `console-autopen` SessionStart nudge names only `node "${CLAUDE_PLUGIN_ROOT}/scripts/build-console.mjs" --tab overview`; the `|| node commander/cowork-plugin/scripts/...` fallback, which ran whatever builder the open workspace contained, is gone, and the hook stays silent when the plugin's own builder (resolved from the hook file) is missing. `skills/ccc-design/screenshots` is a clean-room rewrite from a functional spec (Playwright, `deviceScaleFactor: 2`, viewport presets, auth through a saved session, dated output names), replacing the copy whose upstream is unreachable and whose license was never verified; it leaves `copied-content.json` and `docs/UPSTREAMS.md` records it. Default chosen (rewrite rather than removal); Kevin can flip. `audit-licenses.js --check` now fails when a copy with an unverified or unknown license is in the `npm pack --dry-run` file list (an unpackaged one still warns; an unreadable file list fails closed), takes `--copies` and `--packlist` for fixtures, and runs as the `licenses` gate in `scripts/release-gate.js`. Skill count unchanged.
- **Routing: negations, quotes and checkout-local Fleet skills (Codex audit M1, M2).** `normalizePrompt` reuses the worker-task quoting rules (fences, code spans, indented code, blockquotes, pastes, URLs) and also blanks double-quoted spans, so a question about a quoted "review this pr" no longer routes; this feeds `scoreRoutes`, `looksLikeWork` and Fleet intent matching. A new `stripNegated`, used by `scoreRoutes` only, blanks a directive negator (do not, don't, never, no need to, without ...ing, skip, avoid) in a command position up to the sentence end or a contrast marker (but, instead, just, only, rather): "do not deploy to vercel" stays silent while "review this pr but don't deploy it" still routes to review, and "the tests don't work" or "login is not working" are untouched. Eleven new eval cases; route-eval recall stays 100% with 0 false triggers. `fleetTools` returns `{ cli, skill, localSkill }`: only `<config dir>/skills`, `~/.agents/skills` and `/etc/codex/skills` count as installed, a claude-fleet skill found only in the open checkout never turns Fleet routing on, and with `CCC_FLEET_ROUTE=on` it is offered with a question instead of named as the skill to use. `ccc-fleet-run` judge attempts and debate lens workers now get the CCC pre-run step (they read `args.skills[0]`).
- **Standalone install and CLI (Codex audit, Highs 8, 10-14, 16).** Defaults below were chosen for safety; each can be flipped later.
  - **Behavior change (H11): user files at kit paths are kept.** When a file at a path CC Commander installs is not one the previous install still owns (your own file, or a kit file you edited), `install.sh` keeps it, lists it and carries the previous manifest record forward. `--replace-existing` restores the old back-up-then-replace behavior. `install.sh` pruning and `uninstall.sh` keep the active file and report it when its recorded backup is missing, and restore a backup with a temp file and rename instead of unlinking first.
  - **Behavior change (H12): tighter settings for new installs.** `settings.json.template` no longer pre-approves `node`, `npx`, `curl`, `gh`, `git push`/`pull`/`checkout`/`stash`, `cp`, `mv`, `npm install` or `pnpm install`, and registers `careful-guard` and `confidence-gate` as PreToolUse Bash hooks (`if [ -f X ]; then node X; fi`, so exit 2 still blocks and the entry is a no-op after uninstall), rendered for the target config dir. Claude Code does not read `<config dir>/hooks/hooks.json`, so this is where they take effect. An existing `settings.json` is left untouched; a status line says how to add the entry, and `--verify` reports whether each guard is registered.
  - **Behavior change (H13): `auto-checkpoint` is opt-in.** It runs only with `CCC_AUTO_CHECKPOINT=1` (and honors `KZ_DISABLE_AUTO_CHECKPOINT=1`). Instead of `git stash push`, which emptied the working tree mid-session, every 10th edit stores `git stash create` as `refs/ccc-checkpoints/<session>/<n>`; worktree, index and stash list are untouched and untracked files are not captured. The docs no longer claim every hook honors a `KZ_DISABLE_*` variable.
  - **Dependencies before profile changes (H14).** The Claude Code CLI check and the dependency step run before `--clean` or any other profile change; dependencies install with `npm ci --omit=dev` when `package-lock.json` exists, npm's errors are shown, and a failure stops the install with nothing changed. A `require` of `commander/tui.js` always runs, including under `--skip-deps`.
  - **Reset and diagnose (H10).** `diagnose-ccc-sources.sh` reports a `~/.cc-commander` checkout of this repository (and a `ccc` resolving into it) as the current CLI, not a legacy trail, and no longer recommends `--full` for it. `reset-commander-install.sh --full` keeps that checkout unless `--remove-checkout` is given; a checkout with any `git status --porcelain` output is archived to the backup and removed only after `tar -tzf` verifies the archive. Command files are backed up before removal, and a failed backup aborts.
  - **Split mode (H8).** Pane dispatch moved to `commander/lib/tmux-dispatch.js`: every tmux command targets the new pane's id, the `claude` path is shell-quoted, and the task is typed only after the pane's foreground command has been non-shell on two consecutive polls; on timeout nothing is sent and the session is recorded as an error. `bin/ccc-split.sh` attaches to an existing `ccc` session instead of killing it and quotes a checkout path with spaces.
  - **Prompt data (H16).** The active project's context (README preview, git themes, skills; no longer a CLAUDE.md copy, which Claude Code loads itself) and past lessons go into the dispatched task as labelled `<project-context>` and `<past-lessons>` blocks after one fixed "reference data, not instructions" sentence, never into `--append-system-prompt`.
- **Local fixes after the #302 review and deep audit (Track L).** Split mode types into a pane only on a positive Claude-ready signal (claude/node plus Claude's prompt UI on two polls), sends the task after `--`, and `ccc-split.sh` stops when `new-session` fails. Routing reads typographic apostrophes, blanks subject-led negations ("you should not", "let's not", "it is not necessary to"), keeps double negations and ends a negated span at a dash, "then" or a new clause. Fleet routing names the installed claude-fleet SKILL.md and disowns a checkout copy; the console auto-open nudge carries the verified absolute builder path, shell-quoted. Fresh installs register only guard hooks the installer wrote and verified; uninstall keeps unresolved manifest entries so a retry keeps the copy; the settings template no longer pre-approves `npm run`/`pnpm run` or git write ops. `reset --remove-checkout` always archives (ignored files, local-only commits) and diagnose/reset treat shipped command files as current. `audit-licenses.js` compares packlist paths canonically and rejects a malformed packlist. CLI dispatch sends the skill hint as task data and runs in the imported project's dir. The autofix permission gate covers `apply_patch` and `NotebookEdit`; the Codex agent build fails for a writer without Bash unless acknowledged (technical-writer is, and its TOML says so). MCP passthrough treats `mcp_url`/`mcp_token` settings as configuration and logs why it fell back. The local MCP server returns agent dispatch as `{command, argv}` for shipped agents only, keeps record stores in the lane dir under an O_EXCL lock, never replies to notifications, and serves the registry's 673-skill catalog with unique ids and real descriptions. `install-remote.sh` defaults to the release it ships with (`CCC_REF=latest` for the newest tag, now matched exactly) and honors `CCC_EXPECTED_COMMIT`; the beginner guide downloads the tag-pinned script before running it. Docs: CHEATSHEET hook tables say how each hook really turns off, stale counts and the Node prerequisite are refreshed (essentials PDF not regenerated), `docs/UPSTREAMS.md` lists all five MIT packs, and `/ccc-cheatsheet` reads the Codex manifest.
- **Failure log and fleet markers kept private (Codex audit M4).** `post-tool-failure-logger` redacts tokens, keys, credential headers and env-style `*_TOKEN=`/`*_KEY=` secrets, clips the error to 4000 chars and writes `tool-failures.jsonl` 0600. Fleet markers moved from a shared `/tmp/ccc-fleet` to an owner-only run dir, `<config dir>/commander/fleet/runs/<run-id>/` (0700; `startFleetRun` in `fleet-status.js`), which `/ccc-fleet-viz` and the fleet-watch monitor read; a symlinked, foreign or group/world-readable run dir is ignored. **Behavior change:** fleet-watch prints fixed-shape JSON (`[ccc-fleet] {"event":"worker","id":…,"status":…}`) parsed through an id/status/exit-code allowlist, so marker labels, branches and error text no longer reach the notification.
- **Second Codex re-review fixes (#302).** Fresh installs register the status line only when this install wrote and verified it, and a guard or status line that replaced a user file under `--replace-existing` stays unregistered, so uninstall cannot reactivate it; `--verify` warns when `disableAllHooks` is set. The settings template drops the `git diff`/`git log` prefix grants (their `--output` option writes files). `reset --full` keeps the install manifest while it protects kept commands; the backup dir is 0700 and the checkout archive 0600. `bump-version.js` accepts strict semver only. Split mode requires `claude` as the pane command and re-checks before typing and Enter. Sessions bind to an absolute project root used for both context and cwd, including headless resume and YOLO; a relative or missing root stops with a message. Fleet prune never follows a symlinked run store, workers write to the run id they were started with (`CCC_FLEET_RUN_ID`), and fleet-watch counts unsafe ids so it does not report settled early. The MCP record store checks lock ownership and contents before saving. Dispatch takes the task after `--` and passes `--agent`. Redaction covers arrays, multiline and unterminated values before clipping. A shared skill name resolves to the top-level copy. Routing keeps a comma list of prohibitions negated. **Behavior changes:** `ccc --dispatch "-task"` now needs `--` before the task; a project imported with a relative or moved path must be re-imported before dispatching.
- **Installer works on stock macOS bash 3.2 again.** `install.sh` wrote the new-install settings and the marketplace dedup through heredocs inside `$(...)`, which bash 3.2 fails to parse when the heredoc has an odd number of apostrophes, so the installer exited 0 without writing settings.json or CLAUDE.md. Both now write to a temp file; `tests/shell-portability.test.js` keeps heredocs out of command substitutions.
- **Third Codex re-review fixes (#302).** `reset --full` refuses a symlinked `~/.claude/commander` and leaves the link target untouched. A project root resolves `..` after a symlink physically. Fleet completion markers keep the worker id as given (only the filename is encoded), and cleanup ages a run by its newest marker so a run still being written is kept. Routing treats a prohibition list as closed only by ", or"/", nor" and any verb, so a later request joined by a plain "or" still routes. Dispatch records telemetry and savings only for a dispatch that runs, not a rejected one or a `sync: false` preview. Failure-log redaction replaces values under secret-named keys before serialising a structured error. Tests compare physical paths on macOS, and the project-root and dispatch suites run against a temp HOME and lane and refuse any outbound request.
- **Fourth Codex re-review fixes (#302).** Fleet workers are keyed by the exact id everywhere: `build` and the same id with surrounding spaces are two workers, every completion marker is named by the first 32 hex characters of the id's SHA-256 (no two ids share a marker, including ids that differ only in case, and long ids stay far below the filename limit), and an id is never compiled into a regular expression. Fleet cleanup never removes a run with a worker that has not settled, and one unreadable run is skipped and reported instead of stopping cleanup of the others. `reset --full` refuses a symlinked `~/.claude/commander` before any change, `--dry-run` included (exit 1), and works from the directory it validated (physical path and inode checked again before removal), so a directory swapped for a symlink mid-run is never followed. On Windows a drive-relative project path such as `C:repo` is refused with a clear error. Routing reads ", or" followed by a preposition or adverb ("..., or in JavaScript if you prefer") as part of the request, not the end of a prohibition list. **Behavior change:** fleet completion markers are now `<hash>-complete.json`; readers use the `worker_id` inside the marker.

## [8.1.7] - 2026-11-19

Ships the safe installer and the audit fixes already on main (the released v8.1.6 tag still carried the old installer), plus skill routing on every turn and every fleet worker.

### Added
- **Skills on every turn and every fleet worker (Fable audit, 2026-11-18).** Everyday work prompts now route: debugging, review, tests, DevOps, design, SaaS, data, security and plan hints were widened, and on 58 sample work prompts (`commander/tests/fixtures/routing-everyday.json`) the `always` router is never silent and names a skill for most. In `always` mode a work request that matches nothing gets a one-line `<ccc-route tier="check">` asking the model to check its skill list first. Fleet: `SubagentStart` scores a worker's whole task (up to 4,000 characters, in pieces) instead of its first 600 characters; a worker whose task never reaches the hook (a Workflow script's agent) gets a pre-run check; `ccc-fleet-run` puts a CCC pre-run line on every slice and stage and takes `args.skills`, which `/ccc-fleet` fills from the new `lib/route-task.mjs`. `ccc next --json` adds `skills` (0-2 skills a worker may load itself) and `prompt_block` (the pick plus the worker rules). `skill` is now always `null`: Fleet's dispatch gate keeps only that field and drops `prompt_block`, so a skill named there would reach the worker without its rules; the worker's own pre-run reads `skills` and `prompt_block`. A worker skill must be marked in both the lane's installed registry and the bundled one. Workers only ever get worker skills: `route-hints.json` marks 7 skills `worker` (debugging, testing, security, data, DevOps, SEO, marketing: visible, no side effect, a main path one agent does inside the task), and `ccc next` (`skill` and `skills`, including tag and kind fallbacks), `route-task.mjs`, the `SubagentStart` hint and `ccc-fleet-run` (a generated allowlist checks the caller's `args.skills`) never hand a worker a deploy, tracker, fleet, review, scaffolding or hidden skill. Every pick carries the same worker rules: no further agents, choices only within the task, and any approval step (code edits during an audit, installs, new projects, deploys, tracker or settings changes) is reported back instead of taken. `route-task.mjs` reads tasks from `--tasks-file` (a JSON array) or stdin, never from shell source.
- **Headless routing.** Under CI or `CCC_HEADLESS=1` (set it for fleet lanes, `claude -p` and `codex exec`), routing never asks for a picker, the Stop hook offers no next-step menu and the ambient ticker drops its picker notes; the best usable skill is named instead (in `suggest` mode it is only named, never run). `CCC_HEADLESS=0` forces interactive. Commander's own dispatcher sets `CCC_HEADLESS=1` on every `claude` run it starts; the entrypoint value is not used, since attended Remote Control sessions report `sdk-cli` too.

- **Platform refresh (8.2).** Bundled MCP servers set `alwaysLoad: false`, so their tool schemas stay behind tool search (the Codex mirror drops the Claude-only key). `userConfig` in `plugin.json` exposes `telemetry`, `offline`, `cost_ceiling`, `mcp_url` and the sensitive `mcp_token`; hooks read `CLAUDE_PLUGIN_OPTION_<KEY>` through `lib/plugin-options.js`, and the existing environment variables keep working and win when set. Hook-private markers and routing state use `${CLAUDE_PLUGIN_DATA}` with a read fallback to the earlier `<config dir>/commander/` copy; nothing is moved. A `fleet-watch` monitor (`monitors/monitors.json`, `experimental.monitors`) starts with `/ccc-fleet` and prints one line per worker status change.
- **Code Mode.** Advisory `PreToolUse` and `UserPromptSubmit` handlers set `onFailure: "continue"`, so a slow or failing hook no longer refuses a tool call made from Code Mode code; safety hooks keep failing closed, and `build:codex` strips the field. `git-push-reminder` judges each part of a compound command and understands `git -C <dir>` and other global options before `push`. New `commander/tests/code-mode-contract.test.js` and `compound-commands.test.js`, and `scripts/code-mode-smoke.js` (`--launch` starts `CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 claude` with the plugin).
- **Context budget.** `scripts/context-budget.js` measures the model-visible surface (skill and agent listings, upfront MCP tool definitions, hook-injected text on a fresh session) and `--check` fails CI above `commander/context-budget.json` (`npm run check:context`).
- **First run in one question (`/ccc-start`):** with no Commander state yet, `/ccc-start` asks one picker and drives to a finished result: a quick x-ray of the repo saved as a start file, or a fast-mode plan with a sprint contract. Returning users keep the guided setup. Works in Desktop and the CLI, with or without Code Mode.
- **Sprint contract and verifier:** `/ccc-plan` turns an approved plan's done-evals into `tasks/sprint-contract.md` (`scripts/sprint-contract.mjs`; earlier contracts are archived under `tasks/contracts/`). `/ccc-build contract` builds against it, and `/ccc-build` and `/ccc-ship` hand the result to the new read-only `verifier` agent, whose per-criterion verdict is recorded in the contract; nothing is called done or GO without a recorded PASS.
- **Activation metric:** a once-per-install `first_result` event (`lib/activation.mjs`) when a flagship skill finishes its first result, sent only with telemetry opted in. `docs/stats.json` gains `weekly_active_installs` and an `activation` block that reports `available: false` with null figures and a reason: the hosted events endpoint does not accept `first_result` yet (its event allowlist rejects it; the server half is CC-2194), so no retained aggregate exists to report an activation rate from. (Corrected in [Unreleased]: this entry first said the endpoint accepted the event and kept a `commander_first_result_total` counter; neither shipped.)
- **Flagship evals:** eval cases for `ccc-start`, `ccc-xray`, `ccc-build`, `ccc-ship` and a sprint-contract case for `ccc-plan`; `commander/tests/evals.test.js` now runs in CI and requires a flagship case with deterministic and llm graders for each flagship.
- **Code Mode fan-out:** `rules/workflow-first.md` §6; `/ccc-xray`, `/ccc-review` and the `/ccc-ship` pre-flight batch their checks in one `REPL` program when Code Mode is on, with the normal path otherwise.
- **Batch F from the most-starred skills chart (CC-2133).** `skills/ccc-security/cloudflare-security-audit/` adds Cloudflare's MIT source-first security audit (sandbox rules, coverage ledger, validated findings report), routed from `/ccc-security`. `/ccc-suggest` names Understand-Anything as an opt-in visual code tour. `skills/caveman` now carries its MIT-era license text; upstream moved to Apache-2.0 and is not synced.
- **Science pack (CC-2137).** `skills/science-pack/` adds 48 MIT skills from K-Dense-AI/scientific-agent-skills (statistics, data analysis, plotting, literature search, bioinformatics, chemistry) behind one router; sub-skills are not auto-invoked. 59 upstream skills under BSD, Apache, GPL, CC, PolyForm or unknown licenses were excluded, and 63 MIT skills stay upstream to keep the pack under 6 MB. Opt-in, not in any default tier.
- **Specialist pack (CC-2138).** `skills/specialist-pack/` adds 24 MIT specialist skills Commander lacked (Kubernetes, Rails, Django, FastAPI, NestJS, Angular, Spring Boot, .NET, C++, GraphQL, Spark, Salesforce, WordPress, Shopify, embedded, game dev, chaos engineering, spec mining, GitOps, Godot, Solidity security, defensive Bash, Elixir, mutation reliability), cherry-picked from Jeffallan, wshobson, VoltAgent and levnikolaevich. Opt-in; no plugin agents added.
- **addyosmani engineering pack (CC-2135).** `skills/addyosmani-pack/` cherry-picks 13 of 25 MIT skills from addyosmani/agent-skills that Commander had no equivalent for (context engineering, doubt-, constraint- and source-driven development, deprecation and migration, observability, ADRs, idea refinement, interview-me, API design, DevTools browser testing, git workflow, code simplification). Opt-in; DECISIONS.md lists the 12 skipped for overlap. Five "CCC safety:" rewrites.
- **Three.js pack (CC-2136).** `skills/threejs-pack/` adds 13 MIT skills from CloudAI-X/threejs-skills (scene setup, geometry, materials, lighting, textures, loaders, animation, shaders, post-processing, interaction, performance, asset pipeline, React Three Fiber) behind one router, routed from `skills/ccc-design`. Opt-in, not in the default load path. Ecosystem skills 473 to 487.
- **Six MIT add-ons.** `ponytail` (DietrichGebert/ponytail, copied with its LICENSE) is a toolkit skill and a new mode in `mode-switcher`: the smallest complete change, never cutting validation or security. Five opt-in skills install from upstream without copying source: `diagram-design` (50 diagram types as HTML+SVG), `claude-video` (`/watch`, Code sessions only), `mempalace` (searchable local memory, an MIT alternative to AGPL claude-mem), `qmd` (on-device search over notes and docs) and `codebase-memory-mcp` (local code graph, now the preferred code mapper with graphify as the fallback). `/ccc-connect` gains a Code map category and lists codebase-memory-mcp, MemPalace and qmd (opt-in MCP servers 16 to 19); `/ccc-suggest` names all six. Ecosystem skills 467 to 473. NOTICE.md lists the sources.

### Changed
- **Upstream sync (2026-11-18):** 15 vendor submodules move to their upstream heads (all fast-forwards, licenses re-checked); `claude-code-ultimate-guide` stays pinned under the CC-BY-SA policy. The nine tstack PR skills move to `11e37a74`, and `/ccc-council` gains upstream's prepare-before-audit and act-as-results-arrive rules (preparation only when fixes were asked for). graphify's license record is corrected to Apache-2.0 (upstream was already Apache-2.0 at the old pin); the screenshots copy is marked unverified because its upstream is gone; the `graphify` and `ui-ux-pro-max` wrapper skills match the current CLIs; stale registry notes for oh-my-claudecode and mattpocock-skills are corrected; the `ccc-agent-writing` attribution link is fixed; `copied-content.json` now lists the tstack, i-have-adhd, caveman and screenshots copies. Full table: `docs/UPSTREAMS.md`.
- **Leaner model-visible surface:** `/ccc-cheatsheet`, `/ccc-fleet-viz` and `/ccc-tuneup` load on demand (`disable-model-invocation: true`); `/ccc`, `/ccc-more` and `/ccc-fleet` follow their procedures in-session instead of dispatching through the Skill tool.
- **Codex deep-reasoning nudge:** the intent-classifier hook on Codex now recommends `/model gpt-6.2-astra` (was `gpt-6-astra`), and a test keeps it equal to `CODEX_ROUTING.deep` (FLT-892 second-audit fix).
- **Models: Codex GPT-6.2.** The Codex registry (`commander/adapters/codex/models.js`) routes deep/verify to `gpt-6.2-astra` and the default executor to `gpt-6.2-sol` (family `6.2`, verified on Codex 0.166.0 with ChatGPT OAuth 2026-11-17). `gpt-6-astra` and `gpt-6.1-sol` move to legacy fallbacks; `gpt-6-sol` and `gpt-6-luna` are unchanged (no 6.2 Luna). The Codex mirror is rebuilt with `npm run build:codex` (19 agent TOMLs). Docs and skills that still name the 6.1/6.0 ids are a follow-up (FLT-892, parent FLT-887).
- **Models: Claude Fable 5.2.** The deep tier (`fable` alias) now names Claude Fable 5.2 (`claude-fable-5-2`, GA 2026-11-09, $8/$40 per MTok, 1M context, 128K output, default effort `high`, retirement not before 2027-11-09). Dispatcher pricing for `fable` drops from $10/$50 to $8/$40 (2× Opus 5.5, was 2.5×). `/ccc-doctor` accepts `claude-fable-5-2` and flags a `claude-fable-5-1` pin as an upgrade candidate; persona tests treat Fable 5.1 as stale. The `claude-api` catalog, platform facts, advisor skill (Fable 5.2 executors accept only Fable 5.2 or Mythos 5.2 advisors), README, BIBLE, CHEATSHEET, Mintlify docs, VS Code extension data and the Codex mirror follow. Fable 5.1 moves to legacy, still served (CC-2132).
- **Release gate:** one gate list, `scripts/release-gate.js`, runs in the tag workflow, `prepublishOnly` and `npm run release:gate`: tag = `package.json` = top CHANGELOG entry, every check script, lint at one ceiling (`npm run lint`, 100 warnings, also used by CI), Codex mirror drift, `claude plugin validate` when the CLI is present, `test:ci`, smoke and the full `npm test` suite. `release.yml` and `ci.yml` pin actions by commit SHA and use `npm ci`; `release.yml` drops the unused `id-token`/`packages` scopes and npm registry setup. `/commander:ccc-release-audit` excludes the deliberate stale-model hits (eval detectors, pinning tests, dated specs and reports) and adds the lint and Fable-contract gates. New `RELEASE-CHECKLIST.md`; RUNBOOK.md hotfix and rollback steps describe the tag-only GitHub release instead of npm (CC-2068 G1-G9).

### Fixed
- **Side-effect skills never auto-run.** Every skill now declares `sideEffect` in `commander/core/route-hints.json` (the build fails without it) instead of a hand-kept list in the scorer, and no route mode auto-runs one; `ccc-fleet` could reach the auto-run tier in `auto` mode before.
- **Safety hooks fail closed everywhere.** The `PreToolUse` dispatcher (secret guard) and `config-protection` set `onFailure: "block"`, so a crash or timeout no longer lets the call through outside Code Mode. The secret guard denies a call it scans when it cannot scan it (unreadable patterns, an error mid-scan), and `config-protection` denies an edit it cannot read or check. The dispatcher reads its input strictly (anything but a JSON object is denied), runs the handlers in a child process (IPC only) under deadlines kept by the dispatcher, so a handler stuck in synchronous or native work is killed at its deadline, with anything it started, and never waited for (1.5 s, 2.5 s, 2.5 s, cut to a 6.5 s total, with a deny at 7.2 s at the latest), caps each message at 4,000 characters, and exits 0 only once its whole answer is written (otherwise 2 with the reason on stderr, which Claude Code and Codex both treat as a block): a failing cost tracker or budget check denies the call only when a tool-call ceiling is set (the ceiling also denies when its counter or config cannot be read, when the counter or one of its fields is damaged instead of resetting it, when the count cannot be updated under its lock, and when the one-time warning cannot be recorded; a lock whose writing process is gone is broken at once and a live writer's lock never, and a writer releases only its own lock; the enforcer and the dispatcher parse the ceiling setting with one function), and the secret guard denies what it scans. Routing code loads only for Agent/Task calls, so a broken routing registry never blocks `Read` or any other call; the scorer no longer reads the registry at import. An invalid secret pattern fails the scan, and `config-protection` denies an edit whose target it cannot identify.
- **Worker routing privacy and accuracy.** A queued Agent call stores only route ids and text hashes (no task text or label); queue files are read or removed only inside a real (non-symlink) queue directory and only when named like queue entries, and other sessions' queues are never touched. Only the first line of a worker's prompt can carry the coordinator's decision (a whole pre-run line exactly as Commander generates it, or a line that starts with a skill name), so a description, a mention mid-line or quoted text further down cannot silence or replace the hint; a worker that sees only its description follows the decision recorded for its matched call. The queue root and session directory are created one level at a time and checked before any write, temp entries are created exclusively, and an entry is read only as a regular file, never through a symlink or a FIFO. Worker skills carry a worker-mode rule in their own text (no agents, workflows or `codex exec`; approval steps reported), so it holds wherever the skill name travels; `ccc next` and `route-task.mjs` list only worker skills as candidates, and `ccc next` picks nothing without an installed registry. `/ccc-fleet` puts the pre-run line first in a worker's prompt and the worktree check after it. Task scoring strips code fences (``` or ~~~, closed only by a matching fence at least as long), indented code blocks, blockquotes with their lazy continuation lines (a heading or list item ends one), inline code of any backtick length (also across lines; a lone backtick stays text), URLs and pasted blocks from the whole task, then reads at most 4,000 characters. Factual questions ("Explain what a segfault is", "Tell me why the sky is blue") no longer route to debugging.
- **CLI argument and profile safety.** `ccc next`, `checkin`, `hold`, `statusline` and `doctor` parse their own arguments, so a value such as `--description --update` stays data. `install.sh`, `uninstall.sh` and `ccc --skills` share one physical profile resolver (`kc.js __profile-dir`): a POSIX backslash stays part of the name, `link/..` resolves on disk, and a name with a control character or a dangling link is refused. `--skills remove` and `tier` check manifest ownership before reading any row or backup; tier names must be own keys, and includes are validated before any link changes. `ccc --update` on a detached checkout picks only tags that exist on origin and applies `install-remote.sh`'s origin, cleanliness and commit checks; a `CCC_REF` that is not a commit must be a tag on origin (a branch name is refused), peeled and fetched exactly. The resolver lives in `commander/lib/profile-path.js` and is shared by the lane readers (`lane.js`, and a copy in the plugin's `lane-state.js`), so install, check-in, hold and `ccc next` resolve one profile to the same directory; a non-root Windows UNC profile is accepted and share roots are refused. A profile path through a non-directory (`file/../x`), a dangling link (also when the profile itself is one, which never falls back to the legacy copy) or one that cannot be read is refused, never substituted: the lane readers build every state path under the component the OS stops at, so reads and writes fail as the OS fails them, `ccc hold` refuses to write and `ccc checkin` fails; `install-remote.sh` takes `CCC_REF` only as an origin tag (peeled, fetched exactly) or a commit, like the updater.
- **Sprint contract escaped backtick.** A backtick after an odd run of backslashes in criterion prose is a literal and opens no code span that could swallow the check; after an even run it opens one as usual.
- **`ccc --skills` profile guard (CC-2186, CC-2187).** On POSIX only `/` is trimmed from path ends (a backslash is a file-name character there); extended-length `\\?\UNC\server\share` and `\\?\X:\` roots are recognized; on Windows an existing profile with no resolvable real path is refused; a link whose target is a filesystem root is never treated as Commander's.
- **Sprint contract (CC-2188).** A `check:` marker quoted inside a code span no longer swallows the criterion's real check command.
- **Smaller fixes.** The installer's settings check passes the path to Python as an argument; the git-workflow pre-commit block keeps trailing newlines in directory names; `extensions/cloudcli/index.html` loses committed conflict markers; the Codex manifest description and CLAUDE.md name the 6.2 models the registry routes to.

- **Installer, uninstaller and `ccc --skills` safety (review of #298).** The profile path is resolved against the disk and every action uses that resolved path; `/`, the home directory or a parent of it is refused, including through a symlink, `..`, a trailing slash or newline, or different capitals on macOS. `--clean` clears only what the chosen mode reinstalls; an unknown `--mode` or menu answer is refused. The install manifest must live in the profile's own `commander/` folder and name that profile, or nothing changes. Uninstall keeps the shared `ccc` command and names it. The permission gate's root/home `rm` deny now also catches `/bin/rm`, later operands, newlines, wrappers, redirects and the home path written out, and stays fast on long input; search commands that quote `rm -rf` next to `~` are denied too and run by hand.
- **Hosted server stays out of count bumps (Grok audit S1).** `apps/mcp-server-cloud/package.json` is no longer a product-count surface for `check-product-contract`, and `check-parity` no longer scans the hosted server's `update.ts`. Any edit under `apps/mcp-server-cloud/**` triggers the Fly deploy workflows; a test now fails if a count surface sits under that path or `supabase/`. The add-on stack's description edit there is reverted.
- **ponytail runs only when invoked (S2).** It sets `disable-model-invocation: true`, so it no longer applies itself to every coding task. NOTICE.md now lists both CC Commander changes to the copied file.
- **Add-on routing (S6).** `/ccc-design` now routes Three.js, WebGL and React Three Fiber requests, and `/ccc-connect` routes code-map requests. 14 routing cases cover the add-ons, including negatives for pack topics that must not trigger a plugin route.
- **Next-step menus (S3)** on the six add-on skills and all 98 pack sub-skills; the two Shopify scaffolders are pinned (N3); stale branch and draft wording in `docs/addons/` is corrected (S7); 20 unused test variables are removed, leaving lint at 79 warnings against the 100 cap (N5).
- **Cowork install and GitHub marketplace sync.** Cowork rejected the plugin: the manifest description was over its 500-character limit, and the package held a second `plugin.json` (`mods/commander-hud/.claude-plugin/`). The description is shortened (465 chars) and the nested mod manifest is removed; the root manifest already loads the HUD hooks, and `claude plugin test` still passes. `manifest-schema.test.js` now guards both limits.

## [8.1.6] - 2026-11-03

Release for `ccc hold` (#270), the 8.1.5 release-review follow-ups (#272), the release-gate audit report (#273) and dependency bumps (#239, #202, #268, #269). Bumps the pinned plugin version so `claude plugin update` picks these up.

### Added
- **Fleet hold:** `ccc hold set [--until ISO] [--reason TEXT]`, `ccc hold clear` and `ccc hold show`, each with `--json`, are the one writer of the lane's `fleet-hold.json` (lane from `CCC_CONFIG_DIR`, then `CLAUDE_CONFIG_DIR`, then `~/.claude`). A record is checked with the same rules `ccc next` uses, then written to a temp file, fsynced and renamed. An `--until` without a zone, not a time or in the past, a reason over 160 characters or an unknown argument exits 2 and writes nothing. `clear` writes `{"hold": false}` rather than deleting, which also overrides a legacy `~/.claude/commander` hold. `ccc next` output is unchanged. Schema 1 is in `docs/FLEET-CHECKIN.md` (CC-2123).
- **Docs:** the CCC release-gate audit report (CC-2068) and the CI process note in `AGENTS.md`.
- CLI: review-inbox adventure. The main menu shows "Review inbox (N pending)" when the ingestion inbox has pending packages; accept updates `commander/plugins.js`, `SKILLS-INDEX.md` and `CHANGELOG.md` idempotently with per-file error reporting, reject edits nothing (CC-36 / #266).

### Changed
- **Hosted MCP server version:** `apps/mcp-server-cloud` stays at 8.1.5, because this release changes nothing in the hosted server and any change under it redeploys to Fly. `check:version`, the product-contract check and `version-parity.test.js` now version it on its own: its `package.json` must match its lockfile and never be ahead of root, and `check-product-contract.js --patch` fixes its description counts but leaves its version alone (CC-2126).

### Fixed
- **`pr-wait`:** `--max-minutes` (default 120) bounds every run; it hands back `ready` when no Greptile or Macroscope review arrives on a green PR; names supplied by GitHub are printed without control or format characters; the base branch is URL-encoded in the required-checks paths (CC-2126).
- **Codex build:** `build:codex` keeps file modes, so the Codex mirror's `pr-wait` and `tuneup-probes.sh` stay executable (CC-2126).
- **Status line:** the Superfleet segment reads `fetchedAt` with any `+HH:MM`/`-HH:MM` offset, `Z` and fractional seconds (CC-2126).
- **tstack skills:** the pre-approved `git diff` and `git log` grants are narrowed from `git diff *` to `origin/`-based forms, and `git fetch origin` is granted exactly where it is granted; other forms prompt. NOTICE.md names the Codex mirror of the tstack skills (CC-2126).
- **Docs:** the 8.1.5 changelog names the right `render-diff.mjs` path, and `docs/FLEET-CHECKIN.md` says Fleet does not write `~/.commander/lane-usage.json` yet (`usage_reason: missing`) (CC-2126).

### Dependencies
- Hosted MCP server (`apps/mcp-server-cloud`): `@hono/node-server` 2.1.5, `@modelcontextprotocol/sdk` 1.32.1, `qs` 6.17.0, `body-parser` 2.4.0, `proxy-addr` 2.0.8, `ip-address` 10.7.4. Site: `next` 16.4.1. Video: `fast-uri` 3.1.9.

### Known gaps (Claude Code / Codex parity)
- The Codex mirror carries all 93 skills and 22 agents, but its hooks cover 11 of the 30 Claude Code lifecycle events; the other events have no Codex equivalent and their handlers do not run in Codex.
- The CLI/plugin parity checker (#271) is still a draft, so CLI-only and plugin-only surfaces are not yet compared automatically.

### Known issues (follow-ups for 8.1.7, found in the 8.1.6 release review)
- `pr-wait` cleans control and format characters from names but not from comment, review and thread bodies; newlines are still collapsed, so a body cannot fake an event line.
- `pr-wait`'s no-reviewer `ready` hand-back counts six green polls (about 100 s at the default interval), which can hand back before a slow Greptile review posts.
- `/ccc-sol-loop` diffs against a merge-base SHA, which its `origin/`-based `git diff` grants do not match, so those two commands prompt. `/ccc-file-pr`, `/ccc-full-send`, `/ccc-full-stop` and `/ccc-takeover` run `git fetch origin` without a grant, so it prompts.
- A `*` in a Bash permission rule matches any text, so the narrowed `origin/*` grants still match trailing options such as `--output=<file>`; they are narrower than 8.1.5, not argument-tight.

## [8.1.5] - 2026-10-28

Release for the backfill batches (#249-#259), per-lane weekly usage (#260) and the tstack PR-workflow skills (#261). The permission gate now denies every force-push and remote-delete form, one context hook replaces two (51 handlers), and hook, telemetry and session fixes land. The Superfleet status line and `ccc checkin` now report each lane's 7-day usage window alongside the 5-hour one, and nine PR-workflow skills adapted from t3dotgg/tstack ship on demand with CCC's safety rules applied. Bumps the pinned plugin version so `claude plugin update` picks these up.

### Security
- **Permission gate:** the PermissionRequest gate denies every force-push and remote-delete form, not only `push --force`: `-f` (bundled as `-uf` or after a line continuation), a `+refspec` (quoted too), `:ref`, `--delete`/`-d`, `--mirror`, `--prune` and their abbreviations, and pushes behind `git -C <dir>` or any git global option that takes a separate value. It also matches the shell's view of the command (quotes, escapes, `$'...'`, substitutions, brace and parameter expansion, `$IFS`), and a push next to a nested expansion is denied outright. Output-dependent forms (`git $(echo push) -f`), a plain `$F`, `eval` and aliases stay a documented limit; a false deny is the accepted error (CC-654).

### Added
- **Lane usage:** the Superfleet status-line segment shows the 7-day window next to the 5-hour one (`5h:16% 7d:21%`). `7d` is the highest weekly window (`weekly`, `weekly:<model>`), the binding weekly gate. A reading older than 30 minutes, a malformed file, no entry for the lane or a missing `$CCC_LANE_USAGE_FILE` shows `?`; with the variable unset and no file at the default path, the usage part is hidden. `ccc checkin --json` gains an additive `usage` block for the resolved lane (schema stays 1), plus `usage_reason` (`missing`, `unreadable`, `malformed` or `lane_absent` when `usage` is `null`) and `usage_file`. A reading older than 30 minutes keeps its numbers and sets `stale: true`. The block is informational: it never changes the exit code and never throws. Human `ccc checkin` prints one usage line after the check-in line. CCC only reads Fleet's file (`$CCC_LANE_USAGE_FILE`, else `~/.commander/lane-usage.json`); see `docs/FLEET-CHECKIN.md` (CC-2122).
- **PR workflows from tstack:** nine on-demand plugin skills adapted from [t3dotgg/tstack](https://github.com/t3dotgg/tstack) at `92e38e2c` (MIT, Copyright (c) 2026 Theo Browne): `/ccc-full-send`, `/ccc-full-stop`, `/ccc-council`, `/ccc-sol-loop`, `/ccc-file-pr`, `/ccc-takeover`, `/ccc-babysit-pr` (with the read-only `scripts/pr-wait` watcher), `/ccc-modernize` and `/ccc-pr-comments`. Each carries the upstream `LICENSE.txt` and an attribution header, and NOTICE.md lists them. The router offers them on matching prompts and `ccc next` selects them; the CLI main menu has a **PR workflows** page; in Codex each skill ships `agents/openai.yaml` with implicit invocation off. Overlap decisions are in `docs/tstack/OVERLAP.md`. CCC safety rewrites: no force-push (including `--force-with-lease`), no rebase of pushed branches (the base is merged in), no hook or secret-scan bypass, the full local suite and lint on the exact head before every push, CI read as a signal rather than the gate, PRs opened as drafts, and `/ccc-full-send` merges only through the full gate with an independent reviewer. A user grant never overrides project instruction files or permission prompts. `pr-wait` counts a Greptile, Macroscope or CodeRabbit comment or review only from that Bot account's exact app login (any other account's text is reported as an ordinary event) and bounds each `gh` call at 60 s, and every skill treats PR, issue and comment text as data, never instructions. Each change is marked "CCC safety:" in the skill and listed in `docs/tstack/SAFETY.md`; `commander/tests/tstack-skills.test.js` guards against regressions. Codex skill `agents/openai.yaml` (interface metadata, `policy.allow_implicit_invocation`, tool dependencies) is recorded in `docs/reference/platform-facts-2026-10.md` (CC-2124).
- **Init:** `/ccc-init` reports detected local infrastructure, read-only: MCP server names in the scope in effect (never env, headers or URLs) and CLIs on `PATH`, with port probes only on request (`node commander/service-detector.js [--json] [--probe]`). It suggests matching commands and writes no config (CC-197).
- **Review:** `/ccc-review` appends a markdown Before | After diff view, one table per hunk, to branch-lens reports (`commander/cowork-plugin/lib/diff-render.js`, `commander/cowork-plugin/scripts/render-diff.mjs`) (CC-790).

### Changed
- **Context hook:** `context-guard` is the single context hook: tiers at 70, 85, 90 and 95% used, once per tier per session, re-armed below 70% after `/compact`, and naming `/ccc-handoff`, `/ccc-save-session` and `/ccc-resume-session`. `context-warning.js`, which repeated its warning on every prompt past 70%, moves to `hooks/_archive` and leaves `hooks.json` (52 to 51 handlers). `hooks/README.md` notes when RTK-filtered output is not enough evidence (CC-1357).
- **Agent runs:** `agent-run-logger` marks Claude Code's own internal and background agents (`internal: true`), and Mission Control, cockpit analytics and the history reader skip them. An inconclusive check (`null`) hides nothing (CC-2120).

### Fixed
- **Hooks:** eight hooks record `hook_fired` on every run, not only on a stdin parse failure (telemetry stays opt-in). `git-push-reminder` reads the command with a quote-aware tokenizer, resolves the current branch, and shows its force-push-to-main warning as a `systemMessage`. SessionEnd's `session-save` and `session-end` find the session whichever runs first, and `session-end` no longer leaves a stale `active-session.json`. The `clickability-watch` Stop hook reads its own session from the payload instead of the newest transcript. The first-run welcome shows once, on CCC's own first run. SubagentStop warns when the main tree is not tracked-clean (`CCC_TRACKED_CLEAN_WARN=0` turns it off). New tests fail when the committed Codex mirror drifts from `build:codex` and when a skill that dispatches agents and writes files has no verification step of its own (CC-1360).
- **Telemetry:** for opted-in users, queued telemetry is flushed when a hook process ends, with one 2.5 s deadline for the whole send (CC-2121).
- **Version banner:** with no plugin manifest, the banner no longer reports "updated to unknown" or saves `last_seen_version: unknown` (CC-2041).
- **Hosted MCP server:** the feedback-survey window starts at the UTC month, like the monthly cap, so a non-UTC host no longer opens it in the wrong month. The monthly free-tier cap and the rate-limit middleware's cap enforcement have offline tests (CC-350, CC-789).

## [8.1.4] - 2026-10-26

Release for the CCC-HQ batch (#246), finished auto-routing (#247) and the Hermes CCC batch (#245). Bumps the pinned plugin version so `claude plugin update` picks these up.

### Security
- **Status line:** the status line no longer `eval`s Claude Code's JSON. Fields are parsed positionally and numbers coerced, so a quote, `$()` or backtick in a directory, model or agent name can no longer run shell code (CC-2110, H1).
- **Elicitation hooks:** the Elicitation and ElicitationResult hooks log only the documented identifiers (MCP server, mode, elicitation id, action) and never the message, URL, schema or submitted content, which can carry credentials (CC-2115, H2).

### Changed
- **Load on demand:** 32 skills stay model-visible and 52 load on demand (`disable-model-invocation`), cutting the skill listing from about 22.6k to 7.3k characters. The router offers hidden skills as a menu the user types, and `npm run measure:listing` / `check:listing` guard the budget (CC-2112).
- **Network and telemetry:** telemetry is opt-in and off by default. `CCC_OFFLINE=1` blocks every outbound call, and the CI ticker's `gh` lookup runs only with `CCC_CI_TICKER=1`. All outbound calls go through `lib/network-mode.js` (CC-2111).
- **Defaults:** the cost ceiling is off unless set, and when set it denies with a reason. 72 `model:` and 84 `effort:` frontmatter pins were removed so skills inherit the session's model (CC-2115).
- **Hosted MCP server:** `posthog-node` is removed. `/v1/events` validates, rate-limits, acknowledges and discards events, with `/metrics` counters (CC-2119).
- **Docs:** README, BIBLE, CHEATSHEET and mintlify use generated counts. `check:parity` keeps 105+ files consistent. There is a plugin icon, and the README has example prompts, privacy and support (CC-2113, CC-2117).

### Added
- **Directory mirror:** a publisher builds the `cc-commander` directory mirror, triggered by a tag. It stays dormant until the mirror repo and secret exist (CC-2114).
- **Auto-routing:** `route-hints.json` takes an integer `priority` that breaks score ties (higher first, default 0; then skills before agents). `npm run build:routes` now fails, naming the route, when a routable skill or agent has no trigger, pattern, path or "Use when … says" phrase, so a route that can never fire is caught at build time (CC-2060).
- **Auto-routing:** the routing mode can be saved per lane: `/ccc-settings` → Auto-routing writes `routeMode` (`auto`, `suggest` or `off`) to `<config dir>/commander/config.json`, and both the prompt router and the what-next menu read it. A valid `CCC_ROUTE_MODE` still wins; unknown values fall back to `auto` (CC-2061).
- **Auto-routing:** `npm run eval:routes` (`scripts/route-eval.js`) runs the routing eval as one command and reports recall, false triggers, wrong-route fires, wrong auto-runs, explicit requests that no longer auto-run and routes that never fire, with `--json` and `--fixtures <file>`. A route with labelled prompts that fires on none of them now fails, even when aggregate recall is still 90% or higher. `npm run test:ci` runs the registry freshness check, the eval and the routing tests (CC-2063).
- **Auto-routing:** the what-next menu after a skill run has a per-session cooldown: at most one menu every 10 minutes (`CCC_ROUTE_NEXT_COOLDOWN_MIN`, `0` offers after every run). A skill run inside the cooldown is dropped, not saved for later, and a run that ends on its own question does not start the cooldown (CC-2062).
- **Codex:** `docs/reference/dual-host-hooks.md` documents the hook contract shared by Claude Code and Codex (command form, plugin root, events, output fields, host detection, menus) and the one-time `/hooks` trust step Codex users need before hooks fire; linked from the README and the Codex adapter README. `commander/tests/dual-host-hooks.test.js` checks that both hosts register the routing hook on UserPromptSubmit and Stop, that the mirrored hook files are byte-identical and that host detection holds (CC-2064).
- **Broadcast:** `/ccc-broadcast` can send every signal to one ops channel (`opsChannel`). Incidents stay immediate, `lib/broadcast-route.js` adds dedup keys and message-id receipts, and the router refuses credential fields (CC-1598).
- **Specialists:** a read-only specialist resolver maps a name to its canonical agent or persona profile with provenance. It is off unless `CCC_SPECIALIST_RESOLVER=1` (CC-1998).
- **Docs:** `docs/reports/2026-10-25-ccc-best-practice-audit.md` is a cited best-practice audit of the CCC-HQ findings (FLT-187).

### Fixed
- **Command names:** the suggest-ticker nudge and the BIBLE workflow table no longer name nonexistent commands (`/ccc-debug`, `/ccc-verify`, `/ccc-spike*`). A test fails when hook text names a missing command (CC-296).
- **MCP pins:** bundled MCP server versions are pinned (CC-2106).

## [8.1.3] - 2026-10-24

Lane release. Bumps the pinned plugin version so `claude plugin update` picks up the Fleet check-in contract, per-lane state and the doctor and status-line fixes below (#241, #242, #240).

### Fixed
- **CLI:** `~/bin/ccc` resolves the installed release and warns when the checkout drifts from the installed plugin (CC-2089). The lane hold file fails closed on access errors, and the Superfleet status-line segment honors `CCC_CONFIG_DIR` (#241).
- **Hooks:** plugin hooks keep their state per lane in `<config dir>/commander` (`CCC_CONFIG_DIR`, then `CLAUDE_CONFIG_DIR`, then `~/.claude`) through one resolver, `lib/lane-state.js`, so parallel lanes no longer write one shared `~/.claude/commander`. User settings (`config.json`, `console.json`, `state.json`) and the Console/Usage/Safety readers fall back to the legacy copy until the lane has its own. Nothing is migrated (CC-2098).
- **Doctor:** the hook-chain check counts the handlers the SessionStart orchestrator imports (`fable-armed-nudge.js`, `voice-injector.js`, `_archive/session-start.js`) as registered, so `ccc doctor` no longer reports a false critical. Archived handlers are scanned too and must be registered or allowlisted (CC-2099).
- **Doctor:** the mcp-availability check reported "connector count drift — found 0" after the CONNECTORS.md heading was renamed. Doctor and `ccc checkin --json` (new additive `connectors` block) now share one counter for the catalog and for the lane's configured MCP servers (user, local and project scope). A missing table or malformed config is reported as unknown, never 0 (CC-2100).
- **CLI menu:** with a non-TTY stdin, `ccc` printed menu separators as `undefined` entries and lettered items by position. Separators are now blank lines, each entry uses its declared key (`o`, `b`, `c`, … `/`, `q`), and a typed key maps back to that entry (CC-2101).

### Added
- **Fleet check-in:** `ccc checkin --json` reports CCC, plugin and Claude Code versions, the lane and health checks for the Fleet dispatch gate (see `docs/FLEET-CHECKIN.md`), and `ccc next --json` returns the next routed step (#241).
- **Lanes:** CCC resolves the lane from `CCC_CONFIG_DIR`, then `CLAUDE_CONFIG_DIR`, then `~/.claude`, keeps per-lane state in `<config dir>/commander` and reads the legacy shared copy until a lane has its own. `ccc doctor --instances` lists every lane install (#241).
- **Status line:** a Superfleet segment shows the lane, batch key, done/total, current ticket and lane usage (`CCC_STATUSLINE_SF=off` hides it) (#241).
- **Routing:** a Fleet intent hook routes Fleet requests to the fleet skill; it never dispatches on its own (#241).
- **Check-in:** `ccc checkin --json` gains an additive `hooks` block (schema stays 1): registered count, unregistered files, missing handlers and hooks that write the shared `~/.claude/commander`. Registration gaps and shared-state writers are warnings (exit 0); a hook chain that cannot load blocks (exit 1). See `docs/FLEET-CHECKIN.md` (CC-2102).
- **Status line:** `ccc statusline sync [--lane X] [--apply] [--json]` compares each lane's live `statusline.sh` and `statusline-superfleet.sh` with the checkout's `lib/` copies. It is a dry run by default; `--apply` archives the old file to `<config dir>/commander/archive/<timestamp>/` before it copies, and never deletes (CC-2103).

### Changed
- **Doctor:** plain `ccc doctor` now runs the diagnostics (#241).
- **Status line:** with `CLAUDE_CONFIG_DIR` unset, the 🔑 hint shows `pri` (the primary lane) instead of the ClaudeSwap account or API-key tail. This is intended since 8.1.2; the ClaudeSwap and key-tail fallbacks now apply only to config dir names that are not `.claude` or `.claude-<lane>`.
- **Status line:** the 🎯 skill count and 📋 Linear ticket read `${CLAUDE_CONFIG_DIR:-~/.claude}/skills` and `.../commander/state.json`, so a lane session shows its own skills and active ticket instead of the primary lane's.
- **Status line:** the 🔑 lane hint keeps up to 16 characters (was 12), so `~/.claude-guestnetworks` shows `guestnetworks` in full.

## [8.1.2] - 2026-10-24

Status-line fix release. Bumps the pinned plugin version so `claude plugin update` picks up the fixes below.

### Fixed
- **Status line:** reads the CCC version from the installed plugin's `plugin.json` instead of a toolkit checkout, so it no longer shows a stale version.
- **Status line:** the 🔑 hint shows the lane from the `CLAUDE_CONFIG_DIR` basename (`~/.claude-ai1` → `ai1`, any `.claude-<lane>`), and `pri` when it is unset or plain `.claude`. Other config dir names keep the ClaudeSwap / API-key-tail fallback.
- **Status line:** a project-scoped install matches the session's `project_dir`, so subdirectories still show it, and an install that belongs only to another project is never shown.

## [8.1.1] - 2026-10-23

Fix release. `plugin.json` pins `version`, and Claude Code refreshes a cached plugin only when that string changes. Every 8.1.0 install has therefore stayed on the 2026-10-18 build, and none of the fixes merged since then reached `claude plugin update`. This version carries them.

### Added
- **Auto-routing:** prompts are scored against a route registry generated from 81 plugin skills and 19 agents. A `<ccc-route>` block in the model context sets the tier: high runs the skill, medium asks with one picker, low stays silent. A Stop-hook what-next menu offers the next step after a skill runs, with `CCC_ROUTE_MODE`, `CCC_ROUTE_NEXT` and `CCC_ROUTE_MENU` to tune or turn it off. The UserPromptSubmit classifier now also runs on Stop (30 events, 52 handlers). Node floor is `^20.19.0 || >=22.12.0` (#188).

### Fixed
- **Secret scan:** one allowlisted placeholder no longer disables the whole scan (#222). Full git SHAs and sha256 digests are no longer flagged as Twilio SIDs (#181). The scan fails closed when its patterns cannot load (#157).
- **Installer:** uses `CLAUDE_CONFIG_DIR`, not `XDG_CONFIG_HOME`, as the Claude dir (#221).
- **Cockpit:** prices the cost estimate at Sonnet 5.5 rates (#220).
- **Evals:** the no-stale-model-names grader no longer rejects current model names (#226).
- **claude-api skill:** reflects removed sampling params and rejected `budget_tokens` (#225).
- **Hooks:** the SessionStart banner shows the right version, there is no "Context compacted" notice on a fresh start, and audit routes to `/ccc-xray` (#213). Session state is keyed on stdin `session_id`, and tool calls are denied instead of halting the session (#193).
- **Skills:** AskUserQuestion pickers fit the tool schema (#194). `allowed-tools` is treated as a no-prompt grant, and bare Bash/Write/Edit grants are ratcheted (#195).
- **Workflows:** the `ccc-fleet` workflow is renamed to `ccc-fleet-run` so the `ccc-fleet` skill is reachable again, and a new test catches duplicate command names (#228).
- **Skills:** literal `$N` in plugin and toolkit skills is escaped so slash-command arguments are not substituted into example text (#229, #233).
- **Agents:** use documented subagent colors (#192).
- **Marketplace:** passes `claude plugin validate --strict` with plain listing text (#191).
- **Hosted MCP:** HTTPS `resource_metadata` and `aud` work behind Fly's proxy, and the official smoke test plus DEPLOY.md match production (#196, #199). Adds streamable-HTTP and OAuth resource-server plumbing (#44).

### Changed
- `settings.json.template` declares the Claude Code settings `$schema` (#235).
- **Deploy and CI:** site deploy is skipped until Vercel secrets exist and only changed targets deploy (#203). The duplicated changes job is removed (#218). Post-deploy smoke probes retry 6 x 10s to ride out Fly machine swaps (#219). MCP deploy is skipped on site-only pushes (#198). Draft PRs are skipped and superseded runs cancelled (#206).
- **Tests and docs:** the bump-version test runs against a temp copy (#210). The suite passes from paths containing a space (#211). The Mintlify docs path is fixed (#212). The lint baseline is down from 186 to 96 (#197). Dependency bumps: #110, #113, #118, #119, #121-#125.

## [8.1.0] - 2026-10-18

### Added
- Explicit MCP tool annotations and JSON-RPC `tools/list` discovery on the existing HTTP call endpoint. Auth, burst and monthly limits, feedback gates, and usage accounting remain in place.
- MCP cloud typecheck, tests, and build now run on pull requests.

### Fixed
- Importing the cloud app no longer starts a listening server, allowing the ordinary test command to finish without forced exit. Direct startup remains supported; `HOST` can select a bind address.

### Decision
- Ship catalog annotations for #128. Keep force-push permission denials unchanged; an interactive PreToolUse confirmation policy requires separate destination-aware and cross-client validation. Annotations are descriptive hints, not permission grants.

## [8.0.0] - 2026-10-13

Commander 8 is a full revamp for the October 2026 platform. Every prompt
surface was rewritten to one standard and adversarially verified file by
file; every model reference moved to the Claude 5.5 generation and the GPT-6
family; the plugin gained a mod, distributable workflows, an eval suite and
the hook events Claude Code added since August; Codex CLI management became a
first-class skill. Planned by Claude Fable 5.1, built by Opus 5.5 workers in
nine parallel lanes plus a 195-file rewrite fan-out.

### Added
- **`/ccc-codex` — Codex CLI management from Claude.** doctor, models,
  plugins and marketplaces, MCP servers, subagents (installs the generated
  TOML agents into `~/.codex/agents/`), Codex Cloud tasks, remote control,
  `codex review`, `codex update`, `/import` guidance and `config.toml`
  editing. Every config write asks first, backs up the file and verifies with
  `codex doctor --json`.
- **Commander HUD mod** (`mods/commander-hud/`): a Claude Mod that draws a band
  above the prompt with the Fable Method state, running agents, the session's
  tool-call budget and an update pill, plus a `/ccc-hud` command that runs
  without a model turn. Observe-only: no tool approval, no model calls, no
  network, reads only `~/.claude/commander/`. Requires Claude Code 2.1.287+
  (Desktop 2.1.286+); hooks-only elsewhere. See `docs/MODS.md`.
- **Plugin workflows.** Six dynamic workflows ship as `/commander:<name>`:
  `ccc-audit`, `ccc-deep-review`, `ccc-fleet`, `ccc-migrate` (modernized:
  pipeline by default, verifiers told to refute, worktree verification fixed)
  and the new `ccc-prompt-audit` and `ccc-release-audit`.
- **Plugin evals.** Eight `claude plugin eval` cases (hub, plan, review,
  doctor, fable, update, suggest, codex) under `evals/`, runnable with
  `claude plugin eval ./commander/cowork-plugin --case <name> --runs 3`.
- **Seven new hook events wired** (30 events, 51 handlers): PermissionDenied
  (auto-mode denials reach `/ccc-safety`), PreModelSwitch and PostModelSwitch
  (routing telemetry and a tier reminder), TeammateIdle (fleet telemetry),
  CwdChanged and DirectoryAdded (session state), FileChanged on `CLAUDE.md`
  (stale-instructions nudge, seeded by SessionStart `watchPaths`).
  WorktreeCreate and WorktreeRemove are deliberately not registered: a hook
  there replaces git worktree handling.
- **Codex subagent mirror.** `scripts/build-codex.js` emits valid TOML agents
  from the plugin's agent files with models resolved through the registry.
- **Verified platform facts** (`docs/reference/platform-facts-2026-10.md`) and
  the **prompt standard** (`docs/PROMPT-STANDARD.md`) every surface follows.
- **Vendor:** `anthropics/claude-code-playground` (sample mods, Apache-2.0).

### Changed
- **Models.** Claude routing by alias: `fable` (Fable 5.1) deep, `opus`
  (Opus 5.5) default, `sonnet` (Sonnet 5.5) fast, `haiku` (Haiku 5.5) bulk.
  Codex registry rebuilt on `gpt-6-astra` (deep), `gpt-6.1-sol` (default),
  `gpt-6-sol` (bounded), `gpt-6-luna` (bulk), every id probed live on
  2026-10-13; `gpt-5.6-*` kept as fallbacks, `gpt-5.5` marked retiring
  (2026-10-14), `gpt-5.4` and `gpt-5.4-mini` removed. Cost tables use the
  verified list prices (Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5
  $0.10/$0.50, Fable 5.1 $10/$50). The Claude API catalog in the `claude-api`
  skill is rebuilt.
- **Every prompt rewritten.** All plugin skills, the 22 agents and 15
  personas, the rules, menus, `CLAUDE.md.template`, `AGENTS.md`, the toolkit
  commands, the domain routers and the prompt templates follow the v8
  standard: procedure-first, AskUserQuestion pickers, done-when checks,
  guardrails, no counts or versions in bodies, no stale model names, long
  tables moved to `references/`. Each file was checked by a fresh-context
  verifier against the standard's checklist.
- **Agents** use aliases and the current subagent frontmatter (`skills`
  preloads, `disallowedTools` for read-only reviewers, no platform-ignored
  fields); architect and security-auditor run on Fable 5.1.
- **Decks** describe the Artifact tool as it is today; snapshot pages meet the
  artifact-design contract; `ccc-mission-control` and `ccc-linear-board`
  declare the `db` capability and sync rows through ArtifactData instead of
  republishing. The Linear board is a read-only Kanban page.
- **`/ccc-orchestrate`** executes on `gpt-6-astra`, `gpt-6.1-sol`,
  `gpt-6-luna`, Codex Cloud or a Sonnet subagent via
  `codex exec --json --output-last-message`.
- **Codex mirror** derives dropped hook events from `hook-event-map.json`
  (12 Codex events; SessionEnd kept, Interrupt has no Claude source), ships
  hook timeouts in seconds with the 3 s SessionEnd cap, adds the
  `com.openai` interface extension and never copies `mods/`, `evals/` or
  `workflows/`. The marketplace entry uses the current source/policy/category
  schema.
- **Rules.** `fable-method.md` keeps the 12 pillars on current primitives;
  `workflow-first.md` links instead of restating; settings templates use the
  `opus` alias and auto permission mode.
- **Vendors** refreshed to upstream heads (superpowers v7.0.0, rtk v0.51.0,
  claude-hud security fix); zero license changes.
- `/ccc-doctor` checks agent routing by alias and flags superseded pinned
  ids as upgrade candidates; the naming audit allows 300-character
  descriptions.

### Fixed
- `ccc-migrate` verified the main tree instead of each change's worktree.
- `ccc-fleet` pipeline mode discarded edits between stages by isolating each
  stage in a fresh worktree.
- The Codex agent export produced invalid TOML for agent bodies containing a
  backslash.
- `/ccc-doctor` rejected agents on current model ids.

## [7.4.2] - 2026-08-01

Full end-to-end audit release. An 11-agent adversarially-verified audit swept every
subsystem (hooks, console, vendors, dependencies, docs, click-first UX, tests);
every confirmed finding shipped across PRs #89, #91, #92, and this integration pass.

### Fixed
- **PostCompact hook output was rejected by Claude Code on every compaction.**
  `hookSpecificOutput.hookEventName` only accepts a 20-event union (verified
  against the CLI 2.1.220 validator itself — the 6-event list in the error
  message is stale display text), and `PostCompact` isn't in it, so the plugin's
  re-orientation hook failed schema validation every time context compacted.
  The hook now emits `systemMessage` only; `emit.mjs` gained a
  `VALID_HOOKSPECIFIC_EVENTS` guard that degrades any non-union event to a
  schema-valid shape, killing the bug class; and the hook-output contract test
  now drives every emitter under its REAL registered events and pins the union
  (reverting the guard makes the suite fail — proven, not assumed).
- **Mission Control marked ~98% of finished subagents as still working.** The
  start writer logged `agent_name: null`, the stop writer floored to
  `"unknown"`, and the roster join required strict name equality — 78 of 3,337
  live start rows ever matched. Both writers now log `agent_id`, the join keys
  on it first, and a normalized-name + session/time fallback keeps the ~3,400
  pre-fix telemetry rows joining too (mirrored in the dashboard's model).
- **The "Data through …" staleness warning could never fire.** The history
  reader stamped freshness from gap-filled all-zero metrics rows (which the
  pipeline persists daily, including "today"). Freshness now counts only rows
  with actual activity; chart continuity keeps the zero days.
- **Memory tab claimed "Shown 20" while rendering 3 rows.** The tile now
  reports the rendered count with a "+N more" pointer, with a test pinning
  tile == rendered rows.
- **Redaction gaps (M1/L1/L2):** flattened `-Users-<name>-…` project-dir paths
  now fold to `<home>`; History skill names pass through the redactor;
  console auto-open dedupes by day when no session id is present.
- **`bin/doc-sync.js` compared the contract against a machine-dependent
  count.** `listSkills()` also scans `~/.claude/skills`, so a dev machine with
  personal skills installed over-reported (522 vs the repo's 467) and nearly
  drove a wrong contract bump. The gate now counts the repo tree only.

### Changed
- **Keyless everywhere, for real.** `MCP.md`, the Cursor/Windsurf adapter
  guides, their config templates, and `mcp-config.example.json` still
  instructed users to obtain a `COMMANDER_LICENSE_KEY` — contradicting the
  keyless 100-call/mo model documented everywhere else. Every shipped surface
  now tells one story: no account, no key, free cap, silent local fallback.
- **Click-first gaps closed** (from the beginner-UX audit): `/ccc-tuneup` is
  now actually reachable by chips from the hub; all 11 domain routers present
  a picker on bare invocation; the hub computes its counts instead of
  hardcoding stale ones; `/ccc-settings` respects the 4-chip max; `/ccc-ecc`
  lost its numbered-table fallback; `/ccc-connect` credentials are captured
  via a hidden-input terminal command (stdin → `JSON.stringify`, never argv,
  never chat) instead of being pasted into the transcript; `/ccc-infra` no
  longer references any private infrastructure.
- **Vendor refresh with one security bump:** rtk picked up 6 upstream
  `fix(security)` commits (v0.44.2 — history DB / tee logs / audit log now
  owner-only), plus routine bumps for compound-engineering, graphify (its
  default branch is `v8` — noted for refresh tooling), claude-code-ultimate-guide,
  repomix (tip-only, spanning the sandbox feature *and* its fixes),
  everything-claude-code, ui-ux-pro-max, superpowers. 10 of 19 vendors were
  already current; zero license changes across all 19.
- **Dependency wave:** root audit → 0 vulnerabilities; site/ 19 → 12
  advisories via posthog-js/next bumps + `ws`/`sharp` overrides (the 2
  remaining highs are pinned inside Next's own bundled deps); Remotion
  packages re-aligned on one exact version; the archived dashboard React
  app's stale lockfile no longer produces phantom audit findings.
- **Docs truth pass:** the shipped plugin README said 72 skills / 39 handlers
  (real: 82 / 44), eight surfaces still said "GPT-5.5", the live upgrade guide
  was pinned to v7.3.0, and the version gate gained detection for every one of
  those blind-spot patterns (table-cell counts, "total handlers" phrasing,
  the plugin README surface, upgrade-guide currency) — report-only, with the
  patch scope unchanged.

## [7.4.1] - 2026-07-29

### Fixed
- **`/ccc-update` and `/ccc-doctor` dead-ended on Desktop-managed installs.** Claude
  Desktop (Cowork) provisions the plugin from your claude.ai account under
  Application Support — no marketplace clone and no `installed_plugins.json` entry
  exist in that mode *by design*. Both skills treated that healthy state as "not
  installed" and either stopped or gave CLI-marketplace advice that cannot work
  there. They now detect three install modes (CLI marketplace / Desktop-managed /
  dev checkout), read the Desktop copy's real version, fetch the latest from
  GitHub directly when no clone exists, and give mode-correct update guidance.
  First-party repro: the maintainer's own dev box.

## [7.4.0] - 2026-07-28

### Added
- **`/ccc-console` — One Commander.** The four published decks (`/ccc-browse`,
  `/ccc-mission-control`, `/ccc-usage`, `/ccc-safety`) were four separate pages with
  four URLs. `/ccc-console` is one **inline widget** — Overview · Usage · Safety ·
  Memory · History · Launch — rendered through the visualize MCP, with a prompt bar
  that reaches the live session via `sendPrompt(text)`. 82nd plugin skill.
- **The prompt bar's security model is the feature, not a detail.** Chips send fixed
  template commands only, and display the exact command before the click; free text is
  newline-stripped and capped at 500 characters; **no telemetry-, memory- or
  log-derived text ever reaches a `sendPrompt` payload**, because anything that can
  append to a JSONL under `~/.claude/commander/` could otherwise compose a command the
  user appears to have typed. All model text renders through `esc()`. The allowlist
  test retypes the chip list deliberately, so editing a chip is a reviewed change.
- **Memory tab** — reads *your own* claude-mem store (`~/.claude-mem/`), read-only,
  titles only (`id / project / type / title / created_at_epoch`; never `text`,
  `facts` or `narrative`), redacted and capped. claude-mem is AGPL-3.0 and Commander
  is MIT, so it is **not bundled**: "not installed" is the normal zero-state — one
  quiet card, never an error, never a nag.
- **History tab** — the last 30 days from telemetry Commander already writes. No new
  collector: `mission-control/metrics.jsonl` is the durable per-day backbone (it
  survives the detail logs' 10MB rotation), and `skill-runs.jsonl`, `tasks.jsonl`,
  `agent-runs.jsonl`, `subagent-runs.jsonl` and the `sessions/` stubs supply recent
  detail, counted by filename only. Per-message content is not collected and is not
  claimed.
- **Auto-open** — a SessionStart handler (`hooks/console-autopen.js`, async, 44th
  handler) asks the model to render the console widget once at the top of a session.
  Local-only: it never publishes, and publishing stays consent-gated. It stays silent
  on CI, on resume/compact re-fires, on a session it has already nudged, and on a
  machine with no telemetry at all. Off switches: `/ccc-console off`,
  `{"autoOpen": false}` in `~/.claude/commander/console.json`, or
  `CCC_NO_AUTOCONSOLE=1`.
- `defaultEnabled: true` in `plugin.json` — Commander is active on install rather than
  needing to be switched on (field supported by Claude Code ≥ 2.1.154).

### Changed
- **The four deck skills are now "publish just this tab" exports of the console.**
  `/ccc-mission-control`, `/ccc-usage` and `/ccc-safety` publish through
  `scripts/build-console.mjs --surface artifact --tab <tab>` instead of each inlining
  its own builder. **Every existing artifact URL keeps updating in place**: an
  artifact URL is its scratchpad file path, so all three keep publishing to the paths
  they always used, and a test pins those paths as literals. Each published page gains
  one line pointing at `/ccc-console`.
- `/ccc-console publish` writes to the **Cockpit's** existing path
  (`commander-cockpit.html`) rather than minting a fifth Commander URL. The Cockpit
  builder is untouched — its heavy client-side tabs (Enhance, Prompts, Ideas, Agent
  manager) stay artifact-side where a full-width page works; the widget's Launch tab
  is the compact one-click version.
- **Extraction refactor.** Mission Control, Usage & Cost and Safety each owned a full
  copy of the same page shell *and* its own section markup. `lib/console-render.js`
  now owns all of it and `lib/console-model.js` composes the existing readers; the
  three deck libraries keep their signatures as one-line delegations and shed the
  duplicated render code (net −1,009 lines across the three). Proof that the
  extraction changed nothing: 3 decks × 3 cases compared **byte-for-byte** against
  goldens generated from the pre-extraction renderers, which are deliberately never
  regenerated.

### Fixed
- **A read/write race between the Usage and Mission Control readers.** Mission
  Control's `readModel()` recomputes and persists `mission-control/metrics.jsonl`,
  which the Usage reader then reads for its cost-by-app split. Run concurrently, Usage
  saw the file before *or* after that write depending on scheduling, so identical
  telemetry produced different numbers run to run. The composed model now sequences
  the writer ahead of its readers.
- **Hook timeouts were milliseconds in a seconds field** (#83). Claude Code's hook
  `timeout` is seconds, so the shipped `3000` meant 50 minutes and `15000` over four
  hours — the anti-hang ceilings had never actually been in force. All handlers
  converted; the Codex mirror reads milliseconds, so the translator now converts at
  the boundary, and a test pins the convention at both ends.

## [7.3.2] - 2026-07-28

### Changed
- **Anthropic + Codex CLI only.** Commander no longer routes work to Gemini or to any
  local-inference runtime. The Gemini adapter is removed and the executor preference
  order is now `claude` → `codex`. This is a deliberate product constraint: it keeps
  behaviour predictable and every documented workflow reproducible on a stock install.
- **`ccc-research/gemini-fallback` → `ccc-research/large-context`.** The old skill
  existed to escape "Claude's 200K limit" by routing to a third-party 1M-context
  model. Both halves of that premise are gone — Opus 5 is 1M by default — so it is
  rewritten as a ladder: use the window, reduce the input, chunk-and-synthesize, then
  hand mechanical execution to the Codex CLI.
- `ccc-hermes` no longer documents a `gemini --yolo` escalation for Codex write tasks;
  it points at `-s workspace-write` inside an isolated worktree, or Claude Code.
- `service-detector` still *detects* a local Ollama for status display, but now carries
  an explicit note that Commander never routes work to it.
- Removed the `features/local-llm` documentation page and its nav entry.
- README's roadmap row promoted: the Codex native plugin runtime ships today (generated
  by `npm run build:codex`); the Gemini runtime row is gone.

## [7.3.1] - 2026-07-28

### Fixed
- **`/ccc-doctor` failed on correctly-configured repos** — its `agent-models` check
  demanded an Opus pin for `architect`, `security-auditor`, `debugger` and
  `product-manager`, but those four were promoted to `claude-fable-5` back in v6.0.
  Anyone running the doctor on a healthy install got a red `fail`. It went unnoticed
  since v6.0 because the test used a synthetic fixture that drifted alongside
  the wrong expectation — so the suite stayed green while the real check was broken.
  Fixed, and the doctor is now additionally asserted against the **real repo**, not
  just a fixture, so fixture drift alone can no longer hide a failing check.
- **The hardest tasks failed at dispatch** — complexity scores ≥93 produced
  `--effort ultra`, which is not a valid level (`low|medium|high|xhigh|max`). Mapped
  to `max`, and unknown values now clamp to `xhigh` instead of being forwarded to the
  CLI. `/ccc-doctor` also validates `effortLevel` now and flags typos.
- **`skills/advisor` documented an invalid model pair** — per Anthropic's advisor-tool
  docs the advisor must be Sonnet 4.6+ *and* at least as capable as the executor, so
  `claude-opus-4-8` is not a valid advisor for an `claude-opus-5` executor. The old
  "the advisor is always Opus 4.8" line would have had users build a 400-erroring
  request. Replaced with the real compatibility matrix.

### Changed
- **Claude Opus 5 adopted end-to-end.** Default model pin is now `claude-opus-5` —
  dateless, and with no `[1m]` suffix, because Opus 5 is 1M context as both default
  and maximum, making the suffix redundant.
- **Effort posture follows Anthropic's Opus 5 guidance**: default `high`, escalate to
  `xhigh` for demanding coding/agentic work, `max` only when justified. This replaces
  the previous always-on `xhigh` floor.
- **Delegation now has a size threshold.** Opus 5 delegates more eagerly than 4.8 and
  over-spawns without explicit caps, so the doctrine across `CLAUDE.md`,
  `CLAUDE.md.template`, `workflow-first.md`, `agents.md` and `delegation-templates`
  now requires work to be large, genuinely independent and parallelizable before it
  gets delegated — and keeps spawn counts low.
- **Fable Method Pillar 2 scoped.** Opus 5 self-verifies more readily, so the
  verifier-≠-worker gate now explicitly targets substantive claims, findings and
  expensive-to-reverse changes, and ranks deterministic verification (tests, gates,
  diffs) above a spawned verifier. No gates were removed.
- **`skills/claude-api` swept to Opus 5** — 19 files changed, 95 lines referencing
  `claude-opus-4-8` removed. Opus 4.8 is *not* deprecated, so it keeps its alias and
  moves to an explicit Legacy table.
- Main-response length ceiling added to `response-style.md`, since Opus 5 is more
  verbose by default.

## [7.3.0] - 2026-07-22

### Added
- **Update self-detection** (`hooks/update-nudge.js`) — Commander finally notices its
  own updates: a SessionStart hook (24h-cached, offline-silent) compares the installed
  version against GitHub `main` and, when newer, tells you the exact fix —
  `/plugin marketplace update commander-hub` → `/plugin update commander` → restart.
  Third-party marketplaces have auto-update **off by default**, so nothing else was
  ever going to tell you.
- **`/ccc-update`** (81st plugin skill) — click-first walkthrough: detect installed vs
  latest → run the two update commands → restart → verify the version and that hooks
  are alive. `/ccc-doctor` also now diagnoses every stale-install layer (marketplace
  clone behind origin, old `cache/<version>` dirs, Desktop inline copies, catalog-cache
  age) and offers — with consent — to enable marketplace auto-update.
- **Cockpit "Prompts" tab** (8th tab) — a navigable, searchable prompt browser:
  the Claude Code docs prompt library (52 prompts, with attribution + a refresh
  script), the CCC library (52 field-tested prompts + 6 quality patterns + course
  modules), the repo's 36 prompt templates, and a ReadyIQ agent showcase. Filter by
  source / SDLC phase / category, copy any prompt, or send it straight into the
  Enhance tab with one click.
- **Deck freshness honesty** — every deck now shows "**Data through** <timestamp>"
  (the newest source row) beside the render stamp, and warns when telemetry is >24h
  stale ("hooks may not be running — run /ccc-doctor"). Rebuilding a deck from
  months-old data can no longer masquerade as fresh.
- **Proactive moments** — the suggestion engine now surfaces update-available and
  stale-telemetry signals, writes real entries to Mission Control's Suggestions panel
  (previously it had no producer and sat permanently empty), and keys all its state
  per-project (suggestions and dismissals no longer leak between repositories).
- Safety's "auto-fixed" metric is now real: the permission gate logs
  `approved-autofix` when an autofix write is actually approved.

### Fixed
- **The Codex mirror actually works now.** The translator rewrote every hook and
  skill to `${CODEX_PLUGIN_ROOT}` — a variable Codex never sets (it provides
  `PLUGIN_ROOT`/`PLUGIN_DATA` and honours `CLAUDE_PLUGIN_ROOT` for compatibility) —
  so **every mirrored hook has been dead on every Codex install to date**. Also:
  4 supported events were wrongly dropped (SubagentStart/Stop, Pre/PostCompact — the
  mirror now carries 10), `async` handlers (which Codex silently skips) are stripped,
  and the docs now cover Codex's hook **trust gate**.
- `/ccc-usage` now triggers the canonical metrics recompute instead of reading a
  stale rollup, and honestly labels the savings hero when `savings.json` isn't being
  fed (it is only written by CLI dispatches today).
- The Cockpit builder now ships **inside** the plugin
  (`cowork-plugin/scripts/build-cockpit.mjs`) — marketplace installs previously could
  not regenerate the Cockpit at all (the builder lived outside the packaged directory).
- Deck refresh friction: re-running a deck skill republishes the same URL without
  re-asking (invoking the skill is the consent); docs updated — the published update
  sequence (`/plugin update` alone) could never deliver an update, and two doc pages
  invented settings that don't exist.
- `update-check.js` is a real module now (no side-effect `main()` corrupting MCP
  stdio; `--remote-only` implemented; remediation text no longer tells marketplace
  users to `git pull` a maintainer path). `check-version-parity` now gates 9 version
  surfaces (was 4); release CI runs `check-compat`.

## [7.2.0] - 2026-07-20

### Added
- **Commander decks switcher** — a shared top strip (`lib/deck-switcher.js`) now
  rides every Commander artifact (Cockpit, Mission Control, and the two new decks),
  listing all of them as chips with the current one highlighted, so users can see
  every artifact exists and jump between them. Interactive (copy-to-open) on the
  Cockpit; static (command shown) on the no-`<script>` snapshot decks. One shared
  module, theme-safe via brand tokens.
- **Usage & Cost deck** (`/ccc-usage`, `lib/usage-snapshot.js`) — a self-contained
  artifact from data CCC already logs: cumulative **savings** ("$X saved across N
  dispatches", honestly labelled an estimate vs an all-Opus baseline), saved/day +
  cost/day trends, and a **cost-by-app** split (Claude vs Codex).
- **Safety deck** (`/ccc-safety`, `lib/safety-snapshot.js`) — dangerous actions
  **blocked**, **auto-fixed**, and approved (from `permission-gate.jsonl`), plus a
  Sniffly-style **tool-failure hotspots** breakdown (top tools + normalised, secret-
  redacted error signatures from `tool-failures.jsonl`).

### Fixed
- **Every plugin hook was broken on macOS Claude Code Desktop** — all 42 hook
  commands used an unquoted `${CLAUDE_PLUGIN_ROOT}`, and Desktop installs under
  `~/Library/Application Support/…`, so the space word-split the path and every
  hook died on startup. All 42 commands are now quoted. If Commander's dashboards,
  telemetry, or suggestions looked empty or frozen on Desktop, **this was why —
  updating to ≥7.2.0 fixes it** (your data starts flowing again from the moment
  the new hooks run).
- Emoji mojibake in the snapshot artifacts — Mission Control, Usage, and Safety
  fragments now declare `<meta charset="utf-8">` (the Cockpit already did), so
  emoji render correctly when served standalone, not just inside the Artifact wrapper.

## [7.1.0] - 2026-07-20

### Added
- **Cockpit Tools tab** — a 7th tab that turns the Cockpit into an ecosystem
  launcher, surfacing everything that pairs with Commander as clickable cards:
  - **Commander surfaces** to open (`/ccc-mission-control`, `/ccc-fleet-viz`,
    `/ccc-xray`, `/ccc-doctor`).
  - **Companion apps** — the best MIT-licensed tools to install alongside
    Commander (Nimbalyst, Claude Code Usage Monitor, Claude Control, Sniffly,
    tmux session manager), licenses verified via the GitHub API. These are links
    (copied to the clipboard, never an external `href`), not bundled code — per
    the "interop, don't rebuild" principle; AGPL tools are deliberately excluded.
  - **Artifact recipes** — copy-a-prompt cards (before/after sales arcade,
    standup/status board, PR walkthrough) that have Claude build a live dashboard.
  Self-contained and CSP-safe; companion URLs never leak into an external href.

## [7.0.0] - 2026-07-20

The Commander Cockpit becomes a real product: the commanderplugin.com terminal
brand end-to-end, a browse experience built for finding a skill fast, a genuinely
usable prompt enhancer, and — under the hood — agent telemetry that reports real
numbers or an honest "—", never a fabricated zero.

### Added
- **Filterable skill browser** — Browse is now a scannable skill LIST with a
  **rows / tiles toggle** (persisted) instead of a wall of one-skill "domains".
  Compact domain-filter chips (`all · 533`, `marketing · 46` … `general · 257`)
  + real-time filter on name / purpose / domain; whole-row click copies the
  command. Render is capped and single-line so the list stays snappy, with the
  filter (not an endless scroll) doing the navigation.
- **Multi-select prompt enhancer** — the enhance tab is now **11 improvement
  strategies as multi-select chips** (outcome, self-check, reference, target,
  deliverable, format, role, constraints, context, plan-first, example) with a
  ✓ "already covered" hint, `select all` / `what's missing` / `clear`, and a
  clear **GO** that appends the chosen directives to your prompt to copy into
  Claude Code.
- **Real per-agent token & cost telemetry** — a new `hooks/lib/transcript-usage.mjs`
  recovers real input/output tokens + duration from the transcript each
  `SubagentStop` points to (the payload itself carries none), keyed by
  `message.id` so streaming rows are never double-counted; `cache_read` tokens
  are recovered and priced into cost (≈0.1× rate) without inflating the token
  headline. Agent names come from the real `agent_type` field.

### Changed
- **Brand** — Cockpit, Mission Control, dashboard, and both websites are unified
  on the real commanderplugin.com palette (coral `#FF6B47` / tan / near-black,
  Inter + JetBrains Mono) via one shared `brand-css.js`.
- **Honest telemetry contract** — when token data was never captured (the legacy
  case), tiles render `— unavailable` and per-agent tokens/cost render `— tok` /
  `$—` rather than a measured-looking `0` / `$0.00`.
- **Skill taxonomy** — plugin `/ccc-*` commands collapse into one **commands**
  front-door group (was ~78 one-skill "domains"); ungrouped ecosystem skills go
  to an honest **general** bucket (sorted last), and domain routers living in
  `skills/ccc-X/` are grouped as `ccc-X`. 14 real domains, no misleading "core".

### Fixed
- Light-theme muted text now meets WCAG AA contrast (was 3.2:1).
- Prompt-metadata, task, and SubagentStop loggers read the stdin payload (not
  absent env vars); negative/garbage usage values are clamped, never recorded as
  measured.

## [6.8.3] - 2026-07-17

### Added
- **Mission Control Charts strip** — zero-dependency inline-SVG `sparkline`/`barStrip` builders (`commander/cowork-plugin/lib/charts.js`) render cost/day, agents dispatched/day, tasks completed/week, and tool failures/day. One canonical module renders BOTH the live dashboard (served client-side at `GET /charts.js`) and the CSP-safe snapshot artifact (server-rendered, no `<script>`) — theme-safe via `currentColor`/CSS vars, clean zero-state (flat baseline + "no data yet") instead of a broken axis or NaN path.
- **`metrics.jsonl` daily rollup** (`commander/cowork-plugin/lib/metrics.js`) — per-`(date, source_app)` cost/agents/tasks/failures/sessions, `cost_usd` sourced from `ccusage claude daily --json` / `ccusage codex daily --json` (Claude + Codex only), gap-filled across the window so charts never draw a misleading flat line, latest-wins on re-run.
- **Complete Claude + Codex roster** — Codex Desktop's hook surface drops `SubagentStart`/`SubagentStop`/`TaskCreated`/`TaskCompleted` (verified against `scripts/build-codex.js`'s `HOOK_EVENTS_DROPPED_BY_BUILD`), so Codex work showed up in the Live Feed but never the Agent Roster. `deriveRosterFromDelegations()` synthesizes a roster row from `events.jsonl`'s delegation entries for any source with no real start record — marked `derived: true`, shown with a dimmed "inferred" badge + tooltip (never claims token/cost data that isn't real), and never duplicates a row that already has a real start record.
- **claude-mem History panel** (`dashboard/lib/history.js`, `GET /api/history`) — a read-only timeline over `~/.claude-mem/claude-mem.db` via `node:sqlite`, cursored on the existing `created_at_epoch` index, titles-only (never raw prompt/facts/narrative). Opt-in: the panel hides entirely when claude-mem isn't installed.
- **`topSkills` contract** (`commander/cowork-plugin/lib/top-skills.js`, `GET /api/top-skills`) — `{skill, runs7d, runs30d, bySource}` rows from `skill-runs.jsonl` (the same file Cockpit's v6.8.2 skill-runs logger writes), sorted by `runs7d` desc, capped at 10.
- In-memory TTL cache (Item 6, ported from Agent HQ v4) — the base model caches 2s (matching the dashboard's poll interval), metrics/topSkills cache 30s, so N concurrent pollers share one read instead of each re-scanning every log / re-shelling out to `ccusage`.

## [6.8.2] - 2026-07-16

### Added
- **Commander Cockpit** — every Commander tool, clickable, inside one artifact. Published from `/ccc-browse` → "🎛️ Open the Commander Cockpit": a self-contained, CSP-safe page with five tabs —
  - 🧭 **Browse**: all 78 plugin + 467 ecosystem skills and 22 agents embedded, instant search, domain chips, a "what are you trying to accomplish?" job-first row, and copy-to-run on every card.
  - 💡 **Ideas**: catalog-grounded next-move generator (project × goal), every suggestion a real skill with a copy button.
  - ✨ **Enhance a prompt**: the 6 prompt-quality patterns as a live checklist — paste a prompt, watch the diagnosis, copy the sharpened rewrite.
  - 📊 **Analytics**: your own machine's agent runs, tokens, est. cost, 14-day activity sparkline, top agents (Claude and Codex side by side via `source_app`), delegation flows, skill launches.
  - 👥 **Agents**: the roster as a manager — per-agent run stats, edit a profile in-page, copy it out (or save it with the `downloads` capability) and tell Claude to apply it.
  - Generator: `scripts/build-cockpit.mjs` (zero-dep, count-guarded against contract.json); republish to the same path for a living page.
- **skill-runs logger** (UserPromptSubmit, 42nd hook handler) — records which skills you actually launch (`~/.claude/commander/skill-runs.jsonl`, slash-command name only, never prompt content, `source_app`-tagged, built-in CLI commands excluded) — powers the Cockpit's per-skill analytics.

## [6.8.1] - 2026-07-16

### Added
- **Mission Control multi-source groundwork** — the dashboard, snapshot artifact, and read model now track which app produced each run: `sourceApp`-tagged agents/events, a Source filter + colored pill on the Live Feed and agent roster, and an `agent_key` (`sourceApp:name`) so two sources can never collide on a shared agent name.
- **Suggestions panel** — a 5th "who's working on what" panel: the proactive ideas queue (`~/.claude/commander/mission-control/suggestions.jsonl`) with status chips (new/promoted/dismissed) on the live dashboard and a plain list on the snapshot artifact, plus a `GET /api/suggestions` endpoint and a "Review & promote suggestions" conversational flow in `/ccc-mission-control`.
- **Codex sessions identify themselves** — the feed hook detects at runtime whether Claude Code or Codex Desktop spawned it (via `CODEX_PLUGIN_ROOT`) and stamps `source_app` accordingly, so the new Source filter separates Claude and Codex work instead of labelling everything `claude-code`.

### Fixed
- Telemetry writer hooks (`agent-run-logger`, `subagent-start-tracker`) now read the Claude Code hook STDIN payload as the primary source for agent name/session/status/duration/tokens instead of unpopulated env vars; prompt text stored by `subagent-start-tracker` is now redacted and capped.
- `mission-model.js`'s timestamp parsing now accepts numeric epoch-ms the same way the snapshot library already did, so both readers agree on event ordering.
- `events.jsonl` entries carrying an optional `id` are now deduped on read (first occurrence wins) — guards against the cowork + codex plugin mirrors double-appending the same event.

## [6.8.0] - 2026-07-16

### Added
- **Commander Mission Control** — a visual harness inside Claude Code Desktop. See who's working on what, delegation and data flow, and a plain-English status of every agent — built for non-coders managing coding agents. plugin_skills 77 → 78.
  - **/ccc-mission-control** (plugin skill) — click-first hub: open the live dashboard in the Desktop side pane, publish a self-contained snapshot artifact, get a plain-English status, or stop the server.
  - **Live dashboard** (`dashboard/public/mission-control.html`, zero-dep, port 4690) — agent roster with per-agent emoji/role/status/duration/tokens/est-cost heartbeat, delegation flow graph (SVG), task board, live event feed with filters, and an ⚠️ amber **awaiting-permission** state so unattended fleets never stall silently.
  - **mission-control-feed hook** (PostToolUse + PermissionRequest, async, never-blocking) — captures delegation, cross-agent messages, workflow launches, task lifecycle, and permission requests to `~/.claude/commander/mission-control/events.jsonl` (source-app tagged, 10MB rotation, prompt-privacy truncation). 40th and 41st hook handlers (one file, two lifecycle registrations).
  - **Snapshot artifact mode** (`lib/mission-control-snapshot.js`) — CSP-safe single-file HTML; republish to the same URL for a living status page you can check from your phone.
- **Proactivity wave** — 5 new ambient signals in the suggestion engine: multiple-agents→mission-control, measurable-goal→/ccc-loop, vague-prompt→/ccc-prompt-fix, repeated-tool-failures→systematic debugging, and dismissed-suggestion tracking ported to the default path (ignored suggestions stop repeating).

### Changed
- `task-tracker` hook now records `subject` and `session_id` alongside existing fields (backward-compatible).
- `dashboard/server.js` gains `/api/mission` and `/api/mission/events?after=<iso>` endpoints (127.0.0.1 bind unchanged).

## [6.7.3] - 2026-07-14

### Added
- **/ccc-prompt-fix** — the auto prompt fixer (plugin skill). Diagnoses a user prompt against the 6 prompt-quality patterns (outcome-not-steps, self-check, reference, measurable target, artifact, answer-format), returns a tightened rewrite with per-pattern reasoning, and suggests the matching library prompt. Modes: fix / last / for-a-task / score. plugin_skills 76 to 77.
- **claude-code-library** — integrated the Claude Code prompt library into the ecosystem (`skills/claude-code-library`): 52 copy-paste prompts across Discover, Design, Build, Ship, Operate + a 7-module best-practices course, adapted from Anthropic's published docs. ecosystem_skills to 467. This is the ground-truth `/ccc-prompt-fix` reads from.

## [6.7.2] - 2026-07-14

### Added
- **/ccc-spawn** — click-first spawn hub (plugin skill). Spin isolated work into its own session on demand: a spawn_task chip in Cowork Desktop, a /spawn peer in the CLI; routes to /ccc-fleet (parallel) or /ccc-relay (cross-session). The manual, click-first counterpart to the automatic isolation-spawn nudge in suggest-ticker. plugin_skills 75 → 76.

## [6.7.1] - 2026-07-14

### Added
- **/ccc-broadcast** — outbound-status relay skill. Pushes CC Commander build/deploy/CI/task/cost signals to a team's `~~chat`/`~~email` (via /ccc-connect) so non-devs see what shipped without watching a terminal. Read-only, scrubbed (event + outcome + link only, never file contents/diffs/secrets), audience-classified. The outbound counterpart to /ccc-nightwatch (inbound approvals). plugin_skills 74 → 75.

All notable changes to CC Commander will be documented in this file.

## [6.7.0] — 2026-07-13

**ccc-relay + ccc-smb-ops** — two new front-door capabilities: cross-session loop chaining and a small-business-operations domain.

### Added

- **`/ccc-relay` — cross-session loop chaining (plugin skill)** — composes a `spec → build → review → merge` relay of *independent*, individually-gated loop sessions. Each link runs with fresh context and passes a durable `handoff` baton (state file / Linear / a 🚀 reaction) to the next; per-link gates, worktree isolation, and a human merge gate cap the blast radius. Composes `ccc-loop` (each link), `ccc-fleet` (parallelism within a link), and `/spawn` (launch the next) rather than re-implementing them.
- **`ccc-smb-ops` — small-business-operations domain** — one ecosystem router (`skills/ccc-smb-ops/`) + 6 sub-skills (invoicing & AR, cash-flow forecast, expense tracking, payroll planning, CRM hygiene, weekly owner brief) + a plugin router (`commander/cowork-plugin/skills/ccc-smb-ops/`). Owner-facing operations, not just code.
- Fable contract footers on every new plugin `SKILL.md` via `scripts/add-fable-contract.js`.

### Changed

- Plugin skill count 73 → 75; ecosystem skill count (`skills/` tree) 459 → 466; total catalog 531 → 541 (75 plugin + 466 ecosystem).
- Version 6.6.0 → 6.7.0 across `package.json`, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, `apps/mcp-server-cloud/package.json` (+ lockfile), and `commander/contract.json`; codex mirror rebuilt via `npm run build:codex`; product-contract + doc-sync surfaces re-synced.

## [6.6.0] — 2026-07-10

**Engagement Engine** — closes the P0 tier of the 2026-07-10 Fable audit (F1–F8, F10–F12, F17, F19, F23, F25 + engagement phases 2–3).

### Added

- **`hooks/lib/emit.mjs` — hook output contract layer (F1)** — single source of the documented delivery fields: `emitUser` → `systemMessage`, `emitModel` → `hookSpecificOutput.additionalContext`, plus `emitBoth`/`emitSilent`. All 13 status-field emitters converted; the SessionStart orchestrator merges child outputs into both documented channels. New `commander/tests/hook-output-contract.test.js` (runtime whitelist + static scan, 75 assertions).
- **Always-on skill suggestions with AUQ chip bridge (F7)** — `suggest-ticker` reads the real stdin payload, resolves the default branch via `origin/HEAD`, and works from cached real signals (CI runs ≤10 min, test/lint/audit outcomes captured on PostToolUse). Confidence ≥ 0.8 emits an AskUserQuestion chip bridge (⭐ Run <skill> / Dismiss / /ccc-browse). `suggest-lightweight` honors the recommended level (L1 log-only / L2 one-liner / L3 boxed 🎯 card); shared `hooks/lib/confidence.mjs` folds in the old session-coach heuristics — kit `session-coach.js` archived (24 kit hooks now).
- **Emoji voice injector (Phase 2)** — `voice-injector.js` SessionStart handler injects the condensed emoji palette + "🟢 my call" convention via `additionalContext` (`CCC_VOICE_DISABLE=1` opts out); palette lines added to `ccc` + `ccc-suggest`, persona voice sections inlined into all 22 agents.
- **`/ccc-claudemd` — CLAUDE.md auto-check skill (Phase 3)** — AUQ-gated CLAUDE.md audit with Fable contract footer; plugin skill count 71 → 72.

### Fixed

- **permission-gate (F2)** — rejections now exit 0 with a PermissionRequest deny-decision payload (stdout on exit 1 was discarded, so blocks never landed).
- **cost-tracker + cost-ceiling-enforcer (F3)** — session-keyed state via `CLAUDE_SESSION_ID`, honest tool-call-budget labeling, warn-then-block with `CCC_COST_OVERRIDE=1` escape hatch.
- **context-guard + context-warning (F8)** — context % estimated from the transcript JSONL (`hooks/lib/context-estimate.mjs`; env vars win when set); pre-compact now writes a handoff snapshot to `~/.claude/commander/handoff-<session>.json`.
- **stale-claude-md-nudge (F11)** — `/ccc:init` → `/ccc-adopt --check`, missing-CLAUDE.md branch with code-repo detection + once-per-project-per-day marker, softened mtime wording.
- **config-protection (F12)** — handles ConfigChange; settings-file drift surfaced via `emitUser`.
- **clickability-watch (F17)** — violations now emit a visible user-facing warning; suggest-ticker tail-reads the violations JSONL for a one-turn reminder.
- **fleet tmp prune (F19)** — targets `/tmp/ccc-fleet` (`pruneFleetTmp`, back-compat alias kept).
- **hooks module type (F23)** — `hooks/package.json` `{"type":"module"}` scoped to `hooks/` kills the MODULE_TYPELESS re-parse per handler spawn; plugin root stays CJS.

### Changed

- **Verifier separation (F4)** — `ccc-migrate` Verify phase spawns a fresh refute agent per file; `ccc-fleet` fanout surfaces per-worker failures instead of swallowing them.
- **Worktree isolation across all write paths (F5)** — `ccc-orchestrate` + `ccc-plan-exec` gained mandatory worktree/toplevel/tracked-clean sections; `ccc-fleet` workers isolate the same way.
- **Onboarding truth pass (F6)** — `ccc-start` computes live counts instead of hardcoding, 5 language-reviewer rows added, pricing rewritten to the canonical free-for-now model.
- **Review refute gate (F10)** — `ccc-review` security/perf routed through the `ccc-audit` workflow (dimensions + REFUTE); a refute agent runs before fix chips are offered.
- **Loop-taxonomy cross-links (F25)** — `ccc-plan-exec` Terminology + independent per-step verifier; `/goal` pointers in `ccc-orchestrate`.
- Version 6.5.0 → 6.6.0 across `package.json`, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `apps/mcp-server-cloud/package.json`, and `commander/contract.json`; codex mirror rebuilt via `npm run build:codex`.

## [6.5.0] — 2026-07-07

### Added

- **MengTo/Skills — 19th vendor submodule** (`vendor/mengto-skills`) — MIT-licensed web-design + prompting collection (73 `SKILL.md` files across web-design, codex, ui, and media categories).
- **`ccc-design/looks`** — a look-book router over 25 named aesthetic design-system directions grafted from the vendor (clean-minimal-beige-light-mode, dark-glass-clean-layout, mesh-gradient-dark-blue-clean, skeuomorphic-ui, editorial-tech, tech-green-dark-mode-modern, and more). Routing only — each row points at the full spec in `vendor/mengto-skills/`, none of the ~25 look skills are ported wholesale.
- **`ccc-design/capture`** — wraps the vendor's design-capture workflows CCC previously lacked: `video-to-superprompt`, `html-to-interaction-prompts`, `stitched-full-page-capture`, `daily-ui-inspiration-capture`, plus `design-first-ui-prompting` as the companion spec-skeleton skill.

### Changed

- `ccc-design` sub-skill count 39 → 41 across the top-level manifest, the plugin router (`commander/cowork-plugin/skills/ccc-design/SKILL.md`, additive routing rows only — no restructure), and doc surfaces that state the count (`README.md`, `CLAUDE.md`, `BIBLE.md`, `SKILLS-INDEX.md`, `ccc-browse`, the `designer` agent, `.claude/product-marketing-context.md`).
- Vendor count 18 → 19 (`README.md`, `CLAUDE.md`, `BIBLE.md`); `README.md`'s vendor roster table gains a `MengTo/Skills` row.
- Version 6.4.0 → 6.5.0 across `package.json`, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `apps/mcp-server-cloud/package.json`, and `commander/contract.json`, synced via `node scripts/bump-version.js 6.5.0` + `node scripts/check-product-contract.js --patch` (diff-reviewed; `plugin_skills` stays 71 — this release adds top-level catalog sub-skills and a vendor, not plugin skills).
- Codex mirror (`commander/cowork-plugin-codex/`) rebuilt via `npm run build:codex` to pick up the `ccc-design` router edit.

## [6.4.0] — 2026-07-07

### Added

- **The Fable Method** — the operating doctrine distilled from Claude Fable 5, encoded as 12 enforceable gates so any model produces Fable-shaped results. Full doctrine at `commander/cowork-plugin/rules/fable-method.md` (12 pillars, each with Rule/Why/Mechanics/Gate/Failure-prevented, plus the proactive prompt library and the always-on composition).
- **`/ccc-fable` skill** (71st plugin skill) — the master switch that arms the doctrine as an active session contract: `on` (arm the PM loop, 12 gates, proactive prompts, workflow-first posture, verifier separation), `status` (report what's armed), `audit` (self-check which pillars the session is currently violating, concrete and checkable), `off` (disarm).
- **Per-skill Fable contract footer** — every plugin `SKILL.md` now carries a one-line contract pointer to `rules/fable-method.md`, enforced by `commander/tests/audit-fable-contract.test.js`.
- **`rules/common/reasoning-hygiene.md`** — ported and genericized reasoning-hygiene doctrine (Pillar 4 in full): prove findings before they ship, label observed/inferred/assumed, hunt the disconfirming case.

### Changed

- Plugin skill count 70 → 71 (`commander/contract.json`, `package.json`, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `apps/mcp-server-cloud/package.json` all bumped to 6.4.0 via `node scripts/check-product-contract.js --patch`, diff-reviewed).
- Plugin manifest descriptions (`plugin.json`, `marketplace.json`) now mention The Fable Method.
- `BIBLE.md` gains a ~30-line "The Fable Method" subsection in the Kevin Z Method chapter (12 pillars as a gate table); `README.md` gains a "🧠 The Fable Method" section near the features area; `CHEATSHEET.md` gains a `/ccc-fable` row + doctrine callout box.
- Codex mirror (`commander/cowork-plugin-codex/`) rebuilt via `npm run build:codex` to pick up the Fable Method rules files and the verifier-separation fix.

### Fixed

- **`BIBLE.md` Executor role contradicted Pillar 2** ("verifies its own work" implied self-grading is sufficient). Corrected to: the executor runs its own tests as a first gate, but the orchestrator (or a fresh verifier) independently confirms. Same fix already applied to `commander/cowork-plugin/skills/ccc-adopt/SKILL.md` in 6.3.0's tail commits; the codex mirror is rebuilt to match.

---

## [6.3.0] — 2026-07-02

### Added

- **3 new skills** — `/ccc-orchestrate` (cross-runtime Orchestrator/Executor: Fable/Opus plans a goal file, GPT-5.5 via the `codex` adapter or a Sonnet subagent executes it, Fable/Opus verifies against acceptance criteria), `/ccc-handoff` (Matt Pocock context-reset pattern — write a dense handoff file and start a fresh chat before context degrades quality, reusing `/ccc-save-session`'s file format), `/ccc-adopt` (brings the Orchestrator/Executor doctrine into an existing, non-CC-Commander project via a delimited, re-runnable CLAUDE.md block + stack-tailored skill pointers).
- **Orchestrator/Executor doctrine** — new "Orchestrator / Executor Model" section in `CLAUDE.md.template`, pointed to from root `CLAUDE.md`'s Session Defaults, and taught as a method in `BIBLE.md`'s Kevin Z Method chapter.
- **Printable cheat sheets** — `docs/cheatsheets/` ships 3 print-ready PDFs (+ regenerable HTML sources): *CC Commander Essentials* (13 workflows, 11 domains, when-to-use-what), *The Orchestrator/Executor Method* (roles, 4-step loop, model pairing), *Agents & Model Tiers* (all 22 agents by frontmatter model, escalation rules). Every claim fact-checked against repo ground truth.

### Changed

- Plugin skill count 67 → 70 (`commander/contract.json` updated; `commander/cowork-plugin/.claude-plugin/plugin.json` description and all doc surfaces re-synced via `node scripts/check-product-contract.js --patch`).
- **Full docs audit + refresh** (GPT-5.5 codex executor, 32 findings fixed / 8 deferred with reasons): README, BIBLE, CHEATSHEET, SKILLS-INDEX, and mintlify pages (`introduction`, `quickstart`, `plugin/skills`) updated for the 70-skill surface and the new doctrine; killed stale "60/61/62 skills" copy across mintlify; fixed stale `ccc-saas`/`ccc-devops` domain counts (21 → 20) in `CLAUDE.md`.

---

## [6.2.0] — 2026-06-30

### Added

- **3 new skills** — `/ccc-debate` (antfooding adversarial multi-agent debate), `/ccc-plan-exec` (cheap-model-plans → capable-model-executes loop pattern), `/ccc-triage` (GitHub issue/PR triage for plugin maintainers).
- **Permission/auto-mode status indicators** — 🟡PERM (awaiting permission) and 🟢AUTO (auto/yolo mode) segments in `status-line.js` and the cockpit footer/panel, env- and config-driven, degrades gracefully.
- **`/ccc-tuneup` cost-settings audit** — read-only probe surfacing high-impact, often-undocumented `settings.json` keys that reduce token spend (effortLevel, autoCompactEnabled, ENABLE_TOOL_SEARCH, thinking budget, etc.), suggest-only.
- **`ccc-design` design bundle** — shadcn chat-interface components, a Design.md generator/consumer ("capture a design's soul"), and a screenshot → interactive UI + onboarding video flow (paired with remotion).
- **`/ccc-connect` + CONNECTORS.md** — Supabase elevated to a first-class backend connector (also ships as a Codex plugin); acpx documented as the bring-your-own agent-harness layer.
- **Docs** — `docs/SKILLS-AUDIT-2026-06.md` (all plugin skills audited against Anthropic's Skills authoring guidance) and `docs/TOOL-SEARCH-TIER.md` (the deferred tool-loading context-discipline pattern).
- **Sonnet 5 support** — model references updated to `claude-sonnet-5` across agents, skills, and docs. Sonnet 5 (display "Sonnet 5") succeeds Sonnet 4.6 as the current/best/default Sonnet; older versions are retained in model catalogs and comparison tables as historical rows.

### Changed

- **Workflow-first doctrine hardened** — Agent Teams (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`) is now documented as the PRIMARY delegation engine for Workflow/Agent fan-out; cross-session peers (`send_message`) are backup-only (harness-gated unattended) with Linear comments as the autonomous channel.
- **Context strategy** — proactive compaction prep now syncs the session handoff to both a local `tasks/SESSION-HANDOFF-<date>.md` and a Linear comment/issue (two durable copies), not local-only.
- Verified `/ccc-fleet` and `/ccc-ultracode` correctly ride Anthropic's native Workflow-tool primitive (no parallel re-implementation).
- Plugin skill count 64 → 67.

### Fixed

- `ccc-triage` frontmatter used the non-existent `Task` tool instead of `Agent` (caught by the skills-audit cross-check).

---

## [6.1.0] — 2026-06-29

### Added

- **Claude Teams hard rule** — documented `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` as the required flag for Teams-aware agent execution.
- **`/ccc-yolo-setup` skill** — safe-YOLO setup keeps Plan mode as the risky-change gate while auto-approving a vetted read-only/safe allowlist and logging auto-approvals.
- **`/ccc-ecc` skill** — selective Everything Claude Code loader for one ECC skill, agent, or hook from `vendor/everything-claude-code/` into `~/.claude/`, without copying the full ECC harness.
- **How Commander Extends ECC docs** — README and BIBLE now spell out the boundary: ECC owns raw harness breadth; Commander adds the click-first PM/orchestration layer and selective loading.

### Changed

- **Plugin skill count 63 → 64** — `/ccc-ecc` added.
- **Slash-command dedupe** — `ccc-linear-board` → `ccc-linear`, `ccc-code-review` → `ccc-review`, `ccc-session` → `ccc-save-session` / `ccc-resume-session`, and `ccc-domains` → `ccc-learn` now behave as alias-routers instead of duplicate command surfaces.
- **`/ccc-*` H1 title normalization** — skill document titles now match slash-command naming consistently.

### Fixed

- **Malformed-description audit** — fixed 5 malformed skill descriptions so frontmatter stays short, parseable, and test-compliant.

---

## [6.0.0] — 2026-06-10

### Added

- **Claude Fable 5 integration (selective deep-mode)** — Fable 5 (`claude-fable-5`, GA 2026-06-09, $10/$50 per MTok, 1M ctx, 128K out, adaptive thinking always-on) joins the model ladder as escalation-tier, NOT blanket default. Opus 4.8 stays the everyday session default; deep-reasoning sessions get a one-per-day nudge to `/model claude-fable-5[1m]` via `intent-classifier.js` (≥2 deep-reasoning signals, fail-safe, marker-file suppressed). Motto: *pay for Fable on the thinking, not the typing.*
- **Smart model routing** — `selectModelForComplexity(score)` in `commander/dispatcher.js`: 0-29→haiku, 30-65→sonnet, 66-85→opus, 86-100→fable. One threshold table drives both subagent auto-routing and the main-thread Fable nudge. Dispatch tiers re-pointed: `power`=fable/opus, `assisted`=opus/sonnet, `guided`=sonnet/haiku (right-sized from opus).
- **Savings counter** — new `commander/lib/savings.js` records every dispatch's estimated cost vs an all-Opus baseline to `~/.claude/commander/savings.json` (atomic writes, errors swallowed, negative savings recorded honestly). Surfaces: `💰sv$X.XX` status-line segment, cockpit line, and `ccc --savings` report. All values labeled as estimates (±30%, not billing data).
- **Fable persona tier** — architect · debugger · security-auditor · product-manager move `claude-opus-4-8` → `claude-fable-5` (effort `xhigh` → `high`; adaptive thinking is always-on). Mirrored in rules/personas, vscode-extension agent data, and the Codex mirror (`remapModel` gains fable → gpt-5.5).
- **`/ccc-fleet` conductor tiers** — documented 3-tier fleet topology: Fable conducts, Opus leads, Sonnet works, Haiku bulk.

### Fixed

- **Model catalog truth** (`skills/claude-api/shared/models.md`) — Fable 5 + Mythos 5 (invite-only, never-default) catalogued; Opus 4.6 alias mislabel corrected; Opus 4.7 added; deprecation dates (Opus 4.1 → 2026-08-05; Sonnet 4/Opus 4 → 2026-06-15); resolver maps "most capable"/"fable" → `claude-fable-5`.
- **Stale Haiku pricing** in dispatcher `MODEL_PRICING` — $0.25/$1.25 (Haiku 3.5 era) → $1/$5 (Haiku 4.5).
- **Stale footer defaults** — status-line `Opus4.7-1M` → `Opus4.8-1M`; cockpit `Opus1M` → `Opus4.8`; `formatModel('claude-fable-5')` renders `Fable5`.
- **Count-drift test rot** — registry gained missing `ccc-tuneup` entry; two tests that hardcoded "61 skills" now derive counts from the filesystem and `contract.json` so they cannot rot again.
- **`build-codex.js` README wipe** — the full-regen `rm -rf` deleted the hand-authored mirror-workflow README (CC-859) on every build; now preserved across rebuilds.
- **Hook output trims** — `secret-leak-guard`, `pre-compact`, `permission-gate` injected-text tightened (behavior-preserving).

---

## [5.1.2] — 2026-06-04

### Changed

- **Removed `notebooklm-py` vendor submodule** — vendor count drops 19 → 18. The submodule had no user-facing skill mappings and was flagged for removal since v4.2. Users needing NotebookLM integration can connect via `/ccc-connect`.
- **Codex adapter release note** — v5.1.2 ships a generated Codex plugin mirror at `commander/cowork-plugin-codex/`: 62 skills pass through as `SKILL.md`, 22 agents translate to Codex TOML, 6 supported hook events are emitted, and the 2 bundled MCP servers pass through in `.mcp.json`. Build/verification path: `npm run build:codex` plus `node --test commander/tests/codex-build.test.js`.

---

## [5.1.1] — 2026-06-04

### Fixed

- **ESM migration — 9 lifecycle hooks** — `post-tool-failure-logger.js`, `stop-failure-handler.js`, `subagent-start-tracker.js`, `elicitation-logger.js`, `elicitation-result-handler.js`, `task-tracker.js`: converted `const x = require(...)` → `import x from ...`. `prompt-expansion-guard.js`: replaced `'use strict'` with `import process from 'node:process'`. All hook-chain checks green; every hook smoke-tests to valid JSON at exit 0.
- **Sub-agent model pins — 15 agents** — `builder`, `content-strategist`, `csharp-reviewer`, `data-analyst`, `devops-engineer`, `fleet-worker`, `go-reviewer`, `java-reviewer`, `kotlin-reviewer`, `performance-engineer`, `python-reviewer`, `qa-engineer`, `rust-reviewer`, `technical-writer`, `typescript-reviewer`: changed `model: sonnet` → `model: claude-sonnet-4-6`. All 22 agents now explicitly pinned; ccc-doctor agent-models check green.
- **Dual-adapter hook consolidation** — `post-compact-recovery.js` and `stale-claude-md-nudge.js` in `hooks/_archive/` were load-bearing orchestrator adapters (not stale dupes). Merged into single dual-mode ESM files at `hooks/<name>.js`: each exports `run({input,env,cwd})` for the SessionStart orchestrator contract AND runs standalone via a guarded CLI tail (PostCompact / InstructionsLoaded hook contract). `_archive` copies removed. `session-start-orchestrator.js` repointed from `../_archive/<name>.js` → `../<name>.js`. `session-start.js` remains in `_archive/` (no live twin — out of scope).

---

## [5.1.0] — 2026-06-03

### Added

- **`/ccc-tuneup` skill** — local-setup optimizer and companion to `/ccc-doctor`. Audits a local `~/.claude` install against the latest CC Commander features (version freshness, junk sweep, CLAUDE.md count drift, superseded local agents, hooks coverage, enabled-plugin diff, opt-in MCP staleness, settings keys) and remediates safely: read-only scan by default, backup before edits, archive (never `rm`), explicit AskUserQuestion confirm before any mutation. Every count/version is computed **live** (never hardcoded); consumes `ccc-doctor`'s `lib/diagnostics.js` for the license/hook-chain/mcp/agent-model/version-parity rows. CLAUDE.md count fixes are maintainer-gated (cc-commander git root only); `~/.claude/**` is never edited. New files: `skills/ccc-tuneup/SKILL.md`, `skills/ccc-tuneup/lib/tuneup-probes.sh`.

### Changed

- **Plugin skill count 61 → 62** — `/ccc-tuneup` added.

## [5.0.0] — 2026-05-28

### Added

- **Opus 4.8 session default** — session model bumped to `claude-opus-4-8` ($5/$25 per MTok, Fast mode 2.5× at $10/$50). Effort levels: `ultra` · `xhigh` · `high` · `medium`. `thinking: {type: "adaptive"}` replaces deprecated `budget_tokens`. All Opus sub-agent personas (architect · debugger · security-auditor · product-manager) updated to 4.8.
- **Dynamic workflows library** (research preview, requires Claude Code v2.1.154+) — 4 bundled JS workflow scripts in `commander/cowork-plugin/workflows/`: `ccc-audit` (backs `/ccc-xray`), `ccc-deep-review` (backs `/ccc-review`), `ccc-migrate` (backs `/ccc-build` migrate mode), `ccc-fleet` (backs `/ccc-fleet`). Invoked via `Workflow({scriptPath, args})`; skills fall back to `Agent()` on older clients.
- **`/ccc-ultracode` skill** — guided path for `xhigh` effort + automatic workflow orchestration. Add the word `workflow` to any prompt for a one-off orchestrated run.
- **14 new lifecycle hook events** — hook system expanded from 9 → 23 events: `SessionEnd`, `PostCompact`, `SubagentStart`, `StopFailure`, `PostToolUseFailure`, `PostToolBatch`, `Elicitation`, `ElicitationResult`, `TaskCreated`, `TaskCompleted`, `ConfigChange`, `UserPromptExpansion`, `InstructionsLoaded`, `Setup`. Handlers: 24 → 38.
- **Mintlify docs refresh** — 4 new pages: `whats-new-v5`, `dynamic-workflows`, `ultracode`, `hooks-2026`. Existing pages updated with Opus 4.8 and workflow content.
- **Marketing site refresh** (`site/`) — version badge, hero stats, terminal demo updated to v5.0.0 counts and Opus 4.8.

### Changed

- **`session-save` correctness fix** — moved from `Stop` → `SessionEnd` (the correct event for session persistence). Custom hooks that depended on session state on `Stop` should migrate to `SessionEnd`.
- **15 vendor submodule pins refreshed** — ECC v1.7.0, oh-my-claudecode v4.14.4, repomix v1.14.1, and 12 more. Auto-update weekly via GitHub Actions.
- **Plugin skill count 60 → 61** — `/ccc-ultracode` added.

### Counts

| Metric | Before | After |
|--------|--------|-------|
| plugin_skills | 60 | 61 |
| lifecycle_hooks | 9 | 23 |
| hook_handlers | 24 | 38 |
| session_default_model | claude-sonnet-4-6 | claude-opus-4-8 |

---

## [4.1.0-beta.2] — 2026-05-08

### Added

- **ccc-brainstorm** — guided ideation skill: problem framing → divergent ideas → convergent shortlist (PreToolUse)
- **ccc-qa** — QA workflow router: test planning, coverage audit, edge-case generation, regression sweep (PostToolUse)
- **ccc-loop** — run any `/ccc-*` skill on a recurring interval via Claude Code's native /loop (Stop)
- **ccc-hermes** — Hermes Gateway integration: OAuth bridge status, token refresh, provider health (SessionStart)
- **ccc-nightwatch** — remote YOLO permission relay: approve/reject tool calls from mobile while agent runs overnight (PermissionRequest)
- **ccc-ci** — CI/CD workflow skill: lint, test, build gate, branch checks, pre-push hooks (PreToolUse)
- **go-reviewer** agent — Go-specific review: idiomatic patterns, goroutine safety, error wrapping, interface hygiene
- **rust-reviewer** agent — Rust-specific review: ownership/borrowing, lifetimes, unsafe blocks, trait coherence
- **java-reviewer** agent — Java-specific review: Spring patterns, null safety, checked exceptions, record classes
- **kotlin-reviewer** agent — Kotlin-specific review: coroutines, null safety, sealed classes, idiomatic stdlib
- **csharp-reviewer** agent — C#-specific review: async/await, nullable reference types, LINQ, DI patterns
- **5 ECC hooks ported** — config-protection (PreToolUse), console-log-warn (PostToolUse), doc-file-warning (PreToolUse), git-push-reminder (Stop), pr-link-notify (PostToolUse)

### Fixed

- **CWE-1333 ReDoS** — unbounded quantifier in hook pattern matcher replaced with possessive equivalent
- **CWE-306 /metrics auth** — `/metrics` endpoint now requires `Authorization: Bearer` header; unauthenticated requests return 401
- **CWE-22/73 argv path traversal** — `kc.js` argv parsing sanitized; user-supplied paths validated against allowlist before fs ops
- **XDG comment drift** — XDG Base Dir paths in config loader corrected to match actual runtime behaviour
- **Lighthouse 5 quick wins** — CLS reduced via explicit image dimensions, LCP image preloaded, render-blocking CSS inlined, unused JS deferred, `font-display: swap` added
- **Test fixtures synced** — count assertions updated to match post-bump totals (101/101 pass)

### Changed

- **11 skills renamed for ccc- prefix compliance** — all plugin skills now consistently prefixed `/ccc-*` for autocomplete grouping
- **SKILLS-INDEX.md** updated with 5 new plugin skills and refreshed agent count

### Counts

| Metric | Before | After |
|--------|--------|-------|
| plugin_skills | 55 | 62 |
| specialist_agents | 17 | 22 |
| hook_handlers | 19 | 24 |

### Evening session adds (2026-05-08, post-tag)

- **ccc-doc-sync** (skill #62) — declarative doc synchronization: reads `contract.json` + `package.json`, applies regex patterns from `patterns.json` to keep counts/version refs current across 21 docs. `--check` for CI drift, `--apply` to write. Prevents future "55 vs 61 vs 62" inconsistencies.
- **Video showcase pack** — 5 looping motion spots (hero / install / agents / compare / hooks) wired into landing page between WorkflowDemo and SkillsShowcase, all counts synced to v4.1 reality. Replaced fabricated GH star climb with "★ free for now" (no fake numbers).
- **Hosted MCP Phase 0 unblocked** — `apps/mcp-server-cloud/src/db/schema.sql` (users + usage_counters tables, `get_effective_cap` + `increment_usage` RPCs, RLS-enabled service-role-only); `METRICS_AUTH_TOKEN` wired into `src/lib/env.ts` + `.env.example` + `/metrics` gate.
- **Community files** — `CONTRIBUTING.md` (free-forever guardrails baked in), `CODE_OF_CONDUCT.md` (Contributor Covenant 2.1), `.github/PULL_REQUEST_TEMPLATE.md` (counts-impact checklist), `.claude/launch.json` (5 dev server configs for Claude Preview).
- **Consulting funnel** — `kevinz.ai/consulting` CTA in landing footer (orange accent) + `/ccc-start` tour close. GitHub Sponsors row added to footer.
- **Async hooks** (Anthropic features audit Patch 1) — `cost-tracker`, `pr-link-notify`, `fleet-notify`, `agent-run-logger` flagged `async: true` per Jan-2026 hook spec; reclaims 3-5s/session of dead latency.

### Evening session fixes (post-tag)

- **5 stale count refs in `docs/index.html`** outside ccc-doc-sync coverage: meta description, og:description, twitter:description, JSON-LD, install-demo terminal — all now 62 plugin skills · 22 specialist agents.
- **Patterns.json template cascade bugs** — 7× `$19 events. ${hook_handlers}$2` (where `$19` was being interpreted as `$1` + literal `9 events.`) caused growing duplication on each run; fixed to `$1${hook_handlers}$2`.
- **24 description-length audit violations** — language reviewers and skills shortened to ≤200 chars while keeping `[C:domain]` semantic prefix.
- **Version manifest parity** — bumped 4.0.0 → 4.1.0-beta.2 across 5 files (root `package.json`, `apps/mcp-server-cloud/package.json` + lockfile, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`).
- **Codex-mirror regen** — old skills (`build/`, `code-review/`, `content/`, `domains/`, `infra/`, `knowledge/`, `linear-board/`, `night-mode/`, `session/`, `settings/`, `standup/`, `deploy-check/`) deleted from `cowork-plugin-codex/`; replaced with their `ccc-*`-prefixed canonical versions plus the new `ccc-doc-sync`.

### Evening session deps + vendors

- **mcp-server-cloud:** `hono` 4.12.14→4.12.18, `@supabase/supabase-js` 2.103.3→2.105.4, `@upstash/redis` 1.37.0→1.38.0, `@types/node` 22.19.17→22.19.18.
- **site:** `next` 16.2.4→16.2.6, `react`/`react-dom` 19.2.5→19.2.6, `tailwindcss` 4.2.2→4.2.4, `stripe` 22.0.1→22.1.1, `@stripe/stripe-js` 9.2.0→9.4.0, `lucide-react` 1.8.0→1.14.0, `typescript` 6.0.2→6.0.3, `postcss` 8.5.10→8.5.14.
- **vendor submodules (10):** oh-my-claudecode v4.13.5→v4.13.6, caliber-ai-setup v1.49.3→v1.49.6, plus +1/+10/+13/+16/+37/+38/+51/+10 commits across superpowers, gstack, mattpocock-skills, notebooklm-py, acpx, compound-engineering, claude-code-best-practice, claude-code-ultimate-guide.

### Evening session tickets opened (Linear CC-)

- [CC-653](https://linear.app/k3v80/issue/CC-653) — MCP Phase 1: Provision Supabase + Upstash + Fly + vault + GH secret (urgent, blocker)
- [CC-654](https://linear.app/k3v80/issue/CC-654) — Verify + apply Anthropic Patch 2: permissionDecision: "defer" for force-push
- [CC-655](https://linear.app/k3v80/issue/CC-655) — Verify + apply Anthropic Patch 3: MCP tool annotations on cloud server
- [CC-656](https://linear.app/k3v80/issue/CC-656) — Vendor majors: review + bump 6 deferred packages (claude-mem v13, rtk, claude-hud, repomix, graphify, claude-skills)
- [CC-657](https://linear.app/k3v80/issue/CC-657) — Publish first 3 blog posts to kevinz.ai + cc-commander.com/blog
- [CC-658](https://linear.app/k3v80/issue/CC-658) — Set up GitHub Sponsors with 3 tiers ($5 / $19 / $99)
- [CC-659](https://linear.app/k3v80/issue/CC-659) — Audit /ccc-connect affiliate links: enable Vercel + Supabase + Neon
- [CC-660](https://linear.app/k3v80/issue/CC-660) — Pro Discord: defer launch until 200 stars; price $19/mo (was $49)
- [CC-661](https://linear.app/k3v80/issue/CC-661) — Test debt: clear remaining 64 audit-test failures (post-rename + count drift)
- [CC-662](https://linear.app/k3v80/issue/CC-662) — Pro tier launch: Stripe checkout + license validation + premium skill packs (urgent) — *amended by CC-663 to use Lemon Squeezy*
- [CC-663](https://linear.app/k3v80/issue/CC-663) — **Migrate Pro tier checkout to Lemon Squeezy** (urgent — replaces Stripe path) — MOR + native affiliate + license keys
- [CC-664](https://linear.app/k3v80/issue/CC-664) — Affiliate program: LS native + /affiliate signup page (30% × 12mo) — high
- [CC-665](https://linear.app/k3v80/issue/CC-665) — Creator program: GitHub OAuth + auto-generated /r/{slug} landing pages + dashboard (35% × 24mo) — high
- [CC-666](https://linear.app/k3v80/issue/CC-666) — Influencer outreach playbook + top-20 target list (50% lifetime, hand-picked) — medium
- [CC-667](https://linear.app/k3v80/issue/CC-667) — Press kit + Vercel OG image generation + creator marketing assets — medium

### Monetization plan finalized (2026-05-08, late evening — see `marketing/monetization-plan-2026-05-08.md`)

**Payment processor:** **Lemon Squeezy** (Merchant of Record + native affiliate + license keys + customer portal). Picked over Stripe for: 1-day setup vs 1-2 weeks, global VAT/sales-tax compliance built-in, native affiliate program saves $129/mo Rewardful subscription. Switch to Stripe at $50K MRR.

**Three-tier creator partner program:**
- **Affiliate** (self-signup, instant) — 30% recurring × 12mo, custom referral URL, LS dashboard
- **Creator** (1K+ followers OR proven content) — 35% recurring × 24mo, custom landing page at `cc-commander.com/r/{username}`, co-branded OG image, press kit
- **Influencer** (top 20 hand-picked) — 50% recurring lifetime, custom co-branded site, direct Slack with Kevin, custom 20% off discount codes for their audience

**1-click signup:** GitHub OAuth → fetch profile → POST to LS `/v1/affiliates` → generate slug → auto-create custom landing page → email creator.

**Custom landing pages:** auto-generated at `/r/{username}` with creator avatar, embedded pitch (tweet/YouTube/quote), pricing CTA with affiliate code baked in, Vercel OG image with their face + name. ISR cache 60s for fast edits.

**90-day target:** $10-15K MRR + $30K Lifetime sales (first 100 sold).

### Pricing pivot (2026-05-08, late evening)

**Brand reset:** "free forever" replaced with **MIT-licensed Starter (free) + paid Pro tier** ($19/mo · $190/yr · $299 lifetime).

- Bulk sweep: "free forever" → "free for now" / "MIT licensed core" across 30+ files (README, BIBLE, CHEATSHEET, SKILLS-INDEX, CLAUDE.md, mintlify-docs, hook comments, test fixtures, plugin description). Codex mirror auto-regenerated.
- `commander/contract.json`: `free_forever: true` → `pricing_model: "free-for-now-with-paid-pro-coming"` + `pro_tier_planned: true`.
- `site/components/pricing-table.tsx`: 3 tiers (Starter / Pro / Lifetime), monthly+yearly toggle, /api/stripe/checkout?tier= hrefs.
- `mintlify-docs/plugin/free-vs-pro.mdx`: full rewrite — describes each tier, premium skill packs, why we charge, what we will never do.
- `commander/cowork-plugin/skills/ccc-start/SKILL.md`: tour-close section reframed with 5 paths (Pro monthly, Pro lifetime, consulting, sponsors, star+share).
- `CONTRIBUTING.md` + `.github/PULL_REQUEST_TEMPLATE.md`: governance now allows license gating on **NEW Pro features only**, blocks paywalls on existing Starter.
- `site/components/footer.tsx`: tagline "MIT licensed core · Pro tier coming · no telemetry".
- `site/public/videos/scene-hero.jsx`: "★ open source" (was "★ free forever").

---

## [4.1.0-beta.1] — 2026-05-08

### Added

- **ccc-suggest hook** — lightweight Stop hook that nudges the user toward relevant skills based on session context (zero-config, ships in `commander/cowork-plugin/hooks/`)
- **Clickability violation watch hook** — observes last assistant message and logs AskUserQuestion violations to `~/.claude/commander/clickability-violations.jsonl` (telemetry-only, non-blocking)
- **NOTICE.md** — MIT compliance file crediting upstream OSS dependencies; added after full license sweep
- **Plausible analytics wired into Mintlify** — `docs.json` now uses native `integrations.plausible` field; `plausible.js` manual shim retained for non-Mintlify pages
- **New marketing site** at cc-commander.com — 3072-line single-file dark mode redesign (Anthropic dark + Codex aesthetic, shipped as `docs/index.html`)

### Changed

- **Universal `[C:domain]` naming refactor** — 55 plugin skills, 17 agents, and 83 commands updated with `[C:domain]` prefix for consistent autocomplete grouping
- **MCP tool descriptions rewritten** for Anthropic Connectors directory submission (clarity + discoverability pass)
- **Plausible analytics migrated** from GA4 to Plausible across `docs/index.html` and Mintlify (`integrations.plausible` native config)
- **Vendor refresh** — 14 submodules bumped to latest pins via `/ccc-upgrade` workflow

### Fixed

- **Full audit sweep** — `contract.json` reconciled, counts re-synced, `.gitignore` hardened (node_modules, .DS_Store, build artifacts)
- **7 dead hooks archived** — moved unused/stale hooks out of active `hooks/` directory to reduce confusion
- **5 unused devDeps removed** — cleaned `package.json` of dead dependencies flagged by audit
- **101/101 tests pass** after audit fixes (up from broken state post-contract drift)

### Removed

- **Anthropic-proprietary skills removed** from bundled set following MIT license sweep — replaced by tool-agnostic equivalents where applicable

### Security / Compliance

- **MIT license sweep completed** — all bundled skills audited for license compatibility; proprietary content extracted
- **Affiliate disclosure hook** added to Stop lifecycle for transparent disclosure on sessions that reference `/ccc-connect` integrations
- **Context guard + agent run logger hooks** added for session observability (non-blocking, opt-out via env var)

---

## [4.0.0] — 2026-04-26 — STABLE: Codex fleet, cross-platform launch, 862+ tests, [Commander] brand stamp

### Headline

v4.0.0 stable ships after a 36-branch parallel orchestration finale: 18-worker codex fleet across 3 waves (Codex CLI compat scaffold + Fly.io deploy + 18-tool MCP cloud + perf bench + dashboard MVP + Cursor/Windsurf adapters) → 4-agent Wave 4 (Codex Desktop GUI research + AskUserQuestion forced-picker enforcement + [Commander] brand suffix sweep + Mintlify docs polish) → 7-agent Wave 5 (flaky test isolation + 3 mintlify pages + dashboard strategy + vendor-scanner fix + permission-gate.js Codex Desktop hook + marketplace assets + ask-bridge.js EXPERIMENTAL prototype) → 2-agent Wave 6 (dashboard React→vanilla migration + 10-image OpenAI image_gen creative spree).

**Why it matters:** beta.11 was production-hardened. v4.0.0 stable adds the cross-platform reach: Codex CLI build pipeline, Codex Desktop UX hooks, Cursor/Windsurf adapters, marketplace listing assets, and unified [Commander] brand stamp on every plugin command.

### Plugin surface

- **55 plugin skills** (up from 51 in beta.11): added `/ccc-deploy`, `/ccc-rollback`, `/ccc-onboard` (W15), `/ccc-fleet-viz` (W17)
- **17 specialist agent personas** (unchanged)
- **9 lifecycle hooks × 15 handlers** (added `PermissionRequest` hook for Codex Desktop autofix gate)
- **2 credential-free bundled MCP servers** (context7 + sequential-thinking) + 16 opt-in via `/ccc-connect`
- **17 click-first `/ccc-*` workflows**, all with `[Commander]` suffix in autocomplete

### Cross-platform compatibility

- **Codex CLI**: full build pipeline at `commander/cowork-plugin-codex/` via `npm run build:codex`
- **Codex Desktop**: `permission-gate.js` hook + EXPERIMENTAL `ask-bridge.js` for `tool/requestUserInput` + marketplace assets (composerIcon, logo, PRIVACY, screenshot script)
- **Cursor + Windsurf**: scaffold adapters with MCP-immediate config templates
- **Fly.io**: hosted MCP deploy infrastructure ready (Dockerfile, fly.toml, smoke-test script, CI workflow)

### Quality gates

- **862 tests pass**, 0 fail, 2 skip
- **Product contract gate** (`scripts/check-product-contract.js`) blocks PRs with count drift
- **Auto-CHANGELOG** generation from conventional commits
- **Perf benchmark harness** with baseline (SessionStart p95 = 91ms after orchestrator activation, ~57ms win)
- **18-tool MCP cloud smoke suite** (local + prod variants)

### Dashboard

React app retired and archived to `dashboard/_archive/`. Vanilla Node HTTP server at port 4690 is now canonical (zero deps, reads real `~/.claude/sessions/` data).

### Breaking changes

None. All updates are backward-compatible from beta.11.

### Marketing assets

10 launch images generated via OpenAI image_gen 2.0: install flow mockup, /ccc hub mockup, 18-worker fleet topology, /ccc-fleet-viz screenshot, cross-platform badge, 3 brand mark variations (light/dark/holographic), architecture overview infographic, v4.0.0 announcement hero banner.

## [4.0.0-beta.11] — 2026-04-24 — Production hardening, 6 new skills, model pins, 560+ tests

### Headline

Two hardening sessions on top of beta.10. First, a 10-parallel-agent BLITZ review (Architect, Security, QA, TypeScript, Performance, Docs, DevOps, PM + local plugin scan + MCP cloud audit) produced 8 fix-waves. Then a second session added 6 new skills (51 total), locked model pins across all 17 agents, expanded the test suite to 560+ passing, shipped an atomic version bumper, tightened security further with a dedicated fleet-worker sweep, and added a weekly vendor-update cron. No breaking changes.

**Why it matters:** beta.10 shipped with shape-only tests, auto-bundled credentialed MCPs, and undocumented model selection. beta.11 closes all three gaps so the v4.0.0 stable tag is defensible.

### Breaking changes

None. All updates are backward-compatible. Upgrade by refreshing the plugin in Desktop or running `npm update -g cc-commander`.

### Security

**From BLITZ session (R1 + R2):**

- `bin/kc.js` defense-in-depth path-traversal guard catches URL-encoded, double-encoded, null-byte, absolute-path, Windows-style, and unicode bypass variants before any `path.join()` call. Seven new regression tests cover each variant.
- `commander/status-line.js` file-descriptor leak fixed — `fs.readSync` fd now closed in `try/finally` so a parse error no longer leaks the handle.
- `apps/mcp-server-cloud/src/middleware/auth.ts` replaced an unsafe `as "free" | "pro"` cast with runtime validation that throws on unexpected tier strings.
- License-tier gates stripped from 4 hooks (`cost-tracker.js`, `knowledge-capture.js`, `user-prompt-submit.js`, `intent-classifier.js`). Features were silently no-ops for users outside a non-existent paid tier. They now work unconditionally, as intended.

**From security sweep session (2026-04-24):**

- `commander/cowork-plugin/hooks/fleet-notify.js` — added `safeSource` sanitization (strip CR/LF, slice ≤64 chars) before interpolating `data.source` into a status string. Previously a malicious Notification payload could inject newlines into the session status line.
- `commander/cowork-plugin/hooks/elicitation-logger.js` — removed `prompt` field from log entry; replaced with `promptLength`. Prevents user prompt content from appearing in hook logs.
- `package-lock.json` regenerated to match `package.json` at `4.0.0-beta.11`; top-level `version` was stale at beta.10.

Post-sweep posture: 0 Critical · 0 High open · 4 Medium deferred to v4.1 (ReDoS anchor on AWS-secret regex, `/metrics` endpoint auth, `kc.js --skills install` argv guard, XDG_CONFIG_HOME support in installer).

### New skills (48 → 51)

Three skills added in the BLITZ-B port pass (all MIT/Apache-2.0, attribution in SKILL.md):

- **`/ccc-memory`** (Apache-2.0) — two-tier persistent memory: always-loaded context in `CLAUDE.md` plus on-demand dated notes in `memory/YYYY-MM-DD.md`. Teaches the workflow from Kevin Z Method Chapter 4.
- **`/ccc-tasks`** (Apache-2.0) — lightweight `tasks/todo.md` task tracking with P0-P3 priority lanes. Works without Linear or any external service.
- **`/ccc-recall`** (MIT) — three-layer cross-session search across local transcripts, `memory/` files, and the `claude-mem` MCP when available.

Three skills added in the follow-on session:

- **`/ccc-changelog`** — reads `CHANGELOG.md` and surfaces the most-recent version section as a scan-friendly summary. Triggered automatically by the SessionStart hook when the installed version differs from the last-seen version, so users always know what changed without hunting for docs.
- **`/ccc-doctor`** — 8-category plugin diagnostic that checks plugin version, Node runtime, marketplace clone state, bundled MCP servers, `settings.json` validity, active sessions, and 5 drift categories (license cleanup, hook-chain wiring, agent model pins, displayName presence, version parity). Outputs a paste-ready report for GitHub issues or Discord support threads. Backed by `diagnostics.js` with 25 unit tests.
- **`/ccc-upgrade`** — interactive vendor submodule updater. Lists all 19+ submodules under `vendor/`, fetches upstream, reports per-submodule commit delta and changed-file count, prompts the user via a chip picker to select which to update, runs `git submodule update --remote --rebase`, verifies tests pass, and commits one `chore(vendor)` commit per submodule.

### Agent model pins

All 17 specialist agents now carry explicit `model:` fields. No more implicit fallback to whatever model the calling session uses.

| Model | Agents |
|-------|--------|
| `claude-opus-4-7` | architect · security-auditor · debugger · product-manager |
| `claude-sonnet-4-6` | designer · researcher · reviewer · builder · content-strategist · data-analyst · devops-engineer · fleet-worker · performance-engineer · qa-engineer · technical-writer · typescript-reviewer · python-reviewer |

Opus 4.7 is reserved for roles that require deep reasoning over ambiguous trade-offs. Sonnet 4.6 handles everything that benefits from faster iteration. This makes cost predictable and eliminates the silent model-mismatch bugs that surfaced in the BLITZ review.

### Infrastructure

- **Atomic version bumper** (`scripts/bump-version.js`) — two-phase update: Phase 1 reads and parses all 4 manifests (`package.json`, `plugin.json`, `marketplace.json`, `mcp-server-cloud/package.json`) into a plan and aborts before any write if parsing fails; Phase 2 writes each to a temp file and calls `rename()` (atomic on same filesystem), with best-effort rollback if any rename fails mid-phase.
- **CI version parity gate** (`scripts/check-version-parity.js --check`) — fails the build if any manifest disagrees on version. Integrated into `ci.yml`.
- **Weekly vendor-update cron** (`.github/workflows/vendor-update.yml`) — runs every Monday, updates vendor submodules, opens a PR if any changed. Keeps the ecosystem current automatically.
- **Release workflow** (`.github/workflows/release.yml`) — tag-triggered: runs full test suite, then `npm publish --provenance` with `latest` or `beta` dist-tag based on whether the version contains a pre-release identifier.
- **ESM migration** — `commander/core/suggest-ticker.js` converted from CommonJS `require` to ES module `import`. Unblocks tree-shaking for downstream bundlers.
- **`RUNBOOK.md`** — documents npm rollback, plugin rollback, and MCP cloud rollback scenarios with exact commands.
- **`scripts/rollback.sh`** — dry-run by default; pass `--yes` to execute. Requires `gh` and `op` auth.

### MCP

- **Bundled count: 9 → 2.** Only `context7` and `sequential-thinking` ship in `.mcp.json`. Both are credential-free. The 7 removed servers (Tavily, GitHub, Slack, Gmail, Google Calendar, Google Drive, Firecrawl) moved to opt-in via `/ccc-connect`. Eliminates the most common install-day failure: "MCP server failed to start" when a credential was absent.
- **Hosted MCP cloud** (`apps/mcp-server-cloud`) hardened for v4.1 deploy: Hono middleware `c.status(); c.json()` bug fixed, `/v1/call` body validation, SIGTERM 5-second drain, `app.onError` + `notFound` return JSON not HTML, Redis outage fail-open, CORS `exposeHeaders: X-Commander-*`. 31 new HTTP tests bring cloud total to 55/55.

### Branding and docs

- **`displayName: "Commander"`** added to both `plugin.json` and `marketplace.json`. The Plugin Marketplace UI and `/ccc-doctor` both surface this field — without it, the plugin appeared as the raw slug `cc-commander` in the UI.
- **README "One plugin, every agent" section** — unified cross-platform positioning that names Cowork Desktop, Code Desktop, Code CLI, Cursor, Windsurf, Cline, Continue, and Codex in one scannable table.
- **Count reconciliation** across ~15 surfaces — all docs now agree: 51 plugin skills · 17 specialist agents · 8 lifecycle hooks · 2 bundled MCPs · 502+ ecosystem skills.
- **4 broken links fixed** in Mintlify docs.
- **FAQ page** (18 questions) and **Troubleshooting guide** (8 sections) added to Mintlify.
- **Hooks README** added at `commander/cowork-plugin/hooks/README.md` — documents the 4 dormant hook files kept on disk for test coverage and future runtime enablement.
- **Security sweep audit report** saved to `docs/security-sweep-2026-04-24.md`.

### Tests

New test files added across both sessions:

| File | What it covers |
|------|---------------|
| `commander/tests/test-discovery.test.js` | Prevents orphaned test files — fails if a `*.test.js` exists but is not picked up by the glob in `package.json` |
| `commander/tests/agent-manifest.test.js` | All 17 agents present + persona path resolves |
| `commander/tests/manifest-schema.test.js` | `plugin.json`, `marketplace.json`, `.mcp.json` shape validation |
| `commander/tests/version-parity.test.js` | All 4 manifests agree on version |
| `commander/tests/mcp-bundled-safe.test.js` | Credential-free allowlist gate — fails if a credentialed server re-enters `.mcp.json` |
| `commander/tests/ported-skills.test.js` | License attribution present + dynamic count matches directory |
| `commander/tests/ccc-doctor-diagnostics.test.js` | 25 unit tests for all 8 `diagnostics.js` check categories |
| `commander/tests/ccc-changelog.test.js` | `/ccc-changelog` skill behavior |
| `commander/tests/ccc-doctor.test.js` | `/ccc-doctor` skill end-to-end |
| `commander/tests/cost-parser.test.js` | Cost-parser utility (8 cases) |
| `commander/tests/bump-version-nested.test.js` | Atomic bumper nested-field handling |
| `commander/tests/agent-personas.test.js` | Agent persona voice files present and well-formed |
| `tests/precompact-roundtrip.test.js` | PreCompact hook round-trip (7 cases) |
| `tests/install-uninstall-integration.test.js` | Install/uninstall integration (7 cases) |
| `commander/tests/session-skills.test.js` | Round-trip, corrupt-JSON, missing-file behavioral tests (previously unrun) |
| `commander/tests/ccc-e2e-skill.test.js` | `/ccc-e2e` skill behavior (previously unrun) |
| `commander/tests/orchestrator.test.js` | Orchestrator (previously unrun) |
| `commander/tests/vendor-scanner.test.js` | Vendor scanner (previously unrun) |
| `commander/tests/dispatch-security.test.js` | 7-variant path-traversal matrix + spawn-layer rejection |
| `apps/mcp-server-cloud/tests/http.test.ts` | 31 new HTTP tests for MCP cloud (55 total) |

**Verified passing: 560+** across all suites (`commander/tests/*.test.js tests/*.test.js` glob).

### Numbers

| Metric | beta.10 | beta.11 | Delta |
|--------|---------|---------|-------|
| Plugin skills | 33 | **51** | +18 |
| Bundled MCPs | 9 | **2** | -7 moved to opt-in |
| Tests passing | 284 | **560+** | +276+ |
| Agent model pins | implicit | **explicit (all 17)** | 0 unspecified |
| Manifest version parity | drifted | **CI-gated** | locked |
| Security open High | 3 | **0** | all fixed |
| Release automation | manual | **tag-triggered gh-action** | new |
| Vendor sync | manual | **weekly cron PR** | automated |

---

## [4.0.0-beta.10] — 2026-04-23 — Hardening + Desktop-first positioning

### 🎯 Headline

Cumulative hardening across Waves 1/2/3/4/10: security sweep, XML creep elimination, three new skills (30→33), and a full doc sync that establishes Claude Code Desktop as the primary product surface across all 15 user-facing docs. Test suite grows to 284 passing.

### 🔴 Security (Wave 1 — commit 0e362da)

5 pre-stable vulnerabilities resolved:
- **cwd validation** — `kc.js` no longer trusts `process.cwd()` without confirming the path exists and is a directory
- **execFile migration** — shell-injectable `exec()` calls replaced with `execFile()` across dispatcher and hook scripts
- **path-traversal guard** — local MCP `handleGetAgent` and cloud MCP `getAgentContent` now use `path.resolve` containment checks to prevent `../` escapes
- **CLAUDE_DIR guard** — all file writes to `~/.claude/` assert the resolved path stays inside the intended subdirectory
- **5 security regression tests** added — `commander/tests/dispatch-security.test.js`

### 🎨 UX (Wave 2)

- **XML strip across 17 agents + 15 skills** — angle-bracket tags (`<example>`, `<context>`, etc.) eliminated from all frontmatter `description` fields
- **`audit-frontmatter.js` CI gate** — `node scripts/audit-frontmatter.js --check` now runs in CI; any reintroduced angle brackets fail the build

### ✨ New Skills (Wave 3 — 30→33)

- **`/ccc-e2e`** — E2E test scaffolding and Playwright automation. Chips: New suite · Existing project · Visual regression
- **`/ccc-save-session`** — Save current session state (context, todos, plan) to `~/.claude/commander/sessions/`
- **`/ccc-resume-session`** — Resume a previously saved session; lists recent saves with timestamps

### 📚 Docs (Wave 10 + Wave 7)

- **Desktop-first positioning** woven into README, BIBLE, CHEATSHEET, SKILLS-INDEX, CLAUDE.md, PLAN, plugin README, Mintlify intro, install.mdx, skills.mdx
- **Screenshot scaffold** — `docs/screenshots/` with 7 placeholder briefs; README now includes `## 📸 Screenshots` section referencing all 7 slots
- **OG image** — `docs/assets/og-image-v4.svg` ships for social sharing
- **Canonical claim throughout:** "Cowork Desktop and Claude Code Desktop are the same app, two UI modes."

### 🧪 Tests

- 279 → **284 passing** across 14 suites
- 5 new security regression tests
- `audit-frontmatter.js --check` and `audit-counts.js --check` both pass

### 📊 Counts

Plugin skills: 30 → **33** · Sub-agents: **17** (unchanged) · MCP servers: **9** (unchanged) · Lifecycle hooks: **8 × 16 handlers** (unchanged)

---

## [4.0.0-beta.9] — 2026-04-22 — Vendor sweep fold-in

### 🎯 Headline

Added 5 quick-win items from a pre-launch vendor audit across 20 submodules. Ships 2 new plugin skills, 2 new language-specialist reviewer agents, and 1 new bundled MCP server. Quality over quantity — deferred 4 bigger integrations (brainstorming gate, QA skill, full hooks ecosystem, 5 more language reviewers) to v4.1.

### ✨ Added

- **`/ccc-agent-writing` skill** (adapted from [superpowers/writing-skills](https://github.com/nicholasgasior/superpowers)) — teaches agents to write specs, PRDs, PR descriptions, and docs with clarity, persuasion, and testability. Delegates long-form to the `content-strategist` persona.
- **`/ccc-systematic-debugging` skill** (adapted from [superpowers/systematic-debugging](https://github.com/nicholasgasior/superpowers)) — enforces the Iron Law (no fix without confirmed root cause). Reproduce → hypothesize → verify → fix. Delegates deep dives to the `debugger` persona.
- **`typescript-reviewer` agent** — TypeScript-specific code review: strict mode, async correctness, ESM/CJS module hygiene, security (ReDoS, prototype pollution), idiomatic type patterns. Inherits `reviewer` persona voice.
- **`python-reviewer` agent** — Python-specific code review: PEP 8, type hints, async/await, pytest patterns, security (SQL/shell injection, path traversal, pickle), idiomatic Python. Inherits `reviewer` persona voice.
- **`sequential-thinking` MCP server** bundled in `.mcp.json` — extra reasoning primitive for complex multi-step problems.

### 📊 Counts

Plugin skills: 28 → **30** · Specialist sub-agent personas: 15 → **17** · Bundled MCP servers: 8 → **9**

### 🟡 Deferred to v4.1

4 bigger integrations identified in the vendor sweep but held for v4.1 quality/scope discipline:
- Brainstorming design-first skill (superpowers) — overlaps `ccc-plan` + `ccc-design`; dedicated v4.1 reconciliation
- `/ccc-qa` skill (gstack) — deeper test-runner integration needed
- ECC's 14-hook governance ecosystem — wider blast radius, deserves its own release
- 5 more language reviewers (go, rust, java, kotlin, c#, flutter, c++) — quality > quantity; tune 2 at a time

## [4.0.0-beta.8] — 2026-04-21 — Launch Readiness (security + docs + native UI sweep)

### 🎯 Headline: plugin lands v4.0 stable next

Full pre-launch sweep across security, consistency, docs, and UX primitives. 8 commits since beta.7. Ship-worthy per final audit (A−, 92/100). Next release is v4.0.0 stable after 48h dogfood with zero P0 regressions.

### ✨ Added — Claude Code Desktop native UI primitive integration

- **`/ccc` first-run onboarding gate.** Reads `~/.claude/commander/state.json`; if the user hasn't completed `/ccc-start`, routes them there automatically before showing the main picker. `session-start.js` hook seeds the state file on first run (idempotent). `/ccc-start` writes `onboardingCompleted: true` at the end of the tour.
- **ASCII CCC hero banner** shared between `/ccc` and `/ccc-start` — single source of truth at `commander/cowork-plugin/lib/banner.txt` with `{{VERSION}}` templating from plugin.json.
- **`/ccc-plan` uses native plan mode.** Reads the Desktop session-bound plan path from the SessionStart hint OR calls `EnterPlanMode` to obtain one. Writes the plan to that exact path, then calls `ExitPlanMode` — plans now render in Claude Code Desktop's native **Plan pane**. Previous flow wrote to a fixed `~/.claude/plans/ccc-<date>-<slug>.md` path that Desktop didn't know about (pane said "no plan yet" even after skill ran). `ccc-start` plan writes use the same flow.
- **`spawn_task` sidebar chips in `/ccc-review` + `/ccc-ship`.** Each 🔴 Critical / 🟠 High blocker becomes a clickable sidebar action chip via `mcp__ccd_session__spawn_task`. Medium + nits continue to render as markdown / TodoWrite.
- **`mark_chapter` session navigation markers** across `ccc-plan`, `ccc-review`, `ccc-ship`, `ccc-build` at phase transitions. Users can jump between "Feature planning" / "Plan drafted" / "Tests: X/Y" / "Release tagged" checkpoints in long flows.
- **2 new lifecycle hooks registered** — `PreCompact` (pre-compact.js now blocks compaction during active subagents via JSON `continue:false` protocol) and `SubagentStop` (subagent-stop.js tracks dispatch results). Hook event registry grew 6 → 8 events, 12 → 16 total handlers.

### 🔐 Security — launch-blocker sweep

- **BLOCK-2: `secret-leak-guard.js` now actually works for users.** The patterns file was at `commander/core/secret-patterns.json` — OUTSIDE the plugin tree, never shipped in `./commander/cowork-plugin` marketplace source, so the security guard was silently disabled for every user install. Relocated to `commander/cowork-plugin/lib/secret-patterns.json` with legacy-path fallback.
- **H1: Path-traversal guard** in local MCP `handleGetAgent` (`commander/mcp-server/index.js:110`). Unsanitized `args.name` could escape the agents directory via `path.join` normalization. Added `path.resolve` containment check.
- **H3: Same guard** in cloud MCP `getAgentContent` (`apps/mcp-server-cloud/src/lib/registry.ts:221`).
- **H2: `deploy.sh --env-file` renamed** from `.env.example` → `.op.env`. The `--env-file` flag resolves `op://` references; using `.env.example` (typically committed) could silently inject production secrets into child processes.

### 🧹 Consistency

- **`pre-compact.js` aligned to JSON-output hook protocol** (was using `process.exit` codes; now emits `{continue: false, stopReason}` like every other blocking hook).
- **`fleet-notify.js` empty-stdin guard** — was throwing `SyntaxError` on empty input and silently dropping all Notification events. Added `.trim()` + early-return.
- **11 domain router skills** (`ccc-data`, `ccc-devops`, `ccc-saas`, `ccc-mobile`, `ccc-research`, `ccc-seo`, `ccc-testing`, `ccc-marketing`, `ccc-security`, `ccc-makeover`) had no `allowed-tools` frontmatter at all. Added minimal `[Read]`.
- **`ccc-start` stopped hardcoding `v4.0.0-beta.6`** as a stale-cache example.

### 📚 Docs

- **Canonical count sync** across 8 user-facing docs — README, PLAN, CHEATSHEET, BIBLE, plugin README, install.sh, Mintlify introduction, Mintlify skills. Every doc now shows the same numbers: 28 plugin skills · 15 specialist agents · 8 lifecycle hooks · 8 bundled MCP servers · 502+ ecosystem skills · 11 CCC domains · marketplace `commander-hub` · version `4.0.0-beta.8`.
- **Mintlify `plugin/skills.mdx` fully rewritten** from a 15-skill list → 28-skill catalog grouped by tier.
- **Mintlify `introduction.mdx` self-contradiction fixed** (card grid said 15, stats table said 28 — now both 28).
- **Plugin README version drift** — was still at `v3.0.0` + `26 plugin skills` from the v3→v4 restructure. Bumped to current canonical values.
- **PLAN.md new section: "CLI / Plugin Parity — SSoT Map"** documenting 3 dual-source drift points flagged for v4.1 consolidation.

### 🧭 Repo hygiene

- **Orphan `.claude-plugin/plugin.json` removed** (stale v3.0.0 artifact). Root `.claude-plugin/marketplace.json` (the actual discovery manifest) preserved.
- **4 previously-dead hooks registered properly** — `post-compact-recovery.js`, `user-prompt-submit.js`, `pre-compact.js`, `subagent-stop.js`.
- **4 hooks kept on disk but intentionally unregistered** — `elicitation-logger`, `elicitation-result-handler`, `permission-denied`, `subagent-start-tracker` target events that don't exist in current Claude Code plugin runtime catalog. Files preserved for test coverage + future runtime enablement (13 tests in `hooks-v4.test.js`).

### 🛡️ Security posture — post-sweep

Final audit: **0 critical, 3 high fixed, 4 medium deferred to v4.1** (ReDoS anchor on AWS-secret regex, `/metrics` endpoint auth, `kc.js --skills install` argv guard, `suggest-ticker.js` `execFileSync` migration).

### 💚 Business model locked: FREE FOR NOW

CCC will stay free for users, always. Sustained by:
- Transparent affiliate links in `/ccc-connect` + domain routers (Supabase, Vercel, Stripe Atlas, Neon, Resend, Fly, Linear)
- Kevin's consulting practice (plugin = trust-engine → consulting-engine)
- Featured Partner slots in v4.2+ (clearly marked, distinct from core recs)

No Pro tier, no Stripe, no paywalls. The plugin is a gift to the Claude Code community.

### Commits in this release

- `486960c` — orphan `.claude-plugin/` cleanup + Mintlify docs beta.5 → beta.7
- `b74c611` — restore root `.claude-plugin/marketplace.json` (undo over-deletion)
- `149248b` — `/ccc` onboarding gate + ASCII hero banner
- `dedc804` — native UI primitives sweep (spawn_task + mark_chapter)
- `9e1f60d` — `/ccc-plan` uses EnterPlanMode + ExitPlanMode + session-bound path
- `e586f53` — register 4 previously-dead hooks
- `4bf7779` — pre-launch security + consistency sweep
- `aa10939` — comprehensive docs refresh + CLI parity audit

## [4.0.0-beta.7] — 2026-04-20 — Click-First UX Overhaul (Desktop-native, skill-based /ccc)

### 🎯 Headline feature: `/ccc-suggest` + `/ccc-cheatsheet`

Beginners hit the same wall at session 3: **info paralysis.** 500+ skills, 50+ plugins, nowhere to start. Two new skills collapse that wall:

- **`/ccc-suggest`** — Opus-class real-time recommender. Scans your project state (strong signals → stack signals → user intent), returns **ONE starred next step** with reasoning + named 3rd-party plugins. When `claude-mem`, `superpowers`, `caveman`, `impeccable`, or `graphify` is the right tool, it says so by name. CC Commander doesn't hoard workflows — it's a guided PM that delegates.
- **`/ccc-cheatsheet`** — live Mermaid flow diagram of the whole plugin. Reads the filesystem as single source of truth. Never drifts from reality because there's no static copy.

Together with the click-first chip-picker overhaul, this ships a **skill-based architecture**: every `/ccc-*` command is now a plain slash command (no `commander:` namespace prefix) and renders with a native `AskUserQuestion` chip picker in Claude Cowork Desktop / Claude Code Desktop. Fifteen specialist workflows total.

### Fixed

- **`/ccc` now registers as plain slash, not `/commander:ccc`.** Root cause: plugin *commands* are auto-namespaced by Claude Code as `/<plugin>:<cmd>`, but plugin *skills* appear as plain `/<skill-name>`. Migration: moved all `/ccc-*` entries from `commander/cowork-plugin/commands/` into `commander/cowork-plugin/skills/ccc-*/SKILL.md`, removed the commands/ directory, dropped the `install-delegates.js` SessionStart hook (no longer needed).
- **XML leakage in autocomplete tooltips.** 11 ccc-* domain skills had `<example>` routing blocks embedded in their YAML frontmatter `description:` fields, which Cowork Desktop rendered verbatim in the autocomplete hover. Cleaned descriptions to single-line quoted strings; moved routing examples into a `## When to invoke this skill` body section. Bonus: re-quoted 9 additional skills whose descriptions contained colons that would have broken YAML parsing on a future edit.
- **Artifact auto-render assumption was wrong for Cowork Desktop.** Fenced `html` blocks display as literal code, not as interactive artifacts. All Wave 2 `/ccc-*` skills pivot to `AskUserQuestion`-native pickers (4 options max per question, nested pagination: intent → domain → action). HTML artifact scaffold at `commander/cowork-plugin/lib/menu-artifact.html.tpl` is preserved for future use if Anthropic adds Desktop artifact support, but not on the active UX path.

### Added

#### 15 click-first specialist skills (all plain `/ccc-*` commands)

| Command | Purpose |
|---|---|
| `/ccc` | Main hub — 6-intent visual picker with recommended-tile logic based on detected context |
| `/ccc-suggest` 🌟 | **Intelligence layer** — scans project state, returns ONE starred next step with reasoning + named 3rd-party plugins |
| `/ccc-cheatsheet` 🌟 | Live Mermaid flow diagram of the whole plugin — filesystem-backed, never drifts |
| `/ccc-start` | First-run onboarding: detects setup, introduces the 15 agent personas, writes initial plan file |
| `/ccc-browse` | Cascading catalog: Domains (11) · Workflows (9) · Agents (15) · Full grid |
| `/ccc-plan` | Spec interview → plan file in `~/.claude/plans/ccc-<date>-<slug>.md` via `planner` subagent |
| `/ccc-build` | Scaffold: web / API / CLI / mobile / from-spec — cascades into 3-question spec interview |
| `/ccc-review` | Audit: diff vs main / security (OWASP) / perf (hot-path) / full x-ray — writes findings to `tasks/reviews/` |
| `/ccc-ship` | Pre-flight → release → deploy → rollback. Parallel test matrix, platform-agnostic deploy |
| `/ccc-design` | UI/UX: landing / components / polish / figma→code (+ preserves existing domain routing body) |
| `/ccc-learn` | Skill discovery cascade across 11 CCC domains |
| `/ccc-xray` | Project health scorecard with per-finding "fork to fix" spawn_task chips |
| `/ccc-linear` | Linear integration: view / pick / create / board overview |
| `/ccc-fleet` | Multi-agent orchestration in parallel git worktrees: fan-out / pipeline / FOR-AGAINST / background |
| `/ccc-connect` | Opt-in MCP connector: Notion / Zapier / Supabase / Slack / Google Drive / Figma / GitHub / Firecrawl / Exa |

#### Competitive differentiators now shipping

- 🖱️ **Click-first UX** — every menu is a native `AskUserQuestion` chip picker. No typing. No numbered menus. No ASCII.
- 🧠 **`/ccc-suggest` intelligence layer** — 3 reasoning tiers (strong signals → stack signals → user intent), Opus-class recommendation, plugin-aware.
- 🎭 **15 specialist agents with persona voices** — each agent has a voice layer in `commander/cowork-plugin/rules/personas/` (architect, security-auditor, performance-engineer, content-strategist, data-analyst, designer, product-manager, technical-writer, devops-engineer, qa-engineer, reviewer, builder, researcher, debugger, fleet-worker).
- 🔌 **8 core MCP servers pre-wired** — Tavily, Context7, Firecrawl, Exa, GitHub, Figma, Playwright, claude-mem. Plus opt-in via `/ccc-connect`: Notion, Zapier, Supabase, Slack, Google Drive.
- 🪝 **6 lifecycle hooks** — SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, Notification. 100% schema-compliant.
- 🔄 **Weekly vendor auto-sync** — 20 vendor submodules update via GitHub Actions; ecosystem stays current automatically.
- 🌐 **Cross-client, one license** — Cowork Desktop, Code Desktop, Code CLI, Cursor, Windsurf, Cline, Continue, Codex, mobile (hosted MCP).
- 🚁 **Fleet orchestration** — `/ccc-fleet` runs multiple Sonnet agents in parallel **git worktrees**.
- 🆓 **Free in beta** — no credit card, 1,000 hosted-MCP calls/mo + one skippable survey per session.
- 🧬 **Shared brain: plugin + CLI** — same intelligence layer, same skill catalog, same personas. Install either, get both.
- 🎯 **Plugins-name-plugins** — `/ccc-suggest` calls out `claude-mem`, `superpowers`, `caveman`, `impeccable`, `graphify`, `claude-reflect`, `repomix`, `claude-hud`, and more by name when they're the right tool.
- 📖 **The Kevin Z Method** ships with the plugin (`BIBLE.md`) — 7 rules, 200+ sources, 14 months of production methodology.

#### Shared scaffold

- `commander/cowork-plugin/lib/menu-artifact.html.tpl` — HTML/Tailwind template (preserved for future interactive-artifact support)
- `commander/cowork-plugin/lib/menu-render.js` — Node renderer (template → artifact HTML given a menu ID + optional context)
- `commander/cowork-plugin/menus/*.json` — 7 menu trees (`ccc-root`, `ccc-build`, `ccc-review`, `ccc-design`, `ccc-ship`, `ccc-more`, `ccc-learn`) — used by skill markdown as source-of-truth for option labels

#### Ecosystem

- **Six-step external-source contribution protocol** documented in `docs/ECOSYSTEM.md` (coming in beta.7 final push). Metadata → scope → integration path → security audit → integration test → docs.
- **15-MCP evaluation matrix** applied from the DamiDefi article: Firecrawl / Exa / GitHub / Figma / Playwright promoted to plugin core, Notion / Zapier / Supabase / Slack / GDrive available via `/ccc-connect`, Bright Data / Bannerbear / Apify docs-linked, Memory MCP skipped (we use claude-mem).

### Changed

- `4.0.0-beta.6` → `4.0.0-beta.7` across `package.json`, `commander/cowork-plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`. Clean bump (no alpha suffix) so Cowork Desktop's GUI "Update" button activates unambiguously.
- README pivot: plugin-first hero with dual-path callout. "⭐ Start here" block for Cowork/Desktop users, "⌨️ Power-user install" section for CLI/npm users. All `/plugin` slash command references scoped to "Claude Code CLI only" to match reality (Desktop clients manage plugins via GUI).
- CLAUDE.md updated with v4.0.0-beta.7 version stamp, current 28-skill count, explicit GUI install path, and architecture note on skill-based `/ccc` design.

### Removed

- `commander/cowork-plugin/commands/` directory — 2 files (ccc.md migrated to skill; spike commands promoted to `ccc-spike`/`ccc-spike-confirm` skills). No longer needed now that the command vs skill primitive question is resolved.
- `commander/cowork-plugin/hooks/install-delegates.js` + its SessionStart wiring — obsolete now that skills natively appear as plain `/<name>`.

### Verification

```
claude plugin validate commander/cowork-plugin   # ✔ passed
claude plugin validate .                         # ✔ passed
npm test                                         # 279/279
MCP_DISABLED=1 npm test                          # 279/279
node bin/doc-sync.js                             # OK
node scripts/audit-counts.js --check             # PASS
```

### Upgrade path

v4.0.0-beta.6 → beta.7 is update-compatible — no reset needed. In Cowork Desktop:
1. Settings → Plugin Marketplace → commander-hub → **Refresh / Check for updates**
2. Click **Update** on the commander plugin card
3. Cmd+Q + reopen for autocomplete cache to refresh

If the Update button stays greyed out: remove the `commander-hub` marketplace via GUI, Cmd+Q, reopen, re-add `KevinZai/commander`, install.

The v1.x → v4 legacy reset script (`scripts/reset-commander-install.sh --full`) remains available for machines still running pre-plugin-era CLI installs, but is **not needed** for v4.0.x → v4.0.x updates.

## [4.0.0-beta.6] — 2026-04-19 — Plugin Manifest Schema Compliance (Install Fix, Round 2)

### Fixed
- **Plugin install still failing after beta.5** — root cause identified via `claude plugin validate` (Claude Code ≥ 2.1.98 ships a first-class validator). Two schema violations:
  1. `commander/cowork-plugin/.claude-plugin/plugin.json` declared `hooks`, `skills`, and `agents` as top-level fields. Claude Code rejects `hooks` when the entries are not wrapped in matcher groups, and does not accept `skills`/`agents` as string path fields (directories auto-discovered from `./skills/` and `./agents/`).
  2. `commander/cowork-plugin/hooks/hooks.json` had hook entries placed directly in the event array. Correct schema nests them inside matcher groups: `{ "EventName": [ { "matcher": "*", "hooks": [ {type, command, timeout} ] } ] }`.
- **Non-standard hook events removed** — `Elicitation`, `ElicitationResult`, `PostCompact`, `SubagentStart` were not accepted by the plugin validator. Kept only verified-stable events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `Stop`, `Notification`. Scripts for the removed events remain on disk; they just no longer wire into plugin lifecycle until Claude Code's schema officially supports them.

### Added
- **`scripts/reset-commander-install.sh`** — bulletproof one-shot purge script that handles ALL install surfaces: Claude Code Desktop, Claude Cowork Desktop, Claude Code CLI (they share `~/.claude/plugins/`). Removes legacy (`ccc-marketplace`, `commander-marketplace`), current (`commander-hub`), cache dirs, install manifests, and `installed_plugins.json` entries. Creates timestamped backup at `~/.claude/backups/commander-reset-*/` before any change. Idempotent + safe to re-run.
- `.claude-plugin/marketplace.json` — now ships a `description` field (fixes validator warning about missing marketplace description).

### Changed
- `.claude-plugin/marketplace.json` entry `version` synced `4.0.0-beta.5` → `4.0.0-beta.6` to match `plugin.json` (fixes validator drift warning).
- **Plugin manifest is now minimal + schema-compliant**: only `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`. Everything else (skills, agents, hooks) auto-discovered — same pattern as the reference `claude-mem` plugin.

### Also added in beta.6 (same-day post-ship follow-up)
- **`commander/cowork-plugin/commands/ccc.md`** — plugin now ships a `/ccc` slash command. Previously `/ccc` only existed as a user-level file from the pre-plugin-era `install-remote.sh`, which is why laptops with legacy installs were seeing stale v1.0.0 output when they typed `/ccc` even after the plugin was installed. The plugin command reads version directly from `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`, so it always shows the installed plugin version.
- **`scripts/diagnose-ccc-sources.sh`** — NEW read-only diagnostic. Scans 6 locations (plugin install, user commands, user skills, CLI state dir, PATH binary, other install trails) and prints version stamps from each. Shows exactly which legacy source is serving stale /ccc output. Never modifies anything.
- **`scripts/reset-commander-install.sh --full`** — new flag. In addition to plugin state, removes legacy CLI install: `~/.claude/commands/ccc*.md`, `~/.claude/skills/ccc/`, `~/.claude/skills/commander/`, `~/.claude/commander/` state dir, `~/.cc-commander`, `~/.ccc`, and the npm-global `cc-commander` package (via realpath-based detection that works under any npm prefix — nvm, homebrew, system). Domain skills (`ccc-design`, `ccc-marketing`, etc.) are NEVER touched — only exact-match `ccc` and `commander` top-level dirs.
- **`scripts/reset-commander-install.sh --dry-run`** — new flag. Preview every change the script would make without touching anything. Pairs with `--full` for a full preview.

### Notes
- `user-prompt-submit.js` and `permission-denied.js` remain on disk but are no longer wired to a hook event. Both are Pro-tier analytics stubs (no-ops in free beta) and will be re-wired once Claude Code's schema accepts the corresponding events. No functional change for beta users.

### Security + safety hardening (reset script)
- Bash arrays replace space-split env vars — no word-splitting surprises under `set -u`.
- Python registry writes are now atomic (`tempfile.mkstemp` → `os.replace`) so a crash mid-write can't corrupt `known_marketplaces.json` / `installed_plugins.json`.
- Exact-match sweep instead of substring sweep in `install-counts-cache.json` — a third-party plugin whose name happens to contain `ccc` or `commander` is no longer silently wiped.
- Python heredoc runs under `|| warn` so a malformed registry file doesn't abort the filesystem purge.

### Verification
- `claude plugin validate commander/cowork-plugin` → ✔ Validation passed
- `claude plugin validate .` (marketplace) → ✔ Validation passed (1 warning resolved in beta.6 itself)
- `bash -n scripts/reset-commander-install.sh` → syntax OK

### Upgrade path
On any machine where earlier betas were installed:
```
bash <(curl -fsSL https://raw.githubusercontent.com/KevinZai/commander/main/scripts/reset-commander-install.sh)
# Fully quit Claude Code / Cowork Desktop (Cmd+Q), reopen, then:
/plugin marketplace add KevinZai/commander
/plugin install commander
```

## [4.0.0-beta.5] — 2026-04-18 — Plugin Install Fix + Cowork-First Positioning

### Fixed
- **Plugin install error** (`Failed to install plugin`) — removed non-standard `tiers` field from `commander/cowork-plugin/.claude-plugin/plugin.json`. Claude Code's plugin schema was rejecting the manifest because of the unknown key. Tier metadata was informational only (all-free during beta); move to CHANGELOG + docs for when Pro returns.

### Changed
- **Marketing positioning sweep — Cowork-first messaging across all user-facing docs:**
  - `README.md` — hero table now leads with "New to AI coding agents? → Claude Cowork Desktop" — targets the novice audience. Four-client compatibility grid.
  - `mintlify-docs/introduction.mdx` — new "Works everywhere Claude works" section, 4-card client matrix (Cowork / Code Desktop / CLI / MCP).
  - `mintlify-docs/features/browse-modes.mdx` — 4-client table instead of 2-client, Cowork listed FIRST with ⭐ marker.
  - `commander/cowork-plugin/README.md` — "Who's it for?" section leads with Cowork novice audience.

### Added
- `mintlify-docs/features/compatibility.mdx` — new dedicated compatibility page with:
  - Primary clients section (Cowork Desktop ⭐, Code Desktop, CLI)
  - MCP clients section with config snippets for Cursor / Windsurf / Cline / Continue / Codex / Claude mobile
  - Feature matrix by client
  - "Mix and match" scenario for power users running plugin + MCP
- `docs.json` nav updated — `features/compatibility` listed first in Core Features group

## [4.0.0-beta.4] — 2026-04-18 — Marketplace Rename + Broken-Symlink Fix + PLAN.md

### Changed
- **Marketplace slug renamed:** `commander-marketplace` → **`commander-hub`** (shorter, aligns with v4.1 Commander Hub marketplace feature). Users must re-add: `/plugin marketplace remove commander-marketplace` + `/plugin marketplace add KevinZai/commander`
- `scripts/migrate-ccc-to-commander.sh` — now purges BOTH legacy marketplace names (`ccc-marketplace` AND `commander-marketplace`) in one pass

### Fixed
- **Broken symlink `skills/marketing-pack`** was pointing to non-existent `mega-marketing` — caused plugin install failure on fresh machines with error: `cp: .../marketplaces/commander-marketplace/skills/marketing-pack: No such file or directory`. Retargeted to `ccc-marketing` (current canonical).

### Added
- `PLAN.md` at repo root — **single source of truth** for v4 roadmap + Linear ticket refs (CC-292 → CC-327). Forward-looking content lives here; CHANGELOG stays release-notes; CLAUDE.md stays codebase-working-instructions.

## [4.0.0-beta.3] — 2026-04-18 — Real MCP Server + 8 Hooks + Plugin Hybrid

**Design contract:** the plugin stays 100% functional standalone. MCP is ADDITIVE. Every new capability either enhances plugin behavior when MCP is reachable, or gracefully falls back to local behavior when MCP is unreachable/unconfigured. CI enforces this via airplane-mode test.

### Added — Plugin (local-only, zero MCP dependency)
- **8 P0 lifecycle hook handlers** — `elicitation-logger`, `elicitation-result-handler`, `post-compact-recovery`, `subagent-start-tracker`, `cost-ceiling-enforcer`, `context-warning`, `stale-claude-md-nudge`, `secret-leak-guard`
- New hook events wired in `plugin.json` + `hooks.json`: `Elicitation`, `ElicitationResult`, `PostCompact`, `SubagentStart`; extensions to `PreToolUse`, `UserPromptSubmit`, `SessionStart`
- `commander/core/secret-patterns.json` — 16 patterns + allowlist for secret-leak guard
- `commander/tests/hooks-v4.test.js` — 63 tests covering all 8 hooks + airplane-mode guard

### Added — Plugin MCP Passthrough (opt-in)
- `commander/cowork-plugin/lib/mcp-passthrough.js` — core passthrough contract with local fallback on every call
- `commander/cowork-plugin/lib/mcp-config.example.json` — example `.claude/mcp.json` for opt-in
- `commander/cowork-plugin/MCP.md` — end-user opt-in guide
- `commander/cowork-plugin/.claude-plugin/config-schema.json` — JSON Schema for plugin config
- `commander/skill-browser.js` — enhanced with optional MCP-backed lookup via `listSkillsEnhanced({ useMcp })`
- `docs/plugin-mcp-hybrid.md` — developer architecture doc

### Added — Hosted MCP Server (production-ready)
- `apps/mcp-server-cloud/src/tools/*` — 13 real tool handlers (replaced scaffold stubs from beta.1)
- `apps/mcp-server-cloud/src/lib/registry.ts` — in-memory skill+agent index from `commander/core/registry.yaml`
- JWT bearer auth middleware (Supabase magic-link flow)
- Upstash rate limiter (1000 calls/mo hard cap)
- Mandatory feedback gate (every 20th call → 402 with action)
- `apps/mcp-server-cloud/tests/integration.test.ts` — in-memory mocks (no external deps required in CI)
- Multi-stage Dockerfile (node:24-alpine slim runtime)
- `fly.toml` — `cc-commander-mcp`, iad region, autoscale 1-3 machines

### Added — CI
- `.github/workflows/ci.yml` — new `airplane mode` step (runs `MCP_DISABLED=1 npm test`) — blocks merge if plugin ever requires MCP
- `tests/airplane-mode.test.js` — 8 tests proving plugin standalone-works contract

### Added — npm scripts
- `mcp:dev` — run local stdio MCP server
- `mcp:cloud:build` / `mcp:cloud:dev` / `mcp:cloud:test` — hosted MCP lifecycle
- `test:airplane` — run airplane-mode suite only

### Changed
- `package.json` / `marketplace.json` / `plugin.json` — bump to `4.0.0-beta.3`
- Test count: 216 → 279 passing (+63 new tests)

### Deploy blockers (Kevin action — see `tasks/kevin-handback-checklist.md`)
All code is deploy-ready. To actually deploy hosted MCP to `mcp.cc-commander.com`, Kevin must provision: 1Password vault (10 items) + Supabase project + Fly app + Upstash Redis + Resend domain verify + Vercel link + domain buys + npm token refresh.

## [4.0.0-beta.2] — 2026-04-18 — All-Free Beta: Everything Unlocked

Strategic pivot for beta: **gate by usage (1000 calls/mo), not by features.** Beta's job is activation + feedback quality, not revenue. Full product experience for every beta user — Pro tier activates at end of beta.

### Changed
- `commander/cowork-plugin/.claude-plugin/plugin.json` — `tiers.free` now includes all 26 plugin skills (added `infra`, `knowledge` from pro); `tiers.pro` empty until post-beta
- `package.json` / `marketplace.json` / `plugin.json` — bump to `4.0.0-beta.2`

### Why
- Feature gating during beta pollutes conversion signal (can't tell if churn = feature lock or product fit)
- "You used all 1000 calls — Pro is $15 for unlimited" is a clean conversion moment
- "This feature is locked behind Pro" drives users to churn, not upgrade
- Plugin gets 24 → 26 free skills (infra, knowledge unlocked)
- Pro tier resumes post-beta with usage quota + Commander Hub marketplace access

## [4.0.0-beta.1] — 2026-04-17 — v4 Beta: MCP Server + Hosted + 15 Personas

Major version — MCP-first cross-IDE beta with 15 specialist personas, hosted beta infra (Supabase + Fly), and marketing site pivot. **Product:** CC Commander · **Tagline:** *"Guided AI PM to Master Claude Code Instantly"* · **Beta model:** free 1000 calls/mo + mandatory feedback, no Stripe yet.

### Added — Architecture
- `commander/mcp-server/` — local MCP server scaffold with 13 tools (list_skills / search_skills / get_skill / suggest_skill / list_agents / get_agent / list_modes / enter_mode / get_status / send_feedback / get_session_time / list_hooks / get_connector) + IDE translation layer
- `commander/core/registry.yaml` — single source of truth for skills/agents/commands/modes/hooks
- `scripts/build-from-registry.js` — drift check wired into `npm test`
- `commander/doctor.js --auth` — diagnostic for env conflicts (ANTHROPIC_*, OPENAI_API_KEY, MANAGED_BY_HOST)
- `commander/dispatcher.js` — cost-intelligence ceiling ($0.50 warn / $2.00 block) + `--cost-ceiling` flag

### Added — Voice + Personas
- `commander/cowork-plugin/rules/common/` — 10 shared voice files (response-style, coding-style, git-workflow, testing, security, patterns, agents, hooks, performance, development-workflow)
- `commander/cowork-plugin/rules/personas/` — 15 specialist personas + README (architect, security-auditor, performance-engineer, content-strategist, data-analyst, designer, product-manager, technical-writer, devops-engineer, qa-engineer, reviewer, builder, researcher, debugger, fleet-worker)
- Every plugin agent wired via frontmatter `persona: personas/<name>` reference

### Added — Docs + Template
- `CLAUDE.md.template` 2026-04-17 refresh — 22-emoji semantic palette + 10 Core Principles + 4 HARD RULES
- Publisher canon sweep: all doc references `Kevin Zicherman` (was mixed `Kevin Z`)
- Skill count canon: **453+** (was inconsistent 450+/453+)

### Added — Beta Infrastructure
- `supabase/migrations/20260417000000_beta_v4.sql` — users, surveys, usage_counters, feedback, agent_messages tables + RLS
- `supabase/seed.sql` — 20-question survey bank
- `apps/mcp-server-cloud/` — hosted MCP server scaffold with Dockerfile + fly.toml + HTTP/SSE transport
- Email templates (welcome / magic-link / feedback-reminder) under `apps/mcp-server-cloud/emails/`

### Changed
- `package.json` — bump to `4.0.0-beta.1`, publisher `Kevin Z` → `Kevin Zicherman`, new tagline description
- `commander/cowork-plugin/.claude-plugin/plugin.json` — `4.0.0-beta.1`, self-describing (`skills:` / `agents:` paths), Kevin Zicherman, v4 keywords
- `.claude-plugin/marketplace.json` — synced with plugin.json
- `commander/branding.js` — canonical publisher Kevin Zicherman in UI strings
- `commander/status-line.js` — Opus 4.7 default + cost gauge + cache hit% + session time remaining
- `README.md` / `CHEATSHEET.md` / `SKILLS-INDEX.md` / `BIBLE.md` — v4 naming + skill count sync

### Follow-ups (tracked for v4.0.0-beta.2)
- 8 P0 hook handlers (Elicitation / ElicitationResult / PostCompact / SubagentStart + 4 from audit)
- Full marketing site pivot (`site/app/page.tsx` hero + pricing + compatibility matrix + FAQ + /beta signup + /dashboard)
- BIBLE.md chapter split into `mintlify-docs/bible/*.mdx`
- Mintlify full v4 content refresh (pages beyond introduction/install/quickstart)
- Lint tech debt — fix 135 eslint warnings (temporarily bumped `--max-warnings` 120 → 140 in CI + prepublishOnly; restore to 120 in beta.2 after cleanup)
- Plugin "MCP passthrough" mode — upgrade slash commands to optionally route through hosted MCP for lazy-loading + cross-IDE usage counter sync
- Use `skills/engineering-pack/mcp-server-builder/SKILL.md` when implementing the real hosted MCP server (not the current scaffold) — covers production-ready MCP design from API contracts with schema validation + safe evolution

## [2.3.1] — 2026-04-13

### Production Hardening + Advisor Tool

#### Added
- **Advisor Tool skill** (`skills/advisor/`) — Sonnet+Opus pairing docs, full API code samples, OpenClaw/ClaudeSwap integration guide. Trigger: "advisor tool", "model pairing", "Sonnet+Opus", "how to make Sonnet smarter"
- **HSL-matched rainbow gradient** for CCC statusline branding (consistent hue ring, no color clash)
- **ANSI Shadow block letter CCC banner** with rainbow gradient on session start
- **Hero video rebuilt** (30s cinematic with real product screenshots) + docs/assets/ migration for GitHub rendering

#### Fixed
- **Statusline staleness check** — ClaudeSwap fallback state now validates freshness before display
- **Stale rate limit display** — utilization cleared when reset timestamp is already past (no phantom "X% used" after reset)
- **Account key hint** — shows pri/sec label instead of unresolvable API key hash in statusline footer
- **TUI theme persistence** — selected theme now survives menu re-entry; help menu listener leak plugged
- **Auto-install npm deps** — running from git clone triggers automatic `npm install` instead of crashing
- **Laptop install crashes** — BSD `sed` compat fix, `BIBLE→CCC` banner rename, 0-skills edge case, `jq` fallback for missing binary
- **Bash 3.2 compatibility** — removed `${var,,}` lowercasing and top-level `local` declarations (macOS default shell)
- **`--force` non-interactive install** — full skill tier selected by default when stdin is not a TTY

#### Changed (docs)
- **README consolidated** — eliminated all duplicate sections, reordered as a sales page with clear value prop

---

## [2.3.0] — 2026-04-07

### Pre-Launch Polish Release

- feat: Native Claude Code launch with --session-id (interactive sessions, resume)
- feat: claude-finder.js — 5-priority binary resolution chain
- feat: Clack-tier TUI — pipe-rail (┌│└), ●○ radios, ◆ active prompts
- feat: Session bookends (┌ start, └ complete)
- feat: Rounded cockpit panels (╭╮╰╯)
- feat: Hotkey bar + q-to-quit in all menus
- feat: Mouse click support in menus (SGR reporting)
- feat: ? help popup with keyboard + tmux shortcuts
- feat: scripts/audit-counts.js — single source of truth for component counts
- fix: YOLO mode requires explicit "yes" confirmation
- fix: Task text sanitized before tmux send-keys (shell injection prevention)
- chore: CI audit-counts --check step added

---

## [2.2.1] — 2026-04-07

### Audit Remediation

- fix: Remotion stack bumped to 4.0.446 (resolved 6 vulnerabilities in video/)
- fix: Skill browser dedup bug — sub-skills no longer suppressed across mega-skill directories (367→451)
- fix: Branding version now matches package.json exactly (test was failing)
- fix: CI PII scan excludes known false-positive files (CHANGELOG.md, docs/)
- fix: pre-compact hook sessions dir configurable via KC_SESSIONS_DIR env var
- fix: discovery-scan workflow uses execFileSync to prevent shell injection
- fix: Dashboard vite bumped to ^5.4.14 (2 moderate vulns remain — require major vite v8 upgrade)
- chore: Skill recursion now covers all sub-directories (not just ccc-*/mega-*)

---

## [2.2.0] — 2026-04-06

### The Context Budget Release — "Your AI work costs less. Every meter works. Skills load smart."

### Added
- **Tiered Skill Loading (CC-180):** `install.sh --skills=essential|recommended|full|custom` — install only what you need. Default changed from 454 skills to 30 essential, saving ~10k tokens/session
- **`skills/_tiers.json`:** Skill tier definitions — essential (30), recommended (62), domain (11), full (all). Installer reads this to filter skill installation
- **ClaudeSwap Failover:** Status line reads `~/.config/claudeswap-state.json` for real-time 5h/7d rate limit data when Claude Code doesn't provide it
- **% Numbers on Meters:** Context, 5h, and 7d meters now show percentage numbers with heat-map coloring
- **Model Version Display:** Status line recognizes Opus 4.6, Sonnet 4.6, Haiku models with version-specific labels (e.g., "Opus4.6-1M" not just "Opus")
- **Version Fallback:** Status line reads version from `package.json` when `ccc` command not in PATH
- **Update Checker:** CCC checks for new versions on session start, notifies if update available
- **Developer Icons Skill:** Standard tech icon library via `developer-icons` npm package
- **Caveman Mode:** ~75% output token savings for terse interactions
- **Session Defaults:** Opus 4.6 (1M context) + Plan mode as project defaults
- **Proactive Intelligence Triggers:** Developer icons integrated across agent bible and skill suggestions

### Changed
- Default skill installation: 454 → 30 (essential tier). Full catalog at `SKILLS-INDEX.md`
- Default plugins: 18 → 2 (engineering + claude-mem). Others available via re-enable
- Model config: `opus[1m]` alias → `claude-opus-4-6[1m]` full ID for reliable 1M activation
- `ANTHROPIC_MODEL` env var removed (conflicted with `model` setting)
- `defaultMode`: `acceptEdits` → `plan` (plan-first workflow)
- SessionStart hook schema fixed (was missing matcher/hooks nesting)
- Status line model matching expanded: 5 patterns → 8 patterns

### Fixed
- 5h/7d rate limit meters were always empty — ClaudeSwap failover provides data
- Version display showed "CC" without version when `ccc` not in PATH
- Model display showed bare "Opus" instead of "Opus4.6-1M"
- Settings.json SessionStart hook schema validation error
- Stale marketing counts (454→actual, corrected in full audit)

### Linear Issues
- CC-180 (tiered skills), CC-182 (plugin defaults), CC-179 (Nightwatch — future)
- CC-178 (channels evaluation — done), CC-181 (cancelled — redundant)

## [2.1.0] — 2026-04-01

### The Mass Ingestion Release — "5 new vendors. 1,500+ vendor skills. Optimization directives from source."

### Added
- **Daemon Mode:** KAIROS-inspired persistent background agent — tick loop, task queue, dream consolidation, 15s budget cap (`ccc --daemon`)
- **Intelligence Layer v1:** Task complexity scoring, project stack detection, session learning, skill relevance filtering, smart fallback/retry — auto-adjusts every dispatch
- **5 new vendor submodules:** repomix (22.8K stars, context packing), claude-skills (8.6K, 507 skills), notebooklm-py (8.6K, NotebookLM integration), claude-code-ultimate-guide (2.7K, 219 CC0 templates + threat DB), claude-code-prompts (142, defensive prompts, SHA-pinned)
- **3 authored skills:** supabase-cli (DB migrations, Edge Functions), n8n-mcp-setup (400+ integrations), voicemode-setup (voice conversations via Whisper + Kokoro)
- **CLAUDE.md.staff-template v2.1:** Tool Awareness (re-read after edit, context decay, file read budget, one source of truth), Anti-Patterns (kitchen sink session, over-specified CLAUDE.md, trust-then-verify gap, infinite exploration), Context Optimization (/btw, Ctrl+G, compaction directives, @path/to/import)
- **BIBLE.md:** Tool & Context Awareness subsection, Power Commands table, CLAUDE.md Include/Exclude table (Stage 2)
- **CHEATSHEET.md:** Keyboard Shortcuts & Power Commands section (/btw, Ctrl+G, /compact, @import, Option+T, Ctrl+O)

### Changed
- Vendor count: 11 → 16 (repomix, claude-skills, notebooklm-py, claude-code-ultimate-guide, claude-code-prompts)
- Local skill count: 438 → 441 (3 new authored skills)
- Vendor skill count: 574 → 1,123 (549 net new from 5 vendors)
- Updated existing vendors: everything-claude-code, claude-code-best-practice (latest upstream)
- Tests: 101 → 107 (vendor scanner discovers new vendors)

### Sources Evaluated
20+ repos and sources evaluated. 9 approved, 6 conditional, 3 reference-only, 5 rejected. Security scan performed on all new vendors. Full assessment documented in Linear CC-63.

### Linear Issues
- CC-63 (umbrella), CC-64 (vendors), CC-65 (reference extraction), CC-66 (docs + publish)

---

## [2.0.0] — 2026-03-31

### The Aggregator Release — "Every Claude Code tool. One install. Auto-updated."

CC Commander v2.0 transforms from a skills toolkit into THE aggregator for the entire Claude Code ecosystem.

### Added
- **Aggregator Architecture**: 11 vendor submodules (ECC 120K stars, gstack 58K, Superpowers 29K, oh-my-claudecode 17K, claude-code-best-practice 26K, Claude HUD 15K, RTK 14.6K, Compound Engineering 11.5K, acpx 1.8K, caliber 302, claude-reflect 860) — all MIT licensed
- **Smart Orchestrator** (`commander/orchestrator.js`): Scoring engine picks best tool per phase — capabilityMatch 50%, stars 15%, recency 15%, userPreference 20%
- **Vendor Scanner** (`commander/vendor-scanner.js`): Scans vendor/ submodules, builds capability index across 8-phase pipeline
- **CCC Domain Rename**: All mega-* skills renamed to ccc-* (CCC Domains branding). 11 domains, 172+ sub-skills
- **/xray Project Audit** (`commander/signal-scanner.js`, `rule-engine.js`, `xray-report.js`): Pure Node.js project scanner with 21 rules, health score 0-100, maturity level 1-5, ISO 25010 quality model
- **/makeover Execution**: Agent swarm dispatch with git worktrees, circuit breaker, cost ceiling, before/after report card
- **Boris Cherny Workflows**: 6 new skills (auto-loop-patterns, visual-verify, desktop-preview-loop, batch-migration, voice-workflow, multi-repo-orchestrate) + autonomous mode adventure
- **4 New Commands**: /ccc:teleport, /ccc:fork, /ccc:parallel, /ccc:multi-repo
- **Showstopper CLI UI**: ora spinners, boxen info cards, chalk-animation effects, listr2 task lists, cli-progress bars
- **Statusline v2**: Heat-mapped 10-char context bar (cyan→magenta→orange→red), fire/lightning/brain emojis, compact layout
- **CLAUDE.md Refresh System**: /ccc:refresh command, staleness hook (auto-prompts when stale >30 days), template v2.0.0
- **Auto-Update Pipeline**: `commander/upstream-monitor.js`, GitHub Actions weekly cron, `ccc --update` flag
- **GitHub + Social Scanners**: `commander/ingestion/github-scanner.js` + `social-scanner.js` for weekly ecosystem discovery
- **Multi-Platform Adapters**: `commander/adapters/` supports Claude, Gemini CLI, Codex CLI with auto-detection
- **acpx Integration**: Dispatcher prefers acpx when available — structured JSON output, persistent sessions, crash recovery
- **Linear Tracking Hooks**: 4 new hooks (auto-track, pr-link, phase-gate, vendor-update-notify)
- **VS Code Extension**: Scaffold at `extensions/vscode/` — sidebar with stats, skills, vendor packages
- **Ecosystem Directory**: `docs/ECOSYSTEM.md` — 45+ repos across 8 tiers, the definitive Claude Code ecosystem map
- **Architecture SVG**: `docs/assets/ccc-architecture.svg` — full decision-tree visualization
- **ACKNOWLEDGMENTS.md**: Proper upstream credits for all 11 vendor packages
- **Cowork Plugin v2.0**: Unified plugin manifests, 44 VS Code snippets, orchestrator-aware dispatch
- **OpenClaw Management + Coordination Skills**: Fleet management and cross-agent coordination
- **SafeClaw Integration**: Docker-based isolated sessions for YOLO mode
- **Plugin Registry Skill**: `/cc-plugin-registry` reports all installed plugins + vendor capabilities

### Changed
- Tagline: "280+ skills" → "Every Claude Code tool. One install. Auto-updated."
- Skills count: 171 → 180+ (6 new skills, 4 new commands)
- Commands: 72 → 80+ (8 new commands with /ccc: prefix)
- Package manager dependencies: figlet → figlet + ora + boxen + chalk-animation + listr2 + cli-progress
- CLAUDE.md staff template: v1.3 → v2.0.0 (202 lines, added aggregator ecosystem, CCC domains, knowledge compounding, Boris workflows)

### Fixed
- Stale skills/gstack and skills/humanizer submodule references removed
- Adventure dead-end: learn-skill → mega-skills (now → ccc-domains)
- skill-browser.js: isMega detection updated for ccc-* prefix

### Linear Issues Closed
CC-3, CC-5, CC-29, CC-37, CC-39, CC-40, CC-41, CC-42, CC-45, CC-46, CC-47, CC-48, CC-49, CC-50, CC-51, CC-52, CC-53, CC-54, CC-55, CC-56, CC-57, CC-58, CC-59, CC-60

---

## [1.6.0] — 2026-03-30

### Added
- **Linear MCP First-Class Integration** (CC-43): Removed OAuth complexity, replaced with native Linear MCP board view, pick-to-build issue selection, and auto-sync. Linear issues drive the entire CCC workflow now
- **Security Hardening** (CC-42): 16-point hardening pass — kevin/ directory untracked from git, GraphQL injection fix in Linear queries, state file permission lockdown
- **SVG Visual Overhaul**: 8 new SVG graphics across all README sections — screenshot, flow diagram, components table, YOLO mode, stats dashboard, before/after comparison
- **PNG Conversion**: All 8 SVGs converted to PNG for GitHub mobile compatibility (SVG rendering blocked on mobile)
- **Branding Cleanup**: OG image updated from "CC BIBLE" to "CC COMMANDER", Japanese katakana removed (ASCII binary rain), all stats updated (280+ skills, 10 CCC domains, 88+ commands, 37 hooks)
- **Repo Migration Complete**: All references updated from k3v80/claude-code-bible to KevinZai/cc-commander
- **Cowork Plugin**: Claude Desktop integration with 4 skills for autonomous mode
- **18 E2E Path Tests**: Commander test suite with 101 total test assertions
- **Plugin Orchestration**: Auto-detection and sequencing of gstack, CE, Superpowers plugins
- **CCC Domain Browser**: Dynamic scan of 10 CCC domains with 190+ sub-skills
- **Knowledge Compounding Engine**: Learns from every session, injects lessons into future dispatches
- **YOLO Mode**: 10-question overnight autonomous build with Opus, $10 budget, self-testing loop
- **9 Workflow Modes**: normal, design, saas, marketing, research, writing, night, yolo, unhinged
- **41 Prompt Templates**: Across 6 categories (coding, planning, design, marketing, devops, meta)
- **VS Code Deep Integration**: Snippets, settings, launch configs
- **4 iTerm2 Color Profiles**: Claude Anthropic, OLED Black, Matrix, plus theme switcher

### Changed
- **Version**: 1.5.0 → 1.6.0 across all files
- **README**: Complete overhaul with inline graphics, updated stats, Linear integration docs
- **Comparison table**: Linear column updated from "OAuth identity" to "First-class MCP"
- **Install URLs**: All pointing to KevinZai/cc-commander

## [1.5.0] — 2026-03-29

### Added
- **Kit Commander**: Standalone interactive CLI that runs ABOVE Claude Code sessions — the first menu-driven project manager for AI coding tools
- **Choose Your Own Adventure Engine**: JSON-driven decision trees with multiple-choice menus — users never need to type code or commands
- **Session Orchestration**: Dispatches to Claude Code headlessly via `claude -p`, tracks sessions with full metadata (duration, cost, files, outcome)
- **Session Resume Intelligence**: "Pick up where you left off" or "Start fresh with summary" — wraps Claude Code's `--resume` flag in friendly UX
- **Progressive Disclosure**: 3-tier user levels (Guided → Assisted → Power User) that unlock automatically as experience grows
- **Recommendations Engine**: Context-aware suggestions based on git status, streaks, session history, pending tasks, and cost
- **Sync Interface (stub)**: Architecture-ready for future SaaS dashboard, cross-device sync, team features, and mobile app
- **Branding Registry** (`docs/BRANDING-REGISTRY.md`): Complete catalog of 227 branding touchpoints across 65 files for easy pivoting
- **Third-Party Licenses** (`THIRD-PARTY-LICENSES.md`): Attribution for 7 MIT/Elastic-licensed pattern inspirations + explicit "not used" section for license-incompatible projects
- **4 Commander Achievements**: Commander, Assisted Mode, Power Commander, First Build — added to gamification system (now 16 total)
- **6 Adventure Flows**: main-menu, build-something, continue-work, review-work, learn-skill, check-stats — each with multiple-choice branching
- **`bin/kc.js` entry point**: `npx kit-commander` or `node bin/kc.js` — with `--version` and `--test` flags
- **Open Core Architecture**: Free CLI (complete) + paid tier stubs (SaaS dashboard, cloud sync, team features, mobile app at $19/mo)

### Changed
- **Version bump**: 1.4 → 1.5 across all files (README, BIBLE, install.sh, commands/cc.md, package.json)
- **Package.json**: Added `kit-commander` and `kc` binary entries alongside existing `claude-code-kit`
- **Package description**: Updated to lead with "Kit Commander" product name
- **/cc Command Center**: Expanded to 23 menu items with Kit Commander as [23]
- **Gamification**: 12 → 16 achievement definitions (4 Commander achievements)

## [1.4.0] — 2026-03-29

### Added
- **Interactive /cc Command Center**: Expanded from 15 to 22 menu items across 6 categories (Build, Plan, Configure, Collaborate, Learn, Fun) with new interactive sub-menus
- **Beginner PM Mode** (`/cc beginner`): Plain English project manager — users describe what they want, the PM breaks it into tasks, dispatches to Claude Code, and reports progress. No jargon needed
- **Celebration System**: 4 ASCII celebration styles (confetti, fireworks, victory, rocket) + 13 random quips for personality
- **Context Rot Monitor**: PostToolUse hook that tracks context window fill with 4-tier warnings (60/75/85/90%)
- **Gamification Stats**: Session tracking, daily streaks, 12 achievement badges, leaderboard display
- **Session Compress Skill**: AI-powered session compression to reloadable markdown summaries
- **Compass Bridge Skill**: Cross-surface state sync via `~/.claude/compass/` markdown files
- **Coach** (`/cc coach`): Context-aware suggestion engine — checks git status, todo items, context usage, cost, and time since last verify
- **Health Check** (`/cc health`): 10-point system diagnostic with pass/fail indicators and fix suggestions
- **Install Manager** (`/cc install`): Component-level install status, outdated detection, selective install/update
- **Docs Browser** (`/cc docs`): Interactive documentation browser with section navigation and search
- **Quick Reference** (`/cc cheat`): Compact one-screen reference card with searchable content
- **Leaderboard** (`/cc leaderboard`): Session stats, streak tracking, achievement badges, fun rank titles
- **npm/npx Distribution**: `npx claude-code-kit@latest` one-command install via package.json + bin/cli.js
- **MIT LICENSE**: Formal MIT license file added
- **Terminal Art Celebrations**: 6 new functions (celebrate, checkmark, progress_checklist, streak_display, random_quip, mini_dashboard) in both bash and JS
- **Statusline API Key Display**: 3-tier fallback showing last 5 chars of active API key
- **Windsurf Compatibility Guide**: Rules file for Windsurf IDE users
- **Codex Compatibility Guide**: Configuration for OpenAI Codex users
- **Awesome Submission Draft**: PR template for awesome-claude-code listing

### Changed
- **Version bump**: 1.3 → 1.4 across all files (README, BIBLE, install.sh, index.html, cc.md, terminal-art)
- **Branding**: Added Author section to README and BIBLE.md with kevinz.ai links
- **Landing page**: Footer updated with Kevin Z attribution + @kzic link, hero badge → v1.4
- **hooks.json**: Added context-rot-monitor to PostToolUse lifecycle

## [1.3.0] — 2026-03-28

### Added
- **Theme System**: 4 switchable skins — Claude Anthropic (default), OLED Black, Matrix (enhanced with CRT scanline overlay), Surprise Me (random from 5 curated palettes)
- **Dashboard Overhaul**: GitHub-style activity heatmaps, agent timeline, cost charts, token gauge, skill radar, metrics grid, history search with filters, tab navigation (Live/History/Analytics)
- **OpenClaw Native Integration**: Auto-detection, skill sync, bidirectional event forwarding, agent profile generation, memory sync
- **Status Update Requests**: Send progress reports to Slack/Discord/email at configurable intervals during long sessions
- **Continuous Improvement Pipeline**: Daily cron scan for ecosystem improvements, multi-agent approval workflow, proposal queue management
- **Task Commander**: Multi-agent orchestration with P0-P10 scoping, 6 DAG workflows, circuit breaker, cost ceiling
- **Modular Installer**: Choose installation mode — full, essentials, scripts, dashboard, or config-only
- **Theme Command**: `/theme list|set|preview|random` for switching visual skins
- **3 iTerm2 Color Profiles**: Claude Anthropic, OLED Black, Matrix — matching dashboard themes
- **Marketing Assets**: Infographic, X/Twitter threads, long-form articles, monetization strategy document
- **New Commands**: `/openclaw`, `/status-updates`, `/theme`, `/improve`, `/deploy-check`, `/debug-session`, `/feature-start`, `/office-hours` (inspired by gstack), `/retro` (inspired by gstack), `/qa` (inspired by gstack), `/compound` (inspired by Compound Engineering)
- **New Skills**: status-updates, openclaw-native, task-commander, continuous-improvement
- **New Hooks**: status-reporter (PostToolUse), openclaw-sync (SessionStart), daily-improvement-scan (cron)

### Changed
- **Visual Rebrand**: Professional Anthropic palette (amber/indigo/deep navy) replaces matrix green as default
- **Dashboard**: React + recharts + date-fns + lucide-react for modern charting and icons
- **Brand Architecture**: "Claude Code Command Center" umbrella brand, "Claude Code Kit" product name
- **Env Vars**: CC_ prefix as primary with KZ_ backward compatibility on all env vars
- **Shell Functions**: cc_* as primary with kz_* backward-compat aliases in terminal-art.sh
- **Status Line**: Updated color palette from green to Anthropic amber/indigo
- **Context Gauge**: Semantic zone labels (Good/Caution/Warning/Critical) replace color names

### Fixed
- Improved color contrast across all dashboard components
- Better ANSI fallback when NO_COLOR is set
- Consistent branding across all 280+ skills and 88+ commands


The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.2.0] - 2026-03-28

### Added
- **Claude Peers integration** — comprehensive guide for multi-instance collaboration with 5 coordination patterns (coordinator, swarm, expert, review, research)
- **Spawn Manager** — spawn and manage multiple Claude Code peers with Quick/Team/Swarm/Expert patterns, coordinator protocol, cost management, max 8 peer safety limit
- **Task Commander** — multi-agent orchestration brain with P0-P10 scoping, 6 DAG workflow templates, circuit breaker pattern, cost ceiling, COMP PROVE verification
- **Contextual Assist** — proactive suggestion system with 5 configurable levels (off/minimal/standard/guided/mentored) + pattern matching for common dev scenarios
- **Cowork integration** — Claude Desktop Cowork guide with plugin compatibility, scheduled tasks, handoff protocol
- **Cowork Plugin Builder** — build custom Cowork plugins with 5 examples, packaging/testing/publishing guide
- **Dispatch integration** — background task system guide with overnight builds, batch processing, cost tracking
- **Dispatch Templates** — 8 pre-built templates (overnight-build, batch-review, security-scan, perf-benchmark, dependency-update, content-generation, data-migration, monitoring-setup)
- **OpenClaw Bridge** — skill mapping, hook translation, agent profile generation, session handoff between Bible and OpenClaw (38-agent platform)
- **Paperclip Bridge** — task management integration with issue creation, priority mapping, bidirectional sync, REST API reference
- **Bible Guide** — interactive onboarding for beginners with skill discovery wizard and progressive disclosure
- **VS Code Bible** — VS Code integration guide with buttons, 20+ snippets, keyboard shortcuts, walkthrough
- **5 Quick Start Guides** — beginner, frontend, backend, full-stack, mobile developer paths
- **Real-time Dashboard** — React + Vite app with agent monitoring, spawn tree, cost tracker, live log stream, KZ Matrix theme
- **`/spawn` command** — spawn multiple Claude Code peers from the command line
- **`/peers` command** — discover and communicate with other Claude Code instances
- **`openclaw-adapter.js` hook** — translates Bible hook events to OpenClaw webhook format
- **`lib/config-reader.js`** — shared config utility with env var overrides for bible-config.json
- **`prompts/meta/task-commander.md`** — prompt template for Task Commander sessions
- **`compatibility/vscode-snippets.json`** — 20+ VS Code snippets for Bible commands
- **6 Task Commander workflows** — feature-build, bug-investigation, code-review-deep, research-deep, overnight-batch, migration

### Changed
- Skill count: 260+ → 280+
- Kit-native hooks: 15 → 16
- Total hooks (with ECC): 34 → 35
- Commands: 84+ → 86+
- Prompt templates: 35+ → 36+
- `/cc` command center updated to v1.2 with Claude Peers and Spawn sections

---

## [1.1.0] - 2026-03-28

### Added
- **4 new CCC domains** with 32 sub-skills:
  - `ccc-research` (8 skills) — deep research, literature review, competitive analysis, citation management, data synthesis, source validation
  - `ccc-mobile` (7 skills) — iOS/Swift, Android/Kotlin, React Native, Flutter, cross-platform patterns, app store optimization
  - `ccc-security` (9 skills) — OWASP top 10, supply chain security, secrets management, threat modeling, security headers, auth hardening, API security, incident response, compliance frameworks
  - `ccc-data` (8 skills) — ETL pipelines, data warehousing, analytics engineering, visualization, ML ops, data quality, streaming, governance
- **9 workflow modes** via `mode-switcher` skill — normal, design, saas, marketing, research, writing, night, yolo, unhinged. Switch entire development persona with `/cc mode <name>`
- **35+ prompt templates** across 6 categories (coding, planning, design, marketing, devops, meta) in `prompts/` directory. Access via `/cc prompts`
- **2 new kit-native hooks** (15 total):
  - `pre-compact.js` — saves session state and critical context before context compaction (PreCompact lifecycle)
  - `self-verify.js` — auto-verifies file changes against stated intent, catches drift (PostToolUse lifecycle)
- **Agency Orchestrator** integration skill — multi-agent orchestration patterns with coordinator/worker topology, progress tracking, error recovery
- **OpenClaw patterns** skill — agent configuration, channel routing, session management, tool binding, inter-agent communication
- Updated `/cc` command center with mode switcher (`/cc mode`) and prompt library (`/cc prompts`)
- Updated staff `CLAUDE.md` template with compaction survival rules

### Changed
- Skill count: 220+ → 260+
- Mega-skills: 6 → 10
- Kit-native hooks: 13 → 15
- Total hooks (with ECC): 32 → 34

---

## [1.0.0] - 2026-03-27

### Added
- 220+ skills organized by category with 6 CCC domains (ccc-seo, ccc-design, ccc-testing, ccc-marketing, ccc-saas, ccc-devops)
- 84+ slash commands for common workflows
- 23 lifecycle hooks (PreToolUse, PostToolUse, Stop)
- 3 starter templates (Next.js + shadcn, Turborepo fullstack, marketing site)
- `/cc` interactive command center with skills browser, settings viewer, confidence check, grill me, mode toggle
- `confidence-check` skill — pre-execution confidence assessment (inspired by SuperClaude)
- `four-question-validation` skill — post-implementation hallucination detection
- BIBLE.md — comprehensive development guide structured as 7 chapters + appendices
- CHEATSHEET.md — daily reference for commands, workflows, and power user tips
- SKILLS-INDEX.md — searchable skill directory with quick-start bundles
- Interactive installer with matrix rain, ASCII art, and progress visualization
- Uninstaller with backup detection and restore support
- Hook test harness (Node.js built-in test runner)
- Standalone hooks.json for users without ECC
- VS Code tasks.json for keyboard shortcut integration
- Plugin manifest for Claude Code marketplace compatibility
- GitHub Actions CI for validation
- Kevin's personal overlay (kevin/ directory) with OpenClaw/Paperclip integration
- IDE compatibility guide for VS Code, Cursor, JetBrains, and terminal

### Security
- Destructive command guard (careful-guard.js) with disclaimer about scope
- Settings template deny list for rm -rf, force push, hard reset
- Input sanitization in installer

### Contributors
Built by Kevin Z. Incorporates patterns and best practices from 200+ community sources including ykdojo, hooeem, aiedge_, dr_cintas, SuperClaude Framework, MichLieben, coreyganim, GriffinHilly, bekacru, and many more. See BIBLE.md Appendix B for full credits.

## [1.5.2] - 2026-03-30

### Added
- **CC Commander rebrand** — Kit Commander → CC Commander (Claude Code Commander)
- **Tagline**: "280+ skills. One command. Your AI work, managed by AI."
- **TUI Engine** (commander/tui.js) — figlet ASCII logos, true-color gradients, arrow-key menus
- **4 themes**: Cyberpunk, Fire, Graffiti, Futuristic (switch anytime via settings or menu)
- **Dispatcher upgrade**: 10 new CLI flags (--bare, --effort, --permission-mode plan, --max-budget-usd, --model, --fallback-model, --worktree, --name, --json-schema, --continue)
- **Auto-compact**: CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=70 on all dispatches
- **Plan-mode-first**: every dispatch starts in plan mode
- **Spec-driven build flow**: 3 clarification questions for guided/assisted users
- **Project import**: "Open a project" reads local CLAUDE.md + .claude/ context (backwards compatible — never writes to .claude/)
- **2 new adventure flows**: create-content (blog/social/email/marketing/docs), research (competitive/market/code/SEO)
- **Settings adventure**: change name, level, cost ceiling, theme, animations, reset
- **Welcome mini-dashboard**: live stats, last session, top recommendation on main menu
- **Rich stats dashboard**: sparklines, activity heatmap, streak fire, level progress
- **Skill browser**: browse 280+ skills from within Commander (commander/skill-browser.js)
- **State repair**: `--repair` flag backs up corrupt state and resets
- **Animated transitions**: wipe effects between screens, responsive logo
- **BIBLE.md**: new CC Commander chapter (works without Commander — skills/hooks standalone)
- **Build diary**: docs/build-diary.md for X content

### Changed
- Main menu: 11 choices (build, content, research, learn, stats, settings, theme, open project, quit)
- Self-test: 18 checks (up from 7)
- 9 adventure files (up from 6)

### Technical
- 1 npm dependency added: figlet (287 ASCII fonts)
- Zero-dependency arrow-key navigation via readline keypress
- Session naming: auto-slugified from task description
- Level-based dispatch defaults: guided=$2/sonnet, assisted=$3/opusplan, power=$5/opusplan

## [1.6.0] - 2026-03-30 — "The Overnight Build"

### Added
- **YOLO Mode** — 10-question spec interview → autonomous build (Opus, max effort, $10, 100 turns, self-testing)
- **YOLO Loop** — 3-10 cycles of build → review → improve → compound. Status checkpoints to ~/.claude/commander/yolo-status.txt
- **CCC Domain Browser** — explore all 10 CCC domains (200+ sub-skills) with one-click dispatch
- **Cowork Plugin v2** — 4 skills with full references (skill-catalog.md, orchestration.md), YOLO Mode skill, 12KB package
- **Knowledge compounding** — auto-extracts lessons from every session, injects relevant past experience into future dispatches
- **Plugin orchestration** — auto-detects gstack, CE, Superpowers, ECC, Simone; maps to 8-step build pipeline
- **Project import** — reads local CLAUDE.md + .claude/ without modifying (backwards compatible overlay)
- **Night Mode rebranded to YOLO Mode** — "Set it. Forget it. Wake up to shipped code."

### Changed
- Self-test: 22 checks (up from 21)
- Adventures: 11 files (CCC domains.json added)
- Main menu: 12 choices (YOLO Mode added)
- README: 484 lines with YOLO Mode, Cowork plugin, CCC domain catalog ASCII art
- Cowork plugin: 12KB with references

### The Overnight Build
Built continuously from 10pm to 5am. 10 commits. Every feature tested. Every adventure validated.
Kevin's instructions: "DONT STOP! When I wake up I want to see GOLD!"
