# The consensus method

Why `/ccc-consensus` works the way it does, what the evidence supports, and the record to keep. Read it when the user asks why a step exists, when you adapt the method, or when you save a decision record.

## The short version

1. Collect judgements before anyone can influence anyone else.
2. Argue about objections, not votes. One evidenced blocker outweighs any number of agreeing seats.
3. Have each objection checked by an agent that did not raise it, and let the one who raised it answer.
4. Stop early. More rounds add pressure to agree, not evidence.
5. Report agreement as "nobody found a blocker", never as proof, and leave the decision with its owner.

## What the evidence says

Each claim was checked against its source in December 2026. Nearly all of these studies use benchmark questions with known answers. None measured open-ended decisions that a person then approves, so applying them here is an inference.

| Design choice | Evidence |
|---|---|
| Blind first round | When seven models judged whether code was correct, one round of seeing peers raised unanimity from 39.5% to 95.2% with no significant gain in accuracy, and 96.3% of changed verdicts moved toward the majority ([2609.26145](https://arxiv.org/abs/2609.26145)). |
| Name what changed your mind | In the same study most of that convergence also appeared when a model was merely asked again, with no peer view at all. A lone correct agent is the most likely to give in ([2509.05396](https://arxiv.org/abs/2509.05396)). |
| No voting, no averaging | Free discussion averages expert views away instead of deferring to whoever is right: teams did 6.3% to 41.1% worse than their best member ([2602.01011](https://arxiv.org/abs/2602.01011)). In one three-vendor panel the minority was right in about 1 in 4 split decisions ([2606.29270](https://arxiv.org/abs/2606.29270)). |
| Two providers | Several copies of one model debating rarely beat one careful run of it ([2502.08788](https://arxiv.org/abs/2502.08788)). |
| Agreement is not proof | A second provider helps less than it seems. When two models are both wrong they gave the same wrong answer 60% of the time on one leaderboard, where chance is a third, and stronger models overlap more ([2506.07962](https://arxiv.org/abs/2506.07962)). |
| Seats of similar strength | Quality matters more than variety, so a weaker model can pull the panel down ([2502.00674](https://arxiv.org/abs/2502.00674)). |
| At most two closing rounds | With three vendors, accuracy stopped improving after two rounds on one benchmark ([2309.13007](https://arxiv.org/abs/2309.13007)). Studies of human Delphi panels also stop at about three rounds and treat lasting, reasoned disagreement as a result ([Rowe and Wright 2001](https://gwern.net/doc/statistics/prediction/2001-rowe.pdf)). |
| Every objection gets a reasoned answer | The IETF judges rough consensus by whether each objection was addressed, not by how many people hold it ([RFC 7282](https://www.rfc-editor.org/rfc/rfc7282.txt)). |
| Letters instead of names | Hiding who said what reduces conformity. It does not raise accuracy by itself ([2510.07517](https://arxiv.org/abs/2510.07517)). |
| "Assume it failed" and a challenge after instant agreement | An assigned critic is weaker than someone who really disagrees ([Nemeth 2001](https://doi.org/10.1002/ejsp.58)), so this runs only when nobody objected. |
| Outcome rules fixed in advance | Of 86 published Delphi studies that claimed consensus, only 42 had set the threshold beforehand ([review](https://pubmed.ncbi.nlm.nih.gov/24581294/)). |

**What nobody has shown:** that a panel beats the single strongest model on real decisions. In one test, mixing two models improved every debate method over the pair's average. By our reading of its tables, the mix still scored about the same as the stronger model working alone (76.7% against 77.0% on average; [2502.08788](https://arxiv.org/abs/2502.08788)). Expect more objections found and a clearer record, and use the panel where a missed objection is expensive.

## Learned from real runs

One long multi-model review of a design ran 13 rounds with four reviewers. It shaped these rules:

- **One reviewer kept finding real blockers that others had approved.** A majority vote would have shipped them. So the outcome counts open objections, not seats.
- **It never converged.** Open blockers fell from 29 to 2, then rose again when the owner added a requirement and as fixes created new edge cases. So rounds are capped, a scope change starts a new run, and code bugs go to review and tests.
- **Files changed under the reviewers.** One round judged a version that no longer existed. So every seat judges one copy, and the report lists originals that changed.
- **A seat may not be the model you think.** Other tools have reported seats that ran on the host's own model. So for Claude the script reads the CLI's usage record and voids a mismatch. For Codex it can only check that the CLI started with the requested model, and the report says so. Both checks trust the installed CLI to report its own model honestly and in its usual form. They catch a wrong model, not a CLI that misreports: usage figures that are not numbers, one id that names two families, or a Codex log with a missing or contradictory opening block can pass.
- **"Read-only" has to be enforced.** A Codex sandbox limits shell commands, while the user's MCP servers and connectors (mail, chat, repositories) stay callable. So the Codex seat starts without the user config, plugins or apps, and Claude seats get read and search tools only. The cost: a custom Codex model provider is not used.
- **Blind has to be arranged too.** An early version kept every reply in one folder that all seats could open. Each call now has its own folder that no other seat is told about. A Codex seat or chair can read any file on the account, so for it this is separation, not a guarantee.
- **This skill failed its own review twice.** All three seats objected to the first version and to its replacement. They found that asking a seat again could erase its blocker, that a fix nobody had seen counted as agreed, and that the user was not told what goes to OpenAI. After the second review's rulings, two seats accepted the fixes and one showed that several were still incomplete; a vote would have stopped there. The outcome cases are now tests.
- **Do not guess what a bad reply meant.** The script first tried to recover objections from broken replies, then to tell broken replies from harmless errors. Five code reviews in a row each found another shape that lost an objection. Now agreement needs every call to be clean the first time, and anything else is quoted as received. The seat is still asked once more, so the report has its view. The cost is an occasional rerun.
- **One check, not one per round.** A later review found that the first round accepted a blocker listed under "agree with reservations", which the closing round already refused. Every round now uses the same check.

## How the outcome is computed

| Situation | Result |
|---|---|
| Any seat still calls a ledger item blocking, whatever the chair ruled | `split` |
| A blocker is unproven, unruled or an owner call | `split` |
| A seat objects without saying what blocks | `split` |
| A seat or provider is missing, or a seat was lost during the closing round | `incomplete` |
| A ruling on a blocker, including one the chair called minor, was not answered by every seat | `incomplete` |
| A seat took back an objection without saying which ledger item changed its mind and how, or kept giving contradictory answers | `incomplete` |
| A seat did not read the whole proposal | `incomplete` |
| Any call to a seat or the chair failed, broke the format or had to be asked again, even if the second try was clean. The report quotes what came back | `incomplete` |
| The first round was unanimous and the challenge did not run | `incomplete` |
| None of these, but a reservation or an unproven, unanswered or owner-call point remains, or not every seat confirmed an amendment | `agreed_with_reservations` |
| None of these | `agreed` |

A reply in the right format is still not clean when it leaves one of these gaps:

- **Any seat verdict:** "object" with nothing marked as blocking, another verdict with something marked as blocking, or "agree with reservations" without a reservation or minor point. "Agree" may still list minor points.
- **Closing round:** a ledger item skipped, answered twice, unknown or answered without a reason, or an objection dropped without a reason that names the ledger item.
- **Chair:** a point no ruling covers, an unknown point, a ruling that names no point or gives no reason, "accepted" without an amendment, an amendment on anything not accepted, or "unproven" without a check that would settle it.

The chair may split one point into several rulings. Whether the reasons are any good is for the seats and the user to judge; the script checks only the list above.

The chair runs on Opus by default, or on the first seat's model when no Claude seat was chosen. It is often the same model as one of the seats, so it may share that seat's blind spots. This is why the chair cannot close a blocker alone.

## Ideas borrowed

Ideas only; no code or prompt text was copied. Self-contradictory replies are invalid ([4horsemen](https://github.com/gwhizoftv/4horsemen)). Silence counts as open, and a reviewer must be shielded from the host's instructions ([flow-next](https://github.com/gmickel/flow-next)). Later reviews look first at what the fixes broke ([cross-review](https://github.com/lploc94/cross-review)). Missing output is never turned into a position ([llm-council-plus](https://github.com/DmitryBMsk/llm-council-plus)). The three-stage council that made the pattern popular is [llm-council](https://github.com/karpathy/llm-council).

Left out on purpose: personas on one model, numeric scores, averaged rankings, self-reported confidence, and "repeat until everyone agrees".

## Decision record

Save it as `docs/decisions/YYYY-MM-DD-<slug>.md`, or wherever the project keeps decisions. Keep it to about a page.

```markdown
# <decision in one line>

- Status: approved | approved with open points | rejected | superseded by <link>
- Decided by: <person>, <date>
- Consensus: <outcome>; seats: <name (provider, model): first verdict -> final verdict>; missing: <seat and cause, or none>

## Question
<the neutral question, and the commit or file version that was judged>

## Decision
<what will be done, with the accepted amendments applied>

## Why, and what was rejected
<deciding evidence; alternatives and the reason each lost>

## Dissent and open points
<ledger id, objection, seat, and why it was overruled or left open>

## Assumptions nobody checked
<list>

## Reopen if
<the fact, number or date that would change this decision>
```

If the decision is later reversed, keep the record and mark it superseded.
