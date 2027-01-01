'use strict';

// CC-2172 (CC-2226): the directory submission checklist drifted from the repo. It said eight eval cases while
// commander/cowork-plugin/evals/ held 13, named only <config dir>/commander/ as local state although hooks also
// write ${CLAUDE_PLUGIN_DATA} and the mcp_token userConfig value lives in the credential store, left first_result
// out of the telemetry answer, and kept a CHANGELOG todo that was already done.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const DOC = fs.readFileSync(path.join(ROOT, 'docs', 'distribution', 'plugin-directory-submission.md'), 'utf8');

test('the submission checklist states the real eval case count', () => {
  const evalsDir = path.join(ROOT, 'commander', 'cowork-plugin', 'evals');
  const cases = fs.readdirSync(evalsDir)
    .filter((d) => fs.existsSync(path.join(evalsDir, d, 'case.yaml'))).length; // `claude plugin eval` leaves a results/ folder here
  const m = DOC.match(/(\d+) eval cases exist/);
  assert.ok(m, 'the checklist states the eval case count in digits');
  assert.strictEqual(Number(m[1]), cases);
});

test('the data-handling answer names every local store and the first_result event', () => {
  assert.match(DOC, /\$\{CLAUDE_PLUGIN_DATA\}/);
  assert.match(DOC, /first_result/);
  // The listing ships no token setting (CC-2270), so the answer must not describe one.
  assert.match(DOC, /`mcp_url` and `mcp_token` are removed/);
});

test('the answers and the listing README name the same hosts, switches and stored kinds of data', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'commander', 'adapters', 'directory', 'README.md'), 'utf8');
  for (const term of ['mcp.commanderplugin.com', 'commander-mcp.fly.dev', 'CCC_CI_TICKER=1', 'random install id',
    'task titles', 'permission request summaries', 'error messages', 'notification',
    '`ccusage`', 'usage ping', '`"offline": true` in `~/.commander/config.json`', '`python3`', '`/bin/sh`', 'OpenAI']) {
    assert.ok(DOC.includes(term), `submission doc: ${term}`);
    assert.ok(readme.includes(term), `listing README: ${term}`);
  }
});

test('the todo summary drops the CHANGELOG line that already shipped', () => {
  assert.doesNotMatch(DOC, /add a CHANGELOG line for the Code Mode work/);
});
