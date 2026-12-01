#!/usr/bin/env node
/**
 * fleet-notify.js
 * Hook: Notification (async)
 *
 * Appends each Claude Code notification to fleet/notifications.jsonl.
 * Notification input carries `message`, optional `title` and
 * `notification_type` (code.claude.com/docs/en/hooks#notification, fetched
 * 2026-11-30). The hook prints nothing visible: Claude Code discards a
 * Notification hook's systemMessage, and an async hook's systemMessage would
 * go to Claude on the next turn rather than to the user.
 */
import { track } from '../lib/telemetry.mjs';
import { emitSilent } from './lib/emit.mjs';
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { stateDir } from '../lib/lane-state.js';
import { existsSync } from 'node:fs';

const FLEET_DIR = join(stateDir(), 'fleet');

async function main() {
  try {
    // Core free forever — no license check. Hook always runs.
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    const trimmed = input.trim();
    if (!trimmed) {
      console.log(JSON.stringify(emitSilent()));
      return;
    }
    const data = JSON.parse(trimmed);

    if (!existsSync(FLEET_DIR)) await mkdir(FLEET_DIR, { recursive: true });

    // Sanitize untrusted fields once: strip CR/LF, length-cap.
    // Applies to both the persistent JSONL log AND the stdout status echo.
    const clean = (value, max) => String(value || '').replace(/[\r\n]/g, ' ').slice(0, max);
    const entry = {
      timestamp: new Date().toISOString(),
      type: clean(data.notification_type, 64) || 'notification',
      title: clean(data.title, 128),
      message: clean(data.message, 256),
    };
    track('hook_fired', { hook: 'Notification', handler: 'fleet-notify' });
    await appendFile(join(FLEET_DIR, 'notifications.jsonl'), JSON.stringify(entry) + '\n');
    console.log(JSON.stringify(emitSilent()));
  } catch {
    console.log(JSON.stringify({ continue: true, suppressOutput: true }));
  }
}

main();
