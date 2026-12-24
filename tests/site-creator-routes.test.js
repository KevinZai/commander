'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) =>
  fs.readFileSync(path.join(__dirname, '..', 'site', 'app', 'api', 'creator', name, 'route.ts'), 'utf8');

test('the creator click route reads and logs nothing about the visitor', () => {
  const source = read('click');
  assert.doesNotMatch(source, /x-forwarded-for|x-real-ip|user-agent|referer|headers\.get/i);
  assert.doesNotMatch(source, /console\./);
  assert.match(source, /recorded: false/);
});

test('creator signup is closed by default, before it reads the session', () => {
  const source = read('signup');
  const gate = source.indexOf('process.env.CREATOR_PROGRAM_ENABLED !== "1"');
  assert.ok(gate > 0, 'signup has the gate');
  assert.ok(gate < source.indexOf('await auth()'), 'the gate comes before the session');
  assert.match(source.slice(gate, gate + 200), /status: 503/);
});
