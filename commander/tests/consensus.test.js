'use strict';
// The outcome rules of /ccc-consensus (commander/cowork-plugin/scripts/consensus.mjs). Model runs are stubbed by
// label (`<seat>:<round>`, `chair:rulings-<round>`), then the two CLIs are faked for one end-to-end run.

const { test, before } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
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
    if (!round.startsWith('closing') || given.responses) return { reply: given, ran_on: `ran-${seat.model}` };
    const ids = [...new Set(prompt.split('The ledger.')[1].match(/(?<="id":")O\d+/g))];
    return { reply: { ...given, responses: ids.map(id => ({ id, status: 'resolved', reason: 'fixed' })) }, ran_on: `ran-${seat.model}` };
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
  assert.strictEqual(await outcome({ ...stubs, 'fable:closing-1-retry': closing('agree', says('resolved')) }), 'agreed');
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

test('a malformed reply does not take its dissent with it', async () => {
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) };
  const { verdict, ...noVerdict } = closing('object', { ...says('still_blocking'), reservation: 'risky' });
  const late = (await consensus({ ...base, 'fable:closing-1': noVerdict, 'fable:closing-1-retry': closing('agree', says('resolved')) })).result;
  assert.strictEqual(late.outcome, 'split');
  assert.ok(late.reservations.some(x => x.reservation === 'risky'));
  const broken = { ...position('object', [objection('data loss')]), unchecked: 7 };
  const blind = (await consensus({ 'opus:blind': broken, 'opus:blind-retry': position() })).result;
  assert.strictEqual(blind.ledger[0].points[0].seat, 'opus');
  assert.strictEqual(blind.outcome, 'split');
});

test('a blind "object" that vanishes on a second asking must be explained', async () => {
  const stubs = { 'opus:blind': position('object'), 'opus:blind-retry': position('agree', [objection('small', 'minor')]), 'chair:rulings-blind': rulings(ruling(['A1'], 'accepted', 'minor')) };
  const silent = (await consensus(stubs)).result;
  assert.strictEqual(silent.outcome, 'incomplete');
  assert.strictEqual(silent.unanimous, false);
  assert.strictEqual(silent.positions[0].first_verdict, 'object');
  assert.match(silent.reasons.join(), /opus took back an objection without saying why/);
  assert.strictEqual(await outcome({ ...stubs, 'opus:closing-1': closing('agree', { moved_because: 'I misread the retention rule' }) }), 'agreed');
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
  assert.strictEqual((await consensus({ ...small, 'fable:closing-1': closing('agree_with_reservations') }, { seats })).result.single_provider_only, false);
  const chaired = (await consensus(small, { seats, chair: { provider: 'codex', model: 'gpt-6.3-astra' } })).result;
  assert.strictEqual(chaired.outcome, 'incomplete');
  assert.strictEqual(chaired.single_provider_only, false);
});

test('an objection that lost a field, and a concern from a malformed reply, are kept', async () => {
  const { fix, ...noFix } = objection('data loss');
  const challenge = (await consensus({ 'astra:challenge': { objections: [noFix] }, 'astra:challenge-retry': { objections: [] } })).result;
  assert.strictEqual(challenge.outcome, 'split');
  assert.match(challenge.ledger[0].points[0].fix, /missing from the reply/);
  const base = { ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) };
  const { verdict, ...noVerdict } = closing('agree', says('minor', 'O1', 'restore is slow'));
  const late = (await consensus({ ...base, 'fable:closing-1': noVerdict, 'fable:closing-1-retry': closing('agree', says('resolved')) })).result;
  assert.strictEqual(late.outcome, 'agreed_with_reservations');
  assert.deepStrictEqual(late.reservations, [{ seat: 'fable', reservation: 'O1: restore is slow' }]);
});

test('a malformed blind reply is reported as incomplete, with nothing made up for it', async () => {
  const { unchecked, ...broken } = position('agree', [objection('small', 'minor')]);
  const { result } = await consensus({ 'opus:blind': broken, 'chair:rulings-blind': rulings(ruling(['A1', 'A2'], 'refuted', 'minor')) }, { closingRounds: 0 });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.deepStrictEqual([result.positions[0].first_verdict, result.positions[0].final_verdict], ['agree', 'agree']);
  assert.deepStrictEqual(result.moved, []);
  assert.match(result.reasons.join('; '), /opus, blind: no complete reply/);
  assert.doesNotMatch(result.reasons.join('; '), /opus read the proposal/);
});

test('a ruling that keeps citing an unknown point is reported', async () => {
  const { result } = await consensus({ ...blocker, 'chair:rulings-blind': rulings(ruling(['C1', 'Z9'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the fix covers it' }) });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.reasons.join(), /the chair, rulings-blind: there is no point Z9/);
});

test('a seat that missed one closing round and came back is not full agreement', async () => {
  const stubs = {
    ...blocker, 'chair:rulings-blind': rulings(ruling(['C1'])), 'astra:closing-1': closing('agree', { moved_because: 'O1: the backup covers it' }), 'fable:closing-1': { verdict: 'agree' },
  };
  const { result } = await consensus(stubs, { closingRounds: 2 });
  assert.strictEqual(result.rounds, 2);
  assert.strictEqual(result.outcome, 'incomplete');
  assert.deepStrictEqual(result.lost, []);
  assert.match(result.reasons.join(), /fable, closing-1: no complete reply/);
});

test('a reply with an undeclared field is malformed, at any depth', async () => {
  const extra = { ...position(), unexpected: true };
  assert.match(lib.schemaProblem(lib.POSITION, extra), /unexpected is not a known field/);
  assert.match(lib.schemaProblem(lib.POSITION, position('object', [{ ...objection('x'), note: 'y' }])), /note is not a known field/);
  assert.match(lib.schemaProblem(lib.POSITION, { ...position(), '': true }), /"" is not a known field/);
  assert.strictEqual(await outcome({ 'fable:blind': { verdict: 'agree' }, 'fable:blind-retry': { ...position(), '': true } }), 'incomplete');
  const { result } = await consensus({ 'fable:blind': { verdict: 'agree' }, 'fable:blind-retry': extra });
  assert.strictEqual(result.outcome, 'incomplete');
  assert.match(result.missing[0].error, /unexpected/);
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
function fakeRun({ claudeModel = 'claude-$M-5-6', codexModel = 'gpt-6.3-astra', touch = false } = {}) {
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
  const claude = bin('claude', `${reply}${touch ? `fs.writeFileSync(${JSON.stringify(plan)}, 'edited');\n` : ''}console.log(JSON.stringify({ is_error: false, structured_output: reply, modelUsage: { ['${claudeModel}'.replace('$M', at('--model'))]: { outputTokens: 9 }, 'claude-haiku-5-5': { outputTokens: 1 } } }));`);
  const codex = bin('codex', `${reply}fs.writeFileSync(at('-o'), JSON.stringify(reply)); console.error('model: ${codexModel}');`);
  fs.writeFileSync(path.join(dir, 'brief.json'), JSON.stringify({ question: 'q', files: [plan] }));
  const out = path.join(dir, 'out');
  const run = spawnSync(process.execPath, [SCRIPT, path.join(dir, 'brief.json'), '--out', out], { encoding: 'utf8', env: { ...process.env, CONSENSUS_CLAUDE_BIN: claude, CONSENSUS_CODEX_BIN: codex } });
  assert.strictEqual(run.status, 0, run.stderr);
  const result = JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8'));
  const report = fs.readFileSync(path.join(out, 'report.md'), 'utf8');
  fs.rmSync(dir, { recursive: true });
  return { run, result, report };
}

test('end to end: both CLIs run, the models that answered are named, and the judged file is pinned', () => {
  const { run, result, report } = fakeRun();
  assert.strictEqual(result.outcome, 'agreed', JSON.stringify(result.reasons));
  assert.match(run.stdout, /outcome: agreed/);
  assert.deepStrictEqual(result.seats.map(s => s.ran_on[0]), ['claude-opus-5-6', 'claude-fable-5-6', undefined]);
  assert.deepStrictEqual(result.changed, []);
  assert.match(report, /requested gpt-6\.3-astra; Codex does not confirm/);
  assert.match(report, /\*\*Settled, not reviewed:\*\* nothing/);
  assert.match(report, /It is not proof, and only the owner approves/);
});

test('end to end: a seat that ran on another model is missing, and an edited file is reported', () => {
  assert.match(fakeRun({ codexModel: 'gpt-6-luna' }).result.missing[0].error, /asked for gpt-6\.3-astra, codex started with gpt-6-luna/);
  const swapped = fakeRun({ claudeModel: 'claude-opus-5-6' }).result;
  assert.deepStrictEqual(swapped.missing.map(m => m.seat), ['fable']);
  assert.strictEqual(fakeRun({ touch: true }).result.changed.length, 1);
});
