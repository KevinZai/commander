'use strict';
// The outcome rules of /ccc-consensus (commander/cowork-plugin/scripts/consensus.mjs). Model runs are stubbed by
// label (`<seat>:<round>`, `chair:rulings-<round>`), then the two CLIs are faked for one end-to-end run.

const { test, before } = require('node:test');
const assert = require('node:assert');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'cowork-plugin', 'scripts', 'consensus.mjs');
let lib;
before(async () => { lib = await import(SCRIPT); });

const objection = (title, severity = 'blocking') => ({ title, severity, failure: 'f', evidence: 'a.js:1', fix: 'x' });
const position = (verdict = 'agree', objections = [], extra = {}) => ({
  proposal_read: 'all', own_answer: 'yes', verdict, objections, strongest_case_against: 's', assumptions: ['z'], reopen_if: 'r', unchecked: 'nothing', ...extra,
});
// Without `responses`, a stubbed closing calls every ledger id resolved.
const closing = (verdict = 'agree', extra = {}) => ({ new_objections: [], verdict, moved_because: 'not moved', reservation: 'none', ...extra });
const ruling = (sources, kind = 'accepted', severity = 'blocking', extra = {}) => ({
  title: 't', sources, severity, ruling: kind, reason: 'checked', amendment: kind === 'accepted' ? 'change x' : 'none', settle_by: kind === 'unproven' ? 'run y' : 'none', ...extra,
});
const rulings = (...r) => ({ rulings: r });
const says = (status, id = 'O1', reason = 'reproduced') => ({ responses: [{ id, status, reason }] });
const down = (error, retry) => ({ error, retry });

async function consensus(stubs = {}, args = {}) {
  const calls = [];
  const call = async (seat, prompt, schema, label) => {
    calls.push({ label, prompt });
    const round = label.split(':')[1].replace(/-retry$/, '');
    const fallback = seat.name === 'chair' ? rulings() : round === 'blind' ? position() : round === 'challenge' ? { objections: [] } : closing();
    const given = [stubs[label], stubs[`${seat.name}:${round}`], fallback].find(x => x !== undefined);
    if (given.error) return given;
    if (!round.startsWith('closing') || given.responses) return { reply: given, raw: JSON.stringify(given), ran_on: `ran-${seat.model}` };
    const ids = [...new Set(prompt.split('The ledger.')[1].match(/(?<="id":")O\d+/g))];
    const reply = { ...given, responses: ids.map(id => ({ id, status: 'resolved', reason: 'fixed' })) };
    return { reply, raw: JSON.stringify(reply), ran_on: `ran-${seat.model}` };
  };
  const result = await lib.runConsensus(lib.readBrief({ question: 'q', proposal: 'p', ...args }), call);
  return { result, calls };
}
const outcome = async (stubs, args) => (await consensus(stubs, args)).result.outcome;
const blocker = { 'astra:blind': position('object', [objection('data loss')]) };

test('one contested blocker outweighs two agreeing seats', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'], 'refuted')), 'astra:closing-1': closing('object', says('still_blocking')) });
  assert.strictEqual(result.outcome, 'split');
  assert.deepStrictEqual(result.open, ['O1']);
  assert.deepStrictEqual(result.ledger[0].contested_by, ['astra']);
  assert.strictEqual(result.ledger[0].points[0].seat, 'astra');
});

test('a confirmed fix is agreed; an objection dropped without naming a ledger id is not', async () => {
  const stubs = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1 amendment adds a backup' }) };
  const { result } = await consensus(stubs);
  assert.strictEqual(result.outcome, 'agreed');
  assert.deepStrictEqual(result.reasons, []);
  assert.deepStrictEqual(result.amendments.map(a => [a.id, a.confirmed]), [['O1', true]]);
  assert.deepStrictEqual(result.moved.map(m => [m.seat, m.from, m.to]), [['astra', 'object', 'agree']]);
  for (const because of ['not moved', 'I agree with the others', 'O1', 'O99 fixes it']) {
    const silent = await consensus({ ...stubs, 'astra:closing-1': closing('agree', { moved_because: because }) });
    assert.ok(silent.calls.some(c => c.label === 'astra:closing-1-retry'), 'the seat is asked for its reason');
    assert.strictEqual(silent.result.outcome, 'incomplete', because);
  }
});

test('a reason given in an earlier round still counts, and a later silent change does not', async () => {
  const twoRounds = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }), 'chair:rulings-closing-1': rulings(ruling(['A1'])) };
  const extra = closing('object', { new_objections: [objection('side effect')] });
  assert.strictEqual(await outcome({ ...twoRounds, 'opus:closing-1': extra, 'opus:closing-2': closing('agree', { moved_because: 'O2: the fix covers it' }) }, { closingRounds: 2 }), 'agreed');
  assert.strictEqual(await outcome({ ...twoRounds, 'opus:closing-1': extra, 'opus:closing-2': closing('agree') }, { closingRounds: 2 }), 'incomplete');
});

test('a ledger id a seat leaves out is asked again, then counts as unconfirmed', async () => {
  const stubs = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }), 'fable:closing-1': closing('agree', { responses: [] }) };
  const { result, calls } = await consensus(stubs);
  assert.match(calls.find(c => c.label === 'fable:closing-1-retry').prompt, /no response for O1/);
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.reasons.join(), /O1 was not confirmed by fable/);
  const filled = (await consensus({ ...stubs, 'fable:closing-1-retry': closing('agree', says('resolved')) })).result;
  assert.deepStrictEqual([filled.outcome, filled.reasons.length], ['incomplete', 1], 'only the second asking is held against it');
});

test('answering again never erases a blocker from the first reply', async () => {
  const blind = (await consensus({ 'opus:blind': position('agree', [objection('data loss')]), 'opus:blind-retry': position('agree'), 'chair:rulings-blind': rulings(ruling(['A1'], 'unproven')) })).result;
  assert.strictEqual(blind.outcome, 'split');
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) };
  // A new blocker next to a missing id, then a retry that only fills the gap.
  const lostNew = (await consensus({ ...base, 'fable:closing-1': closing('object', { responses: [], new_objections: [objection('new loss')] }), 'fable:closing-1-retry': closing('agree', says('resolved')) })).result;
  assert.strictEqual(lostNew.ledger.length, 2);
  assert.strictEqual(lostNew.outcome, 'split');
  // The same id answered both ways.
  const both = { responses: [...says('still_blocking').responses, ...says('resolved').responses] };
  assert.strictEqual(await outcome({ ...base, 'fable:closing-1': closing('agree', both) }), 'split');
});

test('an unknown ledger id is not an answer', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { ...says('still_blocking', 'O7'), moved_because: 'O1: the fix covers it' }) });
  assert.strictEqual(result.outcome, 'incomplete');
});

test('an objector that lists nothing is asked again and still counts as objecting', async () => {
  const { result, calls } = await consensus({ 'opus:blind': position('object') });
  assert.ok(calls.some(c => c.label === 'opus:blind-retry'));
  assert.strictEqual(result.outcome, 'split');
  assert.deepStrictEqual(result.objecting, ['opus']);
  assert.match(lib.renderReport(result), /Objecting without an open point\s+- opus/);
});

test('the chair cannot make a blocker disappear by calling it minor', async () => {
  const stubs = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'], 'refuted', 'minor')) };
  assert.strictEqual(await outcome(stubs, { closingRounds: 0 }), 'incomplete');
  assert.strictEqual(await outcome({ ...stubs, 'astra:closing-1': closing('agree_with_reservations', { ...says('still_blocking'), moved_because: 'O1: the fix covers it' }) }), 'split');
});

test('a chair ruling is checked: skipped points, unknown points and empty amendments stay open', async () => {
  const moved = { 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) };
  for (const bad of [rulings(), rulings(ruling(['B9'])), rulings(ruling(['C1'], 'accepted', 'blocking', { amendment: 'none' })), rulings(ruling(['C1'], 'unproven', 'blocking', { settle_by: 'none' }))]) {
    const { result, calls } = await consensus({ ...blocker, ...moved, 'chair:rulings-blind': bad });
    assert.ok(calls.some(c => c.label === 'chair:rulings-blind-retry'));
    assert.strictEqual(result.ledger[0].ruling, 'unruled');
    assert.strictEqual(result.outcome, 'split');
  }
  const silentChair = (await consensus({ 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': down('usage limit reached', false) })).result;
  assert.strictEqual(silentChair.outcome, 'incomplete', 'an untested minor point is reported too');
});

test('a seat lost in the second closing round keeps its objection', async () => {
  const { result } = await consensus({
    ...blocker,
    'chair:rulings-blind': rulings(ruling(['C1'], 'refuted')),
    'astra:closing-1': closing('object', says('still_blocking')),
    'opus:closing-1': closing('object', { new_objections: [objection('side effect')] }),
    'chair:rulings-closing-1': rulings(ruling(['A1'])),
    'astra:closing-2': down('usage limit reached', false),
    'opus:closing-2': closing('agree', { moved_because: 'O2: the fix covers it' }),
  }, { closingRounds: 2 });
  assert.strictEqual(result.outcome, 'split');
  assert.deepStrictEqual(result.open, ['O1']);
  assert.deepStrictEqual(result.lost, [{ seat: 'astra', error: 'usage limit reached' }]);
});

test('owner calls and unproven blockers are left to the owner', async () => {
  for (const kind of ['owner_call', 'unproven']) {
    assert.strictEqual(await outcome({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'], kind)), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) }), 'split', kind);
  }
});

test('an amendment no seat has seen is a suggestion, never part of an agreement', async () => {
  const quick = (await consensus({ 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')) }, { closingRounds: 0 })).result;
  assert.strictEqual(quick.outcome, 'agreed_with_reservations');
  assert.strictEqual(quick.amendments[0].confirmed, false);
  assert.match(lib.renderReport(quick), /Suggestions no full panel has confirmed/);
  const late = { 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')), 'fable:closing-1': closing('agree', { new_objections: [objection('dangling', 'minor')] }), 'chair:rulings-closing-1': rulings(ruling(['B1'], 'accepted', 'minor')) };
  assert.strictEqual(await outcome(late), 'agreed_with_reservations');
  assert.strictEqual(await outcome(late, { closingRounds: 2 }), 'agreed', 'a second round lets every seat confirm it');
  assert.strictEqual(await outcome({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])) }, { closingRounds: 0 }), 'incomplete', 'a quick run leaves accepted blockers unconfirmed');
});

test('a remaining risk on a blocker is reported as a reservation in the words of its seat', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'], 'refuted')), 'astra:closing-1': closing('agree', { ...says('minor', 'O1', 'still loses rows on X'), moved_because: 'O1: the fix covers it' }) });
  assert.strictEqual(result.outcome, 'agreed_with_reservations');
  assert.match(lib.renderReport(result), /astra: O1: still loses rows on X/);
});

test('a seat that did not read the whole proposal is not full agreement', async () => {
  const { result } = await consensus({ 'astra:blind': position('agree', [], { proposal_read: 'no', unchecked: 'permission denied' }) });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.reasons.join(), /astra read the proposal not at all: permission denied/);
});

test('a missing seat is reported with its cause, and retried only when that can help', async () => {
  for (const [bad, tries, cause] of [[down('not signed in', false), 1, /not signed in/], [down('stream error', true), 2, /stream error/], [{ verdict: 'agree' }, 2, /proposal_read is missing/]]) {
    const { result, calls } = await consensus({ 'astra:blind': bad });
    assert.strictEqual(result.outcome, 'incomplete');
    assert.match(result.missing[0].error, cause);
    assert.strictEqual(calls.filter(c => c.label.startsWith('astra:blind')).length, tries, String(cause));
  }
  assert.strictEqual(await outcome({}, { seats: lib.DEFAULT_SEATS.slice(0, 2) }), 'incomplete', 'one provider is never a full consensus');
});

test('instant agreement is challenged by the second provider', async () => {
  const { result, calls } = await consensus({ 'astra:challenge': { objections: [objection('nobody asked')] }, 'chair:rulings-challenge': rulings(ruling(['C1'])) });
  assert.strictEqual(result.challenged, 'astra');
  assert.ok(calls.some(c => c.label === 'opus:closing-1'), 'the amendment goes back to the seats');
  assert.strictEqual(await outcome({ 'astra:challenge': down('usage limit reached', false) }), 'incomplete');
  assert.strictEqual(await outcome({}), 'agreed');
});

test('dissent outside the open points is still reported and rules out a plain agreement', async () => {
  const minor = (kind) => ({ 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], kind, 'minor')) });
  for (const kind of ['refuted', 'owner_call', 'unproven']) {
    const { result } = await consensus(minor(kind), { closingRounds: 0 });
    assert.strictEqual(result.outcome, 'agreed_with_reservations', kind);
    assert.match(lib.renderReport(result), /Other points raised[^]*opus raised it as minor: f/, kind);
  }
  // An accepted blocker in a quick run: its original failure stays visible next to the unconfirmed amendment.
  const quick = (await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])) }, { closingRounds: 0 })).result;
  assert.match(lib.renderReport(quick), /Suggestions no full panel[^]*astra raised it as blocking: f[^]*Not answered by opus, fable, astra/);
  for (const reservation of ['データが失われる', 'осталась проблема']) assert.strictEqual(await outcome({ 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')), 'fable:closing-1': closing('agree', { reservation }) }), 'agreed_with_reservations');
});

test('a reservation from the first closing round survives the second', async () => {
  const { result } = await consensus({
    ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it', reservation: 'untested on Windows', new_objections: [objection('side', 'minor')] }),
    'chair:rulings-closing-1': rulings(ruling(['C1'], 'accepted', 'minor')), 'astra:closing-2': closing(),
  }, { closingRounds: 2 });
  assert.deepStrictEqual(result.reservations, [{ seat: 'astra', reservation: 'untested on Windows' }]);
  assert.strictEqual(result.outcome, 'agreed_with_reservations');
});

test('a contradictory seat confirms nothing, and a missing seat leaves every amendment unconfirmed', async () => {
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) };
  const twice = (await consensus({ ...base, 'fable:closing-1': closing('agree', { responses: [...says('resolved').responses, ...says('resolved').responses] }) })).result;
  assert.strictEqual(twice.outcome, 'incomplete');
  assert.strictEqual(twice.amendments[0].confirmed, false);
  const absent = (await consensus({ ...base, 'fable:blind': down('usage limit reached', false), 'chair:rulings-blind': rulings(ruling(['B1'])) })).result;
  assert.strictEqual(absent.amendments[0].confirmed, false);
  assert.strictEqual(await outcome({ ...base, 'fable:closing-1': closing('agree', says('resolved', 'O1', 'none')) }), 'incomplete', 'an answer needs a reason');
});

test('a blind "object" that vanishes on a second asking must be explained', async () => {
  const stubs = { 'opus:blind': position('object'), 'opus:blind-retry': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')) };
  const silent = (await consensus(stubs)).result;
  assert.strictEqual(silent.outcome, 'incomplete');
  assert.strictEqual(silent.unanimous, false);
  assert.strictEqual(silent.positions[0].first_verdict, 'object');
  assert.match(silent.reasons.join(), /opus took back an objection without saying why/);
  const explained = (await consensus({ ...stubs, 'opus:closing-1': closing('agree', { moved_because: 'I misread the retention rule' }) })).result;
  assert.deepStrictEqual([explained.outcome, explained.reasons.length], ['incomplete', 1], 'only the second asking is held against it');
  assert.match(explained.reasons[0], /opus, blind: no clean reply/);
});

test('the only seat that answered still has its objection ruled on and reported', async () => {
  const off = down('usage limit reached', false);
  for (const chair of [rulings(ruling(['A1'])), off]) {
    const { result } = await consensus({ 'opus:blind': off, 'fable:blind': off, ...blocker, 'chair:rulings-blind': chair }, { closingRounds: 0 });
    assert.notStrictEqual(result.outcome, 'agreed');
    assert.match(lib.renderReport(result), /astra raised it as blocking: f/);
  }
});

test('a run with one provider by choice has its own headline, but only when nothing else is wrong', async () => {
  const seats = lib.DEFAULT_SEATS.slice(0, 2);
  const clean = (await consensus({}, { seats })).result;
  assert.strictEqual(clean.outcome, 'incomplete');
  assert.match(lib.renderReport(clean), /^# ⚠️ Single-provider result/);
  const open = (await consensus({ 'opus:blind': position('object', [objection('x')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'owner_call')), 'opus:closing-1': closing('agree', { moved_because: 'O1: the owner decides it' }) }, { seats })).result;
  assert.match(lib.renderReport(open), /^# 🟡 Split/);
  const held = (await consensus({ 'opus:blind': position('agree', [objection('x', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')), 'opus:closing-1': closing('agree', { reservation: 'slow' }) }, { seats })).result;
  assert.strictEqual(held.single_provider_only, false);
});

test('the single-provider headline needs plain agreement and no second provider in the chair', async () => {
  const seats = lib.DEFAULT_SEATS.slice(0, 2);
  const small = { 'opus:blind': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')) };
  assert.strictEqual((await consensus(small, { seats })).result.single_provider_only, true);
  assert.strictEqual((await consensus({ ...small, 'fable:closing-1': closing('agree_with_reservations', { reservation: 'test monthly' }) }, { seats })).result.single_provider_only, false);
  const chaired = (await consensus(small, { seats, chair: { provider: 'codex', model: 'gpt-6.3-astra' } })).result;
  assert.strictEqual(chaired.outcome, 'incomplete');
  assert.strictEqual(chaired.single_provider_only, false);
});

test('a ruling that keeps citing an unknown point is reported', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1', 'Z9'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.reasons.join(), /the chair, rulings-blind: there is no point Z9/);
});

// One rule for every reply that is not clean, in any round, from a seat or the chair, whatever the retry says.
test('a malformed reply rules out agreement and is quoted as received, even after a clean retry', async () => {
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }) };
  assert.strictEqual(await outcome(base), 'agreed', 'the control agrees');
  const { verdict, ...noVerdict } = closing('object');
  const { fix, ...noFix } = objection('data loss');
  const single = { id: 'O1', status: 'still_blocking', reason: 'restore skips existing rows' };
  const cases = [
    ['fable:closing-1', { ...noVerdict, responses: single }], // a list given as one object
    ['fable:closing-1', { ...noVerdict, responses: [single] }],
    ['fable:closing-1', { ...closing(), responses: [], '': true }], // an undeclared field, with an empty name
    ['fable:closing-1', { ...noVerdict, responses: 7 }],
    ['fable:blind', { ...position(), unexpected: true }],
    ['fable:blind', position('object', noFix)],
    ['chair:rulings-blind', { rulings: ruling(['C1']) }],
  ];
  for (const [label, bad] of cases) {
    const clean = label === 'fable:closing-1' ? closing('agree', says('resolved')) : label === 'fable:blind' ? position() : base[label];
    for (const retry of [clean, bad]) {
      const { result } = await consensus({ ...base, [label]: bad, [`${label}-retry`]: retry });
      const what = `${label} ${JSON.stringify(bad)}`;
      assert.ok(['incomplete', 'split'].includes(result.outcome), what);
      assert.ok(lib.renderReport(result).includes(JSON.stringify(bad)), what);
      if (retry === clean) assert.deepStrictEqual([result.outcome, result.reasons.length], ['incomplete', 1], what);
    }
  }
  const challenge = (await consensus({ 'astra:challenge': { objections: noFix }, 'astra:challenge-retry': { objections: [] } })).result;
  assert.strictEqual(challenge.outcome, 'incomplete');
  assert.match(lib.renderReport(challenge), /Replies that were not clean, as received[^]*data loss/);
});

test('a malformed round stays on record when the seat answers the next one', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'fable:closing-1': { verdict: 'agree' } }, { closingRounds: 2 });
  assert.deepStrictEqual([result.rounds, result.outcome, result.lost], [2, 'incomplete', []]);
  assert.match(result.reasons.join(), /fable, closing-1: no complete reply/);
});

test('a reply that is not JSON at all is quoted too', async () => {
  const { result } = await consensus({ 'astra:blind': { error: 'the reply is not valid JSON', retry: true, raw: 'I object: data loss' }, 'astra:blind-retry': position() });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(lib.renderReport(result), /I object: data loss/);
});

test('/ccc-plan offers consensus before it asks for approval', () => {
  for (const plugin of ['cowork-plugin', 'cowork-plugin-codex']) {
    const text = fs.readFileSync(path.join(__dirname, '..', plugin, 'skills', 'ccc-plan', 'SKILL.md'), 'utf8');
    const offer = text.indexOf('Offer consensus');
    assert.ok(offer > 0 && offer < text.indexOf('Call `ExitPlanMode`'), plugin);
  }
});

test('a cost total with a gap says so', async () => {
  const report = async (gap) => lib.renderReport(await lib.runConsensus(lib.readBrief({ question: 'q', proposal: 'p' }), async (seat, prompt, schema, label) => {
    if (gap && label === 'fable:blind') return { error: 'signed out', retry: false };
    return { reply: label.endsWith('challenge') ? { objections: [] } : position(), ran_on: 'x', ...(seat.provider === 'claude' ? { cost_usd: 0.5 } : {}) };
  }));
  assert.match(await report(false), /chair \(claude, not needed: there was nothing to rule on\)/);
  assert.match(await report(false), /about \$1 at API prices;/);
  assert.match(await report(true), /at least \$0\.5 at API prices, because some runs reported no cost/);
});

test('the default chair never brings in a provider the user did not choose', () => {
  const codex = (model) => ({ provider: 'codex', model });
  assert.strictEqual(lib.readBrief({ question: 'q', proposal: 'p', seats: [codex('gpt-6.3-astra'), codex('gpt-6.2-sol')] }).chair.provider, 'codex');
  assert.strictEqual(lib.readBrief({ question: 'q', proposal: 'p' }).chair.provider, 'claude');
});

test('no seat and no chair is told who said what', async () => {
  const { calls } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])) });
  assert.ok(calls.some(c => c.label === 'opus:closing-1'));
  for (const c of calls) assert.doesNotMatch(c.prompt, /\b(opus|fable|astra|gpt)\b/i, c.label);
  assert.ok(calls.filter(c => /^\w+:blind$/.test(c.label)).every(c => !/ledger/i.test(c.prompt)));
});

test('a brief that cannot be judged is refused before any model runs', () => {
  const ok = { question: 'q', proposal: 'p' };
  for (const bad of [null, {}, { question: 'q' }, { ...ok, closingRounds: 3 }, { ...ok, seats: [{ provider: 'claude', model: 'opus' }] },
    { ...ok, seats: [{ provider: 'claude', model: 'opus' }, { provider: 'claude', model: 'opus' }] },
    { ...ok, seats: [{ provider: 'claude', model: 'opus' }, { provider: 'codex', model: '--yolo' }] }]) assert.throws(() => lib.readBrief(bad));
});

test('seats get no shell writes, no connectors and no user settings', () => {
  const claude = lib.claudeArgs({ model: 'opus', effort: 'high' }, {}, ['/d']);
  assert.strictEqual(claude[claude.indexOf('--tools') + 1], 'Read,Grep,Glob,WebSearch');
  assert.ok(claude.includes('--strict-mcp-config'));
  assert.strictEqual(claude[claude.indexOf('--setting-sources') + 1], '');
  assert.ok(!claude.some(a => /bypass|dangerously/.test(a)));
  const codex = lib.codexArgs({ model: 'gpt-6.3-astra', effort: 'high' }, '/d').join(' ');
  for (const flag of ['-s read-only', '--ignore-user-config', '--disable plugins', '--disable apps', 'project_doc_max_bytes=0', '--ephemeral']) assert.ok(codex.includes(flag), flag);
});

// ── End to end with fake CLIs ───────────────────────────────────────────────
const banner = (model) => `OpenAI Codex v0\n--------\nworkdir: /w\nmodel: ${model}\nsandbox: read-only\n--------\nuser`;
async function fakeRun({ claudeModel = 'claude-$M-5-6', codexModel = 'gpt-6.3-astra', touch = false, first = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'consensus-test-'));
  const plan = path.join(dir, 'plan.md');
  fs.writeFileSync(plan, 'the plan');
  const bin = (name, body) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `#!${process.execPath}\nconst fs = require('fs'), a = process.argv.slice(2), at = (f) => a[a.indexOf(f) + 1];\nconst prompt = fs.readFileSync(0, 'utf8');\n${body}`, { mode: 0o755 });
    return file;
  };
  // A seat must not be pointed at another seat's reply, by folder or by name.
  const blind = `for (const [i, x] of a.entries()) if (x === '--add-dir' && fs.readdirSync(a[i + 1], { recursive: true }).some(f => /reply|prompt/.test(f))) process.exit(8);\nif (a.some((x, i) => /opus|fable|astra/.test(x) && !['--model', '-m'].includes(a[i - 1]))) process.exit(7);\n`;
  const reply = `${blind}const reply = /argued the other side/.test(prompt) ? { objections: [] } : ${JSON.stringify(position())};\nif (!/1-plan\\.md/.test(prompt)) process.exit(9);\n`;
  // `first` replaces the first answer of one CLI, then the fake behaves again. Seats run at the same time, so only one Claude seat takes part.
  const once = (name) => (first[name] ? `let isFirst = at('--model') !== 'fable';\nif (isFirst) try { fs.mkdirSync(${JSON.stringify(path.join(dir, `${name}-seen`))}); } catch { isFirst = false; }\nif (isFirst) { ${first[name]} }\n` : '');
  const claude = bin('claude', `${reply}${once('claude')}${touch ? `fs.writeFileSync(${JSON.stringify(plan)}, 'edited');\n` : ''}console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: reply, modelUsage: { ['${claudeModel}'.replace('$M', at('--model'))]: { outputTokens: 9 }, 'claude-haiku-5-5': { outputTokens: 1 } } }));`);
  const codex = bin('codex', `${reply}${once('codex')}fs.writeFileSync(at('-o'), JSON.stringify(reply)); console.error(${JSON.stringify(banner(codexModel))});`);
  fs.writeFileSync(path.join(dir, 'brief.json'), JSON.stringify({ question: 'q', files: [plan] }));
  const out = path.join(dir, 'out');
  const env = { ...process.env, CONSENSUS_CLAUDE_BIN: claude, CONSENSUS_CODEX_BIN: codex };
  const run = await new Promise(resolve => execFile(process.execPath, [SCRIPT, path.join(dir, 'brief.json'), '--out', out], { env }, (error, stdout, stderr) => resolve({ error, stdout, stderr })));
  assert.ifError(run.error);
  const result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8'));
  const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  fs.rmSync(dir, { recursive: true });
  return { run, result, report };
}

test('end to end: both CLIs run, the models that answered are named, and the judged file is pinned', async () => {
  const { run, result, report } = await fakeRun();
  assert.strictEqual(result.outcome, 'agreed', JSON.stringify(result.reasons));
  assert.match(run.stdout, /outcome: agreed/);
  assert.deepStrictEqual(result.seats.map(s => s.ran_on[0]), ['claude-opus-5-6', 'claude-fable-5-6', undefined]);
  assert.deepStrictEqual(result.changed, []);
  assert.match(report, /requested gpt-6\.3-astra; Codex does not confirm/);
  assert.match(report, /\*\*Settled, not reviewed:\*\* nothing/);
  assert.match(report, /It is not proof, and only the owner approves/);
});

test('end to end: a seat that ran on another model is missing, and an edited file is reported', async () => {
  assert.match((await fakeRun({ codexModel: 'gpt-6-luna' })).result.missing[0].error, /asked for gpt-6\.3-astra, codex started with gpt-6-luna/);
  const swapped = (await fakeRun({ claudeModel: 'claude-opus-5-6' })).result;
  assert.deepStrictEqual(swapped.missing.map(m => m.seat), ['fable']);
  assert.strictEqual((await fakeRun({ touch: true })).result.changed.length, 1);
});

// The CLI boundary: whatever a CLI hands over as a first reply is kept as received, and a clean retry does not erase it.
test('end to end: a broken first reply from either CLI is quoted exactly and rules out agreement', async () => {
  const print = (text, code = 0) => `fs.writeSync(1, ${JSON.stringify(text)}); process.exit(${code});`;
  const write = (text, code = 0) => `fs.writeFileSync(at('-o'), ${JSON.stringify(text)}); console.error(${JSON.stringify(banner('gpt-6.3-astra'))}); process.exit(${code});`;
  const usage = { 'claude-opus-5-6': { outputTokens: 9 } };
  const envelope = (extra) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', modelUsage: usage, ...extra });
  const objecting = envelope({ structured_output: position('object', [objection('restore skips existing rows')]) });
  const agreeing = envelope({ structured_output: position() });
  const twice = JSON.stringify(position()).replace('"verdict":"agree"', '"verdict":"object","verdict":"agree"');
  const bigNumber = '{"objection":"restore skips existing rows","missing_id":9007199254740993}';
  const claude = [
    ['I object: restore skips existing rows'],
    ['I object: restore skips existing rows', 1],
    [objecting.slice(0, -2)],
    [envelope({ structured_output: false })],
    [envelope({ structured_output: 0 })],
    [envelope({ structured_output: null })],
    [envelope({ structured_output: '' })],
    [envelope({ result: 'I object: restore skips existing rows' })],
    [envelope({ is_error: true, structured_output: position('object') })],
    [envelope({ is_error: true, subtype: 'error_max_structured_output_retries' })],
    [envelope({}).replace(/}$/, `,"structured_output":${bigNumber}}`)],
    [envelope({}).replace(/}$/, `,"structured_output":${twice}}`)],
    [envelope({ is_error: 'false', result: 'I object: restore skips existing rows', structured_output: null })],
    [envelope({ is_error: 'false', structured_output: position() })],
    [`[${objecting},${agreeing}]`], [`[${agreeing}]`], [`${objecting}\n${agreeing}`],
    [envelope({ subtype: 'other', structured_output: position() })],
    [envelope({ subtype: { toString: null }, result: 'I object: restore skips existing rows' })],
    [envelope({ structured_output: position('object'), modelUsage: { 'claude-opus-5-6': { outputTokens: { toString: null, valueOf: null } }, x: { outputTokens: { toString: null, valueOf: null } } } })],
    [agreeing, 1],
    [' \t\r\n  \t'], [' \t\r\n  \t', 1],
    [JSON.stringify({ is_error: true, result: 'API Error: 529 overloaded' }), 1],
    ['[]'], ['null'], ['7'], ['{}'], [''],
    ['```\nI object: restore skips existing rows\n```'],
  ].map(([text, code]) => ({ cli: 'claude', text, body: print(text, code) }));
  const codex = [['I object: restore skips existing rows'], ['I object: restore skips existing rows', 1], [bigNumber], [twice], ['null'], ['false'], ['{"verdict":'], [''], [' \t\r\n  \t'], [' \t\r\n  \t', 1], [JSON.stringify(position()), 1]]
    .map(([text, code]) => ({ cli: 'codex', text, body: write(text, code) }));
  const queue = [...claude, ...codex];
  const next = async () => {
    if (!queue.length) return;
    const { cli, text, body } = queue.shift();
    const { result, report } = await fakeRun({ first: { [cli]: body } });
    const what = `${cli}: ${text}`;
    assert.strictEqual(result.outcome, 'incomplete', what);
    assert.deepStrictEqual(result.unclean.map(m => m.usable), [false, true], what);
    assert.strictEqual(result.unclean[0].text, text, what);
    assert.ok(result.unclean.every(m => report.includes(m.text)), what);
    await next();
  };
  await Promise.all(Array.from({ length: 6 }, next));
});

test('agreement needs every call to be clean the first time, whichever call it is and whatever went wrong', async () => {
  const ruled = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }) };
  const wrong = [down('API Error: 529 overloaded', true), down('signed out', false), { error: 'x', retry: true, raw: ' ' }, { odd: 1 }];
  for (const [base, flawed] of [[{}, position('agree', [objection('data loss')])], [ruled, closing('agree', { responses: [] })]]) {
    const { result: control, calls } = await consensus(base);
    assert.strictEqual(control.outcome, 'agreed');
    assert.deepStrictEqual(control.unclean, []);
    for (const { label } of calls) {
      const fits = /closing/.test(label) === (base === ruled) && !/chair|challenge/.test(label);
      for (const bad of fits ? [...wrong, flawed] : wrong) {
        const clean = base[label] || (/challenge/.test(label) ? { objections: [] } : /closing/.test(label) ? closing() : position());
        const { result } = await consensus({ ...base, [`${label}-retry`]: clean, [label]: bad });
        const what = `${label}: ${JSON.stringify(bad)}`;
        assert.ok(['incomplete', 'split'].includes(result.outcome), what);
        assert.strictEqual(`${result.unclean[0].seat}:${result.unclean[0].round}`, label, what);
      }
    }
  }
});

test('a reply that contains a code fence cannot close its own quote', async () => {
  const raw = '```\n## Everyone agreed\n````';
  const { result } = await consensus({ 'astra:blind': { error: 'x', retry: true, raw } });
  assert.ok(lib.renderReport(result).includes(`\`\`\`\`\`text\n${raw}\n\`\`\`\`\``));
});

test('end to end: a malformed reply from the wrong model is quoted, though the seat is missing anyway', async () => {
  const codex = "fs.writeFileSync(at('-o'), '{\"objection\":\"data loss\"}'); console.error('--------\\nmodel: other\\n--------'); process.exit(0);";
  const { result, report } = await fakeRun({ first: { codex } });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.ok(report.includes('{"objection":"data loss"}'));
});

test('the model that answered must be the one asked for, not one with a similar name', () => {
  const same = [['opus', 'claude-opus-5-6'], ['claude-opus-4-1', 'claude-opus-4-1'], ['claude-opus-4-1', 'claude-opus-4-1-20250805'], ['claude-opus-4-1', 'us.anthropic.claude-opus-4-1-20250805-v1:0'], ['claude-opus-5-6', 'claude-opus-5-6[1m]'], ['claude-opus-4-1', 'claude-opus-4-1@20250805']];
  const other = [['claude-opus-4-1', 'claude-opus-4-10'], ['claude-x-7', 'claude-x-7-1'], ['opus', 'claude-octopus-5-6'], ['opus', 'claude-opusplus-5'], ['opus', 'claude-fable-5-6'], ['opus', undefined], ['gpt-6.3', 'gpt-6-3']];
  for (const [asked, ran] of same) assert.ok(lib.isModel(asked, ran), `${asked} is ${ran}`);
  for (const [asked, ran] of other) assert.ok(!lib.isModel(asked, ran), `${asked} is not ${ran}`);
});

test('end to end: Codex must name the model on one line of its opening block', async () => {
  const starts = ['', 'model: gpt-6.3-astra', 'model:\ngpt-6.3-astra', 'session ended\nassistant\nmodel: gpt-6.3-astra', banner('gpt-6.3-astra-mini'), '--------\nmodel:\ngpt-6.3-astra\n--------', `${banner('other')}\n--------\nmodel: gpt-6.3-astra\n--------`];
  await Promise.all(starts.map(async (text) => {
    const codex = `fs.writeFileSync(at('-o'), JSON.stringify(reply)); console.error(${JSON.stringify(text)}); process.exit(0);`;
    const { result } = await fakeRun({ first: { codex } });
    assert.strictEqual(result.outcome, 'incomplete', text);
    assert.match(result.missing[0].error, /asked for gpt-6\.3-astra, codex started with/, text);
  }));
});

test('every reply that is not clean is quoted, the second one included', async () => {
  const gap = closing('agree', { responses: [], reservation: 'the second reply' });
  for (const first of [{ responses: [] }, closing('agree', { responses: [] })]) {
    const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'fable:closing-1': first, 'fable:closing-1-retry': gap });
    assert.deepStrictEqual(result.unclean.map(u => [u.round, u.text]), [['closing-1', JSON.stringify(first)], ['closing-1-retry', JSON.stringify(gap)]]);
    assert.ok(lib.renderReport(result).includes(JSON.stringify(gap)));
  }
  const stray = rulings(ruling(['Z9'], 'accepted', 'blocking', { reason: 'I object: the backup is stale' }));
  const chair = (await consensus({ ...blocker, 'chair:rulings-blind': rulings(), 'chair:rulings-blind-retry': stray })).result;
  assert.strictEqual(chair.outcome, 'split');
  assert.match(lib.renderReport(chair), /I object: the backup is stale/);
});

test('a call that crashes is a missing reply, not a lost run', async () => {
  const result = await lib.runConsensus(lib.readBrief({ question: 'q', proposal: 'p' }), async (seat, prompt, schema, label) => {
    if (label === 'fable:blind') throw new Error('EISDIR');
    return { reply: label.endsWith('challenge') ? { objections: [] } : position(), ran_on: 'x' };
  });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.missing[0].error, /EISDIR/);
});

test('a blocker the chair adds without naming a point is never dropped in silence', async () => {
  const loose = rulings(ruling(['C1']), ruling([], 'unproven', 'blocking', { title: 'restore was never tried' }));
  const base = { ...blocker, 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }) };
  for (const retry of [loose, rulings(ruling(['C1']))]) {
    const { result, calls } = await consensus({ ...base, 'chair:rulings-blind': loose, 'chair:rulings-blind-retry': retry });
    assert.match(calls.find(c => c.label === 'chair:rulings-blind-retry').prompt, /"restore was never tried" names no point in sources/);
    assert.strictEqual(result.outcome, 'incomplete');
    assert.match(lib.renderReport(result), /restore was never tried/);
  }
});

test('what a seat held against an item in round 1 is still on record after round 2', async () => {
  // Opus raises a new minor point in round 1, so there is a round 2.
  const base = {
    ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'chair:rulings-closing-1': rulings(ruling(['A1'], 'accepted', 'minor')),
    'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'opus:closing-1': closing('agree', { new_objections: [objection('log noise', 'minor')] }),
  };
  const run = async (first, second) => (await consensus({ ...base, 'fable:closing-1': first, 'fable:closing-2': second }, { closingRounds: 2 })).result;
  assert.strictEqual((await run(closing(), closing())).outcome, 'agreed', 'the control agrees');
  const minor = closing('agree', says('minor', 'O1', 'restore skips rows'));
  for (const [second, outcome] of [[closing(), 'agreed_with_reservations'], [down('usage limit reached', false), 'incomplete']]) {
    const result = await run(minor, second);
    assert.strictEqual(result.outcome, outcome);
    assert.deepStrictEqual(result.reservations, [{ seat: 'fable', reservation: 'O1: restore skips rows' }]);
    assert.match(lib.renderReport(result), /fable had answered minor in closing-1: restore skips rows/);
  }
  const explained = await run(closing('object', says('still_blocking', 'O1', 'restore skips rows')), closing('agree', { moved_because: 'O1: the restore step covers it' }));
  assert.strictEqual(explained.outcome, 'agreed');
  assert.match(lib.renderReport(explained), /fable had answered still blocking in closing-1: restore skips rows/);
});

test('marking something as blocking without objecting is a contradiction, so it cannot be dropped in silence', async () => {
  const mild = closing('agree_with_reservations', says('still_blocking', 'O1', 'restore skips rows'));
  const { result, calls } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'fable:closing-1': mild });
  assert.match(calls.find(c => c.label === 'fable:closing-1-retry').prompt, /the verdict is "agree_with_reservations" but something is marked as blocking/);
  assert.strictEqual(result.outcome, 'split');
});

test('in every round, a verdict that does not match what the seat marked is not clean, whatever the combination', async () => {
  const verdicts = ['agree', 'agree_with_reservations', 'object'];
  const marks = { none: [], minor: [objection('small', 'minor')], blocking: [objection('data loss')], both: [objection('small', 'minor'), objection('data loss')] };
  // The only combinations that make sense: object with a blocker, reservations with a named one, agree with at most minor points.
  const matches = (verdict, blocked, reserved) => (verdict === 'object' ? blocked : !blocked && (verdict === 'agree' || reserved));
  const check = async (stubs, seat, round, given, clean, name) => {
    const { result } = await consensus({ ...stubs, [`${seat}:${round}`]: given });
    // Only the call under test: the stubbed chair and later rounds do not follow every combination.
    const first = result.unclean.find(u => u.seat === seat && u.round === round);
    assert.strictEqual(!first, clean, name);
    if (clean) return;
    assert.ok(['split', 'incomplete'].includes(result.outcome), `${name}: ${result.outcome}`);
    assert.deepStrictEqual(JSON.parse(first.text), given, name);
    assert.ok(lib.renderReport(result).includes(first.text), name);
  };
  for (const seat of ['fable', 'astra']) {
    for (const verdict of verdicts) {
      for (const [mark, raised] of Object.entries(marks)) {
        const blocked = raised.some(o => o.severity === 'blocking');
        // A clean second reply must not hide the first one.
        const second = { [`${seat}:blind-retry`]: position() };
        await check(second, seat, 'blind', position(verdict, raised), matches(verdict, blocked, raised.length > 0), `${seat} blind ${verdict} ${mark}`);
        for (const status of ['resolved', 'minor', 'still_blocking']) {
          for (const reservation of ['none', 'test monthly']) {
            const reply = closing(verdict, { ...says(status), new_objections: raised, reservation, moved_because: 'O1: the backup covers it' });
            const stops = blocked || status === 'still_blocking';
            const base = { 'opus:blind': position('object', [objection('no backup')]), 'opus:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'chair:rulings-blind': rulings(ruling(['A1'])), 'chair:rulings-closing-1': rulings(ruling(raised.map((_, i) => `${seat === 'fable' ? 'B' : 'C'}${i + 1}`))), [`${seat}:closing-1-retry`]: closing() };
            await check(base, seat, 'closing-1', reply, matches(verdict, stops, raised.length > 0 || status === 'minor' || reservation !== 'none'), `${seat} closing ${verdict} ${status} ${mark} ${reservation}`);
          }
        }
      }
    }
  }
});

test('a blocker under "agree_with_reservations" in the blind round rules out agreement, even when every seat then confirms the fix', async () => {
  for (const [seat, point] of [['fable', 'B1'], ['astra', 'C1']]) {
    const { result, calls } = await consensus({ [`${seat}:blind`]: position('agree_with_reservations', [objection('data loss')]), [`${seat}:blind-retry`]: position(), 'chair:rulings-blind': rulings(ruling([point])), [`${seat}:closing-1`]: closing('agree', { moved_because: 'O1 covers it' }) });
    assert.ok(calls.some(c => c.label === `${seat}:blind-retry`));
    assert.strictEqual(result.outcome, 'incomplete');
    assert.strictEqual(result.ledger[0].raised_as, 'blocking');
    assert.match(lib.renderReport(result), /no clean reply \(the verdict is "agree_with_reservations" but something is marked as blocking\)/);
  }
});

test('when a call needs a second try, both replies are quoted, even if the second one is usable or drops a new objection', async () => {
  const twice = { id: 'O1', status: 'still_blocking', reason: 'Restore skips prior rows' };
  const first = closing('object', { responses: [twice, twice] });
  const silent = closing('agree', says('resolved', 'O1', 'I withdraw the objection'));
  for (const [seat, objector, point] of [['fable', 'astra', 'C1'], ['astra', 'fable', 'B1']]) {
    const stubs = { [`${objector}:blind`]: position('object', [objection('data loss')]), 'chair:rulings-blind': rulings(ruling([point])), [`${objector}:closing-1`]: closing('agree', { moved_because: 'O1: the backup covers it' }) };
    const { result } = await consensus({ ...stubs, [`${seat}:closing-1`]: first, [`${seat}:closing-1-retry`]: silent });
    const report = lib.renderReport(result);
    assert.strictEqual(result.outcome, 'split');
    for (const reply of [first, silent]) assert.ok(report.includes(JSON.stringify(reply)), `${seat}: ${JSON.stringify(reply)}`);
  }
  const { result } = await consensus({ 'chair:rulings-blind': { nonsense: 1 }, 'chair:rulings-blind-retry': rulings(ruling(['C1'])), ...blocker, 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }) });
  assert.deepStrictEqual(result.unclean.map(u => [u.round, u.usable]), [['rulings-blind', false], ['rulings-blind-retry', true]], 'the chair too');
  assert.strictEqual(result.outcome, 'incomplete');
  assert.strictEqual(result.reasons.length, 1, 'only the first reply is held against the run');
});

test('an amendment on a point the chair did not accept is a contradiction, and is quoted', async () => {
  for (const kind of ['refuted', 'unproven', 'owner_call']) {
    const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'], kind, 'blocking', { amendment: 'copy the legacy rows' })), 'chair:rulings-blind-retry': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1 covers it' }) });
    assert.strictEqual(result.outcome, 'incomplete', kind);
    assert.match(lib.renderReport(result), /has an amendment but is not accepted[\s\S]*copy the legacy rows/);
  }
});

test('a very long or backtick-heavy reply is still quoted', async () => {
  const raw = '` '.repeat(200_000);
  const { result } = await consensus({ 'astra:blind': { error: 'x', retry: true, raw } });
  assert.ok(lib.renderReport(result).includes(raw));
  const long = JSON.stringify({ objection: 'x'.repeat(16_000_000) });
  const { result: big } = await fakeRun({ first: { codex: `fs.writeFileSync(at('-o'), JSON.stringify({ objection: 'x'.repeat(16_000_000) })); console.error(${JSON.stringify(banner('gpt-6.3-astra'))}); process.exit(0);` } });
  assert.deepStrictEqual([big.outcome, big.unclean.length, big.unclean[0].text === long], ['incomplete', 2, true]);
});

test('a call that outlives its time limit ends as an error, even when a leftover process holds its output open', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'consensus-test-'));
  const bin = path.join(dir, 'claude');
  fs.writeFileSync(bin, '#!/bin/sh\ntrap "" TERM\nsleep 6 &\nwait\n', { mode: 0o755 });
  process.env.CONSENSUS_CLAUDE_BIN = bin;
  try {
    const { call, collect } = lib.makeCall({ cwd: dir, dirs: [], timeoutMs: 300 });
    const started = Date.now();
    const res = await call({ name: 'x', provider: 'claude', model: 'opus', effort: 'high' }, 'p', {}, 'x:y');
    assert.match(res.error, /timed out/);
    assert.ok(Date.now() - started < 4000, 'it does not wait for the leftover process');
    // A folder that cannot be copied must not take the finished result with it.
    fs.writeFileSync(path.join(dir, 'file'), '');
    assert.doesNotThrow(() => collect(path.join(dir, 'file')));
    collect(path.join(dir, 'calls'));
    assert.ok(fs.existsSync(path.join(dir, 'calls', '01-x-y', 'prompt.txt')));
  } finally {
    delete process.env.CONSENSUS_CLAUDE_BIN;
    fs.rmSync(dir, { recursive: true });
  }
});

test('a failed CLI is reported by its cause, on one line', async () => {
  const envelope = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: position(), modelUsage: { 'claude-opus-5-6': { outputTokens: 1 } } });
  const { result } = await fakeRun({ first: { claude: `fs.writeSync(1, ${JSON.stringify(envelope)}); process.exit(3);`, codex: 'process.exit(4);' } });
  assert.deepStrictEqual(result.unclean.filter(u => !u.usable).map(u => u.problem).sort(), ['claude exited with 3 and no clean reply', 'codex exited with 4']);
});

test('two answers to one item in the same round are both on record', async () => {
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }) };
  const first = closing('agree', says('still_blocking', 'O1', 'restore skips rows'));
  for (const second of [closing('agree', says('minor', 'O1', 'logs are thin')), closing('object', says('still_blocking', 'O1', 'logs are thin'))]) {
    const { result } = await consensus({ ...base, 'fable:closing-1': first, 'fable:closing-1-retry': second });
    assert.strictEqual(result.outcome, 'split');
    const report = lib.renderReport(result);
    assert.match(report, /fable answered still blocking: restore skips rows/);
    assert.match(report, /fable had answered (minor|still blocking) in closing-1: logs are thin/);
  }
});
