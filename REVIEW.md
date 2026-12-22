# Review guide: CC Commander

**What failure means here:** this plugin runs inside other people's Claude Code and Codex sessions. The worst bugs are a hook that blocks or breaks every session, a hook or script that leaks a user's paths, prompts or credentials, an installer or updater that damages a user's config, or a generated Codex mirror that drifts from the Claude plugin. Rank those above everything else.

- A claim about behavior needs a file and line.
- If a bug is part of a pattern, say so and name the other places.
- Skip lockfiles, generated code (`commander/cowork-plugin-codex/`, built routes) and what `scripts/check.sh` or CI already checks (counts, contract, registry, parity, lint, tests).
- Style and naming are Nits; report five at most.
