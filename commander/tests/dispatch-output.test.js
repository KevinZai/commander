'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const { EventEmitter, once } = require('node:events');
const { PassThrough } = require('node:stream');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-stream-'));
process.env.HOME = process.env.USERPROFILE = home;
process.env.CCC_CONFIG_DIR = path.join(home, 'lane');
process.env.CCC_OFFLINE = '1';
delete process.env.CLAUDE_CONFIG_DIR;
after(() => fs.rmSync(home, { recursive: true, force: true }));
const { dispatch } = require('../dispatcher');

const options = { cwd: home, maxTurns: 2, stream: true, bare: false };
const result = { type: 'result', result: 'café', session_id: 'fixture', total_cost_usd: 1.25 };

// Drive the actual stdout consumer with exact chunk boundaries, independent of OS pipe buffering.
async function stream(t, chunks, { bare = false, code = 0 } = {}) {
  const proc = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
  t.mock.method(cp, 'spawn', () => proc);
  const write = process.stdout.write;
  let shown = '';
  t.mock.method(process.stdout, 'write', function(chunk, ...args) {
    if (typeof chunk !== 'string') return write.call(this, chunk, ...args);
    shown += chunk;
    return true;
  });
  const pending = dispatch('fixture', { ...options, bare });
  const end = once(proc.stdout, 'end');
  for (const chunk of chunks) proc.stdout.write(chunk);
  proc.stdout.end();
  proc.stderr.end();
  await end;
  proc.emit('close', code);
  return { response: await pending, shown };
}

test('split UTF-8 and unterminated result lines survive arbitrary stream chunking', async (t) => {
  const assistant = { type: 'assistant', message: { content: [{ type: 'text', text: 'résumé' }] } };
  const bytes = Buffer.from([JSON.stringify(assistant), JSON.stringify(result)].join('\r\n'));
  const { response, shown } = await stream(t, Array.from(bytes, (byte) => Buffer.from([byte])));
  assert.equal(shown, 'résumé');
  assert.deepEqual(response, { result: 'café', session_id: 'fixture', cost_usd: 1.25 });
});

test('a split, newline-terminated result keeps the init session and prefers a zero total cost', async (t) => {
  const { response } = await stream(t, [
    '{"type":"system","subtype":"init","session_id":"first"}\n{"type":"res',
    'ult","result":"done","cost_usd":0.04,"total_cost_usd":0}\n',
  ]);
  assert.deepEqual(response, { result: 'done', session_id: 'first', cost_usd: 0 });
});

test('multiple events per chunk preserve an empty final answer and the legacy cost field', async (t) => {
  const line = JSON.stringify({ type: 'result', result: '', cost_usd: 0.04 });
  const { response } = await stream(t, [`startup noise\n{"type":"system"}\n${line}\n`]);
  assert.deepEqual(response, { result: '', session_id: null, cost_usd: 0.04 });
});

test('malformed blocks do not hide later text, tool previews or the final session', async (t) => {
  const events = [
    { type: 'system', subtype: 'init', session_id: 'initial' },
    { type: 'assistant', message: { content: [null, { type: 'text', text: 'ready' }, { type: 'tool_use', name: 'Read', input: { file_path: 'a.js' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'line 1\nline 2' }] } },
    result,
  ];
  const { response, shown } = await stream(t, [events.map((event) => JSON.stringify(event)).join('\n')]);
  assert.match(shown, /^ready.*Read: a\.js.*line 1 line 2/s);
  assert.equal(response.session_id, 'fixture');
});

test('a stream without a result is not reported as a completed build', async (t) => {
  await assert.rejects(stream(t, ['{"type":"system"}\n{"type":"res']), { kind: 'fatal' });
});

test('unrelated JSON cannot stand in for a bare or batch result', async (t) => {
  const noise = '{"status":"starting"}';
  await assert.rejects(stream(t, [noise], { bare: true }), { kind: 'fatal' });
  t.mock.method(cp, 'execFileSync', () => noise);
  assert.throws(() => dispatch('fixture', { ...options, stream: false }), { kind: 'fatal' });
});

test('a split failure retains its retry classification and spend even with a trailing event', async (t) => {
  const failure = JSON.stringify({ ...result, is_error: true, api_error_status: 429 });
  await assert.rejects(stream(t, [failure.slice(0, 12), failure.slice(12) + '\n{"type":"system"}\n'], { code: 1 }),
    { kind: 'rate-limit', costUsd: 1.25 });
});

test('a structured failure still fails on exit zero in streaming and batch modes', async (t) => {
  const failure = JSON.stringify({ ...result, is_error: true, subtype: 'error_max_turns' });
  await assert.rejects(stream(t, [failure]), { kind: 'max-turns', costUsd: 1.25 });
  t.mock.method(cp, 'execFileSync', () => failure);
  assert.throws(() => dispatch('fixture', { ...options, stream: false }), { kind: 'max-turns', costUsd: 1.25 });
});

test('bare JSON with an error flag and a success subtype still fails', async (t) => {
  const failure = JSON.stringify({ ...result, subtype: 'success', is_error: true });
  await assert.rejects(stream(t, [failure], { bare: true }), { kind: 'fatal', costUsd: 1.25 });
});

test('bare and batch JSON retain metadata and expose total cost to existing callers', async (t) => {
  const json = JSON.stringify(result);
  const bytes = Buffer.from(json);
  const split = bytes.indexOf('é') + 1;
  const { response, shown } = await stream(t, [bytes.subarray(0, split), bytes.subarray(split)], { bare: true });
  assert.equal(shown, json);
  assert.deepEqual(response, { ...result, cost_usd: 1.25 });
  t.mock.method(cp, 'execFileSync', () => json);
  assert.deepEqual(dispatch('fixture', { ...options, stream: false }), response);
});
