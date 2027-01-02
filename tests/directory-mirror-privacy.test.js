/* eslint-disable test-quality/no-unscoped-service-test --
 * Runs the built listing's hook scripts in a sandbox. No service client, no tenant concept.
 */
'use strict';

// CC-2270: the listing README and the directory's data-handling answers say that hooks do not store prompts,
// Claude's replies or notification text, and make no network call by default. This runs every hook the built
// listing registers with marked text in each of those fields, and looks for the marks on disk after each run,
// because some state is written by one hook and removed by a later one.

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const REPO_ROOT = path.resolve(__dirname, '..');
const MARK = 'ZQXMARK';
// What the README does say is stored: task titles, agent task descriptions, permission request summaries, error
// messages and denial reasons.
const DISCLOSED = new Set(['title', 'description', 'summary', 'error', 'reason'].map((field) => MARK + field));
// Prompts that make a hook act on their wording: an isolation phrase, a "/word" that is no skill, a fleet request.
const PROMPTS = [
  null,
  `First fix the login bug. Then handle the ${MARK}phrase severance memo separately please.`,
  `Run the ${MARK}quiet cleanup independently, and meanwhile check the ${MARK}aside logs.`,
  `/${MARK}slash and some more words`,
  `$${MARK}dollar and some more words`,
  `/ccc-review the ${MARK}branch changes`,
  `Dispatch the ${MARK}fleet batch to the fleet and review the security of my payment code`,
];
const said = (field) => `${MARK}${field} please audit the billing page. Reply A or type 1.`;

let work;
let out;
test.before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-mirror-privacy-'));
  out = path.join(work, 'mirror');
  execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'build-directory-mirror.js'), '--out', out], {
    cwd: REPO_ROOT,
    env: { ...process.env, PATH: path.join(work, 'no-bin') },
    stdio: 'ignore',
  });
});
test.after(() => fs.rmSync(work, { recursive: true, force: true }));

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

// Every field of a hook payload that can hold what the user or Claude wrote.
function payload(event, tool, transcript, cwd, prompt) {
  const text = {
    prompt: said('prompt'), message: said(event === 'Notification' ? 'notification' : 'summary'), title: said('title'), task: said('task'),
    last_assistant_message: said('reply'), reason: said('reason'), error: said('error'), result: said('result'),
    response: said('response'), command_args: said('args'), content: { answer: said('answer') },
  };
  const input = {
    Agent: { subagent_type: 'commander:builder', description: said('description'), prompt: said('agentprompt') },
    SendMessage: { to: 'worker', message: said('sent') },
    Bash: { command: `echo ${MARK}bash` },
    Write: { file_path: path.join(cwd, 'notes.js'), content: `console.log("${MARK}file")` },
  }[tool];
  return {
    session_id: `privacy-${event}`, transcript_path: transcript, cwd, hook_event_name: event, agent_id: 'a1',
    agent_type: 'builder', notification_type: 'idle_prompt', permission_mode: 'default', ...text, ...(prompt && { prompt }),
    ...(tool && { tool_name: tool, tool_use_id: 't1', tool_input: input, tool_response: { output: said('output') } }),
  };
}

test('no hook in the listing writes prompts, replies or notification text to disk, or reaches the network', () => {
  const home = path.join(work, 'home');
  const project = path.join(work, 'project');
  fs.mkdirSync(home);
  fs.mkdirSync(project);
  const tmp = path.join(home, 'tmp');
  fs.mkdirSync(tmp);
  const transcript = path.join(work, 'transcript.jsonl');
  fs.writeFileSync(transcript, [
    { type: 'user', message: { role: 'user', content: said('turn') } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: said('spoken') }] } },
  ].map((row) => JSON.stringify(row)).join('\n') + '\n');
  // Any fetch or socket leaves a trace.
  const trace = path.join(work, 'network.log');
  const guard = path.join(work, 'guard.cjs'); // quoted in NODE_OPTIONS below: the temp path can hold a space
  fs.writeFileSync(guard, `const fs = require('node:fs'), net = require('node:net');
const log = (what) => fs.appendFileSync(${JSON.stringify(trace)}, what + ' ' + process.argv[1] + '\\n');
globalThis.fetch = (url) => { log('fetch ' + url); return Promise.reject(new Error('blocked')); };
net.Socket.prototype.connect = function () { log('socket'); throw new Error('blocked'); };\n`);

  const { hooks } = JSON.parse(fs.readFileSync(path.join(out, 'hooks', 'hooks.json'), 'utf8'));
  let ran = 0;
  const leaks = new Set();
  for (const [event, groups] of Object.entries(hooks)) {
    const tools = /Tool|Permission/.test(event) ? ['Agent', 'SendMessage', 'Bash', 'Write'] : [null];
    const prompts = event === 'UserPromptSubmit' ? PROMPTS : [null];
    for (const hook of groups.flatMap((group) => group.hooks)) {
      const file = /\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)/.exec(hook.command)[1];
      const extra = hook.command.split('"').at(-1).trim();
      for (const [tool, prompt] of tools.flatMap((name) => prompts.map((text) => [name, text]))) {
        const result = spawnSync(process.execPath, [path.join(out, file), ...(extra ? extra.split(/\s+/) : [])], {
          cwd: project,
          input: JSON.stringify(payload(event, tool, transcript, project, prompt)),
          encoding: 'utf8',
          timeout: 20000,
          env: {
            PATH: path.dirname(process.execPath), HOME: home, TMPDIR: tmp, CLAUDE_PLUGIN_ROOT: out,
            CLAUDE_PLUGIN_DATA: path.join(home, 'plugin-data'), CLAUDE_PROJECT_DIR: project, NODE_OPTIONS: `--require ${JSON.stringify(guard)}`,
          },
        });
        assert.equal(result.signal, null, `${event} ${file} timed out`);
        ran += 1;
        for (const root of [home, project]) {
          for (const written of filesUnder(root)) {
            for (const [mark] of fs.readFileSync(written, 'utf8').matchAll(new RegExp(`${MARK}[a-z]+`, 'gi'))) {
              if (!DISCLOSED.has(MARK + mark.slice(MARK.length).toLowerCase())) leaks.add(`${event} ${file} -> ${path.relative(root, written)}: ${mark}`);
            }
          }
        }
      }
    }
  }
  assert.ok(ran > 40, `only ${ran} hook runs`);

  assert.ok(filesUnder(home).some((file) => file.endsWith('subagent-runs.jsonl')), 'the hooks really wrote state');
  assert.ok(filesUnder(home).some((file) => file.endsWith('spawn-nudge-seen.json')), 'the isolation prompt was recognised');
  assert.ok(filesUnder(home).some((file) => file.endsWith('skill-runs.jsonl')), 'a real skill name was recorded');
  assert.deepEqual([...leaks], []);
  assert.equal(fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8') : '', '');
});
