'use strict';
// CC Commander Intelligence Layer — Licensed under MIT + Commons Clause.
// See docs/LICENSE-INTELLIGENCE.md for details. Free to use, not to sell.

var fs = require('fs');
var path = require('path');

// Same lane dir the plugin's session-end / knowledge-capture hooks write.
var lane = require('./lib/lane');
var KNOWLEDGE_DIR = path.join(lane.resolveLane().stateDir, 'knowledge');
// Lessons collected before lanes live in the shared ~/.claude/commander/knowledge. Writes go to the lane only; reads
// also include that legacy dir (read-only, never migrated or moved) so a non-default lane keeps its existing lessons.
var LEGACY_KNOWLEDGE_DIR = path.join(lane.legacyStateDir(), 'knowledge');

/** Lesson file paths from the lane dir plus the legacy dir; a lane copy wins over a legacy file with the same name. */
function lessonFiles() {
  var seen = {};
  var out = [];
  var dirs = [KNOWLEDGE_DIR];
  if (path.resolve(LEGACY_KNOWLEDGE_DIR) !== path.resolve(KNOWLEDGE_DIR)) dirs.push(LEGACY_KNOWLEDGE_DIR);
  dirs.forEach(function(dir) {
    var names;
    try { names = fs.readdirSync(dir); } catch (_e) { return; }
    names.forEach(function(f) {
      if (!f.endsWith('.json') || seen[f]) return;
      seen[f] = true;
      out.push(path.join(dir, f));
    });
  });
  return out;
}

function ensureDir() {
  if (!fs.existsSync(KNOWLEDGE_DIR)) fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });
}

/**
 * Extract lessons from a completed session and store them.
 * This is our CE /compound equivalent.
 * @param {object} session - Completed session object
 * @param {string} result - Claude Code output text
 * @returns {object} The saved lesson
 */
function extractAndStore(session, result) {
  ensureDir();
  var resultText = typeof result === 'string' ? result : JSON.stringify(result || '');

  var lesson = {
    id: 'kl-' + Date.now(),
    sessionId: session.id,
    timestamp: new Date().toISOString(),
    task: session.task || '',
    outcome: session.outcome || 'unknown',
    cost: session.cost == null ? null : session.cost,
    duration: session.duration || 0,
    // Extract keywords from task for future matching
    keywords: extractKeywords(session.task || ''),
    // Categorize by task type
    category: categorizeTask(session.task || ''),
    // Store result summary (first 1000 chars)
    resultSummary: resultText.slice(0, 1000),
    // Extract patterns
    patterns: {
      techStack: extractTechMentions(session.task + ' ' + resultText),
      errorPatterns: extractErrors(resultText),
      successPatterns: extractSuccesses(resultText),
    },
  };

  var filePath = path.join(KNOWLEDGE_DIR, lesson.id + '.json');
  fs.writeFileSync(filePath, JSON.stringify(lesson, null, 2));
  return lesson;
}

/**
 * Related category pairs with partial credit weights.
 * Keys and values are both category names; credit is awarded when
 * the lesson category and task category are in the same pair.
 */
var RELATED_CATEGORIES = {
  'web':     { 'react': 0.5 },
  'react':   { 'web': 0.5 },
  'api':     { 'backend': 0.5 },
  'backend': { 'api': 0.5 },
  'testing': { 'bugfix': 0.3, 'devops': 0.2 },
  'bugfix':  { 'testing': 0.3 },
  'devops':  { 'testing': 0.2 },
};

/**
 * Compute time decay multiplier for a lesson.
 * < 7 days → 2x, < 30 days → 1.5x, older → 1x.
 * @param {string} timestamp - ISO timestamp of the lesson
 * @returns {number}
 */
function timeDecayMultiplier(timestamp) {
  if (!timestamp) return 1;
  var ageMs = Date.now() - new Date(timestamp).getTime();
  var ageDays = ageMs / (1000 * 60 * 60 * 24);
  if (ageDays < 7) return 2;
  if (ageDays < 30) return 1.5;
  return 1;
}

/**
 * Score keyword relevance using fuzzy substring matching.
 * Exact match = 1.0 point; substring containment = 0.5 point.
 * @param {string[]} taskKeywords
 * @param {string[]} lessonKeywords
 * @returns {number}
 */
function fuzzyKeywordScore(taskKeywords, lessonKeywords) {
  var score = 0;
  taskKeywords.forEach(function(tk) {
    lessonKeywords.forEach(function(lk) {
      if (tk === lk) {
        score += 1.0;
      } else if (tk.indexOf(lk) >= 0 || lk.indexOf(tk) >= 0) {
        score += 0.5;
      }
    });
  });
  return score;
}

/**
 * Search knowledge base for lessons relevant to a task.
 * Uses time decay, fuzzy keyword matching, related-category credit,
 * and success/failure outcome weighting.
 *
 * @param {string} task - Task description to match against
 * @param {number} limit - Max results (default 3)
 * @returns {Array} Matching lessons sorted by relevance
 */
function searchRelevant(task, limit) {
  if (!limit) limit = 3;
  ensureDir();
  var taskKeywords = extractKeywords(task);
  if (taskKeywords.length === 0) return [];

  var taskCategory = categorizeTask(task);
  var lessons = listAll();

  var scored = lessons.map(function(lesson) {
    var keywordScore = fuzzyKeywordScore(taskKeywords, lesson.keywords || []);

    // Exact category match
    var categoryScore = 0;
    if (lesson.category === taskCategory) {
      categoryScore = 2;
    } else {
      // Related category partial credit
      var relations = RELATED_CATEGORIES[taskCategory] || {};
      if (relations[lesson.category]) {
        categoryScore = relations[lesson.category];
      }
    }

    var rawScore = keywordScore + categoryScore;
    if (rawScore === 0) return { lesson: lesson, score: 0 };

    // Outcome weighting
    var outcomeMult = 1;
    if (lesson.outcome === 'success') outcomeMult = 1.5;
    else if (lesson.outcome === 'error') outcomeMult = 1.2;

    // Time decay
    var decay = timeDecayMultiplier(lesson.timestamp);

    return { lesson: lesson, score: rawScore * outcomeMult * decay };
  });

  return scored
    .filter(function(s) { return s.score > 0; })
    .sort(function(a, b) { return b.score - a.score; })
    .slice(0, limit)
    .map(function(s) { return s.lesson; });
}

/**
 * Build a system prompt injection from relevant past lessons.
 * "We hit this before, solution's here."
 * @param {string} task - Current task
 * @returns {string} System prompt addition (empty if no matches)
 */
function buildKnowledgePrompt(task) {
  if (!task) return '';
  var relevant = searchRelevant(task, 3);
  if (relevant.length === 0) return '';

  var parts = ['\n\n--- PAST LESSONS (from CC Commander knowledge base) ---'];
  relevant.forEach(function(lesson, i) {
    parts.push('\nLesson ' + (i + 1) + ': ' + lesson.task);
    parts.push('Outcome: ' + lesson.outcome + ' | Cost: ' + (lesson.cost == null ? 'unknown' : '$' + lesson.cost.toFixed(2)));
    if (lesson.patterns.techStack.length > 0) {
      parts.push('Tech used: ' + lesson.patterns.techStack.join(', '));
    }
    if (lesson.patterns.errorPatterns.length > 0) {
      parts.push('Known issues: ' + lesson.patterns.errorPatterns.join('; '));
    }
    if (lesson.patterns.successPatterns.length > 0) {
      parts.push('What worked: ' + lesson.patterns.successPatterns.join('; '));
    }
    if (lesson.resultSummary) {
      parts.push('Summary: ' + lesson.resultSummary.slice(0, 300));
    }
  });
  parts.push('\n--- END PAST LESSONS ---');
  return parts.join('\n');
}

/**
 * Get all stored lessons.
 * @returns {Array}
 */
function listAll() {
  try {
    return lessonFiles()
      .map(function(f) {
        try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
        catch (_e) { return null; }
      })
      .filter(Boolean)
      .sort(function(a, b) { return String(b.timestamp || '').localeCompare(String(a.timestamp || '')); });
  } catch (_e) { return []; }
}

/**
 * Get knowledge stats.
 * @returns {object}
 */
function getStats() {
  var all = listAll();
  var categories = {};
  var totalCost = 0;
  var measuredCostSessions = 0;
  all.forEach(function(l) {
    categories[l.category] = (categories[l.category] || 0) + 1;
    if (Number.isFinite(l.cost)) { totalCost += l.cost; measuredCostSessions++; }
  });
  return { total: all.length, categories: categories, totalCost: totalCost, costCoverage: 'measured-only', measuredCostSessions: measuredCostSessions, unknownCostSessions: all.length - measuredCostSessions };
}

// ─── Extraction Helpers ───────────────────────────────────────────

var STOP_WORDS = ['a','an','the','is','it','to','of','in','for','on','with','and','or','but','that','this','my','your','i','we','me','do','be','at','by','from','as'];

function extractKeywords(text) {
  return text.toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(function(w) { return w.length > 2 && STOP_WORDS.indexOf(w) < 0; })
    .filter(function(w, i, arr) { return arr.indexOf(w) === i; }); // dedupe
}

function categorizeTask(task) {
  var t = task.toLowerCase();
  if (/\b(website|web app|landing|frontend|react|next|html|css|ui|ux)\b/.test(t)) return 'web';
  if (/\b(api|backend|server|rest|graphql|endpoint|database)\b/.test(t)) return 'api';
  if (/\b(cli|script|tool|automation|bash)\b/.test(t)) return 'cli';
  if (/\b(blog|article|content|writing|post|copy)\b/.test(t)) return 'content';
  if (/\b(social|twitter|linkedin|instagram|thread)\b/.test(t)) return 'social';
  if (/\b(email|campaign|newsletter|sequence)\b/.test(t)) return 'email';
  if (/\b(research|analysis|competitive|market|audit|seo)\b/.test(t)) return 'research';
  if (/\b(test|testing|e2e|unit|integration|qa)\b/.test(t)) return 'testing';
  if (/\b(deploy|ci|cd|docker|aws|infrastructure)\b/.test(t)) return 'devops';
  if (/\b(fix|bug|debug|error|issue|broken)\b/.test(t)) return 'bugfix';
  return 'general';
}

function extractTechMentions(text) {
  var techs = ['react','next','vue','angular','svelte','express','fastify','node','python','typescript',
    'javascript','tailwind','prisma','drizzle','postgres','mongodb','redis','docker','aws','vercel',
    'supabase','firebase','graphql','rest','websocket','playwright','vitest','jest'];
  var t = text.toLowerCase();
  return techs.filter(function(tech) { return t.indexOf(tech) >= 0; });
}

function extractErrors(text) {
  var patterns = [];
  var t = text.toLowerCase();
  if (t.indexOf('error') >= 0 || t.indexOf('failed') >= 0 || t.indexOf('bug') >= 0) {
    // Extract lines containing error keywords
    text.split('\n').forEach(function(line) {
      if (/error|failed|exception|crash|undefined|null/i.test(line) && line.length < 200) {
        patterns.push(line.trim().slice(0, 150));
      }
    });
  }
  return patterns.slice(0, 5);
}

function extractSuccesses(text) {
  var patterns = [];
  text.split('\n').forEach(function(line) {
    if (/✓|passed|success|complete|shipped|deployed|working/i.test(line) && line.length < 200) {
      patterns.push(line.trim().slice(0, 150));
    }
  });
  return patterns.slice(0, 5);
}

function loadAllLessons() {
  var lessons = [];
  lessonFiles().forEach(function(f) {
    try { lessons.push(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch(_) {}
  });
  return lessons;
}

/**
 * Return aggregated insights for a specific category.
 * Useful for displaying contextual tips before dispatching a task.
 *
 * @param {string} category - Task category (e.g. 'web', 'api', 'testing')
 * @returns {{ topPatterns: string[], commonErrors: string[], avgCost: number|null, successRate: number }}
 */
function getInsights(category) {
  var lessons = loadAllLessons();
  var relevant = lessons.filter(function(l) { return l.category === category; });

  if (relevant.length === 0) {
    return { topPatterns: [], commonErrors: [], avgCost: 0, successRate: 0 };
  }

  var successes = relevant.filter(function(l) { return l.outcome === 'success'; });
  var failures  = relevant.filter(function(l) { return l.outcome !== 'success'; });

  var measured = relevant.filter(function(l) { return Number.isFinite(l.cost); });
  var totalCost = measured.reduce(function(s, l) { return s + l.cost; }, 0);
  var avgCost = measured.length ? Math.round((totalCost / measured.length) * 100) / 100 : null;
  var successRate = Math.round((successes.length / relevant.length) * 100);

  // Gather top success patterns (from success sessions, deduplicated)
  var patternCounts = {};
  successes.forEach(function(l) {
    (l.patterns && l.patterns.successPatterns || []).forEach(function(p) {
      patternCounts[p] = (patternCounts[p] || 0) + 1;
    });
  });
  var topPatterns = Object.keys(patternCounts)
    .sort(function(a, b) { return patternCounts[b] - patternCounts[a]; })
    .slice(0, 5);

  // Gather common error patterns (from failed sessions, deduplicated)
  var errorCounts = {};
  failures.forEach(function(l) {
    (l.patterns && l.patterns.errorPatterns || []).forEach(function(e) {
      errorCounts[e] = (errorCounts[e] || 0) + 1;
    });
  });
  var commonErrors = Object.keys(errorCounts)
    .sort(function(a, b) { return errorCounts[b] - errorCounts[a]; })
    .slice(0, 5);

  return { topPatterns: topPatterns, commonErrors: commonErrors, avgCost: avgCost, successRate: successRate, measuredCostSessions: measured.length, unknownCostSessions: relevant.length - measured.length };
}

function getModelPreference(category) {
  var lessons = loadAllLessons();
  var relevant = lessons.filter(function(l) { return l.category === category; });
  if (relevant.length < 3) return null;
  var successes = relevant.filter(function(l) { return l.outcome === 'success'; });
  var measured = successes.filter(function(l) { return Number.isFinite(l.cost); });
  var avgCost = measured.length ? measured.reduce(function(s, l) { return s + l.cost; }, 0) / measured.length : null;
  var successRate = relevant.length > 0 ? successes.length / relevant.length : 0;
  return {
    category: category,
    sessions: relevant.length,
    successRate: Math.round(successRate * 100),
    avgCost: avgCost == null ? null : Math.round(avgCost * 100) / 100,
    measuredCostSessions: measured.length,
    unknownCostSessions: successes.length - measured.length,
    suggestion: successRate > 0.8 ? 'High success rate for ' + category + ' tasks' : 'Consider more thorough specs for ' + category + ' tasks',
  };
}

module.exports = { getModelPreference: getModelPreference, loadAllLessons: loadAllLessons,
  KNOWLEDGE_DIR: KNOWLEDGE_DIR, LEGACY_KNOWLEDGE_DIR: LEGACY_KNOWLEDGE_DIR,
  extractAndStore: extractAndStore,
  searchRelevant: searchRelevant,
  buildKnowledgePrompt: buildKnowledgePrompt,
  listAll: listAll,
  getStats: getStats,
  getInsights: getInsights,
  extractKeywords: extractKeywords,
  categorizeTask: categorizeTask,
  timeDecayMultiplier: timeDecayMultiplier,
  fuzzyKeywordScore: fuzzyKeywordScore,
  RELATED_CATEGORIES: RELATED_CATEGORIES,
};
