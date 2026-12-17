#!/usr/bin/env node
/**
 * codex-output.mjs — runs one hook handler and drops the output fields Codex
 * refuses on tool events.
 *
 * Codex marks a PreToolUse, PermissionRequest or PostToolUse hook run as
 * failed when its JSON carries `suppressOutput`, and then ignores the rest of
 * that output, a deny included (learn.chatgpt.com/docs/hooks, read
 * 2026-12-16). `continue` is also unsupported on PreToolUse and
 * PermissionRequest. Claude Code accepts both fields, so the handlers keep
 * them; the Codex build (commander/adapters/codex/translate.js) routes the
 * tool-event handlers through this file instead.
 *
 * Usage: node codex-output.mjs <Event> <handler.js> [args...]
 * stdin and stderr pass straight through; the handler's exit code is kept.
 */

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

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
    process.stdout.write(out, () => process.exit(code ?? 1));
  });
}

// Compare real paths: Node resolves symlinks for import.meta.url but not for argv[1].
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
}

if (isMain()) run(process.argv.slice(2));
