# Third-Party Attribution

This distribution includes code derived from projects licensed under Apache License 2.0. Per Apache License 2.0 §4(d), we provide this notice of derived works:

## Apache-2.0 Derived Skills

The following skills contain code adapted from Apache-2.0 licensed sources:

- brand-guidelines — derived from Anthropic official skills
- canvas-design — derived from Anthropic official skills
- claude-api — derived from Anthropic official skills
- frontend-design (`skills/ccc-design/frontend-design`) — derived from Anthropic official skills
- internal-comms — derived from Anthropic official skills
- slack-gif-creator — derived from Anthropic official skills
- theme-factory — derived from Anthropic official skills
- webapp-testing — derived from Anthropic official skills
- web-artifacts-builder — derived from Anthropic official skills

Each skill directory contains the full Apache 2.0 LICENSE.txt file with complete terms, copied from anthropics/skills at `e4bb5d96` (2026-11-16) with upstream's `Copyright 2026 Anthropic, PBC.` line where upstream has one. These skills are redistributed under the same Apache-2.0 license.

For full license text and notices from upstream projects, see the LICENSE.txt file in each skill's directory.

### Local modification (canvas-design)

Modified by CC Commander: bundled OFL fonts removed. Upstream canvas-design ships a `canvas-fonts/` directory of SIL OFL-1.1 fonts; CC Commander does not ship it (removed 2026-12-02), and `skills/ccc-design/canvas-design/SKILL.md` now tells the model to use fonts installed on the user's system or a font the user supplies. The change is also noted at the end of that SKILL.md, as Apache-2.0 §4(b) requires for modified files.

## MIT-Derived Skills (tstack)

The following plugin skills are adapted from [t3dotgg/tstack](https://github.com/t3dotgg/tstack), pinned at `11e37a74d0a6868c121cd0910ab2b3bd9873b92a`. MIT License, Copyright (c) 2026 Theo Browne. Each skill directory under `commander/cowork-plugin/skills/` contains the full upstream `LICENSE.txt`, and each SKILL.md names its upstream path. The Codex plugin generated from it, `commander/cowork-plugin-codex/skills/`, ships the same nine skills with the same `LICENSE.txt` and attribution, under the same terms. CC Commander changes are marked "CCC safety:" and listed in `docs/tstack/SAFETY.md`.

- ccc-babysit-pr — from `skills/babysit-pr` (including `scripts/pr-wait`)
- ccc-council — from `skills/council`
- ccc-file-pr — from `skills/file-pr`
- ccc-full-send — from `skills/full-send`
- ccc-full-stop — from `skills/full-stop`
- ccc-modernize — from `skills/modernize`
- ccc-pr-comments — from `skills/leaving-pr-comments`
- ccc-sol-loop — from `skills/sol-loop`
- ccc-takeover — from `skills/takeover`

## Vendor Submodules

Vendor packages under `vendor/` are git submodules, each under its own license; the full table is in `vendor/LICENSE`.

- claude-code-playground (`vendor/claude-code-playground`, https://github.com/anthropics/claude-code-playground) — owned by Anthropic, PBC — Apache License 2.0. Upstream describes it as an Anthropic DevRel playground, provided as-is and not an official Anthropic product.

## MIT-Derived Skills (ponytail)

`skills/ponytail/SKILL.md` is copied from [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail), pinned at `96608e078b2d5ea607c5c3b8b5a54d1c1fba6846`, with three CC Commander changes: a `disable-model-invocation: true` frontmatter line (ponytail runs only when invoked, not on every coding task), an added "Next step" section pointing to the ponytail mode and `/ccc-review`, and an added Source section that carries the MIT notice and a CCC safety note on installing the upstream plugin. MIT License, Copyright (c) 2026 DietrichGebert; the full text is in `skills/ponytail/LICENSE.txt`. `skills/mode-switcher/modes/ponytail.md` summarizes the same rules as a CC Commander mode.

## Opt-in MIT add-ons (installed from upstream, not redistributed)

These toolkit skills only describe how to install and route to upstream projects. No upstream source is copied into this distribution.

- `skills/diagram-design` — [cathrynlavery/diagram-design](https://github.com/cathrynlavery/diagram-design), MIT; license and install steps reviewed at `f6db0decea96de66b901331a0f79a8d4b147ebae` ([LICENSE](https://github.com/cathrynlavery/diagram-design/blob/f6db0decea96de66b901331a0f79a8d4b147ebae/LICENSE))
- `skills/claude-video` — [bradautomates/claude-video](https://github.com/bradautomates/claude-video), MIT; license and install steps reviewed at `03ceb42f7fa2c4439aca01752118044baabffb8f` ([LICENSE](https://github.com/bradautomates/claude-video/blob/03ceb42f7fa2c4439aca01752118044baabffb8f/LICENSE))
- `skills/mempalace` — [MemPalace/mempalace](https://github.com/MemPalace/mempalace), MIT; license and install steps reviewed at `fec575bb4be04d4db244c2f724fa75ee6b9667ca` ([LICENSE](https://github.com/MemPalace/mempalace/blob/fec575bb4be04d4db244c2f724fa75ee6b9667ca/LICENSE))
- `skills/qmd` — [tobi/qmd](https://github.com/tobi/qmd), MIT; license and install steps reviewed at `aa247d0ee2e5dc3b83e1270714c0f06ca94e2514` ([LICENSE](https://github.com/tobi/qmd/blob/aa247d0ee2e5dc3b83e1270714c0f06ca94e2514/LICENSE))
- `skills/codebase-memory-mcp` — [DeusData/codebase-memory-mcp](https://github.com/DeusData/codebase-memory-mcp), MIT; license and install steps reviewed at `08a7a586a41587c62079a4c3482d5a6068523480` ([LICENSE](https://github.com/DeusData/codebase-memory-mcp/blob/08a7a586a41587c62079a4c3482d5a6068523480/LICENSE)); installer pinned to release `v0.9.0`

## MIT-Derived Skills (threejs-pack)

`skills/threejs-pack/` holds 13 skills copied from [CloudAI-X/threejs-skills](https://github.com/CloudAI-X/threejs-skills), pinned at `0e181866f095b5f06d005133876e926515390d95`. MIT License, Copyright (c) 2026 CloudAI-X; the full text is in `skills/threejs-pack/LICENSE.txt`. Each SKILL.md ends with a Source section naming its upstream path. Each sub-skill folder also carries a copy of the license so it can be installed on its own. Local changes: `threejs-asset-pipeline` pins the gltf-transform (4.5.1) and gltfjsx (6.5.3) CLIs; `threejs-interaction` normalizes selection coordinates against the canvas instead of the window.

## MIT-Derived Skills (addyosmani-pack)

`skills/addyosmani-pack/` holds 13 skills copied from [addyosmani/agent-skills](https://github.com/addyosmani/agent-skills), pinned at `e997ac5b9a74eab332d5e9793bb38a38c8cfdd74`. MIT License, Copyright (c) 2025 Addy Osmani; the full text is in `skills/addyosmani-pack/LICENSE.txt`. CC Commander changes are marked "CCC safety:" (git-workflow-and-versioning, constraint-driven-development and its floor-guard reference, browser-testing-with-devtools, doubt-driven-development). `DECISIONS.md` lists the 12 upstream skills left out and the Commander skill covering each.

## MIT-Derived Skills (specialist-pack)

`skills/specialist-pack/` holds 24 skills cherry-picked from four MIT repositories, with each license in `skills/specialist-pack/licenses/`: [Jeffallan/claude-skills](https://github.com/Jeffallan/claude-skills) at `f0bd7caf859d265bcb7399a491f7ebdf87d7fc5c` (18 skills), [wshobson/agents](https://github.com/wshobson/agents) at `c96b5f6552dba32e4492307493ee613581430715` (4), [VoltAgent/awesome-claude-code-subagents](https://github.com/VoltAgent/awesome-claude-code-subagents) at `ed74d115b7fb7026a22a4f816a8e3250f425e3b4` (1, converted from a subagent to a skill) and [levnikolaevich/claude-code-skills](https://github.com/levnikolaevich/claude-code-skills) at `809845957a79a8e470d97a794ab7f19fa4f246b7` (1). `DECISIONS.md` lists what was added, skipped and edited. Local changes are marked "CCC safety:" in chaos-engineer, solidity-security, kubernetes-specialist and gitops-workflow; each sub-skill folder carries its source license; other fixes are listed in `skills/specialist-pack/DECISIONS.md`.

## MIT-Derived Skills (jezweb-pack)

`skills/jezweb-pack/` holds 3 skills copied from [jezweb/claude-skills](https://github.com/jezweb/claude-skills), pinned at `1260fa7439b36b18dbf16648ccc7fb44783f6c23`: google-apps-script, favicon-gen and icon-set-generator. MIT License, Copyright (c) 2025 Jeremy Dawes (Jezweb); the full text is in `skills/jezweb-pack/licenses/jezweb_claude-skills-LICENSE.txt` and in each sub-skill folder's `LICENSE.txt`. CC Commander changes are marked "CCC safety:" (google-apps-script, favicon-gen and its references); each sub-skill gains Next step and Source sections, and unsafe upstream examples (the google-apps-script archive recipe, now copy-only, and the SVGO install) are rewritten, each marked by a "CCC safety:" line. `DECISIONS.md` lists what was added, skipped and edited.

## MIT-Derived Skills (science-pack)

`skills/science-pack/` holds 48 skills copied from [K-Dense-AI/scientific-agent-skills](https://github.com/K-Dense-AI/scientific-agent-skills), pinned at `ec59a29a03d5c40f73ab40878df04860bc00e876`. Only skills whose own `license:` is MIT were taken; the repository license (MIT) is in `skills/science-pack/LICENSE.txt`. CC Commander changes (`disable-model-invocation: true`, "CCC safety:" notes before remote writes or sending data out) are listed in each Source section and in `DECISIONS.md`, which also lists every skill excluded by license, size or overlap. Each sub-skill folder carries the license so it can be installed on its own. Local changes: a "CCC safety:" consent note in pathway-enrichment; exa-search defines `SKILL_PATH` and reads only `EXA_API_KEY` instead of the whole `.env`; esm points its test runner at the upstream checkout.

## MIT-Derived Skill (caveman)

`skills/caveman/` derives from [JuliusBrussee/caveman](https://github.com/JuliusBrussee/caveman) as it was published under the MIT License (Copyright (c) 2026 Julius Brussee). Upstream was MIT from commit `af5375d` (2026-04-04) until commit `921eab8` relicensed the repository to Apache-2.0 on 2026-09-24. The closest upstream source is the first release, `af5375d` (`caveman/SKILL.md`, 2026-04-04; unchanged in substance through `d84127c`, 2026-04-06): about a fifth of Commander's lines match it, and the rest is Commander's own text. The MIT text is in `skills/caveman/LICENSE.txt`. CC Commander keeps the MIT-era text and does not sync later upstream changes; taking them would need an Apache-2.0 NOTICE section first.

## MIT-Derived Skill (cloudflare-security-audit)

`skills/ccc-security/cloudflare-security-audit/` is copied from [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) (`skills/security-audit/`), pinned at `c1c8a8c`. MIT License, Copyright (c) 2025-2026 Cloudflare, Inc.; the full text is in `skills/ccc-security/cloudflare-security-audit/LICENSE.txt`. CC Commander renamed it, set `disable-model-invocation`, added Next step and Source sections, and added one "CCC safety:" line requiring the skill directory to be the trusted install, outside the target; the rest of the body is unchanged.

## Skills formerly marked `source: community` (CC-2235)

Sixteen ecosystem skills reached this catalog through the aggregator [sickn33/agentic-awesome-skills](https://github.com/sickn33/agentic-awesome-skills) (its README puts its original code and tooling under MIT, and its original written content under CC BY 4.0 unless a more specific upstream notice says otherwise), which marked them `source: community` and named no origin. Each was traced to the repository that first published it and compared with that text. Every skill folder carries the upstream license as `LICENSE.txt`, and each SKILL.md ends with a Source section naming the upstream path and pinned commit. Each SKILL.md body is the upstream body at the pinned commit (for `network-engineer`, the body of the upstream subagent file), unchanged except that `prometheus-configuration` and `referral-program` write a `$` in front of a digit as `\$`, a change by CC Commander so Claude Code does not substitute slash-command arguments there: the sections, the wrapper and playbook split and the other edits the aggregator had made in the bodies are not used. From the aggregator the frontmatter keeps the catalog fields (`risk`, `source`, `date_added`) and its choice of description, which is upstream text in every case (the upstream description, its opening, or the opening of the upstream body); each Source section says which. CC Commander added the Source sections.

MIT:

- [wshobson/agents](https://github.com/wshobson/agents) by Seth Hobson (the notice reads "Copyright (c) 2024" at `65e5cb09` and "Copyright (c) 2024 Seth Hobson" at the other two commits): `skills/ccc-saas/billing-automation`, `skills/pci-compliance`, `skills/ccc-devops/prometheus-configuration` and `skills/ccc-devops/grafana-dashboards` at `65e5cb093a38ff6bd97175bf12c732608c635a8d`; `skills/gdpr-data-handling` at `01d93fc227d6662b63d7ffa0b71135fdc1cffdc8`; `skills/ccc-devops/network-engineer` (the body of the upstream subagent `plugins/observability-monitoring/agents/network-engineer.md`) at `c7ad381360bb8a2263aa42e25f81dc41161bf7d9`
- [vudovn/ag-kit](https://github.com/vudovn/ag-kit), Copyright (c) 2026 VUDOVN: `skills/i18n-localization` at `549ba3dc2eb1d40fccb5b6d792eba4101c80cd69` (its `scripts/i18n_checker.py` is the revision at `63938f3f0cac02f9bde0ebcd0f46f73bcf2e531d`)
- [zebbern/claude-code-guide](https://github.com/zebbern/claude-code-guide), Copyright (c) 2025 zebbern: `skills/pentest-checklist` at `c71024f227121e6b96f157fd041a86f1a264f4e6`
- [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills), Copyright (c) 2025 Corey Haines: `skills/free-tool-strategy` and `skills/referral-program` at `6406f9e89b93237347c7a9273e3b23db9f9cda6b`, the commit that added the MIT license while both skills were in the tree unchanged from their first commit

Apache-2.0 (redistributed under the same license):

- [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills): `skills/remotion` (`plugins/stitch-build/skills/remotion/`) at `347cd50212b2a293fadb84f106f5f5b79fabf4d8`
- [ComposioHQ/awesome-claude-skills](https://github.com/ComposioHQ/awesome-claude-skills): `skills/intercom-automation`, `skills/posthog-automation`, `skills/sendgrid-automation`, `skills/sentry-automation` and `skills/whatsapp-automation` at `8c60204e19cdc3e01c747c3f51f9cb9ce1d3fc96`. Upstream declared Apache-2.0 in its README at that commit and shipped no LICENSE file, so each folder carries the standard Apache-2.0 text; upstream removed these skills on 2026-02-19.

Eight other skills with the same marker could not be traced in full to an origin with a license and were removed on 2026-12-02: accessibility-compliance (about half of the lines of its playbook are identical to the MIT-licensed `plugins/accessibility-compliance/commands/accessibility-audit.md` in wshobson/agents at `65e5cb093a38ff6bd97175bf12c732608c635a8d`; the rest of the playbook and the wrapper around it have no origin that could be verified), ab-test-setup (the top-level copy; `skills/ccc-marketing/ab-test-setup` is a different skill and stays), analytics-product, chat-widget, firecrawl-scraper, web-scraper, whatsapp-cloud-api and remotion-best-practices (its upstream, remotion-dev/skills, publishes no license).
