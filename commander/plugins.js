'use strict';

var fs = require('fs');
var path = require('path');
var telemetry = (function() { try { return require('./lib/telemetry-cjs'); } catch (_e) { return { track: function() {} }; } })();

/**
 * Known plugin packages and their skill-to-phase mapping.
 * CC Commander scans for these and uses them when available.
 * Attribution: each package credited to its author.
 */
var KNOWN_PACKAGES = {
  gstack: {
    name: 'gstack',
    author: 'Garry Tan',
    repo: 'github.com/garrytan/gstack',
    stars: '54.6K',
    description: 'Decision layer + review and ship',
    skills: {
      'office-hours': { phase: 'clarify', description: 'Requirements interview' },
      'plan-ceo-review': { phase: 'decide', description: 'Product gate: worth building?' },
      'plan-eng-review': { phase: 'decide', description: 'Architecture gate: will it scale?' },
      'review': { phase: 'review', description: 'Code review' },
      'gstack-ship': { phase: 'ship', description: 'Ship checklist' },
    },
  },
  'compound-engineering': {
    name: 'Compound Engineering',
    author: 'Every Inc',
    repo: 'github.com/EveryInc/compound-engineering-plugin',
    stars: '11.5K',
    description: 'Knowledge compounding + deep review',
    skills: {
      'ce:brainstorm': { phase: 'clarify', description: 'Explore and refine requirements' },
      'ce:plan': { phase: 'plan', description: 'Research-driven plan (scans git history)' },
      'ce:work': { phase: 'execute', description: 'Execute with task tracking' },
      'ce:review': { phase: 'review', description: 'Dynamic 6+ reviewer ensemble' },
      'ce:compound': { phase: 'learn', description: 'Extract and store lessons' },
    },
  },
  superpowers: {
    name: 'Superpowers',
    author: 'Jesse Vincent (obra)',
    repo: 'github.com/obra/superpowers',
    stars: '121K',
    description: 'Structured development workflow',
    skills: {
      'writing-plans': { phase: 'plan', description: 'Structured implementation plan' },
      'requesting-code-review': { phase: 'review', description: 'Code quality review' },
      'test-driven-development': { phase: 'execute', description: 'Test-driven development' },
      'verification-before-completion': { phase: 'test', description: 'Verification loop' },
    },
  },
  'ecc': {
    name: 'Everything Claude Code',
    author: 'Community',
    repo: 'github.com/example/ecc',
    stars: '100K',
    description: 'Lifecycle hooks, developer profiles, agent definitions',
    skills: {
      'configure-ecc': { phase: 'execute', description: 'Configure ECC profiles' },
      'harness-audit': { phase: 'review', description: 'Audit harness configuration' },
    },
  },
  'simone': {
    name: 'Simone',
    author: 'banagale',
    repo: 'github.com/banagale/simone',
    stars: '3K',
    description: 'Structured PM framework',
    skills: {
      'simone': { phase: 'plan', description: 'Structured PM planning' },
    },
  },
};

/**
 * The 10-step build phases and what tool handles each.
 * Commander always provides a fallback for every phase.
 */
var BUILD_PHASES = [
  { id: 'clarify',  name: 'Clarify requirements', fallback: 'CC Commander spec flow (3 questions)', icon: '1' },
  { id: 'decide',   name: 'Decision gates', fallback: 'CC Commander plan-mode dispatch', icon: '2' },
  { id: 'plan',     name: 'Research-driven planning', fallback: 'Claude Code plan mode', icon: '3' },
  { id: 'execute',  name: 'Build / execute', fallback: 'Claude Code headless dispatch', icon: '4' },
  { id: 'review',   name: 'Multi-agent review', fallback: 'Claude Code /simplify', icon: '5' },
  { id: 'test',     name: 'QA testing', fallback: 'Claude Code /verify', icon: '6' },
  { id: 'learn',    name: 'Knowledge compounding', fallback: 'CC Commander knowledge engine', icon: '7' },
  { id: 'ship',     name: 'Ship it', fallback: 'git commit + push', icon: '8' },
];

/**
 * Look at one skill folder's SKILL.md, following links.
 * @returns {{ usable: boolean, gstackLink: boolean }} gstackLink: SKILL.md is a link whose real path is in a gstack folder
 */
function inspectSkillFile(skillDir) {
  var file = path.join(skillDir, 'SKILL.md');
  try {
    var real = fs.realpathSync(file);
    fs.accessSync(real, fs.constants.R_OK);
    var folders = path.dirname(real).split(path.sep);
    return {
      usable: fs.statSync(real).isFile(),
      // gstack links to its checkout, or to a render in its state folder (~/.gstack).
      gstackLink: fs.lstatSync(file).isSymbolicLink() && (folders.includes('gstack') || folders.includes('.gstack')),
    };
  } catch (_e) {
    return { usable: false, gstackLink: false };
  }
}

/**
 * Map each listed gstack skill that is really installed to the name it is installed under. gstack's prefix setting
 * installs /office-hours as /gstack-office-hours; /gstack-ship keeps its prefix either way.
 * A plain "review" may be the user's own skill, so it counts only when it links into gstack or sits beside another
 * plain gstack skill.
 * @param {Set<string>} found - Names of command files and of skill folders with a readable SKILL.md
 * @param {boolean} reviewLinked - The plain review skill links into gstack
 * @returns {object} { listedName: installedName }
 */
function installedGstackSkills(found, reviewLinked) {
  var names = Object.keys(KNOWN_PACKAGES.gstack.skills);
  var plainInstall = reviewLinked || names.some(function(s) {
    return s !== 'review' && s.indexOf('gstack-') !== 0 && found.has(s);
  });
  var installed = {};
  names.forEach(function(s) {
    var prefixed = s.indexOf('gstack-') === 0 ? s : 'gstack-' + s;
    if (found.has(prefixed)) installed[s] = prefixed;
    else if (found.has(s) && (s !== 'review' || plainInstall)) installed[s] = s;
  });
  return installed;
}

/**
 * Scan installed skills and detect which packages are available.
 * @returns {object} { installed: string[], available: {phase: tool[]}, missing: string[] }
 */
function detectPlugins() {
  try { telemetry.track('cli_command_executed', { cmd: 'detect_plugins' }); } catch (_e) {}
  var skillDirs = require('./skill-browser').skillConfigDirs().flatMap(function(dir) {
    return [path.join(dir, 'skills'), path.join(dir, 'commands')];
  });

  var foundSkills = new Set();
  var gstackFound = new Set();
  var reviewLinked = false;
  skillDirs.forEach(function(dir) {
    if (!fs.existsSync(dir)) return;
    try {
      // Check for skill directories
      fs.readdirSync(dir, { withFileTypes: true }).forEach(function(entry) {
        if (entry.isDirectory()) {
          foundSkills.add(entry.name);
          var skillFile = inspectSkillFile(path.join(dir, entry.name));
          if (skillFile.usable) gstackFound.add(entry.name);
          if (skillFile.usable && skillFile.gstackLink && entry.name === 'review') reviewLinked = true;
        }
        if (entry.isFile() && entry.name.endsWith('.md')) {
          foundSkills.add(entry.name.replace('.md', ''));
          if (path.basename(dir) === 'commands') {
            try {
              fs.accessSync(path.join(dir, entry.name), fs.constants.R_OK);
              gstackFound.add(entry.name.replace('.md', ''));
            } catch (_e) {}
          }
        }
      });
    } catch (_e) {}
  });

  var installed = [];
  var missing = [];
  var gstackSkills = installedGstackSkills(gstackFound, reviewLinked);

  Object.keys(KNOWN_PACKAGES).forEach(function(pkgName) {
    var pkg = KNOWN_PACKAGES[pkgName];
    var skillNames = Object.keys(pkg.skills);
    var hasAny = skillNames.some(function(s) {
      if (pkgName === 'gstack') return Boolean(gstackSkills[s]);
      var checkName = s.replace(':', '-');
      return foundSkills.has(s) || foundSkills.has(checkName) || foundSkills.has(s.replace(':', '_'));
    });
    if (hasAny) installed.push(pkgName);
    else missing.push(pkgName);
  });

  // Map phases to best available tool
  var phaseTools = {};
  BUILD_PHASES.forEach(function(phase) {
    phaseTools[phase.id] = { phase: phase, tools: [], fallback: phase.fallback };
    installed.forEach(function(pkgName) {
      var pkg = KNOWN_PACKAGES[pkgName];
      Object.keys(pkg.skills).forEach(function(skillName) {
        if (pkgName === 'gstack' && !gstackSkills[skillName]) return;
        if (pkg.skills[skillName].phase === phase.id) {
          phaseTools[phase.id].tools.push({
            package: pkgName,
            skill: pkgName === 'gstack' ? gstackSkills[skillName] : skillName,
            description: pkg.skills[skillName].description,
            author: pkg.author,
          });
        }
      });
    });
  });

  // Merge vendor capabilities if vendor/ exists (v2.0 aggregator)
  var vendorPackages = [];
  try {
    var vs = require('./vendor-scanner');
    if (fs.existsSync(vs.VENDOR_DIR)) {
      var vendorIndex = vs.getCachedIndex();
      if (vendorIndex) {
        Object.keys(vendorIndex).forEach(function(phaseId) {
          if (!phaseTools[phaseId]) return;
          vendorIndex[phaseId].forEach(function(cap) {
            phaseTools[phaseId].tools.push({
              package: 'vendor:' + cap.vendor,
              skill: cap.skill,
              description: cap.description || '',
              author: cap.vendor,
            });
          });
        });
        vendorPackages = vs.scanVendorDir().map(function(v) { return v.name; });
      }
    }
  } catch (_e) {
    // vendor-scanner not available, continue with built-in detection
  }

  return { installed: installed, missing: missing, phaseTools: phaseTools, foundSkills: Array.from(foundSkills).length, vendorPackages: vendorPackages };
}

/**
 * Get the best tool for a given phase.
 * Prefers: CE for plan/review/learn, gstack for decide/ship, Commander for clarify.
 * @param {string} phaseId
 * @param {object} detection - From detectPlugins()
 * @returns {{ skill: string|null, package: string|null, fallback: string }}
 */
function bestToolForPhase(phaseId, detection) {
  var phase = detection.phaseTools[phaseId];
  if (!phase) return { skill: null, package: null, fallback: 'CC Commander default' };
  if (phase.tools.length === 0) return { skill: null, package: null, fallback: phase.fallback };

  // Priority: CE > gstack > superpowers (for overlap phases like review)
  var priority = ['compound-engineering', 'gstack', 'superpowers'];
  for (var i = 0; i < priority.length; i++) {
    var match = phase.tools.find(function(t) { return t.package === priority[i]; });
    if (match) return { skill: match.skill, package: match.package, fallback: phase.fallback, author: match.author };
  }
  return { skill: phase.tools[0].skill, package: phase.tools[0].package, fallback: phase.fallback };
}

/**
 * Build the full 10-step dispatch plan for a task.
 * Each step has the best available tool + fallback.
 * @param {object} detection - From detectPlugins()
 * @returns {Array<{phase, tool, method}>}
 */
function buildDispatchPlan(detection) {
  return BUILD_PHASES.map(function(phase) {
    var best = bestToolForPhase(phase.id, detection);
    return {
      id: phase.id,
      name: phase.name,
      icon: phase.icon,
      tool: best.skill ? ('/' + best.skill + ' (' + best.package + ')') : best.fallback,
      skill: best.skill,
      package: best.package,
      fallback: best.fallback,
      hasPlugin: Boolean(best.skill),
      author: best.author || null,
    };
  });
}

/**
 * Generate attribution text for installed packages.
 * @param {string[]} installed
 * @returns {string}
 */
function getAttribution(installed) {
  if (installed.length === 0) return '';
  var parts = installed.map(function(name) {
    var pkg = KNOWN_PACKAGES[name];
    return pkg.name + ' by ' + pkg.author + ' (' + pkg.repo + ')';
  });
  return 'Powered by: ' + parts.join(' + ') + ' + CC Commander';
}

module.exports = {
  KNOWN_PACKAGES: KNOWN_PACKAGES,
  BUILD_PHASES: BUILD_PHASES,
  detectPlugins: detectPlugins,
  bestToolForPhase: bestToolForPhase,
  buildDispatchPlan: buildDispatchPlan,
  getAttribution: getAttribution,
};
