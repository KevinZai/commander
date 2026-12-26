/* eslint-disable test-quality/no-unscoped-service-test --
   This test runs a shell script with a fake psql; it creates no service client and returns no tenant data. */
'use strict';

// check-migration-005.sh writes to the database it is given, so it must refuse a remote one before it connects. A fake
// psql records every attempt to connect; no database is used. The SQL itself is proved by running that script.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '../apps/mcp-server-cloud/scripts/check-migration-005.sh');
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-005-'));
const calls = path.join(bin, 'calls');
fs.writeFileSync(path.join(bin, 'psql'), '#!/bin/sh\necho called >> "$FAKE_PSQL_CALLS"\nexit 1\n', { mode: 0o755 });

function run(settings) {
  fs.writeFileSync(calls, '');
  const env = { PATH: `${bin}:${process.env.PATH}`, FAKE_PSQL_CALLS: calls, ...settings };
  const result = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' });
  return { status: result.status, stderr: result.stderr, connected: fs.readFileSync(calls, 'utf8') !== '' };
}

test('the migration check refuses anything but a local database before connecting', () => {
  for (const settings of [
    { PGHOST: 'db.example.supabase.co', PGDATABASE: 'postgres' },
    { PGHOST: 'localhost.example.com', PGDATABASE: 'x' },
    { PGHOST: 'localhost,db.example.com', PGDATABASE: 'x' },
    { PGHOST: '/tmp,db.example.com', PGDATABASE: 'x' },
    { PGHOST: 'localhost', PGHOSTADDR: '203.0.113.5', PGDATABASE: 'x' },
    { PGSERVICE: 'prod', PGDATABASE: 'x' },
    { PGHOST: 'localhost', PGDATABASE: 'postgresql://db.example.com/x' },
    { PGHOST: 'localhost', PGDATABASE: 'host=db.example.com dbname=x' },
    { PGHOST: 'localhost' },
  ]) {
    const { status, stderr, connected } = run(settings);
    assert.equal(status, 2, JSON.stringify(settings));
    assert.match(stderr, /^REFUSED: /, JSON.stringify(settings));
    assert.equal(connected, false, JSON.stringify(settings));
  }
});

test('the migration check connects to a local host or socket, and fails when the database does', () => {
  for (const PGHOST of ['localhost', '127.0.0.1', '::1', '/tmp', '']) {
    const { status, connected } = run({ PGHOST, PGDATABASE: 'x' });
    assert.equal(connected, true, PGHOST);
    assert.notEqual(status, 0, PGHOST);
  }
});

test('the undo is not in the migrations folder', () => {
  const db = path.join(__dirname, '../apps/mcp-server-cloud/src/db');
  assert.deepEqual(fs.readdirSync(path.join(db, 'migrations')).filter((name) => /undo|down|rollback/i.test(name)), []);
  assert.ok(fs.existsSync(path.join(db, 'undo/005_key_version_and_rpc_grants.undo.sql')));
});
