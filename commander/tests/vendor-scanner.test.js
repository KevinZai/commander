'use strict';

var test = require('node:test');
var assert = require('node:assert');
var path = require('path');
var fs = require('fs');

var vendorScanner = require('../vendor-scanner');

// ─── scanVendorDir ───────────────────────────────────────────

test('scanVendorDir returns an array', function() {
  var result = vendorScanner.scanVendorDir();
  assert.ok(Array.isArray(result), 'Expected array, got ' + typeof result);
});

test('scanVendorDir finds vendor packages with expected fields', function() {
  var result = vendorScanner.scanVendorDir();
  if (result.length === 0) return; // no vendor dir in CI
  var pkg = result[0];
  assert.ok(typeof pkg.name === 'string', 'Package should have name');
  assert.ok(typeof pkg.path === 'string', 'Package should have path');
  assert.ok(typeof pkg.hasSkills === 'boolean', 'Package should have hasSkills boolean');
  assert.ok(typeof pkg.hasCommands === 'boolean', 'Package should have hasCommands boolean');
  assert.ok(typeof pkg.hasHooks === 'boolean', 'Package should have hasHooks boolean');
  assert.ok(typeof pkg.hasAgents === 'boolean', 'Package should have hasAgents boolean');
  assert.ok(Array.isArray(pkg.skills), 'Package should have skills array');
});

// ─── detectSkills ────────────────────────────────────────────

test('detectSkills finds SKILL.md files in vendor packages', function() {
  var vendorDir = vendorScanner.VENDOR_DIR;
  if (!fs.existsSync(vendorDir)) return;
  // Test with a known vendor that has skills
  var gstackPath = path.join(vendorDir, 'gstack');
  if (!fs.existsSync(gstackPath)) return;
  // Uninitialized submodule (e.g. git worktree) — dir exists but is empty; skip
  if (fs.readdirSync(gstackPath).length === 0) return;
  var skills = vendorScanner.detectSkills(gstackPath);
  assert.ok(skills.length > 0, 'gstack should have skills, got ' + skills.length);
  var names = skills.map(function(s) { return s.name; });
  assert.ok(names.indexOf('office-hours') !== -1, 'gstack should contain office-hours skill');
});

// plugins.js offers these names as slash commands, so each must be a skill the pinned gstack still ships. Compare the
// frontmatter name, not the folder: gstack's ship/ folder installs as /gstack-ship.
test('every gstack skill in KNOWN_PACKAGES exists in the pinned vendor folder', function(t) {
  var gstackPath = path.join(vendorScanner.VENDOR_DIR, 'gstack');
  if (!fs.existsSync(gstackPath) || fs.readdirSync(gstackPath).filter(function(f) { return f !== '.git'; }).length === 0) {
    t.skip('vendor/gstack is not checked out');
    return;
  }
  var shipped = vendorScanner.detectSkills(gstackPath).map(function(s) {
    var m = /^name:\s*["']?([^"'\s]+)/m.exec(fs.readFileSync(s.path, 'utf8'));
    return m ? m[1] : s.name;
  });
  var listed = Object.keys(require('../plugins').KNOWN_PACKAGES.gstack.skills);
  assert.ok(listed.length > 0, 'KNOWN_PACKAGES.gstack should list skills');
  assert.deepStrictEqual(listed.filter(function(name) { return shipped.indexOf(name) === -1; }), [],
    'listed in commander/plugins.js but missing from vendor/gstack');
});

test('detectSkills handles non-existent path gracefully', function() {
  var skills = vendorScanner.detectSkills('/nonexistent/path/foo');
  assert.ok(Array.isArray(skills), 'Should return array');
  assert.strictEqual(skills.length, 0, 'Should return empty array for missing path');
});

test('detectSkills finds .claude/skills pattern', function() {
  var vendorDir = vendorScanner.VENDOR_DIR;
  if (!fs.existsSync(vendorDir)) return;
  var vendorPath = path.join(vendorDir, 'claude-code-best-practice');
  if (!fs.existsSync(vendorPath)) return;
  // Uninitialized submodule (e.g. git worktree) — dir exists but is empty; skip
  if (fs.readdirSync(vendorPath).length === 0) return;
  var skills = vendorScanner.detectSkills(vendorPath);
  assert.ok(skills.length > 0, 'claude-code-best-practice should have .claude/skills, got ' + skills.length);
});

// ─── buildCapabilityIndex ────────────────────────────────────

test('buildCapabilityIndex maps to all 8 phases', function() {
  var packages = vendorScanner.scanVendorDir();
  var index = vendorScanner.buildCapabilityIndex(packages);
  var phases = ['clarify', 'decide', 'plan', 'execute', 'review', 'test', 'learn', 'ship'];
  phases.forEach(function(phase) {
    assert.ok(Array.isArray(index[phase]), 'Index should have phase: ' + phase);
  });
});

test('buildCapabilityIndex returns entries with vendor and skill fields', function() {
  var packages = vendorScanner.scanVendorDir();
  var index = vendorScanner.buildCapabilityIndex(packages);
  // Find any non-empty phase
  var phases = Object.keys(index);
  var found = false;
  phases.forEach(function(phase) {
    if (index[phase].length > 0 && !found) {
      var entry = index[phase][0];
      assert.ok(typeof entry.vendor === 'string', 'Entry should have vendor');
      assert.ok(typeof entry.skill === 'string', 'Entry should have skill');
      found = true;
    }
  });
});

// ─── getCachedIndex ──────────────────────────────────────────

test('getCachedIndex returns object or null', function() {
  var index = vendorScanner.getCachedIndex();
  if (index !== null) {
    assert.ok(typeof index === 'object', 'Index should be object');
    assert.ok(Array.isArray(index.clarify), 'Index should have clarify phase');
  }
});

// ─── mapSkillToPhase heuristic ───────────────────────────────

test('mapSkillToPhase maps tdd to test', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('tdd'), 'test');
  assert.strictEqual(vendorScanner.mapSkillToPhase('rtk-tdd'), 'test');
});

test('mapSkillToPhase maps office-hours to clarify', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('office-hours'), 'clarify');
});

test('mapSkillToPhase maps plan to plan', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('plan'), 'plan');
  assert.strictEqual(vendorScanner.mapSkillToPhase('autoplan'), 'plan');
});

test('mapSkillToPhase maps ship to ship', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('ship'), 'ship');
  assert.strictEqual(vendorScanner.mapSkillToPhase('land-and-deploy'), 'ship');
});

test('mapSkillToPhase maps review to review', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('code-review'), 'review');
  assert.strictEqual(vendorScanner.mapSkillToPhase('review'), 'review');
});

test('mapSkillToPhase maps learn/reflect to learn', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('learn'), 'learn');
  assert.strictEqual(vendorScanner.mapSkillToPhase('continuous-learning'), 'learn');
  assert.strictEqual(vendorScanner.mapSkillToPhase('retro'), 'learn');
});

test('mapSkillToPhase defaults unknown skills to execute', function() {
  assert.strictEqual(vendorScanner.mapSkillToPhase('some-random-tool'), 'execute');
  assert.strictEqual(vendorScanner.mapSkillToPhase('foobar'), 'execute');
});

test('scanVendorDir skips vendor folders that are not registered submodules', function(t) {
  var os = require('os');
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-vendor-scan-'));
  t.after(function() { fs.rmSync(tmp, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(tmp, '.gitmodules'), '[submodule "vendor/kept"]\n\tpath = vendor/kept\n\turl = https://example.test/kept.git\n[submodule "vendor/quoted"]\n\tpath = "vendor/quoted" ; comment\n');
  ['kept', 'quoted', 'retired'].forEach(function(name) {
    fs.mkdirSync(path.join(tmp, 'vendor', name, 'skills', 'x'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'vendor', name, 'skills', 'x', 'SKILL.md'), '# x\n');
  });
  var names = vendorScanner.scanVendorDir(path.join(tmp, 'vendor')).map(function(p) { return p.name; });
  assert.deepStrictEqual(names.sort(), ['kept', 'quoted'], 'a leftover checkout of a removed vendor is ignored');
});
