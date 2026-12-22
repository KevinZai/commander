# CC Commander and claude-code-setup

`claude-code-setup` is Anthropic's plugin in the official `claude-plugins-official` marketplace. It reads a repository and recommends hooks, subagents, skills, plugins and MCP servers for it. Its skill is read-only: it reports, and you make the changes. Use it to decide what to install, then use Commander to apply your project's conventions, check the work and run it.

```
/plugin install claude-code-setup@claude-plugins-official
recommend automations for this project
```

Commander does not bundle it, call it or read its output. Carry the recommendations over yourself.

## Which one does what

| Capability | claude-code-setup | CC Commander |
|---|---|---|
| Scan a repo and recommend automations | Yes, this is its whole job | Partly: `/ccc-suggest` picks a next Commander step, `/ccc-adopt` lists skills and agents for your stack |
| Read-only analysis | Yes | Yes: `/ccc-xray` |
| Apply changes with a backup and diff approval | No | Yes, for `CLAUDE.md`: `/ccc-adopt` |
| Gates, and a verifier separate from the builder | No | Yes: lifecycle hooks, the Commander Method and the `verifier` agent |
| Parallel agents, Linear | No | Yes: `/ccc-fleet`, `/ccc-linear` |
| Domain routers (design, SEO, SaaS, DevOps and more) | No | Yes |
| Codex version | No | Yes: `commander/cowork-plugin-codex/` |

Commander's current counts are in the [README table](../../README.md), which `node scripts/check-parity.js` checks against the filesystem.

## Other agents

Claude Code plugins can also be loaded in two other agents, according to the docs of Antigravity and of a third-party Pi package. Commander has not been tested on either.

- **Antigravity:** `agy plugin import claude` converts a plugin's skills, commands and MCP servers, and translates only the hook events Antigravity supports.
- **Pi:** the third-party [`pi-code`](https://github.com/ilovepixelart/pi-code) package (MIT) loads installed Claude Code plugins, including skills, agents and hooks, so Commander's hooks may run there untested.

Commander's hooks and gates are supported on Claude Code and Codex only. Do not rely on them elsewhere.

## Sources

Checked 2026-12-22:

- [claude-code-setup 1.0.1](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-code-setup), its manifest and `claude-automation-recommender` skill
- [Antigravity: Migrate from Claude Code](https://antigravity.google/docs/migration/claude-code)
- [pi-code: Claude plugins](https://github.com/ilovepixelart/pi-code/blob/main/docs/plugins.md)
