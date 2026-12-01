'use strict';

// CC-2211 (CC-2226): /ccc-settings wrote launchMode but nothing read it, the skill called "simple" the default
// while `ccc` actually starts tmux split mode, and the advertised `ccc --split` flag was not parsed. The choice is
// now one pure function that bin/kc.js uses: flags and environment first, then the saved launchMode, then
// whether stdout is a terminal.

var test = require('node:test');
var assert = require('node:assert');
var fs = require('fs');
var path = require('path');
var launchMode = require('../lib/launch-mode').launchMode;

var tty = { flags: [], env: {}, config: {}, isTTY: true };
function pick(over) { return launchMode(Object.assign({}, tty, over)); }

test('the default in a terminal is split; without a terminal it is simple', function() {
  assert.strictEqual(pick({}), 'split');
  assert.strictEqual(pick({ isTTY: false }), 'simple');
});

test('a saved launchMode of simple is honored; split or an unknown value keeps the default', function() {
  assert.strictEqual(pick({ config: { launchMode: 'simple' } }), 'simple');
  assert.strictEqual(pick({ config: { launchMode: 'split' } }), 'split');
  assert.strictEqual(pick({ config: { launchMode: 'advanced' } }), 'split', 'the old "advanced" label means split');
  assert.strictEqual(pick({ config: null }), 'split');
});

test('flags and the environment win over the saved mode', function() {
  assert.strictEqual(pick({ flags: ['--split'], config: { launchMode: 'simple' } }), 'split');
  assert.strictEqual(pick({ flags: ['--simple'] }), 'simple');
  assert.strictEqual(pick({ env: { CCC_SIMPLE: '1' } }), 'simple');
  assert.strictEqual(pick({ env: { CCC_TMUX_SESSION: 'ccc' }, flags: ['--split'] }), 'simple', 'already inside the split session');
  assert.strictEqual(pick({ flags: ['--split'], isTTY: false }), 'simple', 'no terminal, no tmux');
});

test('bin/kc.js reads launchMode through launchMode() and documents --split', function() {
  var src = fs.readFileSync(path.join(__dirname, '..', '..', 'bin', 'kc.js'), 'utf8');
  assert.match(src, /require\([^)]*'launch-mode'\)\)?\.launchMode\(/);
  assert.match(src, /--split +Tmux split/);
  var skill = fs.readFileSync(path.join(__dirname, '..', 'cowork-plugin', 'skills', 'ccc-settings', 'SKILL.md'), 'utf8');
  assert.doesNotMatch(skill, /simple \(single pane, default\)/);
});
