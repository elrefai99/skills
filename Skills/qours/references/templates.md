# Qours Templates

All timestamps ISO 8601. The Facilitator writes every file; agents only return text.

## idea.md
```
# <Idea title>
## v1 Ask (verbatim)
<the user's words>
## v1 Restatement
<neutral one paragraph>
## v<K> Refinement <ts>
<appended only when the user refines the idea>
```

## state.md
```
idea: <slug>
status: OPEN | POSTPONED_SECURITY | PLAN_VOTING | PLANNED | PLAN_DEADLOCK | REJECTED | INVALID
session: <S>
round: <N>
phase: QUESTIONS | ANSWERS | REPORT | REVIEW | TALLY | SECURITY-CHECK | PLAN
idea_version: <K>
plan_version: <K or none>
plan_hash: <first 12 hex of sha256 of the current plan version>
approved_plan_hash: <or none>
runtime: subagents | degraded (no subagents)
rounds_completed: <round -> approvals>
open_blockers: <ids or none>
updated: <ts>
```

## history.md (append-only, verbatim, written after every exchange)
```
# History: <idea title>
## Session <S> opened <ts>
### <ts> | USER
<verbatim>
### <ts> | <agent-slug> | <PHASE> | round <N>
<verbatim agent output>
### <ts> | FACILITATOR
<short control note, always citing the decision id or rule>
## Session <S> closed <ts> | status <status>
```

## decisions.md (append-only)
```
## D-001 | <ts> | session <S> | round <N> | <phase>
Type: RULE (R-#) | COUNCIL | USER | PRESIDENT_OVERRIDE
Decision: <what was decided>
Decided by: Facilitator applying R-# | council tally <x>/5 | user
Basis: <vote ids, objection ids, file references>
```
The Facilitator has no discretion. Every entry of type RULE names the rule and the inputs it was applied to.

## objections.md
```
## O-001 | raised by <agent or Facilitator (conflict)> | round <N> | <ts>
Against: idea vK | plan vK section <name> | <agent>'s claim in <report>
Objection: <verbatim>
Resolution looks like: <what would satisfy it>
Responses:
  - <ts> | <agent> | STANDS | RESOLVED | WITHDRAWN | ACCEPTED | DECLINED | <reason, ref>
Status: OPEN | RESOLVED | WITHDRAWN | ACCEPTED | STANDS_AS_DISSENT
```

## questions/round-N.md
```
# Round N questions | <ts>
## Original questions (verbatim)
### <agent-slug>
- REQ-N.1: <question> | why it matters: <one line>
## Dropped (already answered)
- <original id>: answered at <file/section>
## Merge map
| Merged id | Source ids | Rationale |
| M-N.1 | REQ-N.1, ARC-N.2 | same fact asked twice: ... |
## Questions presented to the user
- M-N.1 (asked by requirements-analyst, architect): <wording covering every source question>
  Answer: <user's verbatim answer or UNKNOWN>
```

## Agent phase outputs

### QUESTIONS
Exactly 3 questions, each with a one-line reason it matters. Anything answerable by reading the repository is answered by reading it, not asked. Never repeat answered questions.

### REPORT (saved as reports/<agent>-round-N.md)
```
# <agent> | Round N | <ts>
SECURITY-BLOCK: YES | NO
(if YES: the flaw, why the idea as stated cannot proceed, what resolution looks like)
## Full opinion
## Pros
- ...
## Concerns
- ... (ranked by severity)
## Assumptions made
<unanswered questions and what was assumed, or none>
## Responses to open objections
- O-###: STANDS | RESOLVED | WITHDRAWN | reason
```

### REVIEW (saved as reviews/<agent>-round-N.md)
```
# <agent> | Cross-review and vote | Round N | <ts>
SECURITY-BLOCK: YES | NO (+ detail if YES)
## Cross-review
### <other agent>
Agrees with: ... | Disagrees with: ... | Changes in the overall picture: ...
(repeat for the other four)
## Shared picture of the project
<4 to 8 lines>
## Stance change
<changed or not, and what changed it>
## Objections
- Against: <idea vK | other agent's claim>. Objection: <text>. Resolution looks like: <text>.
(required if you vote REJECT)
## Vote on idea vK
VOTE: APPROVE | REJECT
Reason: <specific, 3 to 6 sentences>
Conditions: <must-hold conditions for the plan, or none>
```

### SECURITY-CHECK
```
Claim: SB-<n> (raised by <agent>)
VERDICT: CONFIRM | DISMISS
Reason: <your own assessment on the merits, specific>
```
Do not defer to the raiser or to any agent's authority.

### BLOCKER-CHECK
Per blocker id: `RESOLVED` or `STILL_BLOCKING`, with reasons and what remains.

### PLAN-SECTION duties
| Agent | Section |
|---|---|
| requirements-analyst | Goal, scope, out of scope, requirements, acceptance criteria (numbered AC-n) |
| architect | Architecture decisions, components, data flow, interfaces, sequencing constraints, alternatives rejected |
| feasibility-assessor | Work breakdown, ordered steps with dependencies and effort, resources, milestones, cost and operational burden |
| security-reviewer | Security requirements, threat mitigations, controls, secrets and data handling, security checks per step |
| devils-advocate | Failure modes, assumptions to validate early, kill criteria, rollback plan, what to monitor |

### PLAN-VOTE
```
# <agent> | Plan vote | plan vK sha256:<12> | <ts>
VOTE: APPROVE | REJECT
Reason: <specific>
Objections:
- Section: <name(s)>. Objection: <text>. Resolution looks like: <text>.
(required if REJECT)
Notes (non-blocking): <or none>
SECURITY-BLOCK: YES | NO (+ detail)
```

### PLAN-RESPONSE (section owner only)
Per objection against your section:
```
O-###: ACCEPT | DECLINE
Reason: <specific>
Revised section: <full revised section text, only if ACCEPT>
```
You may edit only your own section.

## vote.md
```
# Votes: <idea title>
## Round N | <ts>
### V-001 | <agent> | idea v<K>
VOTE: APPROVE | REJECT | VOID (reason, D-###)
Reason: <verbatim>
Conditions: <verbatim or none>
Objections filed: O-###
...
Tally: <approvals>/5 -> PASS | CONTINUE | REJECTED | HELD (security)   [D-###]

## Security check SB-<n> | <ts>
### V-0xx | <agent> | CONFIRM | DISMISS | reason
Tally: <confirms>/5 -> HOLD | DISMISSED   [D-###]

## Plan vote | plan v<K> sha256:<12> | <ts>
### V-0xx | <agent> | APPROVE | REJECT | VOID (superseded by plan v<K+1>, D-###)
Reason / Objections: <verbatim>
Tally: <approvals>/5 -> APPROVED | NOT APPROVED   [D-###]

## Final verdict (only on rejection)
```

## security-blockers.md
```
## SB-<n> | raised by <agent> | round <N> | phase <P> | session <S> | <ts>
Description: ...
Why it blocks: ...
Resolution looks like: ...
Council check: <confirm count> -> HOLD | DISMISSED (V-ids, D-id)
Status: OPEN | RESOLVED (<ts>, session <S>, V-ids, D-id) | DISMISSED
```

## plan/plan.v<K>.md and plan.md
```
# Plan v<K>: <idea title>
Idea version: v<M> | Assembled: <ts>
## 1. Goal and scope                         (requirements-analyst)
## 2. Requirements and acceptance criteria   (requirements-analyst)
## 3. Architecture                           (architect)
## 4. Execution steps                        (feasibility-assessor)
Numbered. Each step: what to do, depends on, verification, security check, effort estimate.
## 5. Security requirements                  (security-reviewer)
## 6. Risks, assumptions to validate, kill criteria, rollback   (devils-advocate)
## 7. Vote conditions and dismissed security claims, and where each is addressed
## 8. Definition of done
```
Never edit a plan file after it is voted on. The hash is stored in `state.md` and `vote.md`, not inside the file. `plan.md` is a byte-identical copy of the approved version.
