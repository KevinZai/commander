'use strict';

var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', '..');

var MCP_JSON = path.join(ROOT, 'commander', 'cowork-plugin', '.mcp.json');
var PLUGIN_JSON = path.join(ROOT, 'commander', 'cowork-plugin', '.claude-plugin', 'plugin.json');
var MARKETPLACE_JSON = path.join(ROOT, '.claude-plugin', 'marketplace.json');

// ─── .mcp.json ────────────────────────────────────────────────────────────────

test('.mcp.json parses as valid JSON', function() {
  var raw = fs.readFileSync(MCP_JSON, 'utf8');
  // JSON.parse throws on invalid input
  JSON.parse(raw);
});

test('.mcp.json has top-level mcpServers object', function() {
  var json = JSON.parse(fs.readFileSync(MCP_JSON, 'utf8'));
  assert.ok(json.mcpServers, '.mcp.json must have "mcpServers" key');
  assert.strictEqual(typeof json.mcpServers, 'object', '"mcpServers" must be an object');
  assert.ok(!Array.isArray(json.mcpServers), '"mcpServers" must be a plain object, not an array');
});

test('.mcp.json each server entry has command, url, or type field', function() {
  var json = JSON.parse(fs.readFileSync(MCP_JSON, 'utf8'));
  var servers = json.mcpServers;
  Object.keys(servers).forEach(function(name) {
    var entry = servers[name];
    assert.ok(entry && typeof entry === 'object', 'Server entry "' + name + '" must be an object');

    var hasCommand = typeof entry.command === 'string';
    var hasUrl = typeof entry.url === 'string';
    var hasType = typeof entry.type === 'string';

    assert.ok(
      hasCommand || hasUrl || hasType,
      'Server "' + name + '" must have at least one of: command, url, type'
    );
  });
});

test('.mcp.json type values are valid transport types when present', function() {
  var json = JSON.parse(fs.readFileSync(MCP_JSON, 'utf8'));
  var validTypes = ['stdio', 'http', 'sse'];
  var servers = json.mcpServers;
  Object.keys(servers).forEach(function(name) {
    var entry = servers[name];
    if (entry.type !== undefined) {
      assert.ok(
        validTypes.indexOf(entry.type) !== -1,
        'Server "' + name + '" has invalid type "' + entry.type +
        '". Valid types: ' + validTypes.join(', ')
      );
    }
  });
});

test('.mcp.json env fields are plain objects when present', function() {
  var json = JSON.parse(fs.readFileSync(MCP_JSON, 'utf8'));
  var servers = json.mcpServers;
  Object.keys(servers).forEach(function(name) {
    var entry = servers[name];
    if (entry.env !== undefined) {
      assert.ok(
        typeof entry.env === 'object' && !Array.isArray(entry.env),
        'Server "' + name + '" env field must be a plain object, got ' + typeof entry.env
      );
    }
  });
});

// ─── plugin.json ─────────────────────────────────────────────────────────────

test('plugin.json parses as valid JSON', function() {
  var raw = fs.readFileSync(PLUGIN_JSON, 'utf8');
  JSON.parse(raw);
});

test('plugin.json has required field: name', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  assert.ok(json.name && json.name.length > 0, 'plugin.json must have non-empty "name"');
});

test('plugin.json has required field: version', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  assert.ok(json.version && json.version.length > 0, 'plugin.json must have non-empty "version"');
  // Version must look like semver (permissive: N.N.N with optional pre-release)
  assert.ok(
    /^\d+\.\d+\.\d+/.test(json.version),
    'plugin.json version must start with X.Y.Z semver format, got: ' + json.version
  );
});

test('plugin.json has required field: description', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  assert.ok(json.description && json.description.length > 0, 'plugin.json must have non-empty "description"');
});

// Cowork's plugin upload and GitHub marketplace sync reject both of these.
test('plugin.json description is at most 500 characters (Cowork limit)', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  assert.ok(json.description.length <= 500, 'description is ' + json.description.length + ' chars, Cowork allows 500');
});

test('cowork-plugin package holds exactly one plugin.json (Cowork limit)', function() {
  var pluginRoot = path.join(ROOT, 'commander', 'cowork-plugin');
  var found = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function(entry) {
      if (entry.name === 'node_modules') return;
      var full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'plugin.json') found.push(path.relative(pluginRoot, full));
    });
  })(pluginRoot);
  assert.deepStrictEqual(found, [path.join('.claude-plugin', 'plugin.json')]);
});

test('plugin.json has required field: author', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  assert.ok(json.author, 'plugin.json must have an "author" field');
  assert.ok(
    (typeof json.author === 'string' && json.author.length > 0) ||
    (typeof json.author === 'object' && json.author.name),
    'plugin.json author must be a non-empty string or an object with "name"'
  );
});

// CC-2233: the directory listing shows the manifest `icon`, a path to an image inside the plugin.
test('plugin.json icon points at a PNG inside the plugin', function() {
  var json = JSON.parse(fs.readFileSync(PLUGIN_JSON, 'utf8'));
  var pluginRoot = path.join(ROOT, 'commander', 'cowork-plugin');
  assert.strictEqual(typeof json.icon, 'string', 'plugin.json must have an "icon" path');
  var file = path.resolve(pluginRoot, json.icon);
  assert.ok(file.startsWith(pluginRoot + path.sep), 'icon stays inside the plugin');
  var head = fs.readFileSync(file).subarray(0, 8);
  assert.deepStrictEqual(Array.from(head), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'icon is a PNG file');
});

// ─── marketplace.json ─────────────────────────────────────────────────────────

test('marketplace.json parses as valid JSON', function() {
  var raw = fs.readFileSync(MARKETPLACE_JSON, 'utf8');
  JSON.parse(raw);
});

test('marketplace.json has required field: name', function() {
  var json = JSON.parse(fs.readFileSync(MARKETPLACE_JSON, 'utf8'));
  assert.ok(json.name && json.name.length > 0, 'marketplace.json must have non-empty "name"');
});

test('marketplace.json has required field: owner', function() {
  var json = JSON.parse(fs.readFileSync(MARKETPLACE_JSON, 'utf8'));
  assert.ok(json.owner, 'marketplace.json must have an "owner" field');
});

test('marketplace.json has plugins array', function() {
  var json = JSON.parse(fs.readFileSync(MARKETPLACE_JSON, 'utf8'));
  assert.ok(Array.isArray(json.plugins), 'marketplace.json must have a "plugins" array');
  assert.ok(json.plugins.length > 0, 'marketplace.json plugins array must not be empty');
});

test('marketplace.json plugins each have name, description, version', function() {
  var json = JSON.parse(fs.readFileSync(MARKETPLACE_JSON, 'utf8'));
  json.plugins.forEach(function(plugin, idx) {
    assert.ok(
      plugin.name && plugin.name.length > 0,
      'marketplace.json plugins[' + idx + '] must have non-empty "name"'
    );
    assert.ok(
      plugin.description && plugin.description.length > 0,
      'marketplace.json plugins[' + idx + '] ("' + plugin.name + '") must have non-empty "description"'
    );
    assert.ok(
      plugin.version && plugin.version.length > 0,
      'marketplace.json plugins[' + idx + '] ("' + plugin.name + '") must have non-empty "version"'
    );
  });
});
