'use strict';
// CC Commander Intelligence Layer — Licensed under MIT + Commons Clause.
// See docs/LICENSE-INTELLIGENCE.md for details. Free to use, not to sell.

var childProcess = require('child_process');
var path = require('path');
var fs = require('fs');
var timers = require('node:timers/promises');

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
 * max (93-100) targets Fable 5.2; xhigh (81-92) is suitable for Opus 5.6 or Fable 5.2.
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
 *   81-92: advanced (60 turns, $15, xhigh) — flagship tier (Fable 5.2 / Opus 5.6), adaptive thinking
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
 * Model pricing ($/MTok, as of 2026-12-21 — update as Anthropic changes pricing).
 * Accuracy: ±30%. Used for pre-dispatch estimates, not billing.
 * List prices per MTok on the Claude API, verified 2026-10-13 against the
 * models overview (docs/reference/platform-facts-2026-10.md §1; Fable 5.2 verified 2026-11-09, Opus 5.6 and Sonnet 5.6 2026-12-21):
 * Fable 5.2 $8/$40 · Opus 5.6 $4/$20 · Sonnet 5.6 $2/$10 · Haiku 5.5 $0.10/$0.50.
 * Fast mode bills 2× the standard rate; Opus 5.6 has no fast mode on the Claude API.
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
 * A dollar amount a caller supplied: null when it was left out (undefined or null), otherwise the number.
 * Anything that is not a plain non-negative amount throws, as does zero unless `allowZero`: a budget or
 * ceiling that was asked for and cannot be applied must stop the dispatch, not vanish from it.
 */
function parseDollars(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return parseFloat(value);
  return NaN;
}

function dollarAmount(value, name, allowZero) {
  if (value === undefined || value === null) return null;
  var n = parseDollars(value);
  if (!isFinite(n) || n < 0 || (n === 0 && !allowZero)) {
    throw dispatchError('Invalid ' + name + ': ' + JSON.stringify(value) + '. Give a dollar amount ' + (allowZero ? 'of 0 or more' : 'above 0') + ', such as 5 or 2.50.', 'invalid-option');
  }
  return n;
}

var DEFAULT_COST_BLOCK_USD = 2.00;

/**
 * Decide whether a run may start, without printing. Returns
 * { allowed, reason, estimate, ceiling, ceilingSource, warn, message }.
 *
 * The ceiling, in order:
 *   1. `costCeilingUsd`, when the caller gives one. Zero is a ceiling: nothing runs under it.
 *   2. the run's budget, when the person running the command chose it (`options.budgetFromCaller`, the
 *      `--budget` flag) and it is above the configured threshold. Asking for a $10 run is the go-ahead.
 *   3. the operator's costBlockThresholdUsd. A numeric string ("0.25") is read as that amount; a value that
 *      is not a dollar amount refuses the run rather than falling back to the $2 default, which would raise
 *      the operator's limit (Codex #341 F5).
 * A ceiling the caller gives is checked before the haiku and under-$0.10 shortcuts: they skip only the
 * operator's threshold, never a ceiling the caller set (Codex #341 F4).
 * A budget picked for the run by a level default or by complexity scoring never raises the ceiling: the
 * operator's threshold wins, and the caller asks the person or refuses (CC-2257).
 * @param {string} task
 * @param {{ model?: string, effort?: string, maxTurns?: number, maxBudgetUsd?: number, budgetFromCaller?: boolean }} options
 * @param {number} [costCeilingUsd] - Explicit ceiling (dispatch option `costCeiling`)
 */
function evaluateCostGate(task, options, costCeilingUsd) {
  options = options || {};
  var explicitCeiling = dollarAmount(costCeilingUsd, 'cost ceiling (costCeiling)', true);
  var budget = dollarAmount(options.maxBudgetUsd, 'budget (maxBudgetUsd)', false);
  var config = loadCostConfig();
  if (!config.costGateEnabled || process.env.CC_COST_GATE === 'off') {
    return { allowed: true, reason: 'cost-gate disabled', estimate: null, ceiling: null, ceilingSource: null, warn: false };
  }

  var estimate = estimateDispatchCost(task, options);
  var threshold = config.costBlockThresholdUsd;
  var configured = threshold === undefined ? DEFAULT_COST_BLOCK_USD : parseDollars(threshold);
  var ceiling = configured;
  var ceilingSource = 'config';
  if (explicitCeiling != null) {
    ceiling = explicitCeiling;
    ceilingSource = 'explicit';
  } else if (!isFinite(configured) || configured < 0) {
    var badConfigPath = 'commander/config.json';
    try { badConfigPath = require('./lib/lane').readable('config.json'); } catch (_e) {}
    return {
      allowed: false, reason: 'invalid-cost-config', estimate: estimate, ceiling: null, ceilingSource: 'config-invalid', warn: false,
      message: '\u{1F4B0} Not started: costBlockThresholdUsd in ' + badConfigPath + ' is ' + JSON.stringify(threshold)
        + ', which is not a dollar amount, so the cost ceiling cannot be applied. Set it to a number such as 2 or 0.25, or set CC_COST_GATE=off to turn the gate off.',
    };
  } else if (options.budgetFromCaller === true && budget != null && budget > configured) {
    ceiling = budget;
    ceilingSource = 'caller-budget';
  }
  function verdict(allowed, reason, extra) {
    return Object.assign({ allowed: allowed, reason: reason, estimate: estimate, ceiling: ceiling, ceilingSource: ceilingSource, warn: false }, extra || {});
  }

  var range = 'estimated cost $' + estimate.estimateLow + '-$' + estimate.estimateHigh + ' (' + estimate.breakdown + ')';
  var gateOff = 'set CC_COST_GATE=off to turn the gate off';
  // A zero ceiling comes before the cheap-run shortcuts below: it allows no run at all.
  if (explicitCeiling === 0) {
    return verdict(false, 'cost-ceiling-exceeded', {
      message: '\u{1F4B0} Not started: this dispatch was given a $0 cost ceiling, which allows no run (' + range + '). To run it, raise the costCeiling it was given, or ' + gateOff + '.',
    });
  }

  // Haiku and sub-$0.10 runs skip the operator's threshold, but not a ceiling the caller set.
  if (ceilingSource !== 'explicit') {
    // No ceiling is recorded for them, so a retry is judged by the same shortcut, not by the threshold.
    if (estimate.modelKey === 'haiku') return verdict(true, 'haiku-fast', { ceiling: null });
    if (estimate.estimateHigh < 0.10) return verdict(true, 'under-threshold', { ceiling: null });
  }

  if (estimate.estimateHigh > ceiling) {
    var configPath = 'commander/config.json';
    try { configPath = require('./lib/lane').readable('config.json'); } catch (_e) {}
    var enough = Math.ceil(estimate.estimateHigh);
    // Name only what changes the outcome for this ceiling.
    var over;
    var howToRun;
    if (ceilingSource === 'explicit') {
      over = 'the $' + ceiling + ' cost ceiling this dispatch was given';
      howToRun = 'To run it, raise the costCeiling it was given, or ' + gateOff + '.';
    } else if (ceilingSource === 'caller-budget') {
      over = 'the $' + ceiling + ' budget you gave it';
      howToRun = 'To run it, give it a budget that covers the estimate (--budget ' + enough + '), or ' + gateOff + '.';
    } else {
      over = 'your $' + ceiling + ' cost ceiling (costBlockThresholdUsd in ' + configPath + ')';
      howToRun = (budget != null && budget > ceiling ? 'The $' + budget + ' budget was picked for this run, not by you, so it does not raise the ceiling. ' : '')
        + 'To run it, give it a budget of your own that covers the estimate (ccc --dispatch --budget ' + enough + ' -- "task"), raise costBlockThresholdUsd, or ' + gateOff + '.';
    }
    return verdict(false, 'cost-ceiling-exceeded', { message: '\u{1F4B0} Not started: ' + range + ' is over ' + over + '. ' + howToRun });
  }

  return verdict(true, 'within-threshold', { warn: estimate.estimateHigh > config.costWarnThresholdUsd, warnThreshold: config.costWarnThresholdUsd });
}

/**
 * evaluateCostGate(), plus the estimate on stderr when an allowed run is over the warn threshold.
 */
function checkCostCeiling(task, options, costCeilingUsd) {
  var check = evaluateCostGate(task, options, costCeilingUsd);
  if (check.allowed && check.warn) {
    process.stderr.write('\n\u26A0\uFE0F  Cost estimate: $' + check.estimate.estimateLow + '-$' + check.estimate.estimateHigh + ' (' + check.estimate.breakdown + ')\n');
    process.stderr.write('   Threshold: $' + check.warnThreshold + ' warn / $' + check.ceiling + ' block. Set CC_COST_GATE=off to skip.\n\n');
  }
  return check;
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

function showStreamMessage(evt) {
  var content = evt.message?.content;
  if (!Array.isArray(content)) return;
  content.forEach(function(block) {
    if (!block) return;
    if (evt.type === 'assistant' && block.type === 'text' && typeof block.text === 'string') {
      process.stdout.write(block.text);
    } else if (evt.type === 'assistant' && block.type === 'tool_use') {
      var toolLabel = typeof block.name === 'string' && block.name || 'unknown';
      var input = block.input || {};
      var toolInput = '';
      if (typeof input.command === 'string') toolInput = input.command.slice(0, 120);
      else if (typeof input.pattern === 'string') toolInput = input.pattern;
      else if (typeof input.file_path === 'string') toolInput = input.file_path;
      else if (typeof input.query === 'string') toolInput = input.query.slice(0, 80);
      else if (typeof input.url === 'string') toolInput = input.url.slice(0, 80);
      process.stdout.write('\n  \x1b[38;5;245m[\u2699 ' + toolLabel + (toolInput ? ': ' + toolInput : '') + ']\x1b[0m\n');
    } else if (evt.type === 'user' && block.type === 'tool_result' && typeof block.content === 'string' && block.content) {
      var preview = block.content.slice(0, 150).replace(/\n/g, ' ');
      process.stdout.write('  \x1b[38;5;240m' + preview + '\x1b[0m\n');
    }
  });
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
  // A budget or ceiling that was asked for is applied or the dispatch stops; a zero or non-numeric budget
  // used to start the run with no dollar cap at all.
  var maxBudgetUsd = dollarAmount(options.maxBudgetUsd, 'budget (maxBudgetUsd)', false);
  var costCeiling = dollarAmount(options.costCeiling, 'cost ceiling (costCeiling)', true);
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

  function costRefusal(gateMessage) {
    if (sync) {
      if (stream) return Promise.reject(dispatchError(gateMessage, 'cost-gate'));
      throw dispatchError(gateMessage, 'cost-gate');
    }
    return { error: gateMessage, kind: 'cost-gate' };
  }

  // Cost-intelligence gate: warn/block before dispatching
  var ceilingInForce = null;
  if (!resume && task) {
    var costCheck = checkCostCeiling(task, { model: model || 'sonnet', effort: effort, maxTurns: maxTurns, maxBudgetUsd: maxBudgetUsd, budgetFromCaller: options.budgetFromCaller === true }, costCeiling);
    ceilingInForce = costCheck.ceiling;
    if (!costCheck.allowed) return costRefusal(costCheck.message || 'Cost ceiling exceeded');
  } else if (costCeiling != null && !(process.env.CC_COST_GATE === 'off' || !loadCostConfig().costGateEnabled)) {
    // A resumed session has no task text to estimate, so a ceiling the caller gave is applied as the run's
    // dollar cap: the run stops at it, and a $0 ceiling starts nothing (Codex #341 F4).
    if (costCeiling === 0) {
      return costRefusal('\u{1F4B0} Not started: this dispatch was given a $0 cost ceiling, which allows no run. To run it, raise the costCeiling it was given, or set CC_COST_GATE=off to turn the gate off.');
    }
    if (maxBudgetUsd == null || maxBudgetUsd > costCeiling) maxBudgetUsd = costCeiling;
    ceilingInForce = costCeiling;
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

  // A zero exit code alone does not mean the CLI completed the task.
  function finishResult(result, code, stderr, sessionId) {
    if (code !== 0 || result?.is_error || /^error_/.test(result?.subtype)) {
      var reason = code !== 0 ? 'Claude Code exited with code ' + code : 'Claude Code reported a failed result';
      var detail = failureDetail(result, options) || stderr.trim().slice(-300);
      throw runFailure(reason + (detail ? ': ' + detail : ''), classifyCliFailure(result, stderr), result, ceilingInForce, maxBudgetUsd);
    }
    if (!result || (result.type !== 'result' && result.result === undefined)) {
      throw runFailure('Claude Code exited without a complete result', 'fatal', null, ceilingInForce, maxBudgetUsd);
    }
    var cost = resultCost(result) ?? 0;
    if (stream && !bare) {
      return { result: result.result ?? '', session_id: result.session_id || sessionId || null, cost_usd: cost };
    }
    // Keep the full --output-format json payload for callers that use its other fields.
    result.cost_usd = cost;
    return result;
  }

  if (stream) {
    if (options.signal?.aborted) return Promise.reject(options.signal.reason);
    validateCwd(cwd);
    recordDispatchAccounting(task, options);
    var childProc = null;
    var promise = new Promise(function(resolve, reject) {
      childProc = childProcess.spawn(command, args, {
        cwd: cwd || process.cwd(),
        env: env,
        signal: options.signal,
        stdio: ['inherit', 'pipe', 'pipe'],
      });
      var proc = childProc;

      var output = '';
      var lastResult = null;
      var sessionId = null;

      if (bare) {
        proc.stdout.setEncoding('utf8').on('data', function(text) {
          output += text;
          process.stdout.write(text);
        });
      } else {
        // readline decodes UTF-8 across writes and emits a final line even without a newline.
        var lines = require('node:readline').createInterface({ input: proc.stdout, crlfDelay: Infinity });
        lines.on('error', reject);
        lines.on('line', function(line) {
          var evt;
          try { evt = JSON.parse(line); } catch (_e) { return; } // Ignore non-JSON startup messages.
          if (!evt) return;
          if (evt.type === 'system' && evt.subtype === 'init') sessionId = evt.session_id;
          if (evt.type === 'result') lastResult = evt;
          showStreamMessage(evt);
        });
      }

      var stderrTail = '';
      proc.stderr.setEncoding('utf8').on('data', function(errText) {
        stderrTail = (stderrTail + errText).slice(-STDERR_TAIL_CHARS);
        process.stderr.write(errText);
      });

      proc.on('close', function(code) {
        try {
          resolve(finishResult(bare ? parseResultJson(output) : lastResult, code, stderrTail, sessionId));
        } catch (err) {
          reject(err);
        }
      });

      proc.on('error', function(err) {
        if (err.code === 'ABORT_ERR') {
          reject(err);
        } else if (err.code === 'ENOENT') {
          reject(dispatchError('Claude Code CLI not found. Install it with: npm install -g @anthropic-ai/claude-code', 'cli-not-found'));
        } else {
          reject(dispatchError('Claude Code dispatch failed: ' + err.message, 'fatal'));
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
  } catch (err) {
    try { childProcess.execSync('which claude', { encoding: 'utf8' }); }
    catch (_e2) { throw dispatchError('Claude Code CLI not found. Install: npm i -g @anthropic-ai/claude-code', 'cli-not-found'); }
    // err.code is set when the process could not be run to completion (ETIMEDOUT is this dispatcher's own
    // 10 minute limit, ENOBUFS its output cap): rerunning the whole task would hit the same wall.
    var failedSync = err.code ? null : parseResultJson(err.stdout);
    var stderrText = err.stderr ? err.stderr.toString() : '';
    var message = failureDetail(failedSync, options) || (stderrText ? stderrText.slice(0, 200) : err.message);
    throw runFailure('Claude Code dispatch failed: ' + message, err.code ? 'fatal' : classifyCliFailure(failedSync, stderrText), failedSync, ceilingInForce, maxBudgetUsd);
  }
  return finishResult(parseResultJson(stdout), 0, '');
}

// ─── Failure classification ───────────────────────────────────

var STDERR_TAIL_CHARS = 4000;

/** An Error carrying why the dispatch failed; retryPlan() reads `kind`. */
function dispatchError(message, kind) {
  var e = new Error(message);
  e.kind = kind;
  return e;
}

/** What a result says the run spent, in USD, or null when it does not say. */
function resultCost(result) {
  if (!result) return null;
  var cost = typeof result.total_cost_usd === 'number' ? result.total_cost_usd : result.cost_usd;
  return typeof cost === 'number' && isFinite(cost) && cost >= 0 ? cost : null;
}

/**
 * The Error for a `claude` run that started and failed. Beside `kind` it carries what retryPlan() needs
 * to keep one task inside one budget: `costUsd`, what the failed attempt reported spending (null when it
 * reported nothing), and `costCeiling`, the cost ceiling the task was started under.
 */
function runFailure(message, kind, result, ceilingInForce, budgetCap) {
  var e = dispatchError(message, kind);
  e.costUsd = resultCost(result);
  e.costCeiling = ceilingInForce;
  // The --max-budget-usd the attempt actually ran with: for a resumed run that is the caller's ceiling,
  // which the options do not carry as a budget (Codex #341 round 3, F1).
  e.budgetCap = typeof budgetCap === 'number' ? budgetCap : null;
  return e;
}

/** The CLI's result object from `--output-format json` output, or null. */
function parseResultJson(stdout) {
  var text = typeof stdout === 'string' ? stdout.trim() : '';
  var start = text.lastIndexOf('\n{') + 1;
  if (!text || text[start] !== '{') return null;
  try {
    var parsed = JSON.parse(text.slice(start));
    var isResult = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed.type === undefined || parsed.type === 'result');
    return isResult ? parsed : null;
  } catch (_e) {
    return null;
  }
}

/** Each error a failed result reports: what the CLI reported, never the model's answer. */
function resultErrors(result) {
  if (!result) return [];
  var parts = [];
  if (Array.isArray(result.errors)) parts = result.errors.filter(function(x) { return typeof x === 'string'; });
  if (result.is_error && typeof result.result === 'string') parts.push(result.result);
  return parts.filter(function(x) { return x.trim(); });
}

/** The error text of a failed result, as one line of prose. */
function resultErrorText(result) {
  return resultErrors(result).join(' ');
}

/** A one-line reason for a failed result, or '' when the result says nothing useful. */
function failureDetail(result, options) {
  if (!result) return '';
  if (result.subtype === 'error_max_turns') {
    return 'stopped at the turn limit (' + ((options && options.maxTurns) || 30) + ' turns) before finishing. Raise --max-turns to give it more.';
  }
  if (result.subtype === 'error_max_budget_usd') {
    var cap = options && options.maxBudgetUsd;
    return 'stopped at its ' + (cap ? '$' + cap + ' ' : '') + 'budget before finishing. Raise it with --budget N on ccc --dispatch.';
  }
  return resultErrorText(result).replace(/\s+/g, ' ').trim().slice(0, 300);
}

// Transient failures only. Each pattern names the API's own error wording, and it is matched against
// the cause the CLI reported, never the model's answer, so a task about "rate limiting" or one that
// prints "context" cannot look like a retryable failure.
var RATE_LIMIT_TEXT = /\bAPI Error: 429\b|\brate_limit_error\b/;
var SERVER_TEXT = /\bAPI Error: (?:Repeated )?5\d\d\b|\boverloaded_error\b/;
var NETWORK_TEXT = /\bAPI Error: Connection error\b|\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)\b|\bsocket hang up\b|\bfetch failed\b/;

/**
 * The transient kind one error names, or 'fatal'. A text that names two different transient kinds is
 * ambiguous and counts as 'fatal'.
 */
function transientKind(text) {
  var kinds = [];
  if (RATE_LIMIT_TEXT.test(text)) kinds.push('rate-limit');
  if (SERVER_TEXT.test(text)) kinds.push('server');
  if (NETWORK_TEXT.test(text)) kinds.push('network');
  return kinds.length === 1 ? kinds[0] : 'fatal';
}

/**
 * One kind for all the errors a result reports. Each error is classified on its own, by its last line, never joined to the
 * others: a run is retried only when every reported error names the same transient cause. A recovered
 * connection warning beside a permanent error (an invalid configuration, say) is a conflict, and a
 * conflicting or ambiguous cause is 'fatal' (Codex #341 F7).
 */
function reportedKind(errors) {
  // A multi-line error ends on the cause it stopped with; lines before it are what it went through.
  var kinds = errors.map(function(text) {
    var lines = text.split(/\r?\n/).filter(function(line) { return line.trim(); });
    return transientKind(lines[lines.length - 1]);
  });
  return kinds.every(function(k) { return k === kinds[0]; }) ? kinds[0] : 'fatal';
}

/**
 * Why a `claude` run that exited non-zero failed: 'rate-limit', 'server' or 'network' (transient,
 * retried), or 'max-turns', 'budget' or 'fatal' (not retried).
 *
 * One source decides, in this order, and a later one is never consulted once an earlier one speaks:
 *   1. the result's subtype (turn limit, budget) and its api_error_status;
 *   2. the errors the result reports (`errors`, and `result` when is_error), each classified on its own:
 *      transient only when every one names the same transient cause;
 *   3. only when the result names no cause, or there is no result: the last line the CLI wrote to
 *      stderr, the diagnostic it died on.
 * Earlier stderr lines are not read. A connection warning the run recovered from says nothing about why
 * it ended, and read beside a reported cause it turned a permanent failure into a "network" retry.
 * Anything unrecognized is 'fatal'.
 * @param {object|null} result - the CLI's result object, when one was printed
 * @param {string} [stderr]
 */
function classifyCliFailure(result, stderr) {
  if (result) {
    if (result.subtype === 'error_max_turns') return 'max-turns';
    if (result.subtype === 'error_max_budget_usd') return 'budget';
    if (result.subtype === 'error_max_structured_output_retries') return 'fatal';
    var status = Number(result.api_error_status);
    if (status === 429) return 'rate-limit';
    if (status >= 500 && status <= 599) return 'server';
    if (status >= 400 && status <= 499) return 'fatal';
    var reported = resultErrors(result);
    if (reported.length) return reportedKind(reported);
  }
  var lines = (typeof stderr === 'string' ? stderr.slice(-STDERR_TAIL_CHARS) : '').split(/\r?\n/).filter(function(line) { return line.trim(); });
  return lines.length ? transientKind(lines[lines.length - 1]) : 'fatal';
}

function isClaudeAvailable() {
  try { childProcess.execSync('which claude', { encoding: 'utf8', stdio: 'pipe' }); return true; } catch (_e) { return false; }
}

function getClaudeVersion() {
  try { return childProcess.execSync('claude --version', { encoding: 'utf8', stdio: 'pipe' }).trim(); } catch (_e) { return null; }
}

var MAX_DISPATCH_RETRIES = 2;
// Kinds worth a second attempt, with the wait before it. Everything else fails once: a run that hit its
// turn limit, its budget, a bad argument or a model error would fail the same way again, and a rerun
// repeats (and bills) the whole task (CC-2257).
var RETRYABLE = {
  'rate-limit': { delayMs: 60000, label: 'Rate limited' },
  'server': { delayMs: 30000, label: 'Claude API unavailable' },
  'network': { delayMs: 5000, label: 'Network error' },
};
// A retry with less than this left of the task's budget could not do anything.
var MIN_RETRY_BUDGET_USD = 0.01;

/**
 * Retry policy shared by dispatchWithRetry and dispatchAsync. Throws the error unchanged when it must
 * not be retried; otherwise returns { delayMs, options } for the next attempt.
 *
 * A task has one budget, however many attempts it takes. A retry happens only when the failure is a
 * RETRYABLE kind and the failed attempt reported what it spent (`err.costUsd`): the next attempt gets
 * what is left of `maxBudgetUsd`, not the full amount again, and no attempt is made when nothing is
 * left. An attempt that did not report its spend is not replayed, since it may have billed anything up
 * to the whole budget. The retry runs under the cost ceiling the task already passed (`err.costCeiling`),
 * so a smaller remaining budget does not turn the retry into a cost-gate refusal.
 */
function retryPlan(err, options, retries) {
  options = options || {};
  var retry = err && Object.prototype.hasOwnProperty.call(RETRYABLE, err.kind) ? RETRYABLE[err.kind] : null;
  if (!retry || retries >= MAX_DISPATCH_RETRIES) throw err;
  var spent = err.costUsd;
  if (typeof spent !== 'number' || !isFinite(spent) || spent < 0) {
    err.notRetried = 'spend-unknown';
    process.stderr.write('\n  ' + retry.label + '. Not retried: the failed attempt did not report what it spent, so a rerun could go over the task\'s budget.\n');
    throw err;
  }
  var next = Object.assign({}, options);
  // The cap the failed attempt actually ran under, as dispatch() recorded it (for a resumed run, the lower
  // of its budget and the caller's ceiling); the requested budget only when no cap was recorded. Each
  // attempt's spend comes off that, so retries cannot reset it (Codex #341 rounds 3 and 4, F1).
  var cap = typeof err.budgetCap === 'number' ? err.budgetCap : (options.maxBudgetUsd != null ? Number(options.maxBudgetUsd) : null);
  if (typeof cap === 'number') {
    // Whole cents, rounded down; the epsilon keeps 7.5 - 7.49 at one cent instead of 0.99 of one.
    var remaining = Math.floor((cap - spent) * 100 + 1e-6) / 100;
    if (!(remaining >= MIN_RETRY_BUDGET_USD)) {
      err.notRetried = 'budget-spent';
      process.stderr.write('\n  ' + retry.label + '. Not retried: the failed attempt spent $' + spent.toFixed(2) + ' of the task\'s $' + cap + ' budget, and nothing is left for another.\n');
      throw err;
    }
    next.maxBudgetUsd = remaining;
  }
  if (typeof err.costCeiling === 'number') next.costCeiling = err.costCeiling;
  process.stderr.write('\n  ' + retry.label + '. Waiting ' + (retry.delayMs / 1000) + 's, then retrying (' + (retries + 1) + '/' + MAX_DISPATCH_RETRIES + ')'
    + (next.maxBudgetUsd != null ? ' with the $' + next.maxBudgetUsd + ' left of its budget' : '') + '...\n');
  return { delayMs: retry.delayMs, options: next };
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
    // The same signal follows the task through every process and retry delay.
    var signal = options?.signal;
    if (signal?.aborted) throw signal.reason;
    var plan = retryPlan(err, options, retries);
    var next = function() { return dispatchWithRetry(task, plan.options, retries + 1); };
    if (plan.delayMs) return timers.setTimeout(plan.delayMs, undefined, { signal }).then(next);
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
  var opts = options || {};
  var signal = opts.signal;
  var sleep = (deps && deps.sleep) || function(ms) { return timers.setTimeout(ms, undefined, { signal }); };
  for (var attempt = 0; ; attempt++) {
    if (signal?.aborted) throw signal.reason;
    try {
      var result = await run(task, opts);
      if (result && typeof result === 'object' && result.error && result.result === undefined && !result.async) {
        throw dispatchError(String(result.error), result.kind);
      }
      return result;
    } catch (err) {
      if (signal?.aborted) throw signal.reason;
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

module.exports = { childEnv: childEnv, dispatch: dispatch, dispatchWithRetry: dispatchWithRetry, dispatchAsync: dispatchAsync, retryPlan: retryPlan, classifyCliFailure: classifyCliFailure, checkCostCeiling: checkCostCeiling, evaluateCostGate: evaluateCostGate, scoreComplexity: scoreComplexity, estimateScope: estimateScope, isClaudeAvailable: isClaudeAvailable, getClaudeVersion: getClaudeVersion, generateSessionName: generateSessionName, getDefaultsForLevel: getDefaultsForLevel, estimateDispatchCost: estimateDispatchCost, selectModelForComplexity: selectModelForComplexity, MODEL_PRICING: MODEL_PRICING };
