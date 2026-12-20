#!/usr/bin/env node
/**
 * codex-output.mjs — runs one hook handler and drops the output fields Codex
 * refuses on tool events.
 *
 * Codex marks a PreToolUse, PermissionRequest or PostToolUse hook run as
 * failed when its JSON carries `suppressOutput: true`: the hook shows as an
 * error on every tool call where the handler passes silently. No deny carries
 * `suppressOutput: true` (a PreToolUse deny sets it to false, the permission
 * gate's deny omits it), so denies blocked before and block now (checked on
 * Codex 0.178.0, 2026-12-17). The docs (learn.chatgpt.com/docs/hooks, read
 * 2026-12-16) also list `continue` as unsupported on PreToolUse and
 * PermissionRequest; 0.178.0 accepts `continue: true`, and it is dropped
 * anyway because it is the default. Claude Code accepts both fields, so the
 * handlers keep them; the Codex build (commander/adapters/codex/translate.js)
 * routes the tool-event handlers through this file instead.
 *
 * Usage: node codex-output.mjs <Event> <handler.js> [args...]
 * stdin and stderr pass straight through; the handler's exit code is kept.
 */

import { spawn } from 'node:child_process';
import process from 'node:process';
import { isMainModule } from './code-mode.mjs';

/** Events whose output Codex checks field by field. */
export const CODEX_STRICT_OUTPUT_EVENTS = Object.freeze(['PreToolUse', 'PermissionRequest', 'PostToolUse']);

/** Events where Codex also refuses `continue`. `continue: true` is the default, so dropping it changes nothing. */
const NO_CONTINUE_EVENTS = new Set(['PreToolUse', 'PermissionRequest']);

/**
 * Returns the handler's stdout as Codex accepts it for `event`.
 * Anything that is not one JSON object is returned unchanged.
 */
export function sanitizeForCodex(event, text) {
  const raw = String(text ?? '');
  const trimmed = raw.trim();
  if (!trimmed || !CODEX_STRICT_OUTPUT_EVENTS.includes(event)) return raw;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return raw;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return raw;
  delete parsed.suppressOutput;
  if (NO_CONTINUE_EVENTS.has(event) && parsed.continue === true) delete parsed.continue;
  return JSON.stringify(parsed) + '\n';
}

function run(argv) {
  const [event, handler, ...rest] = argv;
  if (!event || !handler) {
    process.stderr.write('codex-output: usage: codex-output.mjs <Event> <handler.js> [args...]\n');
    process.exit(1);
  }
  const child = spawn(process.execPath, [handler, ...rest], { stdio: ['inherit', 'pipe', 'inherit'] });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
    process.on(signal, () => { try { child.kill(signal); } catch { /* already gone */ } });
  }
  child.on('error', (err) => {
    process.stderr.write(`codex-output: could not start ${handler}: ${err.message}\n`);
    process.exit(1);
  });
  child.on('close', (code) => {
    const out = sanitizeForCodex(event, Buffer.concat(chunks).toString('utf8'));
    // A handler killed by a signal has no exit code; report that as a failure.
    // So is output that could not be delivered: Codex must not read that as a silent pass.
    process.stdout.write(out, (err) => process.exit(err ? 1 : (code ?? 1)));
  });
}

// This file is only ever started as a command. When it is, and the main-module
// check cannot tell (it compares real paths, so it holds under symlinks and
// --preserve-symlinks-main), fail loudly: exiting 0 without running the handler
// would turn a guard into a silent pass.
if (isMainModule(import.meta.url)) {
  run(process.argv.slice(2));
} else if (/(^|[\\/])codex-output\.mjs$/.test(process.argv[1] || '')) {
  process.stderr.write('codex-output: could not confirm the entry script; the hook handler was not run\n');
  process.exit(1);
}
