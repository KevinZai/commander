import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';

import { pathToFileURL } from 'node:url';

import { clearMissionModelCaches } from '../../dashboard/lib/mission-model.js';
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

async function missionProfiles(t) {
  const home = await fs.mkdtemp(path.join(tmpRoot, 'profiles-'));
  const env = {
    HOME: home,
    CLAUDE_CONFIG_DIR: path.join(home, '.claude-work'),
    CCC_CONFIG_DIR: path.join(home, '.claude-test'),
    PATH: home, // No real ccusage process during a poll.
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.after(clearMissionModelCaches);
  const legacy = path.join(home, '.claude', 'commander');
  const lane = path.join(env.CCC_CONFIG_DIR, 'commander');
  const other = path.join(env.CLAUDE_CONFIG_DIR, 'commander');
  const event = JSON.stringify({ ts: new Date().toISOString(), type: 'delegation', actor: 'legacy' }) + '\n';
  await fs.mkdir(path.join(legacy, 'mission-control'), { recursive: true });
  await fs.writeFile(path.join(legacy, 'mission-control', 'events.jsonl'), event);
  return { legacy, lane, other, event };
}

async function pollMission(server, url = '/api/mission') {
  const response = await dispatch(server, url);
  assert.equal(response.statusCode, 200);
  return JSON.parse(response.body);
}

test('AC-1: generated metrics do not hide legacy activity on subsequent polls', async (t) => {
  const { legacy, lane, other, event } = await missionProfiles(t);
  const server = createServer();
  const actors = async () => (await pollMission(server)).events.map((e) => e.actor);
  assert.deepEqual(await actors(), ['legacy']);
  assert.deepEqual(await fs.readdir(path.join(lane, 'mission-control')), ['metrics.jsonl']);
  assert.deepEqual(await actors(), ['legacy']);

  // Force a fresh read as well, so a warm cache cannot hide a broken fallback.
  clearMissionModelCaches();
  assert.deepEqual(await actors(), ['legacy']);
  assert.deepEqual(await fs.readdir(path.join(legacy, 'mission-control')), ['events.jsonl']);
  assert.equal(await fs.readFile(path.join(legacy, 'mission-control', 'events.jsonl'), 'utf8'), event);
  await assert.rejects(fs.stat(other), { code: 'ENOENT' });
});

test('AC-2: the first local input switches the whole dashboard to the preferred lane', async (t) => {
  const { lane, other } = await missionProfiles(t);
  await fs.mkdir(other, { recursive: true });
  await fs.writeFile(path.join(other, 'tasks.jsonl'), '{"id":"other","ts":1}\n');
  const server = createServer();
  assert.deepEqual((await pollMission(server)).events.map((e) => e.actor), ['legacy']);
  await fs.writeFile(path.join(lane, 'tasks.jsonl'), '{"id":"local","ts":2}\n');
  const { events } = await pollMission(server, '/api/mission/events');
  assert.deepEqual(events.map((e) => e.actor), ['local']);
  assert.deepEqual(await fs.readdir(other), ['tasks.jsonl']);
});

test('AC-3: an explicit commanderDir isolates both activity and metrics, even when empty', async (t) => {
  const { legacy, lane, other } = await missionProfiles(t);
  const commanderDir = path.join(tmpRoot, 'override');
  const server = createServer({ commanderDir });
  assert.deepEqual((await pollMission(server)).events, []);
  assert.deepEqual(await fs.readdir(path.join(commanderDir, 'mission-control')), ['metrics.jsonl']);
  for (const dir of [lane, other]) await assert.rejects(fs.stat(dir), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(path.join(legacy, 'mission-control')), ['events.jsonl']);
});

test('AC-4: profiles sharing legacy inputs persist independent metrics', async (t) => {
  const { legacy, lane, other } = await missionProfiles(t);
  const metrics = (dir) => path.join(dir, 'mission-control', 'metrics.jsonl');
  await pollMission(createServer());
  const first = await fs.readFile(metrics(lane), 'utf8');
  assert.match(first, /"agents_dispatched":1/);
  delete process.env.CCC_CONFIG_DIR;
  await pollMission(createServer(), '/api/metrics');
  assert.match(await fs.readFile(metrics(other), 'utf8'), /"agents_dispatched":1/);
  assert.equal(await fs.readFile(metrics(lane), 'utf8'), first);
  await assert.rejects(fs.stat(metrics(legacy)), { code: 'ENOENT' });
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
