export const meta = {
  name: 'ccc-deep-review',
  description: 'Branch review: four weighted dimensions review the diff, every finding adversarially verified, severity-grouped verdict returned.',
  whenToUse: 'PR-quality review of the current branch against a base ref. Backs /ccc-review. Findings are refuted or confirmed before they are reported.',
  phases: [
    { title: 'Review', detail: 'one read-only reviewer per dimension reads the diff' },
    { title: 'Verify', detail: 'a fresh skeptic tries to refute each finding' },
  ],
}

// args (optional):
//   base?: string             base ref to diff against (default 'main')
//   maxPerDimension?: number  findings verified per dimension (default 15, max 40); the rest return as unverified
const BASE = (args && typeof args.base === 'string' && args.base) || 'main'
if (!/^(?!-)[\w./@+-]+$/.test(BASE) || BASE.includes('..')) {
  throw new Error('ccc-deep-review needs a single base ref. Use its commit SHA for unusual ref names.')
}
const MAX_PER_DIMENSION = Math.max(1, Math.min(40, (args && args.maxPerDimension) || 15))

const DIMENSIONS = [
  { key: 'security', weight: 35, look: 'injection, authn/authz gaps, secret exposure, unsafe input handling, SSRF, insecure deserialization' },
  { key: 'correctness', weight: 25, look: 'logic errors, race conditions, off-by-one, null handling, error-path gaps, broken invariants' },
  { key: 'performance', weight: 25, look: 'N+1, hot-path complexity, unbounded work, missing memoization or indexes, leaks' },
  { key: 'maintainability', weight: 15, look: 'naming, dead code, duplication, over-complex abstractions, new code without tests' },
]

const FINDINGS_SCHEMA = {
  type: 'object',
  required: ['exitCode', 'excludedUntracked', 'findings'],
  properties: {
    exitCode: { type: 'integer', description: 'Zero only if both commands succeeded. Use -1 if either could not run.' },
    excludedUntracked: { type: 'integer', description: 'Count from wc -l. Use -1 if unknown.' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['title', 'severity', 'file', 'evidence'],
        properties: {
          title: { type: 'string' },
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low', 'nit'] },
          file: { type: 'string', description: 'path:line inside the diff' },
          evidence: { type: 'string', description: 'the changed lines that show the problem' },
          fix: { type: 'string', description: 'one-line fix' },
        },
      },
    },
  },
}

const VERDICT_SCHEMA = {
  type: 'object',
  required: ['exitCode', 'refuted', 'reason'],
  properties: {
    exitCode: { type: 'integer', description: 'Exit code of git diff, or -1 if it could not run.' },
    refuted: { type: 'boolean', description: 'true unless the finding was confirmed against the actual diff' },
    reason: { type: 'string' },
  },
}

const SEVERITY_ORDER = ['critical', 'high', 'medium', 'low', 'nit']
const bySeverity = (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
// One ref with --merge-base compares the fork point to the working tree, including staged changes.
const DIFF = `git diff --no-color --no-ext-diff --no-textconv --merge-base '${BASE}' --`
const SCOPE = `From the repository root run \`${DIFF}\`. Use only this tracked diff. Do not open untracked files. `

log(`Reviewing ${DIFF} across ${DIMENSIONS.length} dimensions`)

const reviewed = await pipeline(
  DIMENSIONS,
  (d) => agent(
    SCOPE + 'Count excluded files in Bash with `set -o pipefail && git ls-files --others --exclude-standard | wc -l`. ' +
    'If either command fails, return its nonzero exitCode and no findings. ' +
    `Review only the changed code for ${d.key}: ${d.look}. ` +
    'Cite path:line inside the diff, quote the changed lines as evidence, and give a one-line fix. Report nothing you cannot point at.',
    { label: `review:${d.key}`, phase: 'Review', schema: FINDINGS_SCHEMA, agentType: 'Explore', effort: 'medium' }
  ).then(r => {
    if (!r || r.exitCode !== 0 || !Array.isArray(r.findings) ||
        !Number.isSafeInteger(r.excludedUntracked) || r.excludedUntracked < 0) {
      log(`${d.key}: reviewer or scope command failed, dimension not covered`)
      return { ...d, covered: false, findings: [], unverified: [] }
    }
    const sorted = r.findings.slice().sort(bySeverity)
    const unverified = sorted.slice(MAX_PER_DIMENSION)
    if (unverified.length) log(`${d.key}: verifying the top ${MAX_PER_DIMENSION} of ${sorted.length} findings; ${unverified.length} return unverified`)
    return { ...d, covered: true, excludedUntracked: r.excludedUntracked, findings: sorted.slice(0, MAX_PER_DIMENSION), unverified }
  }),
  (review) => parallel(review.findings.map(f => () =>
    agent(
      SCOPE + 'You did not write this finding. Try to refute it. If git diff fails, return its nonzero exitCode. ' +
      'It is refuted if the cited lines are not in the diff, the code already handles the case, the behavior predates this branch, or the severity is clearly overstated. ' +
      'If you cannot confirm it, answer refuted=true.\n' +
      `Dimension: ${review.key}\nFinding: ${f.severity} | ${f.title} @ ${f.file}\nEvidence: ${f.evidence}`,
      { label: `verify:${f.file}`, phase: 'Verify', schema: VERDICT_SCHEMA, agentType: 'Explore', effort: 'high' }
    )
  )).then(vs => {
    // A failed command or a missing parallel result leaves the original finding unverified.
    const done = review.findings.map((f, i) => {
      const v = vs[i]
      return v && v.exitCode === 0 && typeof v.refuted === 'boolean'
        ? { ...f, dimension: review.key, confirmed: !v.refuted, verifierReason: v.reason }
        : { ...f, dimension: review.key, confirmed: false, unverified: true, verifierReason: 'verifier failed or diff unavailable' }
    })
    return { ...review, findings: done.filter(f => !f.unverified), unverified: review.unverified.concat(done.filter(f => f.unverified)), verifierFailed: done.some(f => f.unverified) }
  })
)

const dims = reviewed.filter(Boolean)
const confirmed = dims.flatMap(d => d.findings).filter(f => f.confirmed)
const grouped = SEVERITY_ORDER.reduce((acc, s) => {
  acc[s] = confirmed.filter(f => f.severity === s)
  return acc
}, {})
const blockers = grouped.critical.length + grouped.high.length
const covered = dims.filter(d => d.covered)
const uncovered = DIMENSIONS.map(d => d.key).filter(key => !covered.some(d => d.key === key))
const excludedUntracked = covered.length ? Math.max(...covered.map(d => d.excludedUntracked)) : null
const verifierFailed = dims.some(d => d.verifierFailed)
const verdict = blockers > 0 ? 'request-changes' : (confirmed.length || uncovered.length || verifierFailed || excludedUntracked ? 'comment' : 'approve')
const unverified = dims.flatMap(d => d.unverified.map(f => ({ ...f, dimension: d.key })))

return { base: BASE, excludedUntracked, verdict, blockers, total: confirmed.length, bySeverity: grouped, uncovered, unverified }
