import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';

import { pathToFileURL } from 'node:url';

import {
  createServer,
  DEFAULT_PORT,
  HOST,
  isEntryPoint,
  startServer,
} from '../../dashboard/server.js';

let tmpRoot;
let sessionsDir;

test.before(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cc-dashboard-test-'));
  sessionsDir = path.join(tmpRoot, 'sessions');
  await fs.mkdir(sessionsDir);
  await fs.writeFile(path.join(sessionsDir, '2026-04-26-new.tmp'), 'new session\n', 'utf8');
  await fs.writeFile(path.join(sessionsDir, '2026-04-25-old.tmp'), 'old session\n', 'utf8');
  await fs.writeFile(path.join(sessionsDir, 'ignore.txt'), 'not a session\n', 'utf8');

  const oldTime = new Date('2026-04-25T12:00:00.000Z');
  const newTime = new Date('2026-04-26T12:00:00.000Z');
  await fs.utimes(path.join(sessionsDir, '2026-04-25-old.tmp'), oldTime, oldTime);
  await fs.utimes(path.join(sessionsDir, '2026-04-26-new.tmp'), newTime, newTime);
});

test.after(async () => {
  if (tmpRoot) {
    await fs.rm(tmpRoot, { force: true, recursive: true });
  }
});

function dispatch(server, url, options = {}) {
  return new Promise((resolve) => {
    const req = new Readable({
      read() {
        this.push(null);
      },
    });
    req.method = options.method || 'GET';
    req.url = url;
    req.headers = {};

    const chunks = [];
    const res = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    });

    res.statusCode = 200;
    res.headers = {};
    res.writeHead = (statusCode, headers) => {
      res.statusCode = statusCode;
      res.headers = headers || {};
      return res;
    };
    res.end = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      resolve({
        body: Buffer.concat(chunks).toString('utf8'),
        headers: res.headers,
        statusCode: res.statusCode,
      });
      return Writable.prototype.end.call(res);
    };

    server.emit('request', req, res);
  });
}

function closeServer(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

test('startServer binds to localhost port 4690', async (t) => {
  const listenCalls = [];

  t.mock.method(http.Server.prototype, 'listen', function listen(port, host) {
    listenCalls.push({ host, port });
    process.nextTick(() => this.emit('listening'));
    return this;
  });

  t.mock.method(http.Server.prototype, 'address', () => ({
    address: HOST,
    family: 'IPv4',
    port: DEFAULT_PORT,
  }));

  const server = await startServer({
    host: HOST,
    port: DEFAULT_PORT,
    sessionsDir,
  });

  assert.deepEqual(listenCalls, [{ host: HOST, port: DEFAULT_PORT }]);
  assert.deepEqual(server.address(), {
    address: HOST,
    family: 'IPv4',
    port: DEFAULT_PORT,
  });
});

test('real HTTP health smoke on localhost when sockets are available', async (t) => {
  let liveServer;

  try {
    liveServer = await startServer({
      host: HOST,
      port: DEFAULT_PORT,
      sessionsDir,
    });
  } catch (error) {
    if (error && error.code === 'EPERM') {
      t.skip('Loopback listen is blocked in this sandbox');
      return;
    }
    throw error;
  }

  try {
    const response = await fetch(`http://${HOST}:${DEFAULT_PORT}/api/health`);
    assert.equal(response.status, 200);

    const body = await response.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.version, '1.3.0');
  } finally {
    await closeServer(liveServer);
  }
});

test('health endpoint returns ok', async () => {
  const server = createServer({ sessionsDir });
  const response = await dispatch(server, '/api/health');
  assert.equal(response.statusCode, 200);

  const body = JSON.parse(response.body);
  assert.equal(body.status, 'ok');
  assert.equal(body.version, '1.3.0');
  assert.equal(typeof body.uptime, 'number');
});

test('sessions endpoint returns tmp files sorted by mtime', async () => {
  const server = createServer({ sessionsDir });
  const response = await dispatch(server, '/api/sessions');
  assert.equal(response.statusCode, 200);

  const body = JSON.parse(response.body);
  assert.deepEqual(
    body.map((session) => session.name),
    ['2026-04-26-new.tmp', '2026-04-25-old.tmp']
  );
  assert.equal(body[0].size, 'new session\n'.length);
  assert.equal(typeof body[0].mtime, 'string');
});

test('session detail returns file content and rejects traversal', async () => {
  const server = createServer({ sessionsDir });
  const detail = await dispatch(server, '/api/sessions/2026-04-26-new.tmp');
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.body, 'new session\n');

  const traversal = await dispatch(server, `/api/sessions/${encodeURIComponent('../secret.tmp')}`);
  assert.equal(traversal.statusCode, 400);
});

test('session detail does not follow a symlink out of the sessions dir (audit #36)', async (t) => {
  const outside = path.join(tmpRoot, 'outside-secret.txt');
  await fs.writeFile(outside, 'top secret\n', 'utf8');
  const link = path.join(sessionsDir, 'linked.tmp');
  try {
    await fs.symlink(outside, link);
  } catch (error) {
    t.skip(`symlinks unavailable: ${error.code}`);
    return;
  }
  try {
    const server = createServer({ sessionsDir });
    const response = await dispatch(server, '/api/sessions/linked.tmp');
    assert.equal(response.statusCode, 404);
    assert.ok(!response.body.includes('top secret'));

    const listing = await dispatch(server, '/api/sessions');
    assert.ok(!JSON.parse(listing.body).some((s) => s.name === 'linked.tmp'), 'symlinks are not listed');
  } finally {
    await fs.rm(link, { force: true });
  }
});

test('session detail rejects a directory named like a session', async () => {
  const dir = path.join(sessionsDir, 'dir.tmp');
  await fs.mkdir(dir);
  try {
    const response = await dispatch(createServer({ sessionsDir }), '/api/sessions/dir.tmp');
    assert.equal(response.statusCode, 404);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('non-GET requests are rejected', async () => {
  const server = createServer({ sessionsDir });
  const response = await dispatch(server, '/api/health', { method: 'POST' });
  assert.equal(response.statusCode, 405);
  assert.equal(response.headers.Allow, 'GET');
});

test('missing sessions directory returns an empty list', async () => {
  const server = createServer({ sessionsDir: path.join(tmpRoot, 'missing') });
  const response = await dispatch(server, '/api/sessions');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), []);
});

// CC-2210 (CC-2226): `node dashboard/server.js` compared import.meta.url (which percent-encodes a space as %20)
// with a raw `file://${argv[1]}`, so from any path with a space the server never started and printed nothing.
test('the entry-point check matches a script path with a space or reached through a symlink', async () => {
  const dir = path.join(tmpRoot, 'dir with space');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'server.js');
  await fs.writeFile(file, '// entry\n', 'utf8');
  const real = await fs.realpath(file);
  const url = pathToFileURL(real).href;
  assert.ok(url.includes('%20'), 'the module URL percent-encodes the space');
  assert.equal(isEntryPoint(url, file), true);
  const link = path.join(tmpRoot, 'linked-server.js');
  await fs.symlink(file, link);
  assert.equal(isEntryPoint(url, link), true, 'a symlinked script path names the same module');
  assert.equal(isEntryPoint(url, path.join(tmpRoot, 'other.js')), false);
  assert.equal(isEntryPoint(url, undefined), false);
});
