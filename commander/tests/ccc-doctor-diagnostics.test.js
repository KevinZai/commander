'use strict';

var test = require('node:test');
var assert = require('node:assert');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var childProcess = require('node:child_process');

var diag = require('../cowork-plugin/skills/ccc-doctor/lib/diagnostics');

// --- fixture helpers --------------------------------------------------------

function mkTmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-doctor-diag-'));
}

function writeFile(root, rel, content) {
  var full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

// Build a minimal "good" fixture root that should pass every check.
function buildGoodFixture() {
  var root = mkTmp();
  // hooks.json + hook scripts (ESM)
  writeFile(
    root,
    'commander/cowork-plugin/hooks/hooks.json',
    JSON.stringify({
      hooks: {
        SessionStart: [
          {
            hooks: [
              { type: 'command', command: 'node ${CLAUDE_PLUGIN_ROOT}/hooks/session-start.js', timeout: 1000 },
            ],
          },
        ],
        PreToolUse: [
          {
            hooks: [
              { type: 'command', command: 'node ${CLAUDE_PLUGIN_ROOT}/hooks/cost-tracker.js', timeout: 1000 },
            ],
          },
        ],
      },
    })
  );
  writeFile(root, 'commander/cowork-plugin/hooks/session-start.js', "import {x} from 'node:fs';\n// session-start\n");
  writeFile(root, 'commander/cowork-plugin/hooks/cost-tracker.js', "import {y} from 'node:fs';\n// cost-tracker\n");
  // .mcp.json with the canonical 2 servers
  writeFile(
    root,
    'commander/cowork-plugin/.mcp.json',
    JSON.stringify({
      mcpServers: {
        context7: { type: 'stdio', command: 'npx', args: [] },
        'sequential-thinking': { command: 'npx', args: [] },
      },
    })
  );
  // CONNECTORS.md with the expected-size MCP catalog
  var rows = [];
  for (var i = 1; i <= diag.EXPECTED_CONNECTOR_COUNT; i++) rows.push('| Row' + i + ' | Cat | reason | No | install |');
  writeFile(
    root,
    'commander/cowork-plugin/CONNECTORS.md',
    [
      '## 🔌 Recommended MCP Servers',
      '',
      '| MCP | Category | Why it matters | Affiliate? | Install |',
      '|-----|----------|----------------|------------|---------|',
      rows.join('\n'),
    ].join('\n')
  );
  writeFile(
    root,
    'commander/contract.json',
    JSON.stringify({
      plugin_skills: 1,
      specialist_agents: 9,
      lifecycle_hooks: 2,
      bundled_mcp_servers: 2,
    })
  );
  writeFile(
    root,
    'CLAUDE.md',
    'Aggregator Ecosystem\n18 vendor submodules in `vendor/`.\n'
  );
  for (var v = 1; v <= 18; v++) {
    writeFile(root, 'vendor/vendor-' + v + '/README.md', '# vendor\n');
  }
  writeFile(
    root,
    'home/.claude/settings.json',
    JSON.stringify({
      env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' },
      modelSettings: { 'claude-opus-5-6': { effortLevel: 'high' } },
    })
  );
  writeFile(
    root,
    'commander/cowork-plugin/skills/ccc-doctor/SKILL.md',
    ['---', 'name: ccc-doctor', 'description: Test skill', 'model: sonnet', '---', '', '# Body'].join('\n')
  );
  // Agents — match expected pinning
  function agent(name, model) {
    writeFile(
      root,
      'commander/cowork-plugin/agents/' + name + '.md',
      ['---', 'name: ' + name, 'description: Test agent', 'model: ' + model, '---', '', '# Body'].join('\n')
    );
  }
  agent('architect', 'fable');
  agent('security-auditor', 'claude-fable-5-2');
  agent('debugger', 'opus');
  agent('product-manager', 'opus');
  agent('designer', 'claude-opus-5-6');
  agent('researcher', 'opus');
  agent('reviewer', 'opus');
  agent('builder', 'opus');
  agent('technical-writer', 'sonnet');
  // Audit scripts (empty stubs are enough — we only check existence)
  writeFile(root, 'scripts/audit-frontmatter.js', '// stub\n');
  writeFile(root, 'scripts/audit-counts.js', '// stub\n');
  writeFile(root, 'scripts/check-version-parity.js', '// stub\n');
  // Manifests with matching versions + displayName
  writeFile(
    root,
    'package.json',
    JSON.stringify({ name: 'cc-commander', version: '4.0.0-beta.11' })
  );
  writeFile(
    root,
    'commander/cowork-plugin/.claude-plugin/plugin.json',
    JSON.stringify({ name: 'commander', displayName: 'Commander', version: '4.0.0-beta.11' })
  );
  writeFile(
    root,
    '.claude-plugin/marketplace.json',
    JSON.stringify({
      name: 'commander-hub',
      plugins: [{ name: 'commander', displayName: 'Commander', version: '4.0.0-beta.11' }],
      version: '4.0.0-beta.11',
    })
  );
  // Critical files
  writeFile(root, 'CHANGELOG.md', '# Changelog\n');
  writeFile(root, 'README.md', '# README\n');
  writeFile(root, 'LICENSE', 'MIT\n');
  writeFile(root, 'commander/core/registry.yaml', 'version: 1\n');
  writeFile(
    root,
    'commander/cowork-plugin/lib/secret-patterns.json',
    JSON.stringify({ patterns: [{ id: 'aws-access-key', label: 'AWS', regex: 'AKIA[0-9A-Z]{16}', severity: 'critical' }] })
  );
  return root;
}

function diagnosticsOptions(root) {
  // env and claudeVersion pinned so the host shell cannot change the result.
  return { homeDir: path.join(root, 'home'), env: {}, claudeVersion: '2.1.327 (Claude Code)' };
}

// --- 0. claude settings -----------------------------------------------------

test('checkClaudeTeamsFlag: ok when Agent Teams env flag is set', function () {
  var root = buildGoodFixture();
  var r = diag.checkClaudeTeamsFlag(root, diagnosticsOptions(root));
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkClaudeTeamsFlag: warn when Agent Teams env flag is missing', function () {
  var root = buildGoodFixture();
  writeFile(root, 'home/.claude/settings.json', JSON.stringify({ env: {} }));
  var r = diag.checkClaudeTeamsFlag(root, diagnosticsOptions(root));
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS'));
});

test('checkEffortDefault: reports the effort saved per model', function () {
  var root = buildGoodFixture();
  var r = diag.checkEffortDefault(root, diagnosticsOptions(root));
  assert.strictEqual(r.status, 'ok', r.message);
  assert.ok(r.message.includes('claude-opus-5-6=high'));
});

test('checkEffortDefault: notes inherited default when absent', function () {
  var root = buildGoodFixture();
  writeFile(root, 'home/.claude/settings.json', JSON.stringify({ env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' } }));
  var r = diag.checkEffortDefault(root, diagnosticsOptions(root));
  assert.strictEqual(r.status, 'ok');
  assert.ok(r.message.includes('No saved effort'));
});

test('checkEffortDefault: warns on a leftover top-level key and on an invalid saved level', function () {
  var root = buildGoodFixture();
  var check = function (settings) {
    writeFile(root, 'home/.claude/settings.json', JSON.stringify(settings));
    return diag.checkEffortDefault(root, diagnosticsOptions(root));
  };
  var left = check({ effortLevel: 'high' });
  assert.strictEqual(left.status, 'warn');
  assert.match(left.message, /top-level effortLevel=high is a leftover/);
  assert.match(left.remediation, /Remove the top-level effortLevel/);
  var bad = check({ modelSettings: { 'claude-opus-5-6': { effortLevel: 'hihg' }, 'claude-sonnet-5-6': { effortLevel: 'low' } } });
  assert.strictEqual(bad.status, 'warn');
  assert.match(bad.message, /claude-opus-5-6=hihg/);
  assert.doesNotMatch(bad.message, /sonnet/);
  var both = check({ effortLevel: 'low', modelSettings: { 'claude-opus-5-6': { effortLevel: 'hihg' } } });
  assert.match(both.message, /hihg.*top-level effortLevel=low/);
  assert.strictEqual(check({ modelSettings: { 'claude-opus-5-6': { effortLevel: 'max' } } }).status, 'warn', 'max is never saved');
  assert.strictEqual(check({ effortLevel: '' }).status, 'warn', 'same as /ccc-tuneup');
  for (const modelSettings of [{ 'claude-opus-5-6': null }, null, [{ effortLevel: 'low' }]]) {
    assert.match(check({ modelSettings }).message, /No saved effort/);
  }
});

// --- 1. license-cleanup -----------------------------------------------------

test('checkLicenseCleanup: ok when no license residue', function () {
  var root = buildGoodFixture();
  var r = diag.checkLicenseCleanup(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkLicenseCleanup: fail when license.json reference present', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/hooks/bad.js', "import x from 'y';\n// reads license.json\n");
  var r = diag.checkLicenseCleanup(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('bad.js'));
  assert.ok(r.remediation);
});

test('checkLicenseCleanup: fail when isPro() pattern present', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/hooks/gated.js',
    "import x from 'y';\nif (isPro()) { /* ... */ }\n"
  );
  var r = diag.checkLicenseCleanup(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('gated.js'));
});

// --- 2. hook-chain ----------------------------------------------------------

test('checkHookChain: ok on canonical fixture', function () {
  var root = buildGoodFixture();
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkHookChain: fail when referenced hook missing on disk', function () {
  var root = buildGoodFixture();
  fs.unlinkSync(path.join(root, 'commander/cowork-plugin/hooks/cost-tracker.js'));
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('missing'));
});

test('checkHookChain: fail when hook uses legacy require()', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/hooks/cost-tracker.js',
    "const fs = require('fs');\n"
  );
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(/legacy require|no ESM import/.test(r.message));
});

test('checkHookChain: fail when unregistered .js file present', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/hooks/orphan.js', "import x from 'y';\n");
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('orphan.js'));
});

// CC-2099: SessionStart handlers the orchestrator imports are registered too.

function addOrchestrator(root, handlerFiles) {
  var manifestPath = path.join(root, 'commander/cowork-plugin/hooks/hooks.json');
  var manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.hooks.SessionStart[0].hooks.push({
    type: 'command',
    command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/orchestrator/session-start-orchestrator.js"',
  });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  var list = handlerFiles.map(function (f) { return "  { name: 'x', file: '../" + f + "' },"; }).join('\n');
  writeFile(
    root,
    'commander/cowork-plugin/hooks/orchestrator/session-start-orchestrator.js',
    "import { join } from 'node:path';\n// { file: '../commented-out.js' }\nconst handlers = [\n" + list + "\n];\n"
  );
}

test('checkHookChain: a handler the orchestrator imports counts as registered', function () {
  var root = buildGoodFixture();
  addOrchestrator(root, ['nudge.js', '_archive/legacy-start.js']);
  writeFile(root, 'commander/cowork-plugin/hooks/nudge.js', "import { a } from 'node:fs';\n");
  writeFile(root, 'commander/cowork-plugin/hooks/_archive/legacy-start.js', "import { a } from 'node:fs';\n");
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'ok', r.message);
  var report = diag.hookChainReport(path.join(root, 'commander/cowork-plugin/hooks'));
  assert.ok(report.registered.includes('nudge.js'));
  assert.ok(report.registered.includes('_archive/legacy-start.js'));
});

test('checkHookChain: fail when an orchestrator handler is missing on disk', function () {
  var root = buildGoodFixture();
  addOrchestrator(root, ['gone.js']);
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('missing: gone.js'), r.message);
});

test('checkHookChain: orchestrator handlers do not count when the orchestrator is not registered', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/hooks/orchestrator/session-start-orchestrator.js', "import x from 'y';\nconst h = [{ file: '../nudge.js' }];\n");
  writeFile(root, 'commander/cowork-plugin/hooks/nudge.js', "import { a } from 'node:fs';\n");
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('unregistered: nudge.js'), r.message);
});

test('checkHookChain: an unregistered _archive handler fails unless allowlisted', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/hooks/_archive/stray.js', "import x from 'y';\n");
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('_archive/stray.js'), r.message);
  writeFile(root, 'commander/cowork-plugin/hooks/_archive/stray.js', '');
  fs.renameSync(
    path.join(root, 'commander/cowork-plugin/hooks/_archive/stray.js'),
    path.join(root, 'commander/cowork-plugin/hooks/_archive/permission-denied.js')
  );
  assert.strictEqual(diag.checkHookChain(root).status, 'ok');
});

test('every shipped hook file is registered or explicitly allowlisted', function () {
  var hooksDir = path.join(__dirname, '..', 'cowork-plugin', 'hooks');
  var report = diag.hookChainReport(hooksDir);
  assert.strictEqual(report.loadable, true);
  assert.deepStrictEqual(report.unregistered, []);
  assert.deepStrictEqual(report.missing, []);
  assert.ok(report.registered.includes('fable-armed-nudge.js'));
  assert.ok(report.registered.includes('voice-injector.js'));
  diag.DORMANT_HOOK_ALLOWLIST.forEach(function (rel) {
    if (rel.endsWith('.js')) assert.ok(fs.existsSync(path.join(hooksDir, rel)), 'allowlisted ' + rel + ' exists');
  });
});

test('ccc doctor on a fresh copy of the shipped hooks: hook chain ok (0 critical)', function () {
  var root = buildGoodFixture();
  var hooksDir = path.join(root, 'commander/cowork-plugin/hooks');
  fs.rmSync(hooksDir, { recursive: true, force: true });
  fs.cpSync(path.join(__dirname, '..', 'cowork-plugin', 'hooks'), hooksDir, { recursive: true });
  var r = diag.checkHookChain(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

// --- 3. mcp-availability ----------------------------------------------------

test('checkMcpAvailability: ok with 2 bundled + the expected connectors', function () {
  var root = buildGoodFixture();
  var r = diag.checkMcpAvailability(root, { env: { HOME: path.join(root, 'home') }, cwd: root });
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkMcpAvailability: warn when extra MCP server bundled', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/.mcp.json',
    JSON.stringify({
      mcpServers: {
        context7: {},
        'sequential-thinking': {},
        tavily: {},
      },
    })
  );
  var r = diag.checkMcpAvailability(root, { env: { HOME: path.join(root, 'home') }, cwd: root });
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('drift'));
});

test('checkMcpAvailability: warn when connector count drifts', function () {
  var root = buildGoodFixture();
  // Truncate to 5 rows
  var rows = [];
  for (var i = 1; i <= 5; i++) rows.push('| Row' + i + ' | Cat | reason | No | install |');
  writeFile(
    root,
    'commander/cowork-plugin/CONNECTORS.md',
    [
      '## 🔌 Recommended MCP Servers',
      '',
      '| MCP | Category | Why it matters | Affiliate? | Install |',
      '|-----|----------|----------------|------------|---------|',
      rows.join('\n'),
    ].join('\n')
  );
  var r = diag.checkMcpAvailability(root, { env: { HOME: path.join(root, 'home') }, cwd: root });
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('connector count drift'));
});

// --- 3b. full-stack integrity ----------------------------------------------

test('checkContractIntegrity: ok when contract counts match filesystem', function () {
  var root = buildGoodFixture();
  var r = diag.checkContractIntegrity(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkContractIntegrity: fail when plugin skill count drifts', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/contract.json',
    JSON.stringify({
      plugin_skills: 2,
      specialist_agents: 9,
      lifecycle_hooks: 2,
      bundled_mcp_servers: 2,
    })
  );
  var r = diag.checkContractIntegrity(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('plugin_skills'));
});

test('checkVendorSubmodules: ok when vendor count matches CLAUDE.md claim', function () {
  var root = buildGoodFixture();
  var r = diag.checkVendorSubmodules(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkVendorSubmodules: warn when vendor count drifts', function () {
  var root = buildGoodFixture();
  writeFile(root, 'CLAUDE.md', 'Aggregator Ecosystem\n19 vendor submodules in `vendor/`.\n');
  var r = diag.checkVendorSubmodules(root);
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('Vendor count drift'));
});

test('checkBundledMcpServers: ok when .mcp.json count matches contract', function () {
  var root = buildGoodFixture();
  var r = diag.checkBundledMcpServers(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkBundledMcpServers: warn when .mcp.json count drifts from contract', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/.mcp.json',
    JSON.stringify({ mcpServers: { context7: {} } })
  );
  var r = diag.checkBundledMcpServers(root);
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('contract expects 2'));
});

// --- 4. agent-models --------------------------------------------------------

test('checkAgentModels: ok when expected pinning matches', function () {
  var root = buildGoodFixture();
  var r = diag.checkAgentModels(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

// Regression guard: for ~2 releases the fixture and the expectation drifted together
// (agents were promoted to claude-fable-5 in v6.0, but this check still demanded an
// Opus pin), so every fixture test stayed green while /ccc-doctor failed on the real,
// healthy repo. A synthetic fixture can never again mask that — assert against the
// ACTUAL repo, which is the thing users' doctor runs actually inspect.
test('checkAgentModels: ok against the REAL repo (not a fixture)', function () {
  var repoRoot = path.resolve(__dirname, '..', '..');
  var r = diag.checkAgentModels(repoRoot);
  assert.strictEqual(
    r.status,
    'ok',
    'ccc-doctor must pass on this repo as shipped. Got: ' + r.message
  );
});

test('checkAgentModels: fail when architect is on the wrong tier (opus instead of fable)', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/agents/architect.md',
    ['---', 'name: architect', 'description: Test', 'model: opus', '---'].join('\n')
  );
  var r = diag.checkAgentModels(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('architect'));
});

test('checkAgentModels: warn for a superseded pinned model id', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/agents/builder.md',
    ['---', 'name: builder', 'description: Test', 'model: claude-opus-5', '---'].join('\n')
  );
  var r = diag.checkAgentModels(root);
  assert.strictEqual(r.status, 'warn');
  assert.ok(r.message.includes('builder'));
});

test('checkAgentModels: warn when a fable agent is still pinned to claude-fable-5-1', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/agents/security-auditor.md',
    ['---', 'name: security-auditor', 'description: Test', 'model: claude-fable-5-1', '---'].join('\n')
  );
  var r = diag.checkAgentModels(root);
  assert.strictEqual(r.status, 'warn', r.message);
  assert.ok(r.message.includes('security-auditor'));
});

test('checkAgentModels: warn when an agent is still pinned to the 5.5 Opus or Sonnet', function () {
  ['claude-opus-5-5', 'claude-sonnet-5-5'].forEach(function (model) {
    var root = buildGoodFixture();
    writeFile(
      root,
      'commander/cowork-plugin/agents/builder.md',
      ['---', 'name: builder', 'description: Test', 'model: ' + model, '---'].join('\n')
    );
    var r = diag.checkAgentModels(root);
    assert.strictEqual(r.status, 'warn', model + ': ' + r.message);
    assert.ok(r.message.includes('builder'));
  });
});

test('checkAgentModels: ok for the current 5.6 pins', function () {
  [['builder', 'claude-opus-5-6'], ['technical-writer', 'claude-sonnet-5-6']].forEach(function (pin) {
    var root = buildGoodFixture();
    writeFile(
      root,
      'commander/cowork-plugin/agents/' + pin[0] + '.md',
      ['---', 'name: ' + pin[0], 'description: Test', 'model: ' + pin[1], '---'].join('\n')
    );
    var r = diag.checkAgentModels(root);
    assert.strictEqual(r.status, 'ok', pin[1] + ': ' + r.message);
  });
});

// --- 5. test-suite health ---------------------------------------------------

test('checkTestSuiteHealth: ok when all 3 audit scripts present', function () {
  var root = buildGoodFixture();
  var r = diag.checkTestSuiteHealth(root);
  assert.strictEqual(r.status, 'ok');
});

test('checkTestSuiteHealth: fail when an audit script missing', function () {
  var root = buildGoodFixture();
  fs.unlinkSync(path.join(root, 'scripts/audit-counts.js'));
  var r = diag.checkTestSuiteHealth(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('audit-counts.js'));
});

// --- 6. displayName ---------------------------------------------------------

test('checkDisplayName: ok on canonical fixture', function () {
  var root = buildGoodFixture();
  var r = diag.checkDisplayName(root);
  assert.strictEqual(r.status, 'ok');
});

test('checkDisplayName: fail when plugin.json displayName missing', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/.claude-plugin/plugin.json',
    JSON.stringify({ name: 'commander', version: '4.0.0-beta.11' })
  );
  var r = diag.checkDisplayName(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('plugin.json.displayName'));
});

test('checkDisplayName: fail when marketplace displayName wrong', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    '.claude-plugin/marketplace.json',
    JSON.stringify({
      name: 'commander-hub',
      plugins: [{ name: 'commander', displayName: 'cc-commander', version: '4.0.0-beta.11' }],
      version: '4.0.0-beta.11',
    })
  );
  var r = diag.checkDisplayName(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('marketplace.json'));
});

// --- 7. version parity ------------------------------------------------------

test('checkVersionParity: ok when versions match', function () {
  var root = buildGoodFixture();
  var r = diag.checkVersionParity(root);
  assert.strictEqual(r.status, 'ok');
});

test('checkVersionParity: fail when plugin.json drifts', function () {
  var root = buildGoodFixture();
  writeFile(
    root,
    'commander/cowork-plugin/.claude-plugin/plugin.json',
    JSON.stringify({ name: 'commander', displayName: 'Commander', version: '4.0.0-beta.10' })
  );
  var r = diag.checkVersionParity(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('Drift'));
  assert.ok(r.remediation.includes('bump-version'));
});

// --- 8. critical files ------------------------------------------------------

test('checkCriticalFiles: ok when all present', function () {
  var root = buildGoodFixture();
  var r = diag.checkCriticalFiles(root);
  assert.strictEqual(r.status, 'ok');
});

test('checkCriticalFiles: fail when LICENSE missing', function () {
  var root = buildGoodFixture();
  fs.unlinkSync(path.join(root, 'LICENSE'));
  var r = diag.checkCriticalFiles(root);
  assert.strictEqual(r.status, 'fail');
  assert.ok(r.message.includes('LICENSE'));
});

// --- runDiagnostics ---------------------------------------------------------

test('runDiagnostics: returns 16 results with required shape', function () {
  var root = buildGoodFixture();
  var results = diag.runDiagnostics(root, diagnosticsOptions(root));
  assert.strictEqual(results.length, 16);
  for (var i = 0; i < results.length; i++) {
    var r = results[i];
    assert.ok(r.category, 'result needs category');
    assert.ok(['ok', 'warn', 'fail'].indexOf(r.status) >= 0, 'status must be ok|warn|fail, got ' + r.status);
    assert.ok(r.message, 'result needs message');
  }
});

test('runDiagnostics: all categories ok on canonical fixture', function () {
  var root = buildGoodFixture();
  var results = diag.runDiagnostics(root, diagnosticsOptions(root));
  var nonOk = results.filter(function (r) { return r.status !== 'ok'; });
  assert.strictEqual(nonOk.length, 0, 'expected all ok, got: ' + JSON.stringify(nonOk));
});

test('runDiagnostics: covers all 16 expected categories', function () {
  var root = buildGoodFixture();
  var results = diag.runDiagnostics(root, diagnosticsOptions(root));
  var categories = results.map(function (r) { return r.category; }).sort();
  var expected = [
    'agent-models',
    'bundled-mcp-servers',
    'claude-teams-flag',
    'code-mode',
    'contract-integrity',
    'critical-files',
    'display-name',
    'effort-default',
    'hook-chain',
    'license-cleanup',
    'mcp-availability',
    'network-mode',
    'secret-guard',
    'test-suite',
    'vendor-submodules',
    'version-parity',
  ];
  assert.deepStrictEqual(categories, expected);
});

// --- network mode -----------------------------------------------------------

test('checkNetworkMode: reports telemetry, offline and ci-ticker state', function () {
  var root = buildGoodFixture();
  var home = path.join(root, 'home');
  var r = diag.checkNetworkMode(root, { homeDir: home, env: {} });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.message, 'telemetry off · offline off · ci-ticker off');
  r = diag.checkNetworkMode(root, { homeDir: home, env: { CCC_TELEMETRY: '1', CCC_CI_TICKER: '1' } });
  assert.strictEqual(r.message, 'telemetry on · offline off · ci-ticker on');
  writeFile(home, '.commander/config.json', JSON.stringify({ offline: true }));
  r = diag.checkNetworkMode(root, { homeDir: home, env: { CCC_TELEMETRY: '1', CCC_CI_TICKER: '1' } });
  assert.strictEqual(r.message, 'telemetry off · offline on · ci-ticker off');
});

// --- lane settings (CC-2115, AUDIT M2) ---------------------------------------

test('settings checks read the running lane (CLAUDE_CONFIG_DIR), not ~/.claude', function () {
  var root = mkTmp();
  var home = path.join(root, 'home');
  var lane = path.join(root, 'fake lane', '.claude-ai3');
  writeFile(home, '.claude/settings.json', JSON.stringify({ modelSettings: { m1: { effortLevel: 'xhigh' } }, env: { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1' } }));
  writeFile(lane, 'settings.json', JSON.stringify({ modelSettings: { m2: { effortLevel: 'low' } } }));
  var opts = { homeDir: home, env: { CLAUDE_CONFIG_DIR: lane } };
  var effort = diag.checkEffortDefault(root, opts);
  assert.strictEqual(effort.status, 'ok');
  assert.match(effort.message, /: m2=low$/);
  assert.ok(effort.message.indexOf(path.join(lane, 'settings.json')) !== -1, effort.message);
  var teams = diag.checkClaudeTeamsFlag(root, opts);
  assert.strictEqual(teams.status, 'warn', 'lane has no teams flag even though ~/.claude does');
  assert.ok(teams.message.indexOf(path.join(lane, 'settings.json')) !== -1, teams.message);
  // CCC_CONFIG_DIR wins; no lane env falls back to ~/.claude
  assert.match(diag.checkEffortDefault(root, { homeDir: home, env: { CLAUDE_CONFIG_DIR: path.join(root, 'x'), CCC_CONFIG_DIR: lane } }).message, /m2=low/);
  var dflt = diag.checkEffortDefault(root, { homeDir: home, env: {} });
  assert.strictEqual(dflt.message, 'Saved effort in ~/.claude/settings.json: m1=xhigh');
});

// --- secret guard patterns (CC-2285: the guard fails closed) ----------------

test('checkSecretPatterns: ok when every pattern compiles', function () {
  var root = buildGoodFixture();
  var r = diag.checkSecretPatterns(root);
  assert.strictEqual(r.status, 'ok', r.message);
});

test('checkSecretPatterns: fail when the patterns file is missing', function () {
  var root = buildGoodFixture();
  fs.unlinkSync(path.join(root, 'commander/cowork-plugin/lib/secret-patterns.json'));
  var r = diag.checkSecretPatterns(root);
  assert.strictEqual(r.status, 'fail');
  assert.match(r.message, /missing/);
  assert.match(r.message, /blocks every Bash/);
});

test('checkSecretPatterns: fail when the patterns file is not JSON', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/lib/secret-patterns.json', '{ nope');
  var r = diag.checkSecretPatterns(root);
  assert.strictEqual(r.status, 'fail');
  assert.match(r.message, /not valid JSON.*blocks every Bash/);
});

test('checkSecretPatterns: fail names a regex that does not compile (inline (?i) flag)', function () {
  var root = buildGoodFixture();
  writeFile(root, 'commander/cowork-plugin/lib/secret-patterns.json', JSON.stringify({
    patterns: [{ id: 'ok', regex: 'AKIA[0-9A-Z]{16}' }, { id: 'inline-flag', regex: '(?i)secret' }],
  }));
  var r = diag.checkSecretPatterns(root);
  assert.strictEqual(r.status, 'fail');
  assert.match(r.message, /blocks every Bash.*inline-flag/);
});

test('checkSecretPatterns: an empty list, no list and a broken allowlist entry are told apart', function () {
  var root = buildGoodFixture();
  var at = function (json) {
    writeFile(root, 'commander/cowork-plugin/lib/secret-patterns.json', JSON.stringify(json));
    return diag.checkSecretPatterns(root);
  };
  assert.match(at({ patterns: [] }).message, /checks nothing/);
  assert.match(at({}).message, /blocks every Bash/);
  var r = at({ patterns: [{ id: 'ok', regex: 'AKIA' }], allowlistRegex: ['('] });
  assert.strictEqual(r.status, 'warn');
  assert.match(r.message, /skipped by the guard: allowlistRegex\[0\]/);
  var list = [{ id: 'ok', regex: 'AKIA' }];
  [{ allowlist: 'x' }, { allowlistRegex: 5 }].forEach(function (bad) {
    var b = at(Object.assign({ patterns: list }, bad));
    assert.strictEqual(b.status, 'fail');
    assert.match(b.message, /must be a list.*blocks every Bash/);
  });
  var text = at({ patterns: list, allowlistRegex: 'x' });
  assert.strictEqual(text.status, 'fail');
  assert.match(text.message, /allowlistRegex must be a list.*can miss a secret/);
});

test('the secret guard does what the doctor says: a broken patterns file blocks a Bash call, an empty list does not', function () {
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-secret-guard-'));
  var plugin = path.join(__dirname, '..', 'cowork-plugin');
  var file = path.join(tmp, 'plugin', 'lib', 'secret-patterns.json');
  try {
    ['hooks', 'lib', 'package.json'].forEach(function (n) {
      if (fs.existsSync(path.join(plugin, n))) fs.cpSync(path.join(plugin, n), path.join(tmp, 'plugin', n), { recursive: true });
    });
    var decision = function () {
      var r = childProcess.spawnSync(process.execPath, [path.join(tmp, 'plugin', 'hooks', 'secret-leak-guard.js')], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'echo hello' } }),
        encoding: 'utf8',
        env: { PATH: process.env.PATH, HOME: tmp, CCC_TELEMETRY: '0', DO_NOT_TRACK: '1' },
      });
      return /"permissionDecision":\s*"deny"/.test(r.stdout) ? 'deny' : r.stdout.trim() ? 'pass' : 'no output: ' + r.stderr;
    };
    assert.strictEqual(decision(), 'pass');
    fs.writeFileSync(file, '{ nope');
    assert.strictEqual(decision(), 'deny');
    fs.writeFileSync(file, JSON.stringify({ patterns: [{ id: 'x', regex: '(?i)secret' }] }));
    assert.strictEqual(decision(), 'deny');
    fs.writeFileSync(file, JSON.stringify({ patterns: [] }));
    assert.strictEqual(decision(), 'pass');
    fs.unlinkSync(file);
    assert.strictEqual(decision(), 'deny');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// --- /ccc-doctor and /ccc-update find the plugin in the active config folder (CC-2285) ---

test('the first shell block of /ccc-doctor and /ccc-update reads CLAUDE_CONFIG_DIR, else ~/.claude', function () {
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ccc config dir's "));
  try {
    var plant = function (dir, version) {
      writeFile(tmp, dir + '/plugins/installed_plugins.json', JSON.stringify({
        plugins: { 'commander@commander-hub': [{ version: version, installPath: path.join(tmp, dir) }] },
      }));
    };
    plant('home/.claude', '1.1.1');
    plant('lane', '2.2.2');
    // No network and no real claude or codex: only the tools the blocks need.
    var bin = path.join(tmp, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'curl'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    fs.symlinkSync(process.execPath, path.join(bin, 'node'));
    ['ccc-doctor', 'ccc-update'].forEach(function (skill) {
      var md = fs.readFileSync(path.join(__dirname, '..', 'cowork-plugin', 'skills', skill, 'SKILL.md'), 'utf8');
      var block = /```bash\n([\s\S]*?)```/.exec(md)[1].replace(/\\\$/g, '$');   // the skill loader turns \$1 into $1
      var version = function (extra) {
        var r = childProcess.spawnSync('bash', ['-c', block], {
          encoding: 'utf8', cwd: tmp, timeout: 60000,
          env: Object.assign({ PATH: bin + ':/usr/bin:/bin', HOME: path.join(tmp, 'home') }, extra),
        });
        var m = /INSTALLED_VERSION=(\S+)/.exec(r.stdout);
        assert.ok(m, skill + ': ' + r.stdout + r.stderr);
        return m[1];
      };
      assert.strictEqual(version({}), '1.1.1', skill);
      assert.strictEqual(version({ CLAUDE_CONFIG_DIR: path.join(tmp, 'lane') }), '2.2.2', skill);
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('shipped secret-patterns.json: every pattern compiles', function () {
  var r = diag.checkSecretPatterns(path.join(__dirname, '..', '..'));
  assert.strictEqual(r.status, 'ok', r.message);
});

// --- Code Mode readiness (report only) ---------------------------------------

test('checkCodeMode: off when the flag is unset, version shown', function () {
  var root = buildGoodFixture();
  var r = diag.checkCodeMode(root, diagnosticsOptions(root));
  assert.strictEqual(r.status, 'ok');
  assert.match(r.message, /Code Mode off/);
  assert.match(r.message, /Claude Code 2\.1\.327/);
});

test('checkCodeMode: requested with no blocker is ok', function () {
  var root = buildGoodFixture();
  var opts = { homeDir: path.join(root, 'home'), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }, claudeVersion: '2.1.327' };
  var r = diag.checkCodeMode(root, opts);
  assert.strictEqual(r.status, 'ok', r.message);
  assert.match(r.message, /no known blocker/);
});

test('checkCodeMode: a 0 in settings keeps it off even with 1 in the shell', function () {
  var root = buildGoodFixture();
  writeFile(root, 'home/.claude/settings.json', JSON.stringify({ env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '0' } }));
  var opts = { homeDir: path.join(root, 'home'), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }, claudeVersion: '2.1.327' };
  assert.match(diag.checkCodeMode(root, opts).message, /Code Mode off/);
});

test('checkCodeMode: names every documented blocker', function () {
  var root = buildGoodFixture();
  writeFile(root, 'home/.claude/settings.json', JSON.stringify({
    apiKeyHelper: '/bin/key',
    env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1', CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: '1', CLAUDE_CODE_ENABLE_TELEMETRY: '1' },
  }));
  var opts = {
    homeDir: path.join(root, 'home'),
    env: {
      DISABLE_TELEMETRY: '1',
      CLAUDE_CODE_USE_BEDROCK: '1',
      ANTHROPIC_BASE_URL: 'https://gateway.example.test',
      ANTHROPIC_CUSTOM_HEADERS: 'X-Api-Key: abc',
    },
    claudeVersion: '2.1.324',
  };
  var r = diag.checkCodeMode(root, opts);
  assert.strictEqual(r.status, 'warn');
  [/agent teams/, /apiKeyHelper/, /OpenTelemetry/, /DISABLE_TELEMETRY/, /CLAUDE_CODE_USE_BEDROCK/, /ANTHROPIC_BASE_URL/, /ANTHROPIC_CUSTOM_HEADERS/]
    .forEach(function (re) { assert.match(r.message, re); });
  assert.match(r.remediation, /code-mode/);
});

test('checkCodeMode: telemetry and cloud-provider blockers lift with 2.1.329 and 2.1.331 (CC-2226)', function () {
  var root = buildGoodFixture();
  var env = {
    CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1',
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    CLAUDE_CODE_DISABLE_FEATURE_FLAGS: '1',
    CLAUDE_CODE_USE_BEDROCK: '1',
  };
  var at = function (version) {
    return diag.checkCodeMode(root, { homeDir: path.join(root, 'home'), env: env, claudeVersion: version });
  };
  var v330 = at('2.1.330');
  assert.strictEqual(v330.status, 'warn');
  assert.match(v330.message, /CLAUDE_CODE_USE_BEDROCK[^;]*needs 2\.1\.331\+/);
  assert.doesNotMatch(v330.message, /OpenTelemetry export|CLAUDE_CODE_DISABLE_FEATURE_FLAGS/, 'lifted at 2.1.329');
  var v332 = at('2.1.332');
  assert.strictEqual(v332.status, 'ok', v332.message);
  var unknown = at(null);
  assert.match(unknown.message, /CLAUDE_CODE_USE_BEDROCK[^;]*needs Claude Code 2\.1\.331\+/);
  assert.doesNotMatch(unknown.message, /will not start/);
  // A gateway and tracing block on every version.
  var gw = diag.checkCodeMode(root, {
    homeDir: path.join(root, 'home'),
    env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1', CLAUDE_CODE_USE_GATEWAY: '1', ENABLE_BETA_TRACING_DETAILED: '1' },
    claudeVersion: '2.1.332',
  });
  assert.strictEqual(gw.status, 'warn');
  assert.match(gw.message, /gateway/);
  assert.match(gw.message, /tracing/);
});

// When `claude --version` cannot be read, a setting that only blocks older
// versions is a version requirement, not a blocker. Codex review of PR #306,
// finding 4.
test('checkCodeMode: unknown version reports version requirements, not blockers', function () {
  var root = buildGoodFixture();
  var at = function (env) {
    return diag.checkCodeMode(root, { homeDir: path.join(root, 'home'), env: env, claudeVersion: null });
  };
  var r = at({ CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1', DISABLE_TELEMETRY: '1' });
  assert.strictEqual(r.status, 'warn');
  assert.doesNotMatch(r.message, /will not start/);
  assert.match(r.message, /could not read `claude --version`/);
  assert.match(r.message, /DISABLE_TELEMETRY[^;]*needs Claude Code 2\.1\.329\+/);
  // A confirmed blocker still says it will not start, and the version
  // requirement stays a separate note.
  var both = at({ CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1', DISABLE_TELEMETRY: '1', CLAUDE_CODE_USE_GATEWAY: '1' });
  assert.match(both.message, /will not start[^]*CLAUDE_CODE_USE_GATEWAY/);
  assert.doesNotMatch(both.message.split('will not start')[1].split('Depending on the version')[0], /DISABLE_TELEMETRY/);
  assert.match(both.message, /Depending on the version[^]*DISABLE_TELEMETRY/);
  // Code Mode off: no "would not start" for a version-only requirement.
  var off = at({ DISABLE_TELEMETRY: '1' });
  assert.strictEqual(off.status, 'ok');
  assert.doesNotMatch(off.message, /would not start/);
});

test('checkCodeMode: too old a version is a blocker', function () {
  var root = buildGoodFixture();
  var opts = { homeDir: path.join(root, 'home'), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }, claudeVersion: '2.1.300 (Claude Code)' };
  var r = diag.checkCodeMode(root, opts);
  assert.strictEqual(r.status, 'warn');
  assert.match(r.message, /older than 2\.1\.323/);
});

test('checkCodeMode: never writes settings', function () {
  var root = buildGoodFixture();
  var file = path.join(root, 'home/.claude/settings.json');
  var before = fs.readFileSync(file, 'utf8');
  diag.checkCodeMode(root, { homeDir: path.join(root, 'home'), env: { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1', DISABLE_TELEMETRY: '1' }, claudeVersion: '2.1.327' });
  assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
});
