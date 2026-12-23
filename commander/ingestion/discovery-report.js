'use strict';

// Weekly discovery scan: score the repos the scanner found, leave out the ones
// Commander already has or turned down, and keep ONE rolling GitHub issue.
// Run by .github/workflows/discovery-scan.yml:
//   node commander/ingestion/discovery-report.js [--dry-run]

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const LABELS = ['discovery', 'needs-review'];
const OK_LICENSES = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause'];
const KEYWORDS = ['skill', 'hook', 'agent', 'plugin', 'claude-code', 'workflow', 'tdd', 'orchestrat'];
const STRONG = 70;

const key = (name) => name.toLowerCase().replace(/\.git$/, '');

// Repos Commander uses or removed (.gitmodules, docs/UPSTREAMS.md, NOTICE.md)
// plus the ones a reviewer turned down (reviewed-repos.json).
function knownRepos(names, root = ROOT) {
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').toLowerCase();
  const text = ['.gitmodules', 'docs/UPSTREAMS.md', 'NOTICE.md'].map(read).join('\n');
  const reviewed = new Set(JSON.parse(read('commander/ingestion/reviewed-repos.json')).repos.map(key));
  return new Set(names.map(key).filter((name) => {
    if (reviewed.has(name)) return true;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9_.-])${escaped}(\\.git)?(?![a-z0-9_-]|\\.[a-z0-9])`, 'm').test(text);
  }));
}

function evaluate(repo, license) {
  let score = 0;
  const notes = [];

  if (repo.stars >= 10000) { score += 30; notes.push('HIGH STARS'); }
  else if (repo.stars >= 1000) { score += 20; notes.push('Good traction'); }
  else if (repo.stars >= 100) { score += 10; notes.push('Early stage'); }
  else { score += 2; notes.push('Low traction'); }

  if (OK_LICENSES.includes(license)) { score += 25; notes.push(`License: ${license} (OK)`); }
  else notes.push(`License: ${license} (REVIEW)`);

  const text = `${repo.description || ''} ${repo.name}`.toLowerCase();
  const matches = KEYWORDS.filter((k) => text.includes(k));
  score += Math.min(25, matches.length * 8);
  if (matches.length > 0) notes.push(`Keywords: ${matches.join(', ')}`);

  const recommendation = score >= STRONG ? 'STRONG: consider as vendor submodule' :
    score >= 50 ? 'MAYBE: keep as a reference' :
    score >= 30 ? 'WATCH: monitor for growth' : 'SKIP: low relevance';
  return { ...repo, license, score, notes, recommendation };
}

function buildReport(evaluated, { date, scanned }) {
  const rows = [...evaluated].sort((a, b) => b.score - a.score);
  const lines = ['# Weekly Discovery Report', '',
    `**Last scan:** ${date}`,
    `**Repos scanned:** ${scanned}`,
    `**Already used or turned down, left out:** ${scanned - rows.length}`, ''];
  if (rows.length === 0) {
    lines.push('Nothing new to review.');
  } else {
    lines.push('## To review', '',
      '| Score | Repo | Stars | License | Recommendation |',
      '|-------|------|-------|---------|----------------|');
    for (const r of rows) lines.push(`| ${r.score} | [${r.name}](${r.url}) | ${r.stars} | ${r.license} | ${r.recommendation} |`);
    lines.push('', '## Details', '');
    for (const r of rows.slice(0, 10)) {
      const description = [...(r.description || '').replace(/\s+/g, ' ')].slice(0, 100).join('');
      lines.push(`### ${r.name} (score: ${r.score})`, `- ${description}`, `- ${r.notes.join(' | ')}`, '');
    }
  }
  lines.push('', '---',
    '*This issue is updated by each weekly scan. To turn a repo down, add it to `commander/ingestion/reviewed-repos.json`.*', '');
  return lines.join('\n');
}

const reposIn = (body) => [...String(body || '').matchAll(/^\| \d+ \| \[([^\]]+)\]/gm)].map((m) => key(m[1]));

// Decide what to do with the rolling issue. `issues` are the bot's discovery
// issues, open and closed. An open one is always updated. With none open, a new
// one is made only for a repo not on the last list of any closed issue, so
// closing an issue is not undone by the next scan.
function planIssue(issues, evaluated) {
  const open = issues.filter((i) => i.state === 'open').sort((a, b) => b.number - a.number)[0];
  if (open) return { action: 'update', number: open.number };
  const listed = new Set(issues.flatMap((i) => reposIn(i.body)));
  return { action: evaluated.some((r) => !listed.has(key(r.name))) ? 'create' : 'none' };
}

function gh(args, input) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
}

function listIssues(repo) {
  const all = [];
  for (let page = 1; ; page++) {
    const batch = JSON.parse(gh([`repos/${repo}/issues?labels=discovery&state=all&per_page=100&page=${page}`]));
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all.filter((i) => !i.pull_request && i.user.login === 'github-actions[bot]');
}

function licenseOf(name) {
  try {
    return JSON.parse(gh([`repos/${name}`])).license?.spdx_id || 'unknown';
  } catch {
    return 'unknown';
  }
}

function main() {
  const dryRun = process.argv.includes('--dry-run');
  const { scan, loadPending } = require('./github-scanner');
  const { failed } = scan();
  // A partial list would drop repos from the issue; keep last week's as it is.
  if (failed > 0) throw new Error(`${failed} GitHub searches failed`);
  const found = loadPending();
  if (found.length === 0) throw new Error('GitHub search returned no repos');

  const known = knownRepos(found.map((r) => r.name));
  const evaluated = found.filter((r) => !known.has(key(r.name))).map((r) => evaluate(r, licenseOf(r.name)));
  const date = new Date().toISOString().slice(0, 10);
  const body = buildReport(evaluated, { date, scanned: found.length });
  const strong = evaluated.filter((r) => r.score >= STRONG).length;
  const title = `Weekly Discovery: ${evaluated.length} new repos to review, ${strong} strong (${date})`;

  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('GITHUB_REPOSITORY is not set');
  const plan = planIssue(listIssues(repo), evaluated);
  console.log(`${dryRun ? '[dry run] ' : ''}${plan.action}${plan.number ? ` #${plan.number}` : ''}: ${title}`);
  if (dryRun) { console.log(body); return; }
  if (plan.action === 'update') {
    gh(['-X', 'PATCH', `repos/${repo}/issues/${plan.number}`, '--input', '-'], JSON.stringify({ title, body }));
  } else if (plan.action === 'create') {
    gh(['-X', 'POST', `repos/${repo}/issues`, '--input', '-'], JSON.stringify({ title, body, labels: LABELS }));
  }
}

if (require.main === module) main();

module.exports = { knownRepos, evaluate, buildReport, planIssue, reposIn };
