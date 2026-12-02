# Plugin directory submission

Status (2026-12-02): ready to submit except for steps only Kevin can take; nothing submitted. Requirements were first read from public Anthropic docs on 2026-11-18 and re-read on 2026-12-02; they move, so re-read the checklist page before submitting.

## Update 2026-12-02: what changed and the plan

What was re-checked today on main `0c02f43a` (v8.1.8):

- The mirror builds clean: `node scripts/build-directory-mirror.js --out <dir>` gives 396 files, 4.2 MB, no file over 256 KiB, no symlinks. `claude plugin validate <mirror> --strict` passes on Claude Code 2.1.334. A regex scan for key literals (Anthropic, Stripe, GitHub, AWS, Slack, Linear, private keys) found none; the only hits for personal names were a lane-name comment, now made generic.
- The repo checks are green: `npm run test:ci` and the full `npm test` pass with 0 failures, plus contract, registry, version, frontmatter, listing, context budget, doc sync and route eval.
- The Publish directory mirror workflow ran for v8.1.8 on 2026-12-01 and failed at "Require mirror token", as designed: the public mirror repo and its `MIRROR_PUSH_TOKEN` secret still do not exist.

New facts from the portal docs (claude.com/docs/plugins/submit, pre-submission-checklist, directory/submission-status, read 2026-12-02):

- Submitting needs a Pro, Max, Ultra, Team or Enterprise plan; on Team or Enterprise, an Owner (or a custom role with the Directory permission).
- The repository can stay private during Validate and review (with source-upload consent and the Claude GitHub App); it must be public before Publish.
- States: Draft, Scanning, Needs changes, In review, Approved, Published. By default an Anthropic reviewer publishes each version. A first submission that fails the security scan is rejected, so run Validate and clear every Blocks finding before pressing Submit.
- Review time is not fixed. A community tracker (reviewtimes.fyi/claude-plugins, updated 2026-12-01) shows a 14-day median to approval over 11 plugins, with the oldest pending at 64 days. Plan for two to six weeks.
- There is still no paid listing, revenue share or billing in the directory. The listing is a distribution channel only; see `revenue.md`.

Two risks to settle before pressing Submit:

1. **Affiliate links versus the Directory Policy (likely blocker).** The [Anthropic Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy) (dated 2026-10-27), section 4.C, lists as unsupported "Software that serves advertisements, sponsored content, paid product placements, or exists primarily as an advertising or promotional vehicle", unless Anthropic permits it in writing. It does not mention affiliate or UTM links or disclosures. Before 2026-12-02 the built mirror carried partner links with UTM tags or affiliate disclosures in nine places (`ccc-connect`, `ccc-deploy`, `ccc-build`, `ccc-start`, `ccc-doctor`, `ccc-marketing` references and the routes file). `revenue.md` already says the directory listing must not push users to paid products. Two ways out: have the mirror builder drop partner links and affiliate wording from the listing build (the GitHub install keeps them), or email directory@anthropic.com for written permission first. Recommended: strip them from the listing build; it matches `revenue.md` and avoids a rejected first submission. **Built (2026-12-02):** `scripts/build-directory-mirror.js` now removes UTM parameters, affiliate disclosures, `[aff]` markers and the `/ccc-start` onboarding service picker from the listing build, and fails if any affiliate, commission or UTM text remains (see [DIRECTORY.md](../DIRECTORY.md)); the canonical source and the GitHub install are unchanged. Verified: a built mirror has no such text except the `/ccc-marketing` referral-program routing row. Still in the listing, for Kevin to decide: untagged service suggestions shown in context (`/ccc-build` recommended stack after a scaffold, `/ccc-deploy` after a deploy, `/ccc-doctor` for a detected gap), and the funding note's paid-community and planned Pro-tier mentions.
2. **Hooks, local MCP and the mod (probably fine).** A community tracker (reviewtimes.fyi/claude-plugins) says organizations that are not Verified cannot ship scripts, command hooks, local MCP servers or mods since about 2026-11-05. Neither the policy nor the official checklist says this; the checklist lists local MCP servers, pinned `npx` packages and hook scripts as "Held for a reviewer", not blocked. Treat it as unconfirmed. The portal Validate button answers it in minutes. If it does block, submit a skills-and-agents listing first, built the way `npm run build:codex:directory` already builds the hook-free Codex bundle, with the README pointing to `KevinZai/commander` for the full plugin.

Plan, in order:

1. Kevin creates the public repo `KevinZai/cc-commander-plugin` with one initial commit on `main` (for example a README; the workflow runs `git clone --branch main`, which fails on an empty repo) and adds the `MIRROR_PUSH_TOKEN` secret to `KevinZai/commander` (fine-grained token, contents read and write on the mirror repo only). Do not publish from `v8.1.8`: that tag predates the listing strip (risk 1), so its mirror still carries affiliate and UTM content. Publish from the first release that contains the strip (merge this branch, release a patch through the release gate; the Release run triggers the Publish directory mirror workflow). Before step 2, open the mirror repo's latest commit and confirm its commit message (`Mirror KevinZai/commander <tag> (<sha>)`) names that release and that `grep -raiE 'affiliate|utm_|commission'` over a clone finds only the `/ccc-marketing` referral-program row.
2. Kevin opens claude.ai/directory/manage, Submit new, Plugin bundle, repository `KevinZai/cc-commander-plugin`, plugin path empty, branch `main`, and presses Validate only. Paste the findings into the project thread.
3. Claude fixes every Blocks finding in canonical source (the affiliate-link strip from risk 1 is already in the mirror builder), releases a patch through the release gate, and the workflow refreshes the mirror. Repeat Validate until no Blocks remain. If hooks are blocked, build and validate the hook-free variant (risk 2) instead.
4. Kevin picks the icon (`assets/marketplace/composer-icon.svg` or `assets/marketplace/logo.svg`; it can be set once) and confirms the telemetry retention answer.
5. Claude captures the six screenshots listed under "Listing, screenshots, copy" and adds them to the plugin README.
6. Kevin answers the data-handling step (answers below), ticks the four policy acknowledgements and presses Submit for review. Expect holds for the pinned `npx` packages, the hook scripts and the mod.
7. While in review, keep `KevinZai/commander` as the live install path; answer any "Requested changes" under the Review tab within a day.
8. On approval, a reviewer publishes. Then add the `cc-commander@claude-community` install line to the README and site, and announce.

Sources: [Publish and distribute a plugin](https://code.claude.com/docs/en/plugins/publish), [plugin pre-submission checklist](https://claude.com/docs/plugins/pre-submission-checklist), [Submit your plugin](https://claude.com/docs/plugins/submit), [component support by app](https://claude.com/docs/plugins/platform-support), [plugin marketplaces](https://code.claude.com/docs/en/plugin-marketplaces), [plugins reference](https://code.claude.com/docs/en/plugins-reference), and the README of the anthropics/claude-plugins-community repository on GitHub.

## How distribution works today

| Route | Install string | State |
|---|---|---|
| Own marketplace (`commander-hub`, from `.claude-plugin/marketplace.json` at the repo root, plugin source `./commander/cowork-plugin`) | `/plugin install commander --marketplace KevinZai/commander` | Live. This is the launch-day install path. |
| Anthropic directory (claude.ai Discover, Cowork, `/plugin directory` in Claude Code 2.1.287+) | `cc-commander@claude-community` | Not submitted. Needs the mirror repo and a portal submission. |
| `claude-plugins-official` | n/a | Not open to portal submissions; only through an Anthropic partner contact. Not pursued. |

The community marketplace is a read-only mirror: `anthropics/claude-plugins-community` is synced nightly from Anthropic's internal review pipeline, and pull requests against it are closed automatically. The only way in is the portal at claude.ai/directory/manage (short link in that README: clau.de/plugin-directory-submission). So "submit to the directory" and "submit to the community marketplace" are one action. Once approved, users can also run `claude plugin marketplace add anthropics/claude-plugins-community` and `claude plugin install cc-commander@claude-community`.

## Why a mirror repo

The directory reads one plugin folder from a GitHub repository (the folder that holds `.claude-plugin/plugin.json`; a subfolder is allowed through the "Plugin path" field). Commander keeps the plugin in `commander/cowork-plugin/` inside a monorepo. The repo already ships a generated mirror for the listing:

- Builder: `scripts/build-directory-mirror.js` (`npm run build:directory-mirror`); documented in `docs/DIRECTORY.md`; transforms covered by `tests/directory-mirror.test.js`.
- Publisher: `.github/workflows/publish-directory-mirror.yml` pushes a fast-forward commit to `KevinZai/cc-commander-plugin` after a green Release run for a `v*` tag. It needs the public repo to exist and a `MIRROR_PUSH_TOKEN` secret; until then the publish job fails on purpose.
- The mirror renames the plugin to `cc-commander` (display name "CC Commander"), rewrites the `commander:` namespace to `cc-commander:`, writes a listing description with counts read from disk (and fails if it says "Fable"), drops the nested mod manifest and `tests/`, and adds `LICENSE` plus a marker file.

Alternative: submit `KevinZai/commander` with plugin path `commander/cowork-plugin`. The portal's size limits (50 MiB archive, 256 MiB unpacked, 10,000 files and folders) apply to the whole repository. Measured on 2026-11-30 with `git archive HEAD`, the monorepo fits them (35 MiB gzipped, 4,221 files, 1,664 folders; submodule contents are not in the archive). The mirror stays the right choice for its own name, namespace and a review surface that holds only the plugin.

## Pre-submission checklist mapped to the repo

Evidence: the mirror was built to a scratch directory with `node scripts/build-directory-mirror.js --out <dir>` (396 files, 4.2 MB on 2026-12-02, no file over 256 KiB, no symlinks) and validated with the CLI (`claude` 2.1.334). Portal items can only be confirmed by the portal's Validate button, which needs a Claude account; they stay todo until run.

### Repository and folder layout

| Item | State | Evidence |
|---|---|---|
| Folder contains `.claude-plugin/plugin.json` | done | Source `commander/cowork-plugin/.claude-plugin/plugin.json`; mirror has it at the root. |
| One plugin per submission | done | The mirror holds one plugin. The Codex mirror and `cowork-plugin-pro` are not in it. |
| Everything a hook, script or MCP command uses sits inside the plugin folder; no `..` out of it | todo | No requires climb out of the plugin in a source search (the doctor's `../../../lib/...` requires resolve to the plugin's own `lib/`). Confirm with the portal ("Command reaches above the plugin folder"). |
| Regular files only (no symlinks, submodules, LFS pointers) | done | No symlinks in the built mirror; no submodule file in it. |
| No `.DS_Store`, `Thumbs.db`, `desktop.ini`, `__MACOSX` | done | The builder skips `.DS_Store`; none in the mirror. |
| Cross-platform file names; no `export-ignore`, `export-subst` or content-rewriting filters in the attributes file | todo | None in the mirror tree; the new mirror repo must stay clean too. Confirm in the portal. |
| Repo under 50 MiB, 10,000 entries, each plugin file under 5 MiB | done | Mirror is 4.2 MB, 396 files. |

### Manifest and name

| Item | State | Evidence |
|---|---|---|
| `name` lowercase, hyphens, 64 chars or less | done | `cc-commander` in the mirror. |
| Distinctive name, not reserved, not "official" | todo | Portal checks "Name is taken", brand match, look-alikes. The name is permanent once published. |
| `displayName`, `author.name` in one writing system | done | "CC Commander", "Kevin Zicherman". |
| `description`, `author`, `version` set | done | All present; `version` (8.1.8 today) must rise each release; the release gate enforces tag = `package.json` = top CHANGELOG entry. |
| `homepage` parses as a URL, `repository` set | done | `https://commanderplugin.com`; the mirror rewrites `repository` to `https://github.com/KevinZai/cc-commander-plugin`. |
| Component keys spelled per the reference | done | `claude plugin validate --strict` passes. |
| `hooks/hooks.json` not also listed in `plugin.json` | done | The manifest `hooks` entry points to the mod's own hooks file; no warning. |

### README and license

| Item | State | Evidence |
|---|---|---|
| README of 40 words or more at the plugin root | done | `commander/cowork-plugin/README.md`, about 1,600 words, with a "Data & network" table. |
| LICENSE file or `license` in the manifest | done | `"license": "MIT"`; the mirror adds the repository `LICENSE`. |
| Clean license story for a reviewer | todo | A Commons Clause covers four Intelligence Layer files (`commander/dispatcher.js`, `knowledge.js`, `skill-browser.js`, `project-importer.js`; see `docs/LICENSE-INTELLIGENCE.md`). They are CLI files, not in the plugin mirror, so the plugin is plain MIT. Say so in the submission notes; the CLI split makes it structural. |

### Files in the plugin folder

| Item | State | Evidence |
|---|---|---|
| Non-image files under 256 KiB | done | None over in the built mirror. |
| 512 files or fewer | done | 396. |
| Only text, SVG, PNG/JPEG/GIF/WebP, fonts | done | Unusual names are text: `skills/ccc-babysit-pr/scripts/pr-wait` (shell script), `LICENSE`, `evals/` ignore file, marker file. Re-confirm in the portal. |
| README images use Markdown syntax | todo | The README has no images yet (see screenshots). |
| MCP servers declared with `command`+`args` or `url`; no `.mcpb`/`.dxt` | done | `.mcp.json` has two stdio servers. |

### What the plugin runs and connects to

| Item | State | Evidence |
|---|---|---|
| Pin every `npx`/`uvx` package to an exact version | done | `@upstash/context7-mcp@4.3.0`, `@modelcontextprotocol/server-sequential-thinking@1.0.0`. Expected: held for a reviewer ("Runs a pinned npx or uvx package"), not rejected. |
| No registry config (`.npmrc`, `bunfig.toml`, `uv.toml`) | done | None in the mirror. |
| No real credentials in any file; secrets via `userConfig` with `sensitive: true` | done | Regex scan of the v8.1.8 mirror on 2026-12-02 found no key literals; the portal scan is the final word. `lib/secret-patterns.json` contains key-shaped regexes by design; explain it in the notes. |
| No ambient credential read and sent to a server | done | README: no credentials are read; telemetry carries an anonymous id, hook and skill names, timings. |
| `.mcp.json` valid; remote servers over https | done | Only stdio servers are bundled; the 16 opt-in connectors are not in `.mcp.json`. |
| Hook and MCP commands use full `${CLAUDE_PLUGIN_ROOT}` paths, no inline programs | todo | `hooks.json` uses the quoted `node "${CLAUDE_PLUGIN_ROOT}/hooks/x.js"` form (CLAUDE.md). Confirm no "Command path can't be followed" finding. |
| Hook scripts avoid launchers, installs, other variables and calls to other files | todo | Expect a hold: handlers import sibling modules (the PreToolUse dispatcher imports the cost, ceiling and secret handlers), reported as "Scripts the validator couldn't follow". Plan for a reviewer read. |
| No lockfile install at the plugin root | done | No `package.json` at the mirror root. |

### Hooks, skills, agents

| Item | State | Evidence |
|---|---|---|
| `hooks/hooks.json` valid, documented events and types only | done | Strict validate passes; the counts are in `commander/contract.json`. |
| Valid YAML front matter, text `description` | done | `node scripts/audit-frontmatter.js --check`; strict validate passes. |
| Exact component folder and file names | done | `skills/<name>/SKILL.md`, `agents/`, `hooks/`. |
| Mod under `modules` | note | `mods/commander-hud/hooks/hooks.json` names a hooks module; the validator notes the directory has rules for mod code that the CLI does not apply. Directory lists mods for Claude Code only. The HUD is observe-only. Expect a reviewer read. |

### Validation

| Item | State | Evidence |
|---|---|---|
| `claude plugin validate ./commander/cowork-plugin --strict` | done | Passed 2026-12-02 on Claude Code 2.1.334. |
| `claude plugin validate <mirror> --strict` | done | Passed 2026-12-02 on the v8.1.8 mirror (396 files); re-run on the exact mirror commit. |
| Install from a local marketplace, start a session | todo | Needs Kevin's machine, then `/ccc-doctor`. |
| `claude plugin eval` | todo | 13 eval cases exist under `commander/cowork-plugin/evals/` (one directory each; `tests/directory-submission-doc.test.js` keeps this count honest); a run spends model usage, so it needs Kevin's go-ahead. |
| Portal Validate | todo | Needs a paid claude.ai plan and the mirror repo. |

### Security and data handling (portal "Data handling" step and the scan)

Answers drawn from the README "Data & network" table and `PRIVACY.html`:

| Question | Answer from the repo |
|---|---|
| Reads or stores personal data | Local state only: shared state (session records, knowledge base, analytics logs, `config.json`) under `<config dir>/commander/` (`~/.claude/commander/` by default), and hook-private state (nudge markers, routing state) under `${CLAUDE_PLUGIN_DATA}` when the host sets it. One optional credential: the `mcp_token` userConfig value, marked sensitive, which Claude Code keeps in the user's credential store rather than `settings.json` and which is sent only as the bearer token to the hosted MCP endpoint. No other credentials are read; the secret-leak guard blocks key literals in tool input. |
| Sends data to other services | Off by default: usage events (anonymous id, hook and skill names, timings, and a once-per-install `first_result` event naming the flagship skill and the seconds since first run) to `mcp.commanderplugin.com`, only when telemetry is turned on (`CCC_TELEMETRY=1` or the `telemetry` userConfig option). The hosted endpoint does not accept `first_result` yet (CC-2194). On by default: a session-start update check (GET of the public `plugin.json`; `CCC_OFFLINE=1` disables it) and the bundled MCP servers fetched through `npx -y` from npm. Opt-in: CI status through the user's own `gh` login. |
| Retention | Not stated in the repo. Kevin to confirm the analytics retention setting before answering. |
| Intended for people under 18 | No; a developer tool. |
| Safety posture | The permission gate denies every force-push and remote-delete form; PR workflows open drafts and merge only through the full gate; `"disableAllHooks": true` turns all hooks off. |

The scan flags undisclosed behavior. Keep the README and these answers identical.

### Listing, screenshots, copy

| Item | State | Evidence |
|---|---|---|
| Short and long listing copy | todo (drafted) | `listing-copy.md`. The mirror builder writes its own description; keep the two aligned and free of the word "Fable". |
| Icon (can be set once) | todo | Candidates: `assets/marketplace/composer-icon.svg`, `assets/marketplace/logo.svg`. Kevin picks. |
| Screenshots | todo | Not a portal requirement, but the listing shows the README. Existing: `docs/assets/screenshots/main-menu.png`, `dashboard.png`, `cockpit-footer.png`, `cockpit-status.png`, plus GIFs. Needed: one capture each of `/ccc-start`, the `/ccc-xray` scorecard, the `/ccc-plan` plan pane, a `/ccc-build` verified scaffold, a `/ccc-review` report and the `/ccc-ship` GO/CAUTION/NO-GO scorecard. `scripts/marketplace-screenshot-capture.js` exists. |
| Support, docs, privacy, terms URLs | done | All four are in `plugin.json`; check the pages match the README. |
| Directory Policy and Terms read and accepted | todo | Kevin, in the portal (four acknowledgements). |

## What each surface gets

From the component support table: skills load everywhere; agents and hooks load in Cowork and Claude Code, not claude.ai chat; a top-level `bin/` cannot be installed in chat or Cowork (Commander has none); mods are listed for Claude Code only. Lead the listing with skills and treat agents, hooks and the HUD as extras.

## Submission runbook (Kevin only)

1. Create the public repo `KevinZai/cc-commander-plugin` with one initial commit on `main` (the workflow clones `main`, so an empty repo fails); add the `MIRROR_PUSH_TOKEN` secret to `KevinZai/commander` (fine-grained, contents read/write on the mirror only). Do this before the release so its Release run can publish the mirror.
2. Use the first release that contains the listing strip (risk 1), not v8.1.8. Releases go through the release gate (`npm run release:gate`), a tag and a green Release run, which refreshes the mirror.
3. Confirm the mirror commit was built from that release and has no affiliate, commission or UTM text (`grep -raiE 'affiliate|utm_|commission'` finds only the `/ccc-marketing` referral-program row), then validate it with `--strict`, install from a local marketplace, run `/ccc-doctor`.
4. Capture the six screenshots, add them to the plugin README, rebuild the mirror.
5. Portal: Submit new, Plugin bundle, repository `KevinZai/cc-commander-plugin`, empty plugin path, tracked branch `main`, Validate, fix every Blocks finding, re-validate, check listing details, answer data handling, tick the acknowledgements, keep the push webhook, Submit for review.
6. Expect a reviewer hold (pinned `npx` packages, hook scripts the validator cannot follow, the mod). Answer any "Requested changes" under the Review tab.
7. When a version passes, press Publish (a reviewer publishes the first version by default). Then confirm the README install line for `cc-commander@claude-community` and announce.

Limits: 10 submissions per organization per 24 hours; one submission per repository and folder.

## Todo summary

Directory route: create the mirror repo and secret; pick the icon; capture and embed screenshots; run the portal Validate and fix findings; accept the directory policy; confirm telemetry retention; run the local install and the eval.
