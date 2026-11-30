# Upstream sources

Every skill, script or package CC Commander takes from another open-source project, with its license, the version we ship and what the last sync did. Checked 2026-11-30 against each upstream's default (or tracked) branch. License compatibility was confirmed from each upstream's LICENSE file at the new commit.

Vendor submodules are listed with their full terms in `vendor/LICENSE`; content copied into our tree is listed in `commander/scripts/copied-content.json`, which `node commander/scripts/audit-licenses.js --check` reads.

## Vendor submodules (`vendor/`)

Checked 2026-11-30. "Was" is the pin before this pass and "Now" the pin after it. Every bump was checked locally: the new commit is a fast-forward of the old pin, every licence-like file (`LICENSE*`, `NOTICE*`, `COPYING*`) has the same blob at both commits, and the `license` fields in `package.json`, `pyproject.toml`, `Cargo.toml` and `.claude-plugin/plugin.json` did not change. The one exception is MengTo/Skills, which added per-demo licence files (see its row).

| Submodule | Upstream | License | Was | Now | Commits pulled | Action |
|---|---|---|---|---|---|---|
| acpx | openclaw/acpx | MIT | v0.22.0 `48c1615` | v0.23.0+3 `170985b` | 13 | Bumped |
| caliber-ai-setup | caliber-ai-org/ai-setup | MIT | `f5dbc00` | same | 0 | Already at HEAD |
| claude-code-best-practice | shanraisshan/claude-code-best-practice | MIT | `1496dcc` | `6b856cc` | 115 | Bumped |
| claude-code-playground | anthropics/claude-code-playground | Apache-2.0 | `569c528` | same | 0 | Already at HEAD |
| claude-code-prompts | repowise-dev/claude-code-prompts | MIT | `989fc0e` | same | 0 | Already at HEAD |
| claude-code-ultimate-guide | FlorianBruniaux/claude-code-ultimate-guide | CC-BY-SA-4.0 | v3.44.1+ `f499217` | kept | (180 available; head v3.46.0+36 `71b3787`, LICENSE unchanged) | Held: registry policy pins share-alike content; bump only after a re-audit |
| claude-hud | jarrodwatts/claude-hud | MIT | package 0.15.3 `9d2b6fa` | package 0.17.1 `936d537` (newest tag v0.15.0) | 10 | Bumped; its published advisories were all fixed by 0.15.0 |
| claude-reflect | BayramAnnakov/claude-reflect | MIT | v3.3.1 `b6c4232` | same | 0 | Already at HEAD |
| claude-skills | alirezarezvani/claude-skills | MIT | v2.14.14 `f8593c4` | v2.14.19 `b0f2dfc` | 71 | Bumped |
| compound-engineering | EveryInc/compound-engineering-plugin | MIT | v3.38.1+ `f9970d8` | v3.39.0 `bea80fc` | 19 | Bumped; upstream dropped its antigravity converter, which Commander does not use |
| everything-claude-code | affaan-m/ECC (renamed from affaan-m/everything-claude-code) | MIT | `3f14a10` | `4adeee6` (v2.2.3+) | 188 | Bumped; `.gitmodules` URL and text references moved to affaan-m/ECC, path kept; `/ccc-ecc` paths (`skills/`, `agents/`, `scripts/hooks/`, `hooks/hooks.json`) and the four scripts the commands name still exist |
| graphify | Graphify-Labs/graphify (branch `v8`) | Apache-2.0 (+ LICENSE-MIT and NOTICE, unchanged) | v0.9.112 `340268a` | v0.9.123 `5d962d2` | 259 | Bumped; clears GHSA-g6c9-j4vm-mwq4 (high, graphifyy >=0.9.50 <0.9.115). The wrapper's CLI commands are unchanged |
| gstack | garrytan/gstack | MIT (+ Apache-2.0 and MIT derived files in its NOTICE.md, unchanged) | v1.100.0.0+ `33b1a96` | v1.104.5.0+17 `79b482f` (VERSION 1.105.2.0) | 304 | Bumped; upstream removed `cso` and `verify`, which Commander does not use; mapped skills (`make-pdf`, `open-gstack-browser`, `setup-browser-cookies`), `office-hours`, `qa` and `docs/designs/DESIGN_TOOLS_V1.md` still exist |
| mattpocock-skills | mattpocock/skills | MIT | v1.3.2+ `5863806` | v1.3.2+ `255351f` | 15 | Bumped; `grill-me`, `to-spec` and `implement-spec` still exist |
| mengto-skills | MengTo/Skills | MIT; demo assets now also carry three.js MIT texts and Geist fonts under SIL OFL-1.1 | `3cc9345` | `93b6c19` | 29 | Bumped; all 25 looks and 5 capture workflows still exist. The OFL-1.1 fonts are flagged: see the note below |
| oh-my-claudecode | Yeachan-Heo/oh-my-claudecode | MIT | v5.8.6+ `dec7e41` | v5.8.9 `b8fe868` | 281 | Bumped; `skills/team`, `skills/autoresearch` and `src/team/` still exist |
| repomix | yamadashy/repomix | MIT | v1.19.0+ `813a886` | v1.19.0+ `3ab8d1f` | 29 | Bumped |
| rtk | rtk-ai/rtk (branch `master`) | Apache-2.0 | v1.2.0 `e288a18` | v1.2.1 `d0f0399` | 150 | Bumped; pinned on its configured `master` branch (`.gitmodules` `branch = master`), which differs from upstream's default branch `develop` (prereleases); the vendor workflows follow `master`. Registry note corrected (there is no NOTICE file upstream) |
| superpowers | obra/superpowers | MIT | v7.0.2 `22f0b46` | same | 0 | Already at HEAD |
| ui-ux-pro-max-skill | nextlevelbuilder/ui-ux-pro-max-skill | MIT | v2.15.0+ `e59ff37` | v2.15.0+ `968fb31` | 28 | Bumped; wrapper counts updated to 194 reasoning rules and 141 UX guidelines |

All 14 bumps are fast-forwards of the old pin.

**MengTo/Skills fonts (SIL OFL-1.1).** The new pin adds 18 Geist `.woff2` font files (Copyright (c) 2023 Vercel, SIL Open Font License 1.1). Five demo folders under `agent-skills/web-design/` (`dither-ascii-ink-hover`, `generate-ledger-logo-register`, `neoclassical-ledger-ui`, `painted-product-showcase`, `scroll-scrubbed-object-handoff`) carry 15 of them with a `Font-LICENSE.txt`; `agent-skills/video-editing/making-of-film/assets/starter/fonts/` carries three more with no licence file beside them. The 19 new `THREE-LICENSE.txt`-style files are the three.js MIT text. CC Commander does not redistribute any of this: `vendor/` is excluded from the npm package (only `vendor/LICENSE` ships, checked with `npm pack --dry-run`), and the `looks` and `capture` routers read only `SKILL.md` files. Do not copy a MengTo demo font into Commander's own tree.

## Content copied or adapted into our tree

| Our file(s) | Upstream | License | Our base | Upstream now | Action |
|---|---|---|---|---|---|
| 9 PR skills (`ccc-babysit-pr`, `ccc-council`, `ccc-file-pr`, `ccc-full-send`, `ccc-full-stop`, `ccc-modernize`, `ccc-pr-comments`, `ccc-sol-loop`, `ccc-takeover`) | t3dotgg/tstack | MIT | `92e38e2c` | `11e37a74` (head) | Pin moved to `11e37a74`. Only `council` changed upstream; ported its "prepare before the audit" and "act on results as they arrive" rules, with the preparation gated on the user asking for fixes (row added to `docs/tstack/SAFETY.md`) |
| `ccc-systematic-debugging` | obra/superpowers | MIT | v7.0.0 | v7.0.2 (`22f0b463`, head) | No change needed: upstream SKILL.md unchanged |
| `ccc-agent-writing` | obra/superpowers `writing-skills` | MIT | historical | v7.0.2 | Attribution link fixed (pointed at a wrong repo). Our skill is now a technical-docs skill, so upstream's restructure is not ported |
| `brand-guidelines`, `canvas-design`, `internal-comms`, `slack-gif-creator`, `theme-factory`, `web-artifacts-builder`, `webapp-testing` | anthropics/skills | Apache-2.0 | — | `e4bb5d96` (2026-11-16) | SKILL.md and assets byte-identical to upstream. LICENSE.txt was not: ours kept the `Copyright [yyyy] [name of copyright owner]` placeholder that upstream filled in as `Copyright 2026 Anthropic, PBC.` (b9e19e6f, 2026-04-20). Each LICENSE.txt is now upstream's file, so the whole folder is byte-identical (Apache-2.0 §4(c) keeps upstream's copyright notices). `canvas-design/canvas-fonts/` is not Apache-2.0: its 54 fonts (27 families) are SIL OFL-1.1, each with its `-OFL.txt`, and they ship in the npm package; now recorded in NOTICE.md |
| `ccc-design/frontend-design` | anthropics/skills | Apache-2.0 | older | `e4bb5d96` (last path change 41bbe19d, 2026-09-03) | Local fork (146 vs 71 lines); no upstream change since the last check. It shipped without the Apache LICENSE.txt: upstream's file is now copied in and the skill is listed in NOTICE.md |
| `claude-api` | anthropics/skills | Apache-2.0 | local fork | `e4bb5d96` (last path change dbd4588f, 2026-10-09) | Not synced; port follow-up stands. LICENSE.txt now upstream's file (copyright line filled in) |
| `ccc-memory`, `ccc-tasks` | anthropics/knowledge-work-plugins | Apache-2.0 | adapted | source skills last changed 2026-03-13 | Heavily reframed for Commander; no line-level sync |
| `ccc-adhd`, `mode-switcher` | ayghri/i-have-adhd | MIT | 2026-10 | 2026-11-29 | Up to date: newer commits touch install docs, translations and other agents' manifests, not the rules |
| `caveman` | JuliusBrussee/caveman | MIT at our base; Apache-2.0 from 3.0.0 (2026-09-24) | pre-3.0 | 2026-11-30, still Apache-2.0 | Kept at the MIT-era text on purpose; do not sync to the Apache-2.0 upstream |
| `ccc-design/screenshots` | none (clean-room rewrite, 2026-11-19) | Project license | — | — | No longer a copy: rewritten from a functional spec without reading the earlier text, which came from the unreachable Shpigford/skills repo with no license text. Removed from `copied-content.json`; nothing to sync |
| `playground` | frodo-temaki/playground-skill | MIT (README only, no LICENSE file) | — | `5a0cf5f4` (2026-01-28) | SKILL.md, `scripts/connect.js` and now `package.json` are identical to upstream: the two unused dependencies (`clawdhub`, `undici`; `connect.js` imports only `ws` and `readline`) were removed. README.md is not: ours keeps the `clawdbot skills add` install line, where upstream's README uses an unpinned `npx molthub@latest install`. `_meta.json` is registry metadata naming a clawdbot/skills commit that no longer resolves; left as is |
| `context-mode` | mksglu/context-mode | Elastic License 2.0 | external install | 2026-11-30 | Wrapper only; nothing bundled. Author corrected to Mert Köseoğlu (LICENSE copyright holder) in the skill and the two docs pages |
| `ccc-testing/plankton-code-quality` | alexfazio/plankton | MIT | — | 2026-03-08 | Up to date |
| `spawn-manager` (mentions) | smtg-ai/claude-squad | AGPL-3.0 | reference only | — | Link only; no code copied |
| `ccc-recall` (optional) | thedotmack/claude-mem | Apache-2.0 (AGPL-3.0 before 2026) | reference only | — | Not bundled; bundling needs Kevin's decision |
| `addyosmani-pack` (13 skills) | addyosmani/agent-skills | MIT | `39b723ce` | `e997ac5b` (2026-11-24), 57 commits | Pin moved to `e997ac5b`. Three-way merged `constraint-driven-development/references/floor-guard.md` (upstream now reports `file:line`, never line text), `doubt-driven-development/SKILL.md` and `observability-and-instrumentation/SKILL.md`; added the skill-local `references/shared/orchestration-patterns.md` and `references/shared/observability-checklist.md` they now link to. The other 10 skills are unchanged upstream. CCC safety lines kept; details in `skills/addyosmani-pack/DECISIONS.md` |
| `threejs-pack` (13 skills) | CloudAI-X/threejs-skills | MIT | `0e181866` | `0e181866` (head) | Up to date; local CLI pins and coordinate fix listed in NOTICE.md |
| `science-pack` (48 skills) | K-Dense-AI/scientific-agent-skills | MIT (per-skill `license:` checked) | `ec59a29a` | `c21d13b3` (2026-11-23), 1 commit | Up to date: the one commit touches `docs/security-report.*` only; exclusions and edits in `skills/science-pack/DECISIONS.md` |
| `specialist-pack` (24 skills) | Jeffallan/claude-skills, wshobson/agents, VoltAgent/awesome-claude-code-subagents `ed74d115`, levnikolaevich/claude-code-skills `80984595` | MIT | Jeffallan `67c1961b`, wshobson `9c61ab24` | Jeffallan `f0bd7caf` (2026-11-30, skills moved to `plugin/skills/`); wshobson `c96b5f65` (2026-11-24); VoltAgent and levnikolaevich unchanged | Pins moved. Three-way merged the 7 Jeffallan skills that changed (dotnet-core-expert MediatR licence warning and .NET 10, embedded-systems TIM2 flag and clock fix, game-developer Unity fixes, spark-engineer partition sizing, angular-architect `@for` track, django-expert and fastapi-expert related-skills) and wshobson `godot-gdscript-patterns` (two Godot 4 parse fixes). Source paths and pins updated in all 22; local edits kept; details in `skills/specialist-pack/DECISIONS.md` |
| `jezweb-pack` (`google-apps-script`, `favicon-gen`, `icon-set-generator`) | jezweb/claude-skills | MIT | `1260fa74` | `1260fa74` (head) | Up to date. Skips and edits in `skills/jezweb-pack/DECISIONS.md` |
| `ponytail`, `mode-switcher/modes/ponytail.md` | DietrichGebert/ponytail | MIT | `96608e07` | `ebd8654c` (2026-11-22) | Up to date: `skills/ponytail/SKILL.md` is unchanged upstream (same blob at both commits); the three newer commits touch other files |
| `ccc-security/cloudflare-security-audit` | cloudflare/security-audit-skill | MIT | `c1c8a8c` | `c1c8a8c` (head, 2026-09-14) | Up to date |
| `mintlify` (dev-only, `.agents/skills/`, not in the npm package) | mintlify.com well-known skill (canonical source mintlify/docs, MIT) | MIT | `skills-lock.json` hash | rewritten upstream (2026-11) | Stale and not refreshed in this pass; see follow-ups |

## Follow-ups

- Port the upstream `claude-api` skill (managed agents, refusal fallbacks, evals) while keeping our Fable 5.2 model rows.
- Vendor workflows: `weekly-vendor-sync.yml` was removed on 2026-11-18 (4ae4775f). On 2026-11-30 both remaining workflows were fixed and now share their gates through `scripts/vendor-gates.sh` (tested by `tests/vendor-workflows.test.js`). A bump is taken only when it fast-forwards the pin and changes no licence-like file (`LICENSE`, `LICENCE`, `COPYING` or `NOTICE` with any extension or suffix, or anything under `licenses/`); any other bump is put back on its pin and listed as held. A failed checkout, update, commit, diff or `.gitmodules` read is an error: the submodule goes back to its pin and the job fails before its PR step. Before the PR step each job also checks that the tree holds exactly the reported bumps. Both skip `claude-code-ultimate-guide`. They still run at the same time (Mondays 06:00 UTC) and can open two PRs for the same bumps: keep `vendor-update.yml` (one commit per bump, per-submodule report) and remove `upstream-sync.yml` once the owner agrees.
- Decide whether to re-audit and bump `claude-code-ultimate-guide` (CC-BY-SA-4.0); candidate head `71b3787` (v3.46.0+36), licence unchanged.
- Refresh the dev-only `mintlify` skill from `https://www.mintlify.com/docs/.well-known/skills/mintlify/SKILL.md` and update `skills-lock.json`; the old well-known index URL now returns 404.
- addyosmani/agent-skills added an `accessibility-engineering` skill; consider it in a later pass.
