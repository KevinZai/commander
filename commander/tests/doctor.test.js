'use strict';

var test = require('node:test');
var assert = require('node:assert');
var path = require('path');
var childProcess = require('child_process');
var os = require('os');
var fs = require('fs');

var doctor = require('../doctor');

// runAuthChecks() asks `op whoami`: use a stand-in, never the developer's own 1Password.
var standIn = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-no-op-'));
fs.writeFileSync(path.join(standIn, 'op'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
process.env.PATH = standIn + path.delimiter + process.env.PATH;
test.after(function() { fs.rmSync(standIn, { recursive: true, force: true }); });

test('doctor.runAuthChecks returns expected structure', function() {
  var result = doctor.runAuthChecks();
  assert.ok(result.checks, 'Should have checks array');
  assert.ok(Array.isArray(result.checks), 'Checks should be array');
  assert.ok(result.summary, 'Should have summary');
  assert.ok(typeof result.summary.ok === 'number', 'Summary.ok should be number');
  assert.ok(typeof result.summary.warn === 'number', 'Summary.warn should be number');
  assert.ok(typeof result.summary.fail === 'number', 'Summary.fail should be number');
});

test('doctor.runAuthChecks returns 7 checks', function() {
  var result = doctor.runAuthChecks();
  assert.strictEqual(result.checks.length, 7, 'Should have 7 auth checks');
});

test('doctor.runAuthChecks check objects have required fields', function() {
  var result = doctor.runAuthChecks();
  for (var c of result.checks) {
    assert.ok(c.label, 'Check should have label');
    assert.ok(c.message, 'Check should have message: ' + c.label);
    assert.ok(['true', 'false', 'warn'].includes(String(c.ok)), 'ok should be boolean or "warn": ' + c.label);
  }
});

test('doctor.checkEnvAbsent returns ok when var not set', function() {
  // Use a definitely-not-set var
  delete process.env.__CCC_TEST_VAR_XYZ;
  var result = doctor.checkEnvAbsent('__CCC_TEST_VAR_XYZ', 'test');
  assert.strictEqual(result.ok, true, 'Should be ok when var not set');
});

test('doctor.checkEnvAbsent returns fail when var is set', function() {
  process.env.__CCC_TEST_VAR_XYZ = 'test-value';
  var result = doctor.checkEnvAbsent('__CCC_TEST_VAR_XYZ', 'test reason');
  delete process.env.__CCC_TEST_VAR_XYZ;
  assert.strictEqual(result.ok, false, 'Should fail when var is set');
  assert.ok(result.hint, 'Should have remediation hint');
});

test('doctor.checkManagedByHost warns when set', function() {
  process.env.MANAGED_BY_HOST = 'openclaw';
  var result = doctor.checkManagedByHost();
  delete process.env.MANAGED_BY_HOST;
  assert.strictEqual(result.ok, 'warn', 'Should warn when MANAGED_BY_HOST is set');
});

test('doctor.checkManagedByHost ok when not set', function() {
  delete process.env.MANAGED_BY_HOST;
  var result = doctor.checkManagedByHost();
  assert.strictEqual(result.ok, true, 'Should be ok when MANAGED_BY_HOST is not set');
});

test('doctor.printAuthReport does not throw', function() {
  var result = doctor.runAuthChecks();
  // Capture stdout to avoid polluting test output
  var oldWrite = process.stdout.write.bind(process.stdout);
  var captured = '';
  process.stdout.write = function(s) { captured += s; return true; };
  try {
    doctor.printAuthReport(result);
  } finally {
    process.stdout.write = oldWrite;
  }
  assert.ok(captured.includes('Summary:'), 'Report should include Summary');
  assert.ok(captured.includes('ccc doctor --auth'), 'Report should include command name');
});

test('doctor.runFullStackChecks returns diagnostics without throwing', function() {
  var root = path.join(__dirname, '..', '..');
  var result = doctor.runFullStackChecks(root);
  assert.ok(Array.isArray(result.checks), 'Should have full-stack checks array');
  assert.ok(result.checks.length >= 13, 'Should include expanded diagnostics');
  assert.ok(result.summary, 'Should have summary');
  assert.ok(result.checks.some(function(c) { return c.category === 'contract-integrity'; }), 'Should include contract integrity');
  assert.ok(result.checks.some(function(c) { return c.category === 'vendor-submodules'; }), 'Should include vendor submodules');
  assert.ok(result.checks.some(function(c) { return c.category === 'bundled-mcp-servers'; }), 'Should include bundled MCP servers');
});

test('doctor.printFullStackReport does not throw for doctor or tuneup', function() {
  var root = path.join(__dirname, '..', '..');
  var result = doctor.runFullStackChecks(root);
  var oldWrite = process.stdout.write.bind(process.stdout);
  var captured = '';
  process.stdout.write = function(s) { captured += s; return true; };
  try {
    doctor.printFullStackReport(result, { title: 'ccc --doctor' });
    doctor.printFullStackReport(result, { title: 'ccc --tuneup', tuneup: true });
  } finally {
    process.stdout.write = oldWrite;
  }
  assert.ok(captured.includes('ccc --doctor'), 'Report should include doctor title');
  assert.ok(captured.includes('ccc --tuneup'), 'Report should include tuneup title');
  assert.ok(captured.includes('Summary:'), 'Report should include Summary');
});

test('doctor.checkOpCli: signed in only when `op whoami` works (CC-2285)', function() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-op-'));
  var oldPath = process.env.PATH;
  var op = function(script) { fs.writeFileSync(path.join(dir, 'op'), '#!/bin/sh\n' + script, { mode: 0o755 }); };
  process.env.PATH = dir + ':/usr/bin:/bin';
  try {
    op('[ "$1" = --version ] && echo 2.99.0 && exit 0\nexit 1\n');
    var out = doctor.checkOpCli();
    assert.strictEqual(out.ok, 'warn');
    assert.match(out.message, /2\.99\.0.*no sign-in/);
    op('[ "$1" = --version ] && echo 2.99.0\nexit 0\n');
    var signedIn = doctor.checkOpCli();
    assert.strictEqual(signedIn.ok, true);
    assert.match(signedIn.message, /signed in/);
    op('[ "$1" = --version ] && echo 2.99.0 && exit 0\ntrap "" TERM\nsleep 20\n');
    var started = Date.now();
    var hung = doctor.checkOpCli(300);
    assert.strictEqual(hung.ok, 'warn');
    assert.match(hung.message, /gave no answer in time/);
    assert.ok(Date.now() - started < 10000, 'an op that ignores SIGTERM is not waited for');
    op('exit 127\n');
    assert.strictEqual(doctor.checkOpCli().ok, false);
  } finally {
    process.env.PATH = oldPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ccc doctor --auth runs the auth checks and names no --fix option (CC-2285)', function() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-auth-'));
  var value = require('crypto').randomBytes(12).toString('hex');
  try {
    fs.writeFileSync(path.join(dir, 'op'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    [['doctor', '--auth'], ['--doctor', '--auth']].forEach(function(args) {
      var r = childProcess.spawnSync(process.execPath, [path.join(__dirname, '..', '..', 'bin', 'kc.js')].concat(args), {
        encoding: 'utf8', timeout: 60000,
        env: { PATH: dir + ':/usr/bin:/bin', HOME: dir, OPENAI_API_KEY: value },
      });
      assert.match(r.stdout, /ccc doctor --auth/, args.join(' ') + r.stderr);
      assert.match(r.stdout, /OPENAI_API_KEY: Found in environment/);
      assert.doesNotMatch(r.stdout, /--fix/);
      assert.ok(!r.stdout.includes(value), 'the key itself is never printed');
      assert.strictEqual(r.status, 1);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
