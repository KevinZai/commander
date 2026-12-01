'use strict';
// CC Commander Intelligence Layer — Licensed under MIT + Commons Clause.
// See docs/LICENSE-INTELLIGENCE.md for details. Free to use, not to sell.

var childProcess = require('child_process');
var path = require('path');
var fs = require('fs');

function validateCwd(cwd) {
  if (cwd == null) return;
  var resolvedCwd = path.resolve(cwd);
  if (!fs.existsSync(resolvedCwd) || !fs.statSync(resolvedCwd).isDirectory()) {
    throw new Error('--cwd must be an existing directory: ' + cwd);
  }
}

function generateSessionName(task) {
  return 'kc-' + task.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').slice(0, 40).replace(/-+$/, '');
}

function getDefaultsForLevel(level) {
  switch (level) {
    // v6.0 selective-Fable ladder: pay for Fable on the thinking, not the typing
    case 'power': return { effort: 'high', maxBudgetUsd: 10, model: 'fable', fallback: 'opus', maxTurns: 50 };
    case 'assisted': return { effort: 'medium', maxBudgetUsd: 5, model: 'opus', fallback: 'sonnet', maxTurns: 40 };
    case 'guided': default: return { effort: 'medium', maxBudgetUsd: 5, model: 'sonnet', fallback: 'haiku', maxTurns: 30 };
  }
}

/**
 * Keyword signals with point weights for scoring complexity.
 * Negative = simpler, positive = more complex.
 */
var COMPLEXITY_SIGNALS = [
  // Trivial reducers
  { signal: 'fix typo', points: -30 },
  { signal: 'rename', points: -20 },
  { signal: 'update text', points: -25 },
  { signal: 'change color', points: -20 },
  { signal: 'add comment', points: -25 },
  { signal: 'one line', points: -30 },
  { signal: 'single file', points: -20 },
  { signal: 'quick fix', points: -20 },
  { signal: 'tweak', points: -15 },
  { signal: 'minor', points: -15 },
  { signal: 'small change', points: -20 },
  { signal: 'simple', points: -10 },
  // Moderate adders
  { signal: 'add feature', points: 15 },
  { signal: 'add page', points: 10 },
  { signal: 'create component', points: 10 },
  { signal: 'write test', points: 10 },
  { signal: 'integrate', points: 15 },
  { signal: 'refactor', points: 20 },
  { signal: 'debug', points: 10 },
  { signal: 'implement', points: 15 },
  { signal: 'set up', points: 10 },
  // High complexity adders
  { signal: 'build entire', points: 40 },
  { signal: 'full stack', points: 35 },
  { signal: 'build saas', points: 40 },
  { signal: 'saas', points: 30 },
  { signal: 'refactor all', points: 35 },
  { signal: 'migrate', points: 25 },
  { signal: 'redesign', points: 25 },
  { signal: 'from scratch', points: 30 },
  { signal: 'complete system', points: 40 },
  { signal: 'production', points: 20 },
  { signal: 'multi-tenant', points: 35 },
  { signal: 'authentication system', points: 30 },
  { signal: 'billing system', points: 35 },
  { signal: 'platform', points: 25 },
  { signal: 'architecture', points: 30 },
  { signal: 'overhaul', points: 35 },
  { signal: 'entire codebase', points: 40 },
  { signal: 'end to end', points: 25 },
  { signal: 'full application', points: 35 },
  { signal: 'complete app', points: 35 },
];

/**
 * Map a file count to an estimated scope bonus (0-20 points).
 * @param {number} fileCount
 * @returns {number}
 */
function fileCountToScopePoints(fileCount) {
  if (fileCount >= 20) return 20;
  if (fileCount >= 10) return 15;
  if (fileCount >= 5) return 10;
  if (fileCount >= 2) return 5;
  return 0;
}

/**
 * Estimate how many project files might be affected by a task.
 * Uses filename keyword matching — heuristic only.
 * @param {string} task
 * @param {string} projectDir
 * @returns {number} Estimated affected file count
 */
function estimateScope(task, projectDir) {
  if (!projectDir) return 0;
  var taskWords = task.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(function(w) { return w.length > 3; });
  if (taskWords.length === 0) return 0;

  var fs = require('fs');
  var files = [];
  try {
    var entries = fs.readdirSync(projectDir);
    entries.forEach(function(entry) {
      var lower = entry.toLowerCase();
      // Skip hidden dirs and node_modules
      if (lower.startsWith('.') || lower === 'node_modules') return;
      files.push(lower);
      // One level deep into non-hidden subdirs
      try {
        var sub = require('path').join(projectDir, entry);
        if (fs.statSync(sub).isDirectory()) {
          fs.readdirSync(sub).forEach(function(f) {
            if (!f.startsWith('.')) files.push(f.toLowerCase());
          });
        }
      } catch (_e) {}
    });
  } catch (_e) { return 0; }

  var matched = files.filter(function(f) {
    return taskWords.some(function(w) { return f.indexOf(w) >= 0; });
  });

  return matched.length;
}

/**
 * Map a 0-100 score to turns/budget/effort.
 * Effort levels: low → medium → high → xhigh → max. These are the ONLY values the
 * CLI accepts — 'ultra' is not one of them and was rejected downstream (fixed 2026-07-28).
 * xhigh/max map to the flagship tier; Fable 5.2 has adaptive thinking always-on (no flag needed).
 * max (93-100) targets Fable 5.2; xhigh (81-92) is suitable for Opus 5.5 or Fable 5.2.
 * @param {number} score
 * @returns {{ turns: number, budget: number, effort: string }}
 */
function scoreToParams(score) {
  if (score <= 20) return { turns: 10, budget: 1, effort: 'low' };
  if (score <= 45) return { turns: 20, budget: 3, effort: 'low' };
  if (score <= 65) return { turns: 35, budget: 6, effort: 'medium' };
  if (score <= 80) return { turns: 50, budget: 10, effort: 'high' };
  if (score <= 92) return { turns: 60, budget: 15, effort: 'xhigh' };
  return { turns: 75, budget: 20, effort: 'max' };
}

/**
 * Score task complexity on a 0-100 scale using multiple signals.
 * Maps to turns/budget params via ranges:
 *   0-20: trivial (10 turns, $1, low)
 *   21-45: simple (20 turns, $3, low)
 *   46-65: moderate (35 turns, $6, medium)
 *   66-80: complex (50 turns, $10, high)
 *   81-92: advanced (60 turns, $15, xhigh) — flagship tier (Fable 5.2 / Opus 5.5), adaptive thinking
 *   93-100: ultra (75 turns, $20, max) — Fable 5.2 targeted; adaptive thinking always-on
 *
 * @param {string} task - Task description
 * @param {string} [projectDir] - Optional project directory for file-count scope estimation
 * @returns {{ turns: number, budget: number, effort: string, score: number }|null}
 */
function scoreComplexity(task, projectDir) {
  if (!task) return null;
  var text = task.toLowerCase();
  var words = task.split(/\s+/).length;

  // Base score starts at 30 (simple baseline)
  var score = 30;

  // Word count contribution: long tasks signal more work
  if (words > 50) score += 20;
  else if (words > 25) score += 10;
  else if (words < 5) score -= 15;

  // Keyword signal contributions (summed)
  // Use regex with optional words between signal terms for fuzzy matching
  COMPLEXITY_SIGNALS.forEach(function(sig) {
    if (text.indexOf(sig.signal) !== -1) {
      score += sig.points;
    } else {
      // Fuzzy: allow 1-2 filler words between signal words
      var sigWords = sig.signal.split(/\s+/);
      if (sigWords.length >= 2) {
        var pattern = sigWords.map(function(w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('\\s+(?:\\w+\\s+){0,2}');
        try {
          if (new RegExp(pattern).test(text)) {
            score += sig.points;
          }
        } catch (_e) {}
      }
    }
  });

  // File scope estimation (0-20 bonus points)
  if (projectDir) {
    var fileCount = estimateScope(task, projectDir);
    score += fileCountToScopePoints(fileCount);
  }

  // Clamp to 0-100
  score = Math.max(0, Math.min(100, score));

  var params = scoreToParams(score);
  return { turns: params.turns, budget: params.budget, effort: params.effort, score: score };
}

// ─── Cost Intelligence Layer ──────────────────────────────────

/**
 * Model pricing ($/MTok, as of 2026-11-09 — update as Anthropic changes pricing).
 * Accuracy: ±30%. Used for pre-dispatch estimates, not billing.
 * List prices per MTok on the Claude API, verified 2026-10-13 against the
 * models overview (docs/reference/platform-facts-2026-10.md §1; Fable 5.2 verified 2026-11-09):
 * Fable 5.2 $8/$40 · Opus 5.5 $4/$20 · Sonnet 5.5 $2/$10 · Haiku 5.5 $0.10/$0.50.
 * Fast mode bills roughly 2× the standard rate.
 */
var MODEL_PRICING = {
  fable: { input: 8, output: 40 },
  haiku: { input: 0.1, output: 0.5 },
  sonnet: { input: 2, output: 10 },
  opus: { input: 4, output: 20 },
  'opus-fast': { input: 8, output: 40 },
};

/**
 * Load cost config from the lane's commander/config.json (create with defaults if
 * missing; an existing legacy ~/.claude/commander/config.json is read instead).
 */
function loadCostConfig() {
  var lane = require('./lib/lane');
  var configDir = lane.resolveLane().stateDir;
  var configPath = lane.readable('config.json');
  var defaults = { costWarnThresholdUsd: 0.50, costBlockThresholdUsd: 2.00, costGateEnabled: true };
  try {
    require('fs').mkdirSync(configDir, { recursive: true });
    if (!require('fs').existsSync(configPath)) {
      require('fs').writeFileSync(configPath, JSON.stringify(defaults, null, 2));
      return defaults;
    }
    return Object.assign({}, defaults, JSON.parse(require('fs').readFileSync(configPath, 'utf8')));
  } catch (_) {
    return defaults;
  }
}

/**
 * Estimate dispatch cost in USD.
 * Uses task description length as context proxy (rough but useful).
 * @param {string} task
 * @param {{ model?: string, effort?: string, maxTurns?: number }} options
 * @returns {{ modelKey: string, estimateLow: number, estimateHigh: number, breakdown: string }}
 */
function estimateDispatchCost(task, options) {
  options = options || {};
  var modelStr = (options.model || 'sonnet').toLowerCase();
  var modelKey = 'sonnet';
  if (modelStr.includes('haiku')) modelKey = 'haiku';
  else if (modelStr.includes('fable')) modelKey = 'fable';
  else if (modelStr.includes('opus')) modelKey = 'opus';

  var pricing = MODEL_PRICING[modelKey];
  var maxTurns = options.maxTurns || 30;

  // Estimate input tokens: task length + context overhead
  var taskTokens = Math.ceil((task || '').length / 4); // ~4 chars per token
  var contextOverhead = 10000; // system prompt + history estimate
  var estimatedInputTokens = taskTokens + contextOverhead;

  // Scale input by turns (each turn adds context)
  var totalInputTokens = estimatedInputTokens * Math.min(maxTurns / 5, 4);
  // Estimate output: 1K per turn average
  var totalOutputTokens = maxTurns * 1000;

  var lowInput = (totalInputTokens * 0.5 * pricing.input) / 1000000;
  var highInput = (totalInputTokens * pricing.input) / 1000000;
  var lowOutput = (totalOutputTokens * 0.3 * pricing.output) / 1000000;
  var highOutput = (totalOutputTokens * pricing.output) / 1000000;

  return {
    modelKey: modelKey,
    estimateLow: Math.round((lowInput + lowOutput) * 100) / 100,
    estimateHigh: Math.round((highInput + highOutput) * 100) / 100,
    breakdown: modelKey + ' | input ~' + Math.round(totalInputTokens / 1000) + 'K | output ~' + maxTurns + 'K | ' + maxTurns + ' turns',
  };
}

/**
 * Check cost ceiling. Returns { allowed: bool, reason: string, estimate: object }.
 * Side effect: writes warning to stderr if warn threshold crossed.
 * @param {string} task
 * @param {object} options
 * @param {number} [costCeilingUsd] - Override from --cost-ceiling flag
 */
function checkCostCeiling(task, options, costCeilingUsd) {
  var config = loadCostConfig();
  if (!config.costGateEnabled || process.env.CC_COST_GATE === 'off') {
    return { allowed: true, reason: 'cost-gate disabled', estimate: null };
  }

  var estimate = estimateDispatchCost(task, options);
  var warnThreshold = config.costWarnThresholdUsd;
  var blockThreshold = costCeilingUsd != null ? costCeilingUsd : config.costBlockThresholdUsd;

  // Haiku dispatches always allowed (fast + cheap)
  if (estimate.modelKey === 'haiku') return { allowed: true, reason: 'haiku-fast', estimate: estimate };
  // Under $0.10 always allowed, no interrupt
  if (estimate.estimateHigh < 0.10) return { allowed: true, reason: 'under-threshold', estimate: estimate };

  if (estimate.estimateHigh > blockThreshold) {
    return {
      allowed: false,
      reason: 'cost-ceiling-exceeded',
      estimate: estimate,
      message: '\u{1F4B0} Estimated cost $' + estimate.estimateLow + '-' + estimate.estimateHigh + ' exceeds ceiling $' + blockThreshold + '. Use --cost-ceiling to raise or CC_COST_GATE=off to disable.',
    };
  }

  if (estimate.estimateHigh > warnThreshold) {
    process.stderr.write('\n\u26A0\uFE0F  Cost estimate: $' + estimate.estimateLow + '-$' + estimate.estimateHigh + ' (' + estimate.breakdown + ')\n');
    process.stderr.write('   Threshold: $' + warnThreshold + ' warn / $' + blockThreshold + ' block. Set CC_COST_GATE=off to skip.\n\n');
  }

  return { allowed: true, reason: 'within-threshold', estimate: estimate };
}

// Telemetry and the savings ledger count a dispatch only once it is validated, passed the cost gate and is
// about to run: a rejected agent name, a cost-gated task or a sync:false command preview records nothing
// (Codex #302 delta3 NM4). Savings are an estimate (±30%).
function recordDispatchAccounting(task, options) {
  try { require('./lib/telemetry-cjs').track('cli_agent_dispatched', { model: options.model || 'sonnet', effort: options.effort || 'medium' }); } catch(_e) {}
  try {
    var _savings = require('./lib/savings');
    var _maxTurns = options.maxTurns || 30;
    var _taskTokens = Math.ceil(((task || '').length) / 4);
    var _inputTok = (_taskTokens + 10000) * Math.min(_maxTurns / 5, 4);
    var _outputTok = _maxTurns * 1000;
    var _modelStr = (options.model || 'sonnet').toLowerCase();
    var _mKey = 'sonnet';
    if (_modelStr.includes('haiku')) _mKey = 'haiku';
    else if (_modelStr.includes('fable')) _mKey = 'fable';
    else if (_modelStr.includes('opus')) _mKey = 'opus';
    _savings.recordDispatch({ modelKey: _mKey, inputTokens: Math.round(_inputTok), outputTokens: _outputTok });
  } catch(_e) {}
}

// `--bare` skips subagent discovery (Claude Code CLI reference), so `--agent <name>` alone names an agent the bare
// session cannot find. A shipped agent's definition is passed inline with `--agents`, which bare mode accepts
// (CC-2226, ex CC-2207 L302-07). Only fields that need nothing discovered are carried: skills, memory, persona,
// color and isolation are left out.
var SHIPPED_AGENTS_DIR = path.join(__dirname, 'cowork-plugin', 'agents');
var INLINE_AGENT_FIELDS = ['description', 'tools', 'disallowedTools', 'model', 'effort', 'maxTurns'];

function unquote(v) {
  var t = v.trim();
  if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') {
    try { return JSON.parse(t); } catch (_e) { return t.slice(1, -1); }
  }
  if (t.length >= 2 && t[0] === "'" && t[t.length - 1] === "'") return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

/** The shipped agent `name` as an `--agents` definition, or null when no such agent ships. */
function inlineAgentDefinition(name) {
  var src;
  try { src = fs.readFileSync(path.join(SHIPPED_AGENTS_DIR, name + '.md'), 'utf8'); } catch (_e) { return null; }
  var m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return null;
  var fm = {};
  var listKey = null;
  m[1].split(/\r?\n/).forEach(function(line) {
    var item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) { fm[listKey].push(unquote(item[1])); return; }
    var kv = line.match(/^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/);
    if (!kv) { listKey = null; return; }
    if (kv[2].trim() === '') { listKey = kv[1]; fm[listKey] = []; return; }
    listKey = null;
    fm[kv[1]] = unquote(kv[2]);
  });
  var def = { prompt: src.slice(m[0].length).trim() };
  INLINE_AGENT_FIELDS.forEach(function(key) {
    if (fm[key] === undefined) return;
    def[key] = key === 'maxTurns' && /^\d+$/.test(fm[key]) ? Number(fm[key]) : fm[key];
  });
  // Not part of the inline definition (`--agents` has no isolation field); dispatch() refuses on it.
  Object.defineProperty(def, 'isolation', { value: fm.isolation ? String(fm.isolation) : null, enumerable: false });
  return def;
}

function dispatch(task, options) {
  if (!options) options = {};
  var sync = options.sync !== undefined ? options.sync : true;
  var maxTurns = options.maxTurns || 30;
  var resume = options.resume;
  var allowedTools = options.allowedTools;
  var systemPrompt = options.systemPrompt;
  var cwd = options.cwd;
  var bare = options.bare !== undefined ? options.bare : true;
  var jsonSchema = options.jsonSchema;
  var maxBudgetUsd = options.maxBudgetUsd;
  var effort = options.effort;
  var model = options.model;
  var fallbackModel = options.fallbackModel !== undefined ? options.fallbackModel : 'sonnet';
  var worktree = options.worktree;
  var name = options.name;
  var agent = options.agent;
  if (agent !== undefined && agent !== null && (typeof agent !== 'string' || !require('./lib/dispatch-args').AGENT_RE.test(agent))) {
    throw new Error('Invalid agent name: ' + String(agent));
  }
  var inlineAgent = null;
  if (agent && bare) {
    inlineAgent = inlineAgentDefinition(agent);
    if (!inlineAgent) {
      throw new Error('Agent "' + agent + '" is not a shipped Commander agent; a bare dispatch cannot discover other agents');
    }
    // `--agents` cannot carry isolation, and this dispatcher does not provision worktrees, so an agent that asks
    // for one would edit the caller's checkout (Codex review of PR #308, High 1). Refuse until it can.
    if (inlineAgent.isolation) {
      throw new Error('Agent "' + agent + '" requires isolation: ' + inlineAgent.isolation + ', which a bare dispatch cannot provide; '
        + 'run it from Claude Code (the Agent tool or /ccc-fleet), which creates the worktree.');
    }
  }
  var stream = options.stream !== false;
  var costCeiling = options.costCeiling != null ? parseFloat(options.costCeiling) : null;

  // Cost-intelligence gate: warn/block before dispatching
  if (!resume && task) {
    var costCheck = checkCostCeiling(task, { model: model || 'sonnet', effort: effort, maxTurns: maxTurns }, costCeiling);
    if (!costCheck.allowed) {
      if (sync) {
        if (stream) return Promise.reject(new Error(costCheck.message || 'Cost ceiling exceeded'));
        throw new Error(costCheck.message || 'Cost ceiling exceeded');
      }
      return { error: costCheck.message || 'Cost ceiling exceeded' };
    }
  }

  var args = [];
  if (resume) {
    args.push('--resume', resume, '--continue');
  } else {
    args.push('-p', JSON.stringify(task));
  }

  // Stream mode: use stream-json for live events. Batch: json for final result only.
  if (stream && !bare) {
    args.push('--output-format', 'stream-json', '--verbose');
  } else {
    args.push('--output-format', 'json');
  }

  if (bare) args.push('--bare');
  if (options.skipPermissions) {
    args.push('--dangerously-skip-permissions');
  } else if (options.permissionMode) {
    args.push('--permission-mode', options.permissionMode);
  } else {
    args.push('--permission-mode', 'auto');
  }
  if (maxTurns) args.push('--max-turns', String(maxTurns));
  // resume handled above in args init
  if (model) args.push('--model', model);
  if (fallbackModel && fallbackModel !== model) args.push('--fallback-model', fallbackModel);
  // Only these 5 levels are accepted by the CLI. An out-of-range value (e.g. the
  // legacy 'ultra') makes the whole dispatch fail, so clamp to the nearest valid
  // level rather than forwarding garbage — hard tasks must not error out.
  if (effort) {
    var VALID_EFFORT = ['low', 'medium', 'high', 'xhigh', 'max'];
    args.push('--effort', VALID_EFFORT.indexOf(effort) >= 0 ? effort : 'xhigh');
  }
  if (maxBudgetUsd) args.push('--max-budget-usd', String(maxBudgetUsd));
  if (name) args.push('--name', name);
  if (inlineAgent) {
    var defs = {};
    defs[agent] = inlineAgent;
    args.push('--agents', JSON.stringify(defs));
  }
  if (agent) args.push('--agent', agent);
  if (worktree) args.push('--worktree', worktree);
  if (jsonSchema) args.push('--json-schema', JSON.stringify(jsonSchema));
  if (allowedTools && allowedTools.length > 0) args.push('--allowedTools', allowedTools.join(','));
  if (systemPrompt) args.push('--append-system-prompt', JSON.stringify(systemPrompt));

  var command = 'claude';
  if (!sync) return { command: command + ' ' + args.join(' '), args: args, async: true };

  var env = childEnv(process.env);

  if (stream) {
    validateCwd(cwd);
    recordDispatchAccounting(task, options);
    var childProc = null;
    var promise = new Promise(function(resolve, reject) {
      childProc = childProcess.spawn(command, args, {
        cwd: cwd || process.cwd(),
        env: env,
        stdio: ['inherit', 'pipe', 'pipe'],
      });
      var proc = childProc;

      var output = '';
      var lastResult = null;

      proc.stdout.on('data', function(chunk) {
        var text = chunk.toString();
        output += text;

        if (!bare) {
          // stream-json: each line is a JSON event. Parse and display live.
          text.split('\n').forEach(function(line) {
            if (!line.trim()) return;
            try {
              var evt = JSON.parse(line);
              if (evt.type === 'assistant' && evt.message && evt.message.content) {
                evt.message.content.forEach(function(block) {
                  if (block.type === 'text' && block.text) {
                    process.stdout.write(block.text);
                  }
                  if (block.type === 'tool_use') {
                    var toolLabel = block.name || 'unknown';
                    var toolInput = '';
                    if (block.input) {
                      if (block.input.command) toolInput = block.input.command.slice(0, 120);
                      else if (block.input.pattern) toolInput = block.input.pattern;
                      else if (block.input.file_path) toolInput = block.input.file_path;
                      else if (block.input.query) toolInput = block.input.query.slice(0, 80);
                      else if (block.input.url) toolInput = block.input.url.slice(0, 80);
                    }
                    process.stdout.write('\n  \x1b[38;5;245m[\u2699 ' + toolLabel + (toolInput ? ': ' + toolInput : '') + ']\x1b[0m\n');
                  }
                });
              }
              if (evt.type === 'user' && evt.message && evt.message.content) {
                // Tool results — show abbreviated
                evt.message.content.forEach(function(block) {
                  if (block.type === 'tool_result' && block.content) {
                    var preview = typeof block.content === 'string' ? block.content.slice(0, 150) : '';
                    if (preview) process.stdout.write('  \x1b[38;5;240m' + preview.replace(/\n/g, ' ') + '\x1b[0m\n');
                  }
                });
              }
              if (evt.type === 'result') {
                lastResult = evt;
              }
            } catch(_e) {
              // partial JSON line — buffer could split mid-event, skip
            }
          });
        } else {
          process.stdout.write(text);
        }
      });

      proc.stderr.on('data', function(chunk) {
        process.stderr.write(chunk.toString());
      });

      proc.on('close', function(code) {
        if (code !== 0) {
          var detail = output.trim().split('\n').slice(-3).join(' ').slice(0, 300);
          reject(new Error('Claude Code exited with code ' + code + (detail ? ': ' + detail : '')));
          return;
        }
        if (lastResult) {
          resolve({
            result: lastResult.result || output.trim(),
            session_id: lastResult.session_id || null,
            cost_usd: lastResult.cost_usd || 0,
          });
        } else {
          try {
            var jsonMatch = output.match(/\{[\s\S]*\}\s*$/);
            if (jsonMatch) resolve(JSON.parse(jsonMatch[0]));
            else resolve({ result: output.trim(), session_id: null, cost_usd: 0 });
          } catch (_e) {
            resolve({ result: output.trim(), session_id: null, cost_usd: 0 });
          }
        }
      });

      proc.on('error', function(err) {
        if (err.code === 'ENOENT') {
          reject(new Error('Claude Code CLI not found. Install it with: npm install -g @anthropic-ai/claude-code'));
        } else {
          reject(new Error('Claude Code dispatch failed: ' + err.message));
        }
      });
    });
    // Attach child process to promise so caller can kill it
    promise.childProcess = childProc;
    return promise;
  }

  // Silent mode (stream=false): batch JSON for background jobs
  validateCwd(cwd);
  recordDispatchAccounting(task, options);
  try {
    var stdout = childProcess.execFileSync(command, args, {
      encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, timeout: 10 * 60 * 1000,
      cwd: cwd || process.cwd(), stdio: ['pipe', 'pipe', 'pipe'], env: env,
    });
    try { return JSON.parse(stdout); } catch (_e) { return { result: stdout.trim(), session_id: null, cost_usd: 0 }; }
  } catch (err) {
    try { childProcess.execSync('which claude', { encoding: 'utf8' }); }
    catch (_e2) { throw new Error('Claude Code CLI not found. Install: npm i -g @anthropic-ai/claude-code'); }
    var message = err.stderr ? err.stderr.toString().slice(0, 200) : err.message;
    throw new Error('Claude Code dispatch failed: ' + message);
  }
}

function isClaudeAvailable() {
  try { childProcess.execSync('which claude', { encoding: 'utf8', stdio: 'pipe' }); return true; } catch (_e) { return false; }
}

function getClaudeVersion() {
  try { return childProcess.execSync('claude --version', { encoding: 'utf8', stdio: 'pipe' }).trim(); } catch (_e) { return null; }
}

var MAX_DISPATCH_RETRIES = 2;
var RATE_LIMIT_WAIT_MS = 60000;

/**
 * Retry policy shared by dispatchWithRetry and dispatchAsync. Throws when the
 * error must not be retried; otherwise returns { delayMs, options } for the
 * next attempt.
 */
function retryPlan(err, options, retries) {
  options = options || {};
  if (retries >= MAX_DISPATCH_RETRIES) throw err;
  var msg = ((err && err.message) || '').toLowerCase();
  if (msg.includes('budget') || msg.includes('cost')) throw new Error('Budget exceeded. Use --budget to increase. ' + err.message);
  if (msg.includes('rate') || msg.includes('429') || msg.includes('limit')) {
    process.stderr.write('\n  Rate limited. Waiting 60s...\n');
    return { delayMs: RATE_LIMIT_WAIT_MS, options: options };
  }
  if (msg.includes('context') || msg.includes('compact') || msg.includes('thrash')) {
    var reducedOptions = Object.assign({}, options, { maxTurns: Math.round((options.maxTurns || 30) * 0.6) });
    process.stderr.write('\n  Context issue. Retrying with ' + reducedOptions.maxTurns + ' turns...\n');
    return { delayMs: 0, options: reducedOptions };
  }
  process.stderr.write('\n  Dispatch failed, retrying (' + (retries + 1) + '/' + MAX_DISPATCH_RETRIES + ')...\n');
  return { delayMs: 0, options: options };
}

/**
 * Retries a streaming (Promise) dispatch. A synchronous dispatch
 * (stream: false) is returned as-is, so its result or throw reaches the caller
 * directly; use dispatchAsync for one awaitable contract over both modes.
 */
function dispatchWithRetry(task, options, retries) {
  retries = retries || 0;
  var p = dispatch(task, options);
  if (!p || typeof p.then !== 'function') return p;
  return p.catch(function(err) {
    var plan = retryPlan(err, options, retries);
    var next = function() { return dispatchWithRetry(task, plan.options, retries + 1); };
    if (plan.delayMs) return new Promise(function(r) { setTimeout(r, plan.delayMs); }).then(next);
    return next();
  });
}

/**
 * dispatch() with retries, always as a Promise: a synchronous result, a
 * synchronous throw, a rejected promise and a non-throwing `{ error }` result
 * (the non-sync cost gate) all settle it. Resolves with the dispatch result;
 * rejects with an Error. Each call settles exactly once.
 *
 * @param {string} task
 * @param {object} [options]       - dispatch() options
 * @param {object} [deps]          - test seams: { dispatch, sleep }
 * @returns {Promise<object>}
 */
async function dispatchAsync(task, options, deps) {
  var run = (deps && deps.dispatch) || dispatch;
  var sleep = (deps && deps.sleep) || function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  var opts = options || {};
  for (var attempt = 0; ; attempt++) {
    try {
      var result = await run(task, opts);
      if (result && typeof result === 'object' && result.error && result.result === undefined && !result.async) {
        throw new Error(String(result.error));
      }
      return result;
    } catch (err) {
      var error = err instanceof Error ? err : new Error(String(err));
      var plan = retryPlan(error, opts, attempt);
      if (plan.delayMs) await sleep(plan.delayMs);
      opts = plan.options;
    }
  }
}

/**
 * v6.0 selective-Fable ladder; same thresholds drive subagent auto-route and the
 * main-thread Fable nudge (86+).
 *
 * Bands:
 *   0-29  → 'haiku'   trivial / single-file edits
 *   30-65 → 'sonnet'  moderate / multi-file features
 *   66-85 → 'opus'    complex / architecture / migrations
 *   86-100 → 'fable'  ultra / full-system / flagship reasoning
 *
 * @param {number} score - 0-100 complexity score from scoreComplexity()
 * @returns {'haiku'|'sonnet'|'opus'|'fable'}
 */
function selectModelForComplexity(score) {
  if (score <= 29) return 'haiku';
  if (score <= 65) return 'sonnet';
  if (score <= 85) return 'opus';
  return 'fable';
}

/**
 * The environment of a dispatched `claude` run. Nobody answers a picker
 * there, so CCC_HEADLESS=1 tells Commander's routing hooks not to ask (the
 * CLI's entrypoint value cannot tell a print run from an attended Remote
 * Control session).
 */
function childEnv(base) {
  return Object.assign({}, base, { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: '70', CCC_HEADLESS: '1' });
}

module.exports = { childEnv: childEnv, dispatch: dispatch, dispatchWithRetry: dispatchWithRetry, dispatchAsync: dispatchAsync, retryPlan: retryPlan,scoreComplexity: scoreComplexity, estimateScope: estimateScope, isClaudeAvailable: isClaudeAvailable, getClaudeVersion: getClaudeVersion, generateSessionName: generateSessionName, getDefaultsForLevel: getDefaultsForLevel, estimateDispatchCost: estimateDispatchCost, selectModelForComplexity: selectModelForComplexity, MODEL_PRICING: MODEL_PRICING };
