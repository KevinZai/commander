# CC Commander — Roadmap

**Dated:** 2026-12-24 · **Current release:** 8.3.1 · **History:** [CHANGELOG.md](CHANGELOG.md)

This is the current roadmap. Release facts (versions, counts, what shipped) live in `package.json`, `commander/contract.json` and the changelog, not here. Core skills, agents, hooks, mods, workflows and connectors stay free; the plugin works fully offline and MCP stays opt-in.

## 1. Directory listing

Not submitted yet. The listing build is reviewed and passes the strict directory validation. The public repository `KevinZai/cc-commander-plugin` exists and holds a placeholder.

Next, all for the owner: a release that contains the listing build, the publish secret, the portal's Validate, the data-handling answers and Submit. Steps: [docs/distribution/plugin-directory-submission.md](docs/distribution/plugin-directory-submission.md).

Done when the portal shows the submission as in review.

## 2. Proof

Every flagship (`/ccc-start`, `/ccc-xray`, `/ccc-plan`, `/ccc-build`, `/ccc-review`, `/ccc-ship`) has an eval case under `commander/cowork-plugin/evals/`. No score is published.

Next: run every case once on a tagged release, then add a small table to the README with score, model, date and cost, failures included.

## 3. Counting users

No weekly number exists. The hosted server discards opt-in events, so nothing can be counted, and GitHub clones are not users.

Next: decide between the directory's Usage tab and a counts-only weekly counter. The options are compared in [docs/distribution/metrics.md](docs/distribution/metrics.md).

## 4. Parked

- **Billing launch:** until 500 weekly users, which needs step 3 first. Checkout stays off.
- **Creator program:** signup stays closed until signups are stored.
- **Moving the skill catalog to its own repository:** until the listing is live and existing installs keep working. Plan: [docs/distribution/cli-split-plan.md](docs/distribution/cli-split-plan.md).

## Revenue

Core stays free and portable. Revenue is disclosed and opt-in: consulting (primary), affiliate links, an optional community and sponsorship. No paid tier gates core features. Details: [docs/distribution/revenue.md](docs/distribution/revenue.md).

## Not planned

Gating core skills, agents, hooks or connectors; folding `claude-mem` (AGPL) into the MIT distribution; services that need personal paths or credentials.
