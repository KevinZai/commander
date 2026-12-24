'use strict';

// scripts/refresh-stats.mjs: docs/stats.json from a stubbed HogQL query, so no
// network call is made. Weekly active installs and activation are reported as
// unavailable (null figures plus a reason): the hosted endpoint discards the
// events, so nothing this report can read holds them.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const modP = import(path.join(ROOT, 'scripts', 'refresh-stats.mjs'));

test('buildActivation reports activation as unavailable, never as zero', async () => {
  const { buildActivation, ACTIVATION_UNAVAILABLE_REASON } = await modP;
  const a = buildActivation();
  assert.strictEqual(a.available, false);
  assert.strictEqual(a.reason, ACTIVATION_UNAVAILABLE_REASON);
  // CC-2226: the hosted allowlist (apps/mcp-server-cloud/src/routes/events.ts) has no first_result, so the
  // endpoint answers 400 for it; the reason must not say the event is accepted or counted.
  assert.match(a.reason, /does not accept first_result/);
  assert.doesNotMatch(a.reason, /process-local counter/);
  for (const key of ['installs', 'first_results', 'rate', 'median_seconds_to_first_result', 'by_skill']) {
    assert.strictEqual(a[key], null, `activation.${key} is null`);
  }
});

test('collectStats reports weekly active installs as unavailable, whatever the query returns', async () => {
  const { collectStats, summarize, TELEMETRY_UNAVAILABLE_REASON } = await modP;
  const seen = [];
  const query = async (hql) => {
    seen.push(hql);
    if (/GROUP BY/.test(hql)) return { results: [] };
    return { results: [[7]] };
  };
  const stats = await collectStats(query);
  assert.strictEqual(stats.weekly_active_installs, null);
  assert.strictEqual(stats.available, false);
  assert.strictEqual(stats.reason, TELEMETRY_UNAVAILABLE_REASON);
  assert.strictEqual(stats.activation.available, false);
  assert.strictEqual(stats.activation.rate, null);
  assert.strictEqual(stats.activation.first_results, null);
  assert.ok(!seen.some((hql) => /first_result/.test(hql)), 'no query reads an event that never reaches PostHog');
  assert.match(summarize(stats), /weekly active installs unavailable · activation unavailable/);
  assert.doesNotMatch(stats.note, /Activation = /);
  assert.match(stats.note, /a 0 here means no data/);
});

test('a failing query does not crash and does not invent a weekly figure', async () => {
  const { collectStats } = await modP;
  const stats = await collectStats(async () => { throw new Error('offline'); });
  assert.strictEqual(stats.weekly_active_installs, null);
  assert.strictEqual(stats.activation.rate, null);
  assert.strictEqual(stats.activation.available, false);
});

test('docs/stats.json carries the activation and weekly active fields', async () => {
  const { emptyStats } = await modP;
  const stats = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'stats.json'), 'utf8'));
  for (const key of Object.keys(emptyStats(''))) assert.ok(key in stats, `docs/stats.json has ${key}`);
  for (const key of ['available', 'reason', 'installs', 'first_results', 'rate', 'by_skill']) assert.ok(key in stats.activation, `activation.${key}`);
  assert.strictEqual(stats.activation.available, false, 'the committed copy does not claim an activation figure');
  const { ACTIVATION_UNAVAILABLE_REASON, TELEMETRY_UNAVAILABLE_REASON } = await modP;
  assert.strictEqual(stats.weekly_active_installs, null, 'the committed copy does not claim a weekly figure');
  assert.strictEqual(stats.reason, TELEMETRY_UNAVAILABLE_REASON);
  assert.strictEqual(stats.activation.reason, ACTIVATION_UNAVAILABLE_REASON, 'the committed copy carries the current reason');
});

test('the reason matches the hosted endpoint, which still discards events', () => {
  const events = fs.readFileSync(path.join(ROOT, 'apps', 'mcp-server-cloud', 'src', 'routes', 'events.ts'), 'utf8');
  assert.match(events, /Acknowledge and discard: there is no telemetry store and no forwarding/);
});
