#!/usr/bin/env node

/**
 * Codex Adapter - Model Registry
 *
 * Single source of truth for every OpenAI Codex-CLI model CC Commander
 * knows how to route to. `translate.js` (remapModel) and
 * `scripts/check-codex-models.js` (the smoke test) both consume this list
 * instead of hardcoding model IDs.
 *
 * Sources (docs/reference/platform-facts-2026-10.md §3.1, re-checked 2026-11-30):
 *   - learn.chatgpt.com/docs/models and /docs/changelog: GPT-6 Sol and
 *     GPT-6 Luna shipped 2026-09-22 and replace gpt-5.4 / gpt-5.5 and
 *     gpt-5.4-mini; GPT-5.6 Sol/Terra/Luna remain served as the previous
 *     generation.
 *   - gpt-5.4 and gpt-5.4-mini retired 2026-08-31 and are not listed.
 *     gpt-5.5 retired from Codex for ChatGPT sign-in on 2026-10-14 (API-key
 *     sessions unaffected); the 2026-11-30 probe failed with "not supported
 *     when using Codex with a ChatGPT account", so it is no longer listed.
 *   - GPT-6.2 Sol and GPT-6.2 Astra (developers.openai.com model pages,
 *     2026-11-17) replace gpt-6.1-sol and gpt-6-astra as routing targets; (model-refresh: keep)
 *     Codex 0.171.0 added both to the bundled catalog with Sol as the
 *     catalog default. The previous ids stay as legacy fallbacks. 6.2
 *     rejects `reasoning_effort: none`. Luna has no 6.2 release:
 *     gpt-6-luna stays.
 *   - GPT-6.3 Astra (Codex 0.179.0 signed-in catalog, fetched 2026-12-21,
 *     priority 1, default effort `medium`) replaces gpt-6.2-astra as the
 *     deep/verify target; gpt-6.2-astra stays as its first fallback. There
 *     is no 6.3 Sol: gpt-6.2-sol stays the default executor (CC-2266).
 *   - gpt-6.1-terra (Codex 0.165.0/0.166.0 catalogs) is listed for
 *     completeness and is not a routing target.
 *   - Every id below answered `codex exec -m <id> "reply with exactly: OK"`
 *     on the local codex CLI (0.171.0, ChatGPT OAuth) on its `verified` date.
 *
 * Commander routing (v8): deep/verify -> gpt-6.3-astra; default executor ->
 * gpt-6.2-sol; bounded implementation -> gpt-6-sol; mechanical/bulk ->
 * gpt-6-luna.
 *
 * @typedef {Object} CodexModelEntry
 * @property {string} id - Codex CLI model identifier (`codex exec -m <id>`).
 * @property {'flagship'|'balanced'|'light'} tier - Capability/cost tier.
 * @property {'6.3'|'6.2'|'6.1'|'6'|'5.6'} family - Model generation.
 * @property {'deep'|'default'|'bounded'|'bulk'} [role] - Commander routing
 *   role for current entries.
 * @property {'current'|'legacy'|'retiring'} status - Lifecycle status.
 *   Only `current` entries are routing targets; the rest are fallbacks or
 *   listed for completeness.
 * @property {boolean} [default] - True on Commander's default executor (Codex's own default is gpt-6.3-astra from 0.179.0).
 * @property {string} [retires] - ISO date the model leaves Codex.
 * @property {string} verified - ISO date this id was last confirmed to run
 *   on the local codex CLI (OAuth).
 * @property {string|null} fallback - Next-best `id` in this registry to try
 *   if this one is unavailable/rate-limited. `null` = no further fallback.
 */

// Every id passed `node scripts/check-codex-models.js` on 2026-11-30.
const VERIFIED = '2026-11-30';
// gpt-6.3-astra answered `codex exec -m gpt-6.3-astra "reply OK"` on codex
// 0.179.0 (ChatGPT OAuth) on 2026-12-21.
const VERIFIED_6_3 = '2026-12-21';

/** @type {CodexModelEntry[]} */
export const CODEX_MODEL_REGISTRY = Object.freeze([
  Object.freeze({
    id: 'gpt-6.3-astra',
    tier: 'flagship',
    family: '6.3',
    role: 'deep',
    status: 'current',
    verified: VERIFIED_6_3,
    fallback: 'gpt-6.2-astra', // model-refresh: keep (legacy fallback)
  }),
  Object.freeze({
    id: 'gpt-6.2-sol',
    tier: 'balanced',
    family: '6.2',
    role: 'default',
    status: 'current',
    default: true,
    verified: VERIFIED,
    fallback: 'gpt-6-sol',
  }),
  Object.freeze({
    id: 'gpt-6-sol',
    tier: 'balanced',
    family: '6',
    role: 'bounded',
    status: 'current',
    verified: VERIFIED,
    fallback: 'gpt-5.6-sol',
  }),
  Object.freeze({
    id: 'gpt-6-luna',
    tier: 'light',
    family: '6',
    role: 'bulk',
    status: 'current',
    verified: VERIFIED,
    fallback: 'gpt-5.6-luna',
  }),
  Object.freeze({
    id: 'gpt-6.2-astra', // model-refresh: keep (legacy fallback)
    tier: 'flagship',
    family: '6.2',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-6.2-sol',
  }),
  Object.freeze({
    id: 'gpt-6-astra', // model-refresh: keep (legacy fallback)
    tier: 'flagship',
    family: '6',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-6.1-sol', // model-refresh: keep (legacy fallback)
  }),
  Object.freeze({
    id: 'gpt-6.1-sol', // model-refresh: keep (legacy fallback)
    tier: 'balanced',
    family: '6.1',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-6-sol',
  }),
  Object.freeze({
    id: 'gpt-6.1-terra',
    tier: 'balanced',
    family: '6.1',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-5.6-terra',
  }),
  Object.freeze({
    id: 'gpt-5.6-sol',
    tier: 'flagship',
    family: '5.6',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-5.6-terra',
  }),
  Object.freeze({
    id: 'gpt-5.6-terra',
    tier: 'balanced',
    family: '5.6',
    status: 'legacy',
    verified: VERIFIED,
    fallback: 'gpt-5.6-luna',
  }),
  Object.freeze({
    id: 'gpt-5.6-luna',
    tier: 'light',
    family: '5.6',
    status: 'legacy',
    verified: VERIFIED,
    fallback: null,
  }),
]);

/** Commander's Codex routing roles, mapped to registry ids. */
export const CODEX_ROUTING = Object.freeze({
  deep: 'gpt-6.3-astra',
  default: 'gpt-6.2-sol',
  bounded: 'gpt-6-sol',
  bulk: 'gpt-6-luna',
});

const BY_ID = new Map(CODEX_MODEL_REGISTRY.map((entry) => [entry.id, entry]));

/** Look up a single registry entry by exact Codex model id. */
export function getModelEntry(id) {
  return BY_ID.get(id) ?? null;
}

/** All registry entries for a given family (e.g. '6', '5.6'). */
export function getModelsByFamily(family) {
  return CODEX_MODEL_REGISTRY.filter((entry) => entry.family === family);
}

/** The registry entry flagged as Commander's default executor. */
export function getDefaultModel() {
  return CODEX_MODEL_REGISTRY.find((entry) => entry.default === true) ?? null;
}

/**
 * Resolve a chain of ids by following `fallback` links starting at `id`.
 * Includes `id` itself first. Guards against cycles / unknown ids.
 */
export function getFallbackChain(id) {
  const chain = [];
  const seen = new Set();
  let current = id;

  while (current && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    const entry = getModelEntry(current);
    current = entry?.fallback ?? null;
  }

  return chain;
}

const CLAUDE_TIER_PATTERNS = [
  [/^(fable|claude-fable-.+)$/, 'deep'],
  [/^(opus|claude-opus-.+)$/, 'default'],
  [/^(sonnet|claude-sonnet-.+)$/, 'bounded'],
  [/^(haiku|claude-haiku-.+)$/, 'bulk'],
];

/**
 * Map a Claude alias (`fable`, `opus`, `sonnet`, `haiku`) or full Claude id
 * (`claude-opus-5-6`, ...) to the Codex model id for the matching role.
 * Unknown or empty input resolves to the default role.
 */
export function resolveClaudeTier(aliasOrId) {
  const value = typeof aliasOrId === 'string' ? aliasOrId.trim().toLowerCase() : '';
  for (const [pattern, role] of CLAUDE_TIER_PATTERNS) {
    if (pattern.test(value)) return CODEX_ROUTING[role];
  }
  return CODEX_ROUTING.default;
}

export default CODEX_MODEL_REGISTRY;
