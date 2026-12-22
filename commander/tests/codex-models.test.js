'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CODEX_ADAPTER_DIR = path.join(__dirname, '..', 'adapters', 'codex');

function adapterUrl(file) {
  return pathToFileURL(path.join(CODEX_ADAPTER_DIR, file)).href;
}

const EXPECTED_IDS = [
  'gpt-5.6-luna',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-6-astra',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-6.1-sol',
  'gpt-6.1-terra',
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.3-astra',
];

test('models: registry lists the GPT-6 family plus legacy fallbacks with required fields', async () => {
  const { CODEX_MODEL_REGISTRY } = await import(adapterUrl('models.js'));

  const ids = CODEX_MODEL_REGISTRY.map((entry) => entry.id).sort();
  assert.deepEqual(ids, EXPECTED_IDS);

  for (const entry of CODEX_MODEL_REGISTRY) {
    assert.ok(['flagship', 'balanced', 'light'].includes(entry.tier), `${entry.id} tier`);
    assert.ok(['6.3', '6.2', '6.1', '6', '5.6'].includes(entry.family), `${entry.id} family`);
    assert.ok(['current', 'legacy', 'retiring'].includes(entry.status), `${entry.id} status`);
    // Every id passed the live probe (scripts/check-codex-models.js) on 2026-11-30;
    // gpt-6.3-astra passed a `codex exec` probe on codex 0.179.0 on 2026-12-21 (CC-2266).
    const verified = entry.id === 'gpt-6.3-astra' ? '2026-12-21' : '2026-11-30';
    assert.equal(entry.verified, verified, `${entry.id} verified date`);
    assert.ok(entry.fallback === null || typeof entry.fallback === 'string', `${entry.id} fallback`);
    assert.ok(Object.isFrozen(entry), `${entry.id} frozen`);
  }
  assert.ok(Object.isFrozen(CODEX_MODEL_REGISTRY));
});

test('models: retired ids are absent', async () => {
  const { getModelEntry } = await import(adapterUrl('models.js'));
  // gpt-5.5 retired from Codex for ChatGPT sign-in on 2026-10-14.
  for (const id of ['gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.3-codex', 'gpt-5.3-codex-spark', 'gpt-5.2']) {
    assert.equal(getModelEntry(id), null, `${id} must not be in the registry`);
  }
});

test('models: current entries carry tier, family and role', async () => {
  const { getModelEntry } = await import(adapterUrl('models.js'));
  const expected = {
    'gpt-6.3-astra': { tier: 'flagship', family: '6.3', role: 'deep' },
    'gpt-6.2-sol': { tier: 'balanced', family: '6.2', role: 'default' },
    'gpt-6-sol': { tier: 'balanced', family: '6', role: 'bounded' },
    'gpt-6-luna': { tier: 'light', family: '6', role: 'bulk' },
  };
  for (const [id, fields] of Object.entries(expected)) {
    const entry = getModelEntry(id);
    assert.equal(entry.status, 'current', `${id} status`);
    assert.equal(entry.tier, fields.tier, `${id} tier`);
    assert.equal(entry.family, fields.family, `${id} family`);
    assert.equal(entry.role, fields.role, `${id} role`);
  }
});

test('models: non-routing entries are marked legacy', async () => {
  const { getModelEntry } = await import(adapterUrl('models.js'));
  for (const id of ['gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna']) {
    assert.equal(getModelEntry(id).status, 'legacy', `${id} status`);
    assert.equal(getModelEntry(id).role, undefined, `${id} has no routing role`);
    assert.notEqual(getModelEntry(id).default, true, `${id} is not the default`);
  }
});

test('models: getDefaultModel returns gpt-6.2-sol and exactly one entry is default', async () => {
  const { CODEX_MODEL_REGISTRY, getDefaultModel } = await import(adapterUrl('models.js'));
  assert.equal(getDefaultModel().id, 'gpt-6.2-sol');
  assert.equal(CODEX_MODEL_REGISTRY.filter((entry) => entry.default === true).length, 1);
});

test('models: CODEX_ROUTING maps roles onto current registry ids', async () => {
  const { CODEX_ROUTING, getModelEntry } = await import(adapterUrl('models.js'));
  assert.deepEqual({ ...CODEX_ROUTING }, {
    deep: 'gpt-6.3-astra',
    default: 'gpt-6.2-sol',
    bounded: 'gpt-6-sol',
    bulk: 'gpt-6-luna',
  });
  assert.ok(Object.isFrozen(CODEX_ROUTING));
  for (const [role, id] of Object.entries(CODEX_ROUTING)) {
    const entry = getModelEntry(id);
    assert.equal(entry.status, 'current', `${role} target is current`);
    assert.equal(entry.role, role, `${id} role matches routing key`);
  }
});

test('models: resolveClaudeTier maps Claude aliases and ids to Codex roles', async () => {
  const { resolveClaudeTier } = await import(adapterUrl('models.js'));

  assert.equal(resolveClaudeTier('fable'), 'gpt-6.3-astra');
  assert.equal(resolveClaudeTier('claude-fable-5-2'), 'gpt-6.3-astra');
  assert.equal(resolveClaudeTier('opus'), 'gpt-6.2-sol');
  assert.equal(resolveClaudeTier('claude-opus-5-6'), 'gpt-6.2-sol');
  assert.equal(resolveClaudeTier('sonnet'), 'gpt-6-sol');
  assert.equal(resolveClaudeTier('claude-sonnet-5-6'), 'gpt-6-sol');
  assert.equal(resolveClaudeTier('haiku'), 'gpt-6-luna');
  assert.equal(resolveClaudeTier('claude-haiku-5-5'), 'gpt-6-luna');
  assert.equal(resolveClaudeTier('Opus'), 'gpt-6.2-sol');

  // Unknown / empty input falls back to the default role.
  assert.equal(resolveClaudeTier('inherit'), 'gpt-6.2-sol');
  assert.equal(resolveClaudeTier('some-future-model'), 'gpt-6.2-sol');
  assert.equal(resolveClaudeTier(''), 'gpt-6.2-sol');
  assert.equal(resolveClaudeTier(undefined), 'gpt-6.2-sol');
});

test('models: getModelEntry returns null for unknown id', async () => {
  const { getModelEntry } = await import(adapterUrl('models.js'));
  assert.equal(getModelEntry('gpt-9-nope'), null);
});

test('models: getModelsByFamily filters correctly', async () => {
  const { getModelsByFamily } = await import(adapterUrl('models.js'));
  assert.deepEqual(
    getModelsByFamily('6').map((entry) => entry.id).sort(),
    ['gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol']
  );
  assert.deepEqual(getModelsByFamily('6.1').map((entry) => entry.id).sort(), ['gpt-6.1-sol', 'gpt-6.1-terra']);
  assert.deepEqual(getModelsByFamily('6.2').map((entry) => entry.id).sort(), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.deepEqual(getModelsByFamily('6.3').map((entry) => entry.id), ['gpt-6.3-astra']);
  assert.deepEqual(
    getModelsByFamily('5.6').map((entry) => entry.id).sort(),
    ['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra']
  );
  assert.deepEqual(getModelsByFamily('5.4'), []);
});

test('models: getFallbackChain walks fallback links until null, no cycles', async () => {
  const { CODEX_MODEL_REGISTRY, getFallbackChain, getModelEntry } = await import(adapterUrl('models.js'));

  // 6.3 Astra falls back to 6.2 Astra first, then the existing 6.2 chain (CC-2266).
  assert.deepEqual(getFallbackChain('gpt-6.3-astra'), [
    'gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
  ]);
  assert.deepEqual(getFallbackChain('gpt-6.2-astra'), [
    'gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
  ]);
  assert.deepEqual(getFallbackChain('gpt-6-astra'), [
    'gpt-6-astra', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna',
  ]);
  assert.deepEqual(getFallbackChain('gpt-6-luna'), ['gpt-6-luna', 'gpt-5.6-luna']);
  assert.deepEqual(getFallbackChain('gpt-6.1-terra'), ['gpt-6.1-terra', 'gpt-5.6-terra', 'gpt-5.6-luna']);
  assert.deepEqual(getFallbackChain('nonexistent'), ['nonexistent']);

  // Every fallback target exists in the registry.
  for (const entry of CODEX_MODEL_REGISTRY) {
    if (entry.fallback !== null) {
      assert.ok(getModelEntry(entry.fallback), `${entry.id} -> ${entry.fallback} exists`);
    }
  }
});

test('models: remapModel (translate.js) emits only registry ids and passes unknown strings through', async () => {
  const { remapModel } = await import(adapterUrl('translate.js'));
  const { getModelEntry } = await import(adapterUrl('models.js'));

  for (const claude of ['fable', 'claude-fable-5-2', 'opus', 'claude-opus-5-6', 'sonnet', 'haiku', '', undefined]) {
    const codexId = remapModel(claude);
    assert.ok(getModelEntry(codexId), `remapModel(${claude}) -> ${codexId} is a registry id`);
  }
  assert.equal(remapModel('some-future-model-id'), 'some-future-model-id');
});

// Plugin-source skills, rules and the plugin README route Codex work to the
// registry's current targets; legacy ids appear only in the registry's own
// fallback note. Codex review of PR #306, finding 3; gpt-6.2-astra joined the
// legacy set when deep routing moved to gpt-6.3-astra (CC-2266).
test('plugin source routes Codex work to the registry deep and default ids', async () => {
  const fs = require('node:fs');
  const { CODEX_ROUTING } = await import(adapterUrl('models.js'));
  const PLUGIN = path.join(__dirname, '..', 'cowork-plugin');
  const ALLOWED = new Set([path.join('skills', 'ccc-codex', 'references', 'models.md')]);
  const legacy = /\bgpt-6-astra\b|\bgpt-6\.1-sol\b|\bgpt-6\.2-astra\b|GPT-6 Astra|GPT-6\.1 Sol|GPT-6\.2 Astra/;
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'tests') walk(p); continue; }
      if (!/\.(md|js|mjs|json|tsx?)$/.test(e.name)) continue;
      const rel = path.relative(PLUGIN, p);
      if (ALLOWED.has(rel) || rel.startsWith('workflows' + path.sep + 'ccc-prompt-audit')) continue;
      fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => { if (legacy.test(line)) hits.push(`${rel}:${i + 1}`); });
    }
  };
  walk(PLUGIN);
  assert.deepEqual(hits, [], `legacy Codex ids used as live routing:\n${hits.join('\n')}`);
  assert.equal(CODEX_ROUTING.deep, 'gpt-6.3-astra');
  assert.equal(CODEX_ROUTING.default, 'gpt-6.2-sol');
});
