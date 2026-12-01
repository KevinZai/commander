import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildMissionModel, filterEventsAfter } from './lib/mission-model.js';
import { defaultDbPath as defaultHistoryDbPath, readHistory } from './lib/history.js';
import { brandBaseCss } from '../commander/cowork-plugin/lib/brand-css.js';
import { readableStateDir, stateDir } from '../commander/cowork-plugin/lib/lane-state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4690;
const DEFAULT_SESSIONS_DIR = path.join(os.homedir(), '.claude', 'sessions');
// The lane's state dir (CCC_CONFIG_DIR > CLAUDE_CONFIG_DIR > ~/.claude). Reads fall back to the legacy dir
// while the lane has none; that is resolved per request so the fallback ends once the hooks create it.
const DEFAULT_COMMANDER_DIR = stateDir();
const DEFAULT_HISTORY_DB_PATH = defaultHistoryDbPath();
const PUBLIC_DIR = path.join(__dirname, 'public');
const PACKAGE_PATH = path.join(__dirname, 'package.json');
// charts.js (Item 3) lives in commander/cowork-plugin/lib/ — not
// dashboard/public/ or dashboard/lib/ — because the SAME file is
// imported directly by commander/cowork-plugin/lib/mission-control-
// snapshot.js (the plugin ships without dashboard/, so a file it needs
// must live in its own lib/ tree; see charts.js's own doc comment).
// This route serves that one canonical file to the browser so the live
// board's client-side script can `import` it too — one module, two
// runtimes, never a duplicate to drift.
const CHARTS_JS_PATH = path.join(__dirname, '..', 'commander', 'cowork-plugin', 'lib', 'charts.js');

function readVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(PACKAGE_PATH, 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.1.0';
  } catch {
    return '0.1.0';
  }
}

const VERSION = readVersion();

function send(res, statusCode, body, headers = {}) {
  res.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

function sendJson(res, statusCode, payload) {
  send(res, statusCode, JSON.stringify(payload), {
    'Content-Type': 'application/json; charset=utf-8',
  });
}

function sendText(res, statusCode, body) {
  send(res, statusCode, body, {
    'Content-Type': 'text/plain; charset=utf-8',
  });
}

async function sendFile(res, filePath, contentType) {
  try {
    const body = await fsp.readFile(filePath);
    send(res, 200, body, {
      'Content-Type': contentType,
    });
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      sendText(res, 404, 'Not found');
      return;
    }
    throw error;
  }
}

function isSafeSessionFilename(filename) {
  return Boolean(
    filename &&
      filename === path.basename(filename) &&
      filename.endsWith('.tmp') &&
      !filename.includes('/') &&
      !filename.includes('\\')
  );
}

async function listSessions(sessionsDir = DEFAULT_SESSIONS_DIR) {
  let entries;

  try {
    entries = await fsp.readdir(sessionsDir, { withFileTypes: true });
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.tmp'))
      .map(async (entry) => {
        const filePath = path.join(sessionsDir, entry.name);

        try {
          const stat = await fsp.stat(filePath);
          return {
            name: entry.name,
            mtime: stat.mtime.toISOString(),
            size: stat.size,
          };
        } catch (error) {
          if (error && error.code === 'ENOENT') {
            return null;
          }
          throw error;
        }
      })
  );

  return files
    .filter(Boolean)
    .sort((left, right) => Date.parse(right.mtime) - Date.parse(left.mtime));
}

async function readSessionFile(sessionsDir, filename) {
  if (!isSafeSessionFilename(filename)) {
    const error = new Error('Unsafe session filename');
    error.statusCode = 400;
    throw error;
  }

  const notFound = () => {
    const err = new Error('Session not found');
    err.statusCode = 404;
    return err;
  };
  const filePath = path.join(sessionsDir, filename);

  // The name is lexically safe, but the entry itself may be a symlink pointing
  // outside the sessions directory. Refuse anything that is not a regular file
  // before opening, open with O_NOFOLLOW where the platform has it, and check
  // the opened descriptor is the same regular file that was inspected.
  let before;
  try {
    before = await fsp.lstat(filePath);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) throw notFound();
    throw error;
  }
  if (!before.isFile()) throw notFound();

  const noFollow = typeof fs.constants.O_NOFOLLOW === 'number' ? fs.constants.O_NOFOLLOW : 0;
  let handle;
  try {
    handle = await fsp.open(filePath, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ELOOP' || error.code === 'EMLINK')) throw notFound();
    throw error;
  }
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw notFound();
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

function createServer(options = {}) {
  const sessionsDir = options.sessionsDir || DEFAULT_SESSIONS_DIR;
  const readDir = () => options.commanderDir || readableStateDir();
  const metricsWriteDir = options.commanderDir || stateDir();
  const historyDbPath = options.historyDbPath || DEFAULT_HISTORY_DB_PATH;
  const startedAt = process.hrtime.bigint();

  return http.createServer(async (req, res) => {
    if (!req.url) {
      sendText(res, 400, 'Bad request');
      return;
    }

    if (req.method !== 'GET') {
      send(res, 405, 'Method not allowed', {
        Allow: 'GET',
        'Content-Type': 'text/plain; charset=utf-8',
      });
      return;
    }

    let url;
    try {
      url = new URL(req.url, `http://${HOST}`);
    } catch {
      sendText(res, 400, 'Bad request');
      return;
    }

    try {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        await sendFile(res, path.join(PUBLIC_DIR, 'index.html'), 'text/html; charset=utf-8');
        return;
      }

      if (url.pathname === '/style.css') {
        await sendFile(res, path.join(PUBLIC_DIR, 'style.css'), 'text/css; charset=utf-8');
        return;
      }

      if (url.pathname === '/mission-control' || url.pathname === '/mission-control.html') {
        await sendFile(
          res,
          path.join(PUBLIC_DIR, 'mission-control.html'),
          'text/html; charset=utf-8'
        );
        return;
      }

      if (url.pathname === '/mission-control.js') {
        await sendFile(
          res,
          path.join(PUBLIC_DIR, 'mission-control.js'),
          'text/javascript; charset=utf-8'
        );
        return;
      }

      if (url.pathname === '/mission-control-brand.css') {
        // Shared CCC brand tokens + primitives (brand-css.js), the same source
        // the artifact snapshot inlines — one design system, two surfaces.
        send(res, 200, brandBaseCss(), { 'Content-Type': 'text/css; charset=utf-8' });
        return;
      }

      if (url.pathname === '/mission-control.css') {
        await sendFile(
          res,
          path.join(PUBLIC_DIR, 'mission-control.css'),
          'text/css; charset=utf-8'
        );
        return;
      }

      if (url.pathname === '/charts.js') {
        await sendFile(res, CHARTS_JS_PATH, 'text/javascript; charset=utf-8');
        return;
      }

      if (url.pathname === '/api/mission') {
        sendJson(res, 200, await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir }));
        return;
      }

      if (url.pathname === '/api/mission/filter-options') {
        const model = await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir });
        sendJson(res, 200, model.filterOptions);
        return;
      }

      if (url.pathname === '/api/mission/events') {
        const model = await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir });
        sendJson(res, 200, {
          events: filterEventsAfter(model.events, url.searchParams.get('after')),
          generatedAt: model.generatedAt,
        });
        return;
      }

      if (url.pathname === '/api/suggestions') {
        const model = await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir });
        sendJson(res, 200, { suggestions: model.suggestions });
        return;
      }

      if (url.pathname === '/api/metrics') {
        const model = await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir });
        sendJson(res, 200, { metrics: model.metrics, generatedAt: model.generatedAt });
        return;
      }

      if (url.pathname === '/api/top-skills') {
        const model = await buildMissionModel({ baseDir: readDir(), writeDir: metricsWriteDir });
        sendJson(res, 200, { topSkills: model.topSkills, generatedAt: model.generatedAt });
        return;
      }

      if (url.pathname === '/api/history') {
        // Opt-in: readHistory() itself returns [] when claude-mem isn't
        // installed (missing DB) or node:sqlite isn't available — the
        // panel hides entirely on an empty list, no separate flag needed.
        const afterParam = url.searchParams.get('after');
        const after = afterParam !== null ? Number(afterParam) : undefined;
        const history = await readHistory({
          dbPath: historyDbPath,
          after: Number.isFinite(after) ? after : undefined,
        });
        sendJson(res, 200, { history, generatedAt: new Date().toISOString() });
        return;
      }

      if (url.pathname === '/api/health' || url.pathname === '/health') {
        const uptime = Number((Number(process.hrtime.bigint() - startedAt) / 1e9).toFixed(3));
        sendJson(res, 200, {
          status: 'ok',
          uptime,
          version: VERSION,
        });
        return;
      }

      if (url.pathname === '/api/sessions') {
        sendJson(res, 200, await listSessions(sessionsDir));
        return;
      }

      if (url.pathname.startsWith('/api/sessions/')) {
        const encodedFilename = url.pathname.slice('/api/sessions/'.length);
        let filename;

        try {
          filename = decodeURIComponent(encodedFilename);
        } catch {
          sendJson(res, 400, { error: 'Invalid session filename' });
          return;
        }

        const content = await readSessionFile(sessionsDir, filename);
        sendText(res, 200, content);
        return;
      }

      sendText(res, 404, 'Not found');
    } catch (error) {
      const statusCode = error && Number.isInteger(error.statusCode) ? error.statusCode : 500;
      const message = statusCode === 500 ? 'Internal server error' : error.message;
      sendJson(res, statusCode, { error: message });
    }
  });
}

function startServer(options = {}) {
  const server = createServer(options);
  const port = options.port || DEFAULT_PORT;
  const host = options.host || HOST;

  return new Promise((resolve, reject) => {
    function onError(error) {
      server.off('listening', onListening);
      reject(error);
    }

    function onListening() {
      server.off('error', onError);
      resolve(server);
    }

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

// Whether the module at moduleUrl is the script node was started with. The URL percent-encodes characters such as a
// space, so it is compared as a path, and argv[1] is resolved through any symlink (CC-2210, CC-2226).
function isEntryPoint(moduleUrl, argv1) {
  if (!argv1) return false;
  try {
    return fileURLToPath(moduleUrl) === fs.realpathSync(argv1);
  } catch {
    return false;
  }
}

if (isEntryPoint(import.meta.url, process.argv[1])) {
  startServer()
    .then((server) => {
      const address = server.address();
      const host = typeof address === 'object' && address ? address.address : HOST;
      const port = typeof address === 'object' && address ? address.port : DEFAULT_PORT;
      console.log(`CC Commander Dashboard listening at http://${host}:${port}/`);
    })
    .catch((error) => {
      console.error('Failed to start CC Commander Dashboard:', error.message);
      process.exitCode = 1;
    });
}

export {
  DEFAULT_COMMANDER_DIR,
  DEFAULT_HISTORY_DB_PATH,
  DEFAULT_PORT,
  DEFAULT_SESSIONS_DIR,
  HOST,
  VERSION,
  createServer,
  isEntryPoint,
  isSafeSessionFilename,
  listSessions,
  readSessionFile,
  startServer,
};
