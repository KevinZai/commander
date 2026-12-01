# Claude Model Catalog

**Only use exact model IDs listed in this file.** Never guess or construct model IDs — incorrect IDs will cause API errors. For the latest information, WebFetch the Models Overview URL in `shared/live-sources.md`.

Verified 2026-10-13 against platform.claude.com/docs/en/about-claude/models/overview; Fable 5.2 rows re-verified 2026-11-09 against the same page and /about-claude/model-deprecations.

## Current Models (recommended)

Dateless IDs are pinned snapshots (from the 4.6 generation on) and double as the alias. There is no `-latest` alias.

| Friendly Name      | Model ID (also the alias) | Context | Max Output | Pricing (in/out per MTok) | Default effort | Role |
|--------------------|---------------------------|---------|------------|---------------------------|----------------|------|
| Claude Fable 5.2   | `claude-fable-5-2`        | 1M      | 128K       | $8 / $40                  | high           | Demanding reasoning, long-horizon agentic work |
| Claude Opus 5.5    | `claude-opus-5-5`         | 1M      | 128K       | $4 / $20                  | medium         | Long-running agentic coding and knowledge work — **recommended default** |
| Claude Sonnet 5.5  | `claude-sonnet-5-5`       | 1M      | 128K       | $2 / $10                  | high           | Best speed/intelligence balance |
| Claude Haiku 5.5   | `claude-haiku-5-5`        | 1M      | 128K       | from $0.10 / $0.50        | medium         | High-volume, latency-sensitive: classification, extraction, routing |

> **Approved organizations only:** Claude Mythos 5.2 (`claude-mythos-5-2`) has the same capabilities, pricing and API surface as Fable 5.2 and is available only to approved organizations. **Never default to it** — suggest `claude-fable-5-2` unless the user confirms access.

### Model notes

- **Thinking.** Adaptive on every current model. Thinking cannot be turned off on Fable 5.x, Opus 5.5, Sonnet 5.5 or Haiku 5.5: omit `thinking` or send `{type: "adaptive"}`; `disabled` and `budget_tokens` return 400. To turn off up-front thinking on Sonnet 5.5, send `thinking: {type: "between_tools"}` at `high` effort or below. The Models API reports support in `capabilities.thinking.types`. (The older rule that `disabled` is refused only at `xhigh`/`max` applies to Opus 5.)
- **Effort levels.** `low`, `medium`, `high`, `xhigh`, `max`. Defaults per model are in the table above.
- **Prompt-cache reads.** 2.5% of the input price on Fable 5.2, Mythos 5.2, Fable 5.1 and Mythos 5.1 ($0.20/MTok on Fable 5.2); 5% on Opus 5.5 and Sonnet 5.5; 10% on other models.
- **Haiku 5.5 pricing by prompt length.** $0.10 / $0.50 per MTok (cache read $0.01) up to 100K prompt tokens; $0.50 / $2.50 (cache read $0.05) above. Cache reads and writes count toward the threshold.
- **Retirement commitments.** Fable 5.2 not before 2027-11-09; Fable 5.1 not before 2027-09-01; Opus 5.5 2027-09-22; Sonnet 5.5 2027-09-28; Haiku 5.5 2027-10-07.
- **Choosing.** Start with `claude-opus-5-5`. Move up to `claude-fable-5-2` for the hardest reasoning or long-horizon work (2× the Opus 5.5 price); move down to `claude-sonnet-5-5` for speed or `claude-haiku-5-5` for volume.
- **Max output.** Large outputs (toward 128K) require streaming.
- **Fable 5.2 breaking changes vs Fable 5.1.** Preserved thinking's history-editing check is enforced on every account (harnesses must append, not rewrite, history); no earlier model, Fable 5.1 included, reads Fable 5.2 thinking blocks; `computer_20251124` returns 400 except on Amazon Bedrock (use `computer_toolset_20260801`); a Fable 5.2 executor accepts only `claude-fable-5-2` or `claude-mythos-5-2` as its advisor. Forced `tool_choice` `any`/`tool` still returns 400; no assistant prefill.
- **Fable 5.2 other notes (release notes 2026-11-09).** Fable 5.2 reads Opus 5.5, Sonnet 5.5 and Haiku 5.5 thinking blocks on the Claude API and Google-managed Cloud, so a conversation moved onto it keeps its reasoning; its own thinking blocks work only in the account that produced them (or a linked one). It requires 30-day data retention and is not available under zero data retention unless Anthropic authorizes it.
- **Fast mode.** `speed: "fast"` (no beta header) on Fable 5.2 ($16 / $80 per MTok) and Opus 5.5 ($8 / $40); Opus 4.8 fast mode was removed on 2026-11-30.

## Legacy Models (still served — do not recommend as defaults)

Use a legacy model only when the user explicitly asks for it; otherwise use the current model in the same line.

| Friendly Name     | Model ID                                         | Current replacement  |
|-------------------|--------------------------------------------------|----------------------|
| Claude Fable 5.1  | `claude-fable-5-1`                               | `claude-fable-5-2`   |
| Claude Fable 5    | `claude-fable-5`                                 | `claude-fable-5-2`   |
| Claude Opus 5     | `claude-opus-5`                                  | `claude-opus-5-5`    |
| Claude Opus 4.8   | `claude-opus-4-8`                                | `claude-opus-5-5`    |
| Claude Opus 4.7   | `claude-opus-4-7`                                | `claude-opus-5-5`    |
| Claude Opus 4.6   | `claude-opus-4-6`                                | `claude-opus-5-5`    |
| Claude Sonnet 5   | `claude-sonnet-5`                                | `claude-sonnet-5-5`  |
| Claude Sonnet 4.6 | `claude-sonnet-4-6`                              | `claude-sonnet-5-5`  |
| Claude Haiku 4.5  | `claude-haiku-4-5` (`claude-haiku-4-5-20251001`) | `claude-haiku-5-5`   |

## Deprecated Models (still served until retirement — migrate now)

| Friendly Name     | Model ID                                       | Retires on the Claude API | Replacement         |
|-------------------|------------------------------------------------|---------------------------|---------------------|
| Claude Opus 4.5   | `claude-opus-4-5` (`claude-opus-4-5-20251101`) | 2027-01-22 (deprecated 2026-11-23) | `claude-opus-5-5`   |
| Claude Sonnet 4.5 | `claude-sonnet-4-5-20250929`                   | 2026-11-30 (retired from 2026-12-01; Bedrock sets its own dates) | `claude-sonnet-5-5` |

## Retired or Unlisted Models

Any model ID not in the tables above is retired or unverified. Do not send it. Examples whose retirement dates have passed: `claude-opus-4-1-20250805`, `claude-opus-4-20250514`, `claude-sonnet-4-20250514`, every `claude-3-*` and `claude-2.*` ID. If a user needs a model not listed here, WebFetch the Models Overview page first.

## Resolving User Requests

| User says...                                                  | Use this model ID                                                     |
|---------------------------------------------------------------|-----------------------------------------------------------------------|
| "fable", "most capable", "most powerful"                      | `claude-fable-5-2`                                                    |
| "mythos"                                                      | Approved organizations only — suggest `claude-fable-5-2` unless the user has access |
| "opus", "default", or no preference                           | `claude-opus-5-5`                                                     |
| "sonnet", "balanced"                                          | `claude-sonnet-5-5`                                                   |
| "haiku", "fast", "cheap"                                      | `claude-haiku-5-5`                                                    |
| an older version by number (e.g. "opus 4.8", "sonnet 4.6")    | The matching ID from the Legacy table, after noting the current replacement |
| a version in neither table (e.g. "sonnet 3.7", "haiku 3")     | Retired — suggest the current model in that line                      |

## Claude Code aliases

In Claude Code (subagent `model:` frontmatter, `/model`, the Agent tool) use the aliases `fable`, `opus`, `sonnet`, `haiku`, or `inherit`. On the Anthropic API the aliases track the newest model in each line; on other providers some resolve to an earlier model (for example `sonnet` is Sonnet 4.5 on Amazon Bedrock and `haiku` is Haiku 4.5 everywhere but the Anthropic API; code.claude.com/docs/en/model-config, 2026-11-30). Name a full ID only when you mean a specific model.
