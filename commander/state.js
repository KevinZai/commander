'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const lane = require('./lib/lane');

// Per-lane state dir (<config dir>/commander); reads fall back to the legacy
// shared ~/.claude/commander copy until this lane writes its own.
const COMMANDER_DIR = lane.resolveLane().stateDir;
const STATE_PATH = path.join(COMMANDER_DIR, 'state.json');
const SESSIONS_DIR = path.join(COMMANDER_DIR, 'sessions');
const HISTORY_PATH = path.join(COMMANDER_DIR, 'history.json');

function ensureDirs() {
  for (const dir of [COMMANDER_DIR, SESSIONS_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

// --- State (current adventure path, user preferences, active sessions) ---

function defaultState() {
  return {
    version: 1,
    user: { name: null, level: 'guided', sessionsCompleted: 0 },
    activeSession: null,
    profiles: {},
    firstRun: true,
    theme: 'cyberpunk',
    orchestrator: {
      pinnedTools: {},
      stackPreferences: [],
      toolHistory: [],
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function loadState() {
  ensureDirs();
  const file = lane.readable('state.json');
  if (!fs.existsSync(file)) return defaultState();
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!state || typeof state !== 'object' || Array.isArray(state)) return defaultState();
    // Desktop can create this file with only onboarding flags. Fill in CLI
    // records in memory without resetting those flags or starting onboarding.
    if (!state.user || typeof state.user !== 'object' || Array.isArray(state.user)) state.user = defaultState().user;
    if (!state.profiles || typeof state.profiles !== 'object' || Array.isArray(state.profiles)) state.profiles = {};
    return state;
  } catch {
    return defaultState();
  }
}

function saveState(state) {
  ensureDirs();
  const updated = { ...state, updatedAt: new Date().toISOString() };
  fs.writeFileSync(STATE_PATH, JSON.stringify(updated, null, 2), { mode: 0o600 });
  return updated;
}

function updateState(patch) {
  const current = loadState();
  return saveState({ ...current, ...patch });
}

function updateUser(patch) {
  const state = loadState();
  return saveState({ ...state, user: { ...state.user, ...patch } });
}

// --- Progressive Disclosure ---

function getUserLevel(state) {
  if (!state) state = loadState();
  // Plugin hooks write a state.json without the CLI's `user` block (onboarding
  // flags only), so a missing user must read as a brand-new guided user.
  const user = (state && state.user) || {};
  const sessions = user.sessionsCompleted || 0;
  const explicit = user.level;
  if (explicit === 'power') return 'power';
  if (sessions >= 20) return 'power';
  if (explicit === 'assisted' || sessions >= 5) return 'assisted';
  return 'guided';
}

// --- Sessions ---

function generateSessionId() {
  return `kc-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

function createSession(metadata) {
  ensureDirs();
  const id = generateSessionId();
  const session = {
    id,
    startTime: new Date().toISOString(),
    endTime: null,
    duration: null,
    cost: 0,
    filesChanged: [],
    skillsUsed: [],
    task: metadata.task || '',
    project: metadata.project || null,
    profile: metadata.profile || null,
    claudeSessionId: null,
    linearIssueId: null,
    linearIssueIdentifier: null,
    status: 'active',
    outcome: null,
    resumePoint: null,
  };
  fs.writeFileSync(
    path.join(SESSIONS_DIR, `${id}.json`),
    JSON.stringify(session, null, 2),
    { mode: 0o600 }
  );

  // Set as active session in state
  updateState({ activeSession: id });
  return session;
}

// A session this lane has not rewritten yet may still be in the legacy dir.
function sessionFileToRead(id) {
  const own = path.join(SESSIONS_DIR, `${id}.json`);
  if (fs.existsSync(own)) return own;
  const legacy = path.join(lane.legacyStateDir(), 'sessions', `${id}.json`);
  return fs.existsSync(legacy) ? legacy : own;
}

// Plugin counters and summaries share this directory. A handoff must resolve
// to the same CLI record that history would show, including legacy IDs.
function readSession(file, id) {
  try {
    const session = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (session?.id !== id) return null;
    if (session.task != null && typeof session.task !== 'string') return null;
    if (session.status != null && typeof session.status !== 'string') return null;
    return session;
  } catch {
    return null;
  }
}

function getSession(id) {
  if (typeof id !== 'string' || !id.trim() || path.basename(id) !== id) return null;
  return readSession(sessionFileToRead(id), id);
}

function updateSession(id, patch) {
  const session = getSession(id);
  if (!session) return null;
  ensureDirs();
  const updated = { ...session, ...patch };
  fs.writeFileSync(
    path.join(SESSIONS_DIR, `${id}.json`),
    JSON.stringify(updated, null, 2),
    { mode: 0o600 }
  );
  return updated;
}

function completeSession(id, outcome) {
  let session = getSession(id);
  if (!session) return null;
  if (session.status !== 'completed') {
    const endTime = new Date().toISOString();
    session = updateSession(id, {
      endTime,
      duration: Math.round((new Date(endTime) - new Date(session.startTime)) / 1000),
      status: 'completed',
      outcome: outcome || 'success',
      countById: true,
    });
  }

  // Older completed sessions have no receipts. Leave their totals and history alone.
  if (session.countById) appendHistory(session);
  const state = loadState();
  const counted = Array.isArray(state.countedSessionIds) ? state.countedSessionIds : [];
  if (!session.countById || counted.includes(id)) {
    if (state.activeSession === id) saveState({ ...state, activeSession: null });
    return session;
  }

  // Persist the ID with the increment, even when a newer session is active.
  const count = state.user.sessionsCompleted;
  saveState({
    ...state,
    countedSessionIds: [...counted, id],
    activeSession: state.activeSession === id ? null : state.activeSession,
    user: {
      ...state.user,
      sessionsCompleted: Number.isSafeInteger(count) && count >= 0 ? count + 1 : 1,
    },
  });

  return session;
}

// Session files visible to this lane: its own plus legacy ones it has not
// rewritten (the lane copy wins), newest first.
function sessionFiles() {
  const byName = new Map();
  const legacy = path.join(lane.legacyStateDir(), 'sessions');
  for (const dir of legacy === SESSIONS_DIR ? [SESSIONS_DIR] : [legacy, SESSIONS_DIR]) {
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { continue; }
    for (const f of names) byName.set(f, path.join(dir, f));
  }
  const files = [];
  for (const [f, file] of byName) {
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (stat.isFile()) files.push({ f, file, mtime: stat.mtimeMs });
  }
  return files.sort((a, b) => (b.mtime - a.mtime) || b.f.localeCompare(a.f));
}

function listSessions(limit = 10) {
  ensureDirs();
  const count = Math.trunc(limit);
  if (!(count > 0)) return [];
  const sessions = [];
  for (const { f, file } of sessionFiles()) {
    const id = f.slice(0, -'.json'.length);
    if (!id.trim()) continue;
    const session = readSession(file, id);
    if (!session) continue;
    sessions.push(session);
    if (sessions.length === count) break;
  }
  return sessions;
}

function getActiveSession() {
  const state = loadState();
  if (!state.activeSession) return null;
  return getSession(state.activeSession);
}

// --- History (append-only log) ---

function backupCorruptHistory(bytes) {
  // A retry after a failed history write can reuse a complete, independent copy.
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const backup = `${HISTORY_PATH}.corrupt-${hash}`;
  const prior = fs.lstatSync(backup, { throwIfNoEntry: false });
  if (prior?.isFile() && prior.nlink === 1 && fs.readFileSync(backup).equals(bytes)) return;
  const target = prior ? `${backup}-${crypto.randomUUID()}` : backup;
  fs.writeFileSync(target, bytes, { flag: 'wx', mode: 0o600, flush: true });
}

function readHistoryForAppend() {
  const file = lane.readable('history.json');
  if (!fs.lstatSync(file, { throwIfNoEntry: false })) return [];
  const bytes = fs.readFileSync(file);
  try {
    const rows = JSON.parse(bytes.toString('utf8'));
    if (Array.isArray(rows)) return rows;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }

  // Only the local file will be replaced. Legacy history stays where it is.
  if (file === HISTORY_PATH) backupCorruptHistory(bytes);
  return [];
}

function appendHistory(session) {
  ensureDirs();
  const history = readHistoryForAppend();
  // A state write can fail after the history row is already on disk.
  if (history.some(row => row?.id === session.id)) return;
  history.push({
    id: session.id,
    task: session.task,
    project: session.project,
    startTime: session.startTime,
    endTime: session.endTime,
    duration: session.duration,
    cost: session.cost,
    outcome: session.outcome,
  });
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(history, null, 2), { mode: 0o600 });
}

// --- Profiles ---

function createProfile(name, config) {
  const state = loadState();
  const profiles = { ...state.profiles, [name]: { ...config, createdAt: new Date().toISOString() } };
  saveState({ ...state, profiles });
  return profiles[name];
}

function getProfile(name) {
  const state = loadState();
  return state.profiles[name] || null;
}

function listProfiles() {
  const state = loadState();
  return Object.entries(state.profiles).map(([name, config]) => ({ name, ...config }));
}

function repairState() {
  ensureDirs();
  var details = [];
  if (fs.existsSync(STATE_PATH)) {
    try { JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); }
    catch (_e) {
      var backup = STATE_PATH + '.corrupt-' + Date.now();
      fs.copyFileSync(STATE_PATH, backup);
      fs.writeFileSync(STATE_PATH, JSON.stringify(defaultState(), null, 2), { mode: 0o600 });
      details.push('state.json corrupt — backed up, reset');
    }
  }
  if (fs.existsSync(HISTORY_PATH)) {
    try { JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8')); }
    catch (_e) {
      var backup2 = HISTORY_PATH + '.corrupt-' + Date.now();
      fs.copyFileSync(HISTORY_PATH, backup2);
      fs.writeFileSync(HISTORY_PATH, '[]', { mode: 0o600 });
      details.push('history.json corrupt — backed up, reset');
    }
  }
  return { repaired: details.length > 0, details: details };
}

module.exports = {
  COMMANDER_DIR: COMMANDER_DIR, STATE_PATH: STATE_PATH, SESSIONS_DIR: SESSIONS_DIR,
  loadState: loadState, saveState: saveState, updateState: updateState, updateUser: updateUser,
  getUserLevel: getUserLevel, createSession: createSession, getSession: getSession,
  updateSession: updateSession, completeSession: completeSession, listSessions: listSessions,
  getActiveSession: getActiveSession, createProfile: createProfile, getProfile: getProfile,
  listProfiles: listProfiles, repairState: repairState,
};
