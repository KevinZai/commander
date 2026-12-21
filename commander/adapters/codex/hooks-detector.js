#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// Verified 2026-11-30 against docs/reference/platform-facts-2026-10.md §3.3
// (Codex CLI 0.171.0 local, 0.172.0 release notes; learn.chatgpt.com/docs/hooks).
// Codex supports exactly these 14 hook events. The 2026-10-13 list had 12;
// 0.164.0 added the observe-only PreModelRequest and PostModelRequest.
// Interrupt, PreModelRequest and PostModelRequest have no Claude Code
// equivalent (see CODEX_ONLY_HOOK_EVENTS and the codex_only section of
// hook-event-map.json).
//
// Handler fields Codex understands: type (command | mcp_tool), command,
// commandWindows, timeout, async (background hooks in the current docs;
// Commander still strips it, see hook-event-map.json schema_compat), matcher,
// statusMessage, additionalContextLimit, server/tool/input. Codex has no
// args, onFailure, if or once.
export const CODEX_HOOK_EVENTS_VERIFIED_20261130 = Object.freeze([
  'SessionStart',
  'SubagentStart',
  'PreToolUse',
  'PermissionRequest',
  'PostToolUse',
  'PreCompact',
  'PostCompact',
  'UserPromptSubmit',
  'SubagentStop',
  'Stop',
  'SessionEnd',
  'Interrupt',
  'PreModelRequest',
  'PostModelRequest',
]);

// Back-compat aliases -- existing callers import these names. All point at
// the current verified set.
export const CODEX_HOOK_EVENTS_VERIFIED_20261013 = CODEX_HOOK_EVENTS_VERIFIED_20261130;
export const CODEX_HOOK_EVENTS_VERIFIED_20260722 = CODEX_HOOK_EVENTS_VERIFIED_20261130;
export const CODEX_HOOK_EVENTS_0125 = CODEX_HOOK_EVENTS_VERIFIED_20261130;

// Codex events with no Claude Code counterpart; nothing in a Claude
// hooks.json translates to them.
export const CODEX_ONLY_HOOK_EVENTS = Object.freeze(['Interrupt', 'PreModelRequest', 'PostModelRequest']);

// Handler fields Codex does not support. translate.js strips them: the
// advisory handlers' onFailure: "continue" and the two guard handlers'
// onFailure: "block" (Claude Code only; on Codex a crash of those guards
// fails open).
export const CODEX_UNSUPPORTED_HANDLER_FIELDS = Object.freeze(['args', 'onFailure', 'if', 'once']);

// Handler fields that pass through translation unchanged.
export const CODEX_PASSTHROUGH_HANDLER_FIELDS = Object.freeze([
  'type',
  'command',
  'commandWindows',
  'timeout',
  'matcher',
  'statusMessage',
  'additionalContextLimit',
]);

// Codex caps SessionEnd and Interrupt handler timeouts (default 1 s, max 3 s).
export const CODEX_SHORT_TIMEOUT_EVENTS = Object.freeze({ SessionEnd: 3, Interrupt: 3 });

// Claude Code hook events with no Codex equivalent. Distinct from events that
// map 1:1 -- see hook-event-map.json for the full per-event mapping table.
export const CLAUDE_EVENTS_DROPPED_BY_CODEX = Object.freeze([
  'Notification',
  'PostToolUseFailure',
  'PostToolBatch',
  'StopFailure',
  'Elicitation',
  'ElicitationResult',
  'TaskCreated',
  'TaskCompleted',
  'ConfigChange',
  'UserPromptExpansion',
  'InstructionsLoaded',
  'Setup',
  'PermissionDenied',
  'MessageDisplay',
  'TeammateIdle',
  'CwdChanged',
  'DirectoryAdded',
  'FileChanged',
  'WorktreeCreate',
  'WorktreeRemove',
  'PreModelSwitch',
  'PostModelSwitch',
  'PreSkillShellCommand',
]);

export function codexConfigPath(homeDir = os.homedir()) {
  return path.join(homeDir, '.codex', 'config.toml');
}

export function readCodexConfig(options = {}) {
  const configPath = options.configPath || codexConfigPath(options.homeDir);
  if (!fs.existsSync(configPath)) return null;
  return fs.readFileSync(configPath, 'utf8');
}

export function parseCodexVersion(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/);
  return match ? match[1] : null;
}

export function parseCodexVersionFromConfig(configText) {
  if (!configText) return null;

  const match = configText.match(
    /(?:^|\n)\s*(?:codex_version|cli_version|version)\s*=\s*["']([^"']+)["']/i
  );
  return match ? parseCodexVersion(match[1]) : null;
}

export function detectCodexVersion(options = {}) {
  if (options.codexVersion !== undefined) return options.codexVersion;
  if (options.runCodexVersion === false) return null;

  const codexBin = options.codexBin || process.env.CODEX_BIN || 'codex';
  try {
    const raw = execFileSync(codexBin, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: options.timeoutMs || 2000,
    });
    return parseCodexVersion(raw);
  } catch {
    return null;
  }
}

export function compareVersions(left, right) {
  const a = parseCodexVersion(left);
  const b = parseCodexVersion(right);
  if (!a || !b) return 0;

  // Build metadata (+...) is ignored. Major, minor and patch are compared first; when they match,
  // a prerelease (0.164.0-alpha.1) sorts before its release (0.164.0), as in semver.
  const split = (v) => {
    const core = v.split('+')[0];
    const dash = core.indexOf('-');
    return {
      nums: (dash === -1 ? core : core.slice(0, dash)).split('.').map(Number),
      pre: dash === -1 ? null : core.slice(dash + 1),
    };
  };
  const l = split(a);
  const r = split(b);
  for (let index = 0; index < 3; index += 1) {
    const diff = (l.nums[index] || 0) - (r.nums[index] || 0);
    if (diff !== 0) return diff;
  }
  if (l.pre === r.pre) return 0;
  if (l.pre === null) return 1;
  if (r.pre === null) return -1;
  const lp = l.pre.split('.');
  const rp = r.pre.split('.');
  for (let index = 0; index < Math.max(lp.length, rp.length); index += 1) {
    if (lp[index] === undefined) return -1;
    if (rp[index] === undefined) return 1;
    const ln = /^\d+$/.test(lp[index]);
    const rn = /^\d+$/.test(rp[index]);
    if (ln && rn) {
      // BigInt: a numeric identifier may exceed Number's exact range.
      const lb = BigInt(lp[index]);
      const rb = BigInt(rp[index]);
      if (lb !== rb) return lb < rb ? -1 : 1;
    } else if (ln !== rn) {
      return ln ? -1 : 1;
    } else if (lp[index] !== rp[index]) {
      return lp[index] < rp[index] ? -1 : 1;
    }
  }
  return 0;
}

// Events with a documented first release: PreModelRequest and PostModelRequest
// arrived in Codex 0.164.0 (release notes, #55144). No threshold is documented
// for the other twelve, so they are not gated.
export const CODEX_EVENT_MIN_VERSION = Object.freeze({
  PreModelRequest: '0.164.0',
  PostModelRequest: '0.164.0',
});

// First Codex release that runs a command handler with "async": true in the
// background. 0.147.0 skips it ("async hooks are not supported yet"); 0.148.0
// runs it (both run against a local mock model on 2026-12-21). The mirror is
// built once for every Codex version, so this documents a minimum; it gates nothing.
export const CODEX_ASYNC_HOOKS_MIN_VERSION = '0.148.0';

function eventAvailable(event, codexVersion) {
  const min = CODEX_EVENT_MIN_VERSION[event];
  // Unknown version: assume the current verified surface.
  if (!min || !parseCodexVersion(codexVersion)) return true;
  return compareVersions(codexVersion, min) >= 0;
}

export function supportedEventsForVersion(codexVersion) {
  return CODEX_HOOK_EVENTS_VERIFIED_20261130.filter(event => eventAvailable(event, codexVersion));
}

export function codexOnlyEventsForVersion(codexVersion) {
  return CODEX_ONLY_HOOK_EVENTS.filter(event => eventAvailable(event, codexVersion));
}

export function detectCodexHookCapabilities(options = {}) {
  const configText =
    options.configText !== undefined ? options.configText : readCodexConfig(options);
  const codexVersion =
    detectCodexVersion(options) || parseCodexVersionFromConfig(configText);

  return {
    codexVersion,
    supportedEvents: supportedEventsForVersion(codexVersion),
    droppedFromClaude: [...CLAUDE_EVENTS_DROPPED_BY_CODEX],
    codexOnlyEvents: codexOnlyEventsForVersion(codexVersion),
  };
}

export function validateHookMapAgainstCapabilities(hookMap, capabilities) {
  const supported = new Set(capabilities.supportedEvents || []);
  const unsupportedReferences = [];

  for (const [claudeEvent, mapping] of Object.entries(hookMap.events || {})) {
    if (!mapping || mapping.codex === null || mapping.status === 'drop') continue;
    if (!supported.has(mapping.codex)) {
      unsupportedReferences.push(`${claudeEvent}->${mapping.codex}`);
    }
  }

  if (unsupportedReferences.length > 0) {
    throw new Error(
      `hook-event-map.json references Codex hook events unsupported by this runtime: ${unsupportedReferences.join(', ')}`
    );
  }
}

function cliUsage() {
  return [
    'Usage: hooks-detector.js [--json]',
    '',
    'Prints Codex hook support detected from ~/.codex/config.toml and codex --version.',
  ].join('\n');
}

export function runHooksDetectorCli(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(`${cliUsage()}\n`);
    return 0;
  }

  const capabilities = detectCodexHookCapabilities();
  process.stdout.write(`${JSON.stringify(capabilities, null, 2)}\n`);
  return 0;
}

const isCli =
  process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isCli) {
  try {
    process.exitCode = runHooksDetectorCli();
  } catch (error) {
    process.stderr.write(`codex hook detection failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
