# Adoption metrics

Decision (Kevin): the 90-day north-star metric is **weekly active users (WAU)**, with **activation (first finished result)** as the leading signal. WAU is the headline number in every review. Installs and revenue are secondary: they are inputs and consequences, reported below the headline.

Current state (2026-12-24): **no weekly number exists.** Telemetry is opt-in, and the hosted `/v1/events` endpoint discards the events it accepts: it stores nothing and forwards nothing (`apps/mcp-server-cloud/src/routes/events.ts`, `PRIVACY.html`). The daily refresh (`.github/workflows/refresh-stats.yml`) queries PostHog, which receives no plugin or CLI event, so `docs/stats.json` says `available: false` and `weekly_active_installs` is null. A 0 in that file means no data, not no use. Do not publish any number below as a usage claim until the method and the sample size are stated next to it.

## The metrics

| Rank | Metric | Definition | Source | Status |
|---|---|---|---|---|
| 1 (north star) | Weekly active users | Accounts active in the last 7 days, as the directory's Usage tab counts them. The CLI and Codex are not included | The Usage tab, once the plugin is listed. See "How to count weekly users" | Decided Dec 26, 2026; nothing is measured until the listing is live. The telemetry events are not the source: the plugin's session signal is `hook_fired` with `hook: SessionStart`; the CLI sends `cli_session_started`, which the endpoint's allowlist rejects. No client sends `plugin_session_started`. |
| 2 (leading signal) | Activation | An anonymous id's first finished result: a flagship workflow (`/ccc-start`, `/ccc-xray`, `/ccc-plan`, `/ccc-build`, `/ccc-review`, `/ccc-ship`) that reaches its end state, within 7 days of first seen | Opt-in telemetry | Gap: the plugin now sends a once-per-install `first_result` event (`lib/activation.mjs`), but the hosted `/v1/events` endpoint does not accept it yet (its event allowlist rejects it with a 400), so nothing retains it. `docs/stats.json` reports activation as unavailable (`available: false`, null figures, a reason) until a retained, privacy-compatible aggregate exists; choosing that store is an open decision. Other existing events are `skill_invoked`, `cli_skill_invoked`, `agent_dispatched`, `hook_fired`, `mcp_tool_called` and session starts. Proposal: emit one event when a flagship skill writes its artifact (start plan file, scorecard, plan file, verified scaffold, review report, ship scorecard), and define activation as the first such event per id. Until then use a proxy: first flagship `skill_invoked` followed by a Stop event in the same session. Label it "proxy". |
| 3 | Activation rate | Activated ids divided by new ids in the same week | Derived | Same gap |
| 4 | Retention (week 4) | Share of an install cohort that is a WAU four weeks later | Derived | Needs 4 weeks of data |
| 5 (secondary) | Weekly installs | New installs of the plugin per week | See below; no single source | Partial |
| 6 (secondary) | Distribution reach | GitHub stars and forks, release downloads, directory listing views | GitHub, directory portal | Available |
| 7 (secondary) | Revenue-path actions | Consulting enquiries, affiliate clicks, sponsors, community joins | See `revenue.md` | Defined, not yet instrumented |

### Installs: where the number comes from

There is no authoritative install count for a plugin installed from a GitHub marketplace. Use three imperfect sources and report them separately, never summed:

1. **Telemetry**: first-seen anonymous ids per week. Counts only opted-in users, so it understates; it is the only source that links an install to activity.
2. **GitHub**: repository traffic (clones, unique visitors) and stars on `KevinZai/commander`; the mirror repo `KevinZai/cc-commander-plugin` once the listing is published there. Clones include CI and update checks.
3. **Directory**: after listing, the plugin's **Usage** tab in the developer portal shows installs, versions, runs and error rates (documented in Anthropic's "Track published plugin usage" page). This becomes the best install source once live.

Update-check traffic (the session-start GET of the public `plugin.json`) is not a metric: it is anonymous and cannot be separated from automation.

### How to count weekly users

| Option | Can measure | Cannot measure | Cost |
|---|---|---|---|
| Directory **Usage** tab, once listed ([docs](https://claude.com/docs/connectors/building/after-publishing#track-published-plugin-usage)) | Active accounts, installs and retention over a period we choose (set it to 7 days), with CSV export | The CLI and Codex; anything before the listing is live. Whether GitHub installs count is not documented. While the tab says **Preview** its numbers are samples | None: we collect nothing |
| Opted-in weekly counter: each install sends at most one event per week, stored as a count per week with no device id | An estimate of opted-in active installs | Anyone not opted in; unique users. The once-a-week limit lives in the client, and the endpoint is unauthenticated, so the count can be inflated | A production table, and changes to `PRIVACY.html` and the directory answers before it ships |
| Store the raw opt-in events | The same floor, plus activation and retention | The same gaps | Breaks the promise that event contents are not retained |
| GitHub clones | Fetches of the repo | Users: GitHub does not separate people from CI and other automation | None, but not a user count |

**Decision (Dec 26, 2026, on the standing recommendation in this file):** weekly users are the 7-day active accounts in the directory's Usage tab, once the plugin is listed. No new counter is built, so the other options in the table stay unused.

Limits, to state next to the number every time:

- It leaves out the CLI and Codex.
- Nothing is measured until the plugin is listed, and nothing from before the listing can be recovered. While the tab says **Preview**, its numbers are samples.
- Whether installs from GitHub count is not documented.

Until the tab reports, the 500-user gate for billing cannot be met.

## Instrumentation todo (small, before launch)

- Decide where `first_result` is retained (a privacy-compatible aggregate the refresh job can read), or agree the proxy; until then activation stays unavailable in `docs/stats.json`. Telemetry stays opt-in and anonymous; update `PRIVACY.html` and the README "Data & network" table if the event list changes.
- Consider a one-time, opt-in prompt at the end of `/ccc-start` that explains telemetry in a sentence. Without more opted-in users, activation will not be measurable. This is a product decision for Kevin.

## Weekly review

Fifteen minutes, every Monday, one page. Same order every week:

1. **WAU** this week, last week and the 4-week trend, from the Usage tab. If it is under 30, say "not statistically meaningful" and read it as direction only.
2. **Activation**: activated ids and rate for the new-id cohort; the first-day drop-off point (which flagship, if any, they ran).
3. **Installs** by source (telemetry, GitHub, directory), side by side.
4. **Reach**: stars, forks, release downloads, directory views, and which launch post or channel moved them (use the UTM-tagged links from `launch-plan.md`).
5. **Revenue path**: enquiries, affiliate clicks, sponsors, community joins (`revenue.md`).
6. **Decision**: one change for next week, aimed at WAU or activation. Content and launch work is judged by what it did to those two.

Record the page in `docs/reports/` or the Linear project; do not commit raw telemetry.

## Targets

No numeric target is set here. With telemetry near zero there is no baseline, and a made-up target would be a claim we cannot back. Set the 90-day WAU target after the first two weekly reviews, from the measured baseline, and record it in this file with the date.
