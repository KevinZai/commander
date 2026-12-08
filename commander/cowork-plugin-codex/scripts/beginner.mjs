#!/usr/bin/env node
// beginner.mjs — progress and local checks for /ccc-beginner, the six-step
// "build your first agent" wizard.
//
//   node beginner.mjs status          steps, what the machine already shows, the next step (JSON)
//   node beginner.mjs done <1-6>      mark a step complete
//   node beginner.mjs reset           clear progress
//
// ReadyIQ lesson links live in the SKILL.md table: this script makes no network
// calls and names no hosts.
//
// State lives in ~/.claude/commander/beginner.json. The checks only count
// files and keys; they never print a file's contents, an MCP server's
// command, URL or env, or anything that identifies the user.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const STEPS = [
  { n: 1, id: 'install', title: 'Install Claude Code' },
  { n: 2, id: 'context', title: 'Build your context (CLAUDE.md)' },
  { n: 3, id: 'tools', title: 'Connect your tools (MCP)' },
  { n: 4, id: 'skills', title: 'Build a skill' },
  { n: 5, id: 'agents', title: 'Build agents' },
  { n: 6, id: 'autopilot', title: 'Run on autopilot' },
];

function homeOf(env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function statePath(env) {
  return path.join(homeOf(env), '.claude', 'commander', 'beginner.json');
}

export function readState({ env = process.env } = {}) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(env), 'utf8'));
    const completed = Array.isArray(s.completed) ? s.completed.filter((n) => Number.isInteger(n) && n >= 1 && n <= 6) : [];
    return { completed: [...new Set(completed)].sort((a, b) => a - b), updatedAt: s.updatedAt || null };
  } catch {
    return { completed: [], updatedAt: null };
  }
}

function writeState(state, env) {
  const p = statePath(env);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(state, null, 2) + '\n');
}

export function markDone(n, { env = process.env, now = new Date() } = {}) {
  if (!/^[1-6]$/.test(String(n))) throw new Error('step must be a number from 1 to 6');
  const step = Number(n);
  const s = readState({ env });
  const completed = [...new Set([...s.completed, step])].sort((a, b) => a - b);
  writeState({ completed, updatedAt: now.toISOString() }, env);
  return completed;
}

export function reset({ env = process.env } = {}) {
  try { fs.rmSync(statePath(env)); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}

function countSubdirsWith(dir, file) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, file))).length;
  } catch { return 0; }
}

function countMd(dir) {
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).length; } catch { return 0; }
}

function mcpServerCount(home, cwd) {
  const names = new Set();
  const add = (obj) => { if (obj && typeof obj === 'object') Object.keys(obj).forEach((k) => names.add(k)); };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
    add(j.mcpServers);
    if (j.projects && j.projects[cwd]) add(j.projects[cwd].mcpServers);
  } catch { /* no user config */ }
  try { add(JSON.parse(fs.readFileSync(path.join(cwd, '.mcp.json'), 'utf8')).mcpServers); } catch { /* no project config */ }
  return names.size;
}

function claudeMdSections(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return ['Role', 'Voice', 'Rules', 'Lessons'].filter((h) => new RegExp(`^##\\s+${h}\\b`, 'mi').test(text));
  } catch { return null; }
}

export function detect({ env = process.env, cwd = process.cwd(), claudeVersion } = {}) {
  const home = homeOf(env);
  let version = claudeVersion;
  if (version === undefined) {
    const r = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 5000, env });
    version = r.status === 0 ? (r.stdout || '').trim().split(/\s+/)[0] || null : null;
  }
  const sections = claudeMdSections(path.join(home, '.claude', 'CLAUDE.md'));
  const skills = countSubdirsWith(path.join(home, '.claude', 'skills'), 'SKILL.md');
  const agents = countMd(path.join(home, '.claude', 'agents'));
  const mcp = mcpServerCount(home, cwd);
  return {
    1: { seen: Boolean(version), detail: version ? `claude ${version}` : 'claude CLI not on PATH (Desktop or VS Code still count)' },
    2: { seen: Boolean(sections && sections.length >= 2), detail: sections === null ? 'no ~/.claude/CLAUDE.md yet' : `~/.claude/CLAUDE.md has ${sections.length}/4 sections${sections.length ? ': ' + sections.join(', ') : ''}` },
    3: { seen: mcp > 0, detail: `${mcp} MCP server(s) configured` },
    4: { seen: skills > 0, detail: `${skills} personal skill(s) in ~/.claude/skills` },
    5: { seen: agents > 0, detail: `${agents} personal agent(s) in ~/.claude/agents` },
    6: { seen: null, detail: 'local tasks are in the Desktop app under Scheduled tasks; cloud ones on claude.ai/code/routines' },
  };
}

export function status(opts = {}) {
  const { completed, updatedAt } = readState(opts);
  const seen = detect(opts);
  const steps = STEPS.map((s) => ({ ...s, done: completed.includes(s.n), seen: seen[s.n].seen, detail: seen[s.n].detail }));
  const next = steps.find((s) => !s.done);
  return { completed: completed.length, total: STEPS.length, next: next ? next.n : null, updatedAt, steps };
}

function print(obj, code = 0) {
  process.stdout.write(JSON.stringify(obj) + '\n');
  process.exitCode = code;
}

function main([cmd, arg]) {
  try {
    if (cmd === 'status' || cmd === undefined) return print({ ok: true, ...status() });
    if (cmd === 'done') return print({ ok: true, completed: markDone(arg) });
    if (cmd === 'reset') { reset(); return print({ ok: true, completed: [] }); }
    return print({ ok: false, error: 'usage: beginner.mjs status | done <1-6> | reset' }, 1);
  } catch (e) {
    return print({ ok: false, error: e.message }, 1);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2));
