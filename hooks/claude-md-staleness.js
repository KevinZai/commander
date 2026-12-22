'use strict';

// CC Commander — CLAUDE.md Staleness Check
// Type: PreToolUse (SessionStart equivalent — fires on first tool use)
// Reports a user-level CLAUDE.md that is missing, too long or old. It does not check for
// template sections: a short file with only project facts is healthy.

var fs = require('fs');
var path = require('path');
var os = require('os');

var MAX_AGE_DAYS = 30;
var MAX_LINES = 200;

function defaultPath() {
  var dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(dir, 'CLAUDE.md');
}

function checkStaleness(file, now) {
  var target = file || defaultPath();
  var stat = null;
  try { stat = fs.statSync(target); } catch (_) { /* missing or unreadable */ }
  if (!stat || !stat.isFile()) {
    return {
      stale: true,
      issues: ['CLAUDE.md not found at ' + target],
      suggestion: 'Start one from CLAUDE.md.template in your CC Commander install.',
    };
  }

  var issues = [];
  var content;
  try {
    content = fs.readFileSync(target, 'utf8');
  } catch (e) {
    return {
      stale: true,
      issues: ['CLAUDE.md at ' + target + ' could not be read (' + (e.code || e.message) + ')'],
      suggestion: 'Check the permissions on ' + target + '.',
    };
  }
  var lines = content.replace(/\n$/, '').split('\n').length;
  if (lines > MAX_LINES) {
    issues.push('CLAUDE.md is ' + lines + ' lines (target: under ' + MAX_LINES + ')');
  }

  var ageMs = (now || Date.now()) - stat.mtimeMs;
  var ageDays = Math.floor(ageMs / (1000 * 60 * 60 * 24));
  if (ageDays > MAX_AGE_DAYS) {
    issues.push('CLAUDE.md is ' + ageDays + ' days old (threshold: ' + MAX_AGE_DAYS + ')');
  }

  return {
    stale: issues.length > 0,
    issues: issues,
    suggestion: issues.length > 0 ? 'Ask Claude to prune ' + target + ', or run /doctor prompt-audit.' : null,
  };
}

function main() {
  var result = checkStaleness();
  if (!result.stale) return;
  var msg = '\n  CC Commander: Your CLAUDE.md may need a refresh:\n';
  result.issues.forEach(function(issue) {
    msg += '    - ' + issue + '\n';
  });
  msg += '\n  ' + result.suggestion + '\n';
  process.stdout.write(msg);
}

if (require.main === module) main();

module.exports = { checkStaleness: checkStaleness, MAX_LINES: MAX_LINES, MAX_AGE_DAYS: MAX_AGE_DAYS };
