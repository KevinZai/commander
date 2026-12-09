#!/usr/bin/env node
'use strict';

// A stand-in for the `claude` CLI in dispatcher and daemon tests. It records where it ran and with what
// arguments (one JSON line per call in FAKE_CLAUDE_LOG), then answers as FAKE_CLAUDE_MODE says.

const fs = require('node:fs');

const log = process.env.FAKE_CLAUDE_LOG;
let calls = 1;
if (log) {
  fs.appendFileSync(log, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }) + '\n');
  calls = fs.readFileSync(log, 'utf8').trim().split('\n').length;
}

function finish(result, code) {
  process.stdout.write(JSON.stringify(Object.assign({ type: 'result', session_id: 'fake-session' }, result)) + '\n');
  process.exit(code);
}

const ok = { subtype: 'success', is_error: false, result: 'done', cost_usd: 0.01, total_cost_usd: 0.01 };
// A rate-limited attempt that had already spent $2.50 when the API refused it.
const rateLimited = {
  subtype: 'success', is_error: true, api_error_status: 429, total_cost_usd: 2.5,
  result: 'API Error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}',
};

switch (process.env.FAKE_CLAUDE_MODE || 'ok') {
  case 'ok':
    finish(ok, 0);
    break;
  case 'max-turns':
    finish({ subtype: 'error_max_turns', is_error: true, total_cost_usd: 1.2 }, 1);
    break;
  case 'max-budget':
    finish({ subtype: 'error_max_budget_usd', is_error: true, total_cost_usd: 4 }, 1);
    break;
  case 'rate-limit-then-ok':
    finish(calls === 1 ? rateLimited : ok, calls === 1 ? 1 : 0);
    break;
  case 'rate-limit-twice-then-ok':
    finish(calls <= 2 ? rateLimited : ok, calls <= 2 ? 1 : 0);
    break;
  case 'rate-limit-always':
    finish(rateLimited, 1);
    break;
  case 'rate-limit-no-spend':
    // The same refusal from a CLI that does not say what the attempt cost.
    finish({ subtype: 'success', is_error: true, api_error_status: 429, result: rateLimited.result }, 1);
    break;
  case 'task-failed':
    // The words the old retry policy guessed from, in a run that simply failed.
    finish({ subtype: 'error_during_execution', is_error: true, total_cost_usd: 0.4, errors: ['The rate limiter test hit the context limit: compact the fixture'] }, 1);
    break;
  case 'config-error-after-recovered-network-warning':
    // A permanent failure reported in the result, after a connection warning the run had recovered from.
    process.stderr.write('warn: request failed (ECONNRESET), retrying in 1s\n');
    finish({ subtype: 'error_during_execution', is_error: true, total_cost_usd: 0.3, errors: ['Invalid MCP configuration: server "db" has no command'] }, 1);
    break;
  case 'network-down':
    // The CLI never reached the API and printed no result.
    process.stderr.write('Error: getaddrinfo ENOTFOUND api.anthropic.com\n');
    process.exit(1);
    break;
  case 'crash':
    process.stderr.write('TypeError: cannot read properties of undefined\n');
    process.exit(2);
    break;
  default:
    process.exit(64);
}
