#!/usr/bin/env node
// sprint-contract.mjs — write, validate and record the project's sprint contract.
//
//   node sprint-contract.mjs check-plan <plan.md>            (writes nothing)
//   node sprint-contract.mjs from-plan <plan.md> [--out <path>]
//   node sprint-contract.mjs new --title "<title>" --criterion "<text> :: <check cmd>" [...] [--source <s>] [--out <path>]
//   node sprint-contract.mjs validate [<path>]
//   node sprint-contract.mjs status [<path>]
//   node sprint-contract.mjs record <verdict.json | -> [<path>]
//
// Every command prints one JSON object on stdout. Paths are relative to the
// current directory (the project root); the default contract path is
// tasks/sprint-contract.md. from-plan and new refuse invalid input: they print
// { ok: false, errors }, exit 1 and write nothing. In new, a criterion without
// "::" (or with ":: manual") is a manual one, and only the first " :: " splits:
// the check command keeps any later one. A --title or --source over more than
// one line is refused. Writing a new contract over an
// existing one first archives the old file under tasks/contracts/. Nothing here
// touches the network.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  CONTRACT_PATH, criteriaFromPlan, titleFromPlan, renderContract, parseContract,
  validateContract, normalizeVerdict, applyVerdict, archiveName, contractFingerprint, LINE_BREAK,
} from '../lib/sprint-contract.mjs';

function out(obj, code = 0) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
  process.exitCode = code;
}

function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function flags(args, name) {
  const vals = [];
  args.forEach((a, i) => { if (a === name && args[i + 1] !== undefined) vals.push(args[i + 1]); });
  return vals;
}

function gitHead() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'no-git';
  }
}

function gitClean(target) {
  // Exclude Commander bookkeeping, not arbitrary source under tasks/. Let Git
  // match literal paths so quoting, spaces and renames cannot hide changes.
  const contract = path.relative(process.cwd(), target).split(path.sep).join('/');
  const args = [
    'status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none', '--no-renames', '--', ':/',
    ':(top,exclude,glob)tasks/contracts/*.md',
    ':(top,exclude,glob)tasks/ship/preflight-*.md',
  ];
  if (contract.startsWith('tasks/')) args.push(`:(exclude,literal)${contract}`);
  const git = spawnSync('git', args);
  return git.status === 0 && !git.stderr.length && !git.stdout.length;
}

function writeContract(target, text) {
  let archived = null;
  if (fs.existsSync(target)) {
    const prev = parseContract(fs.readFileSync(target, 'utf8'));
    archived = archiveName(prev);
    let n = 2;
    while (fs.existsSync(archived)) archived = archived.replace(/(-\d+)?\.md$/, `-${n++}.md`);
    fs.mkdirSync(path.dirname(archived), { recursive: true });
    fs.renameSync(target, archived);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
  return archived;
}

function report(target, extra = {}) {
  const parsed = parseContract(fs.readFileSync(target, 'utf8'));
  const v = validateContract(parsed);
  return { path: target, title: parsed.title, status: parsed.status, fingerprint: contractFingerprint(parsed), criteria: parsed.criteria, ...v, ...extra };
}

function contractStatus(target) {
  if (!fs.existsSync(target)) return { exists: false, path: target };
  const parsed = parseContract(fs.readFileSync(target, 'utf8'));
  const v = validateContract(parsed);
  const head = gitHead();
  const fingerprint = contractFingerprint(parsed);
  const clean = /^[0-9a-f]{40}$/.test(head) && gitClean(target);
  // Older verification lines say nothing about the tree the verifier saw.
  const current = clean && v.ok && parsed.status === 'verified'
    && (parsed.verified || '').endsWith(` at ${head} (PASS) · contract ${fingerprint} · clean tree`);
  return {
    exists: true, path: target, title: parsed.title, status: parsed.status, verified: parsed.verified,
    head, fingerprint, clean, current, valid: v.ok, ...(v.ok ? {} : { errors: v.errors }), criteria: parsed.criteria.length,
  };
}

function main(argv) {
  const [cmd, ...args] = argv;
  if (cmd === 'from-plan' || cmd === 'check-plan') {
    const plan = args[0];
    if (!plan || !fs.existsSync(plan)) return out({ ok: false, errors: [`plan file not found: ${plan}`] }, 1);
    const md = fs.readFileSync(plan, 'utf8');
    const criteria = criteriaFromPlan(md);
    if (!criteria.length) return out({ ok: false, errors: ['plan has no "## Evals — what does done look like?" or "## Acceptance criteria" bullets'] }, 1);
    // A check that cannot be decoded is an error, never silently a manual criterion.
    const bad = criteria.filter((c) => c.checkError).map((c) => `${c.id}: ${c.checkError}`);
    if (bad.length) return out({ ok: false, errors: bad }, 1);
    const text = renderContract({ title: titleFromPlan(md), source: path.basename(plan), criteria });
    const parsed = parseContract(text);
    const v = validateContract(parsed);
    // An invalid plan writes nothing: the contract it would replace stays in place.
    if (cmd === 'check-plan' || !v.ok) return out({ ...v, criteria: parsed.criteria }, v.ok ? 0 : 1);
    const target = flag(args, '--out') || CONTRACT_PATH;
    const archived = writeContract(target, text);
    const r = report(target, { archived });
    return out(r, r.ok ? 0 : 1);
  }
  if (cmd === 'new') {
    const title = flag(args, '--title');
    const source = flag(args, '--source') || 'manual';
    const errors = [];
    // A second line in the heading or the marker comment could read as the contract's Status or Verified line.
    if (LINE_BREAK.test(title || '')) errors.push('--title must be one line');
    if (LINE_BREAK.test(source)) errors.push('--source must be one line');
    const criteria = flags(args, '--criterion').map((c, i) => {
      // The rendered contract no longer shows these mistakes, so they are caught here.
      if (/::\s*$/.test(c)) errors.push(`AC${i + 1}: "::" has no check command after it (for a manual criterion, leave out "::" or write ":: manual")`);
      // Only the first " :: " splits, so a check command that holds one itself is kept whole.
      const cut = /(?:^|\s+)::\s+/.exec(c);
      const text = cut ? c.slice(0, cut.index) : c;
      const check = cut ? c.slice(cut.index + cut[0].length) : null;
      if (!text.trim()) errors.push(`AC${i + 1}: criterion has no text`);
      if (LINE_BREAK.test(text.trim())) errors.push(`AC${i + 1}: criterion text must be one line`);
      return { text: text.trim(), check: check ? check.trim() : null };
    });
    if (!title || !criteria.length) return out({ ok: false, errors: ['new needs --title and at least one --criterion'] }, 1);
    const text = renderContract({ title, source, criteria });
    const v = validateContract(parseContract(text));
    // As in from-plan: invalid input writes nothing, and the contract it would replace stays in place.
    if (errors.length || !v.ok) return out({ ok: false, errors: [...errors, ...v.errors] }, 1);
    const target = flag(args, '--out') || CONTRACT_PATH;
    const archived = writeContract(target, text);
    const r = report(target, { archived });
    return out(r, r.ok ? 0 : 1);
  }
  if (cmd === 'validate') {
    const target = args[0] || CONTRACT_PATH;
    if (!fs.existsSync(target)) return out({ ok: false, exists: false, errors: [`no contract at ${target}`] }, 1);
    const r = report(target);
    return out(r, r.ok ? 0 : 1);
  }
  if (cmd === 'status') return out(contractStatus(args[0] || CONTRACT_PATH));
  if (cmd === 'record') {
    const src = args[0];
    const target = args[1] || CONTRACT_PATH;
    if (!src) return out({ ok: false, errors: ['record needs a verdict JSON file or - for stdin'] }, 1);
    if (!fs.existsSync(target)) return out({ ok: false, errors: [`no contract at ${target}`] }, 1);
    let verdict;
    try {
      const raw = src === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(src, 'utf8');
      const m = raw.match(/\{[\s\S]*\}/);
      verdict = JSON.parse(m ? m[0] : raw);
    } catch (e) {
      return out({ ok: false, errors: [`verdict is not JSON: ${e.message}`] }, 1);
    }
    const md = fs.readFileSync(target, 'utf8');
    const parsed = parseContract(md);
    const fingerprint = contractFingerprint(parsed);
    const head = gitHead();
    const valid = validateContract(parsed);
    if (!valid.ok) return out({ ok: false, path: target, head, fingerprint, errors: valid.errors }, 1);
    // The report must be for this contract and this revision; otherwise nothing is recorded.
    const errors = [];
    if (!verdict || verdict.fingerprint !== fingerprint) {
      errors.push(`report fingerprint ${JSON.stringify(verdict && verdict.fingerprint)} does not match this contract (${fingerprint}); re-run the verifier on ${target}`);
    }
    // The full 40-character SHA, compared exactly: a prefix or a look-alike is not this commit.
    const rh = verdict && typeof verdict.head === 'string' ? verdict.head : '';
    if (!/^[0-9a-f]{40}$/.test(head) || rh !== head) {
      errors.push(`report head ${JSON.stringify(rh || null)} is not the full current HEAD (${head}); re-run the verifier at this commit with \`git rev-parse HEAD\``);
    }
    if (errors.length) return out({ ok: false, path: target, head, fingerprint, errors }, 1);
    const normalized = normalizeVerdict(parsed, verdict);
    // A local build may pass, but neither a delayed report nor a clean claim
    // from the verifier alone proves the checks ran on the committed source.
    const clean = verdict.clean === true && gitClean(target);
    fs.writeFileSync(target, applyVerdict(md, normalized, { head, fingerprint, clean }));
    // Recording can itself dirty a tracked contract outside tasks/.
    const current = clean && normalized.verdict === 'PASS' && contractStatus(target).current === true;
    return out({ ok: true, path: target, head, current, ...normalized }, normalized.verdict === 'PASS' ? 0 : 2);
  }
  return out({ ok: false, errors: ['usage: sprint-contract.mjs check-plan|from-plan|new|validate|status|record'] }, 1);
}

main(process.argv.slice(2));
