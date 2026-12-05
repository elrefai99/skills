# Qours Templates

All timestamps ISO 8601. Facilitator writes every file; agents only return text.

## idea.md
```
# <Idea title>
## Ask (verbatim)
<the user's words>
## Restatement
<neutral one paragraph>
## Refinement <ts>
<appended only when the user refines the idea>
```

## state.md
```
idea: <slug>
status: OPEN | POSTPONED_SECURITY | PASSED | PLANNED | REJECTED
session: <S>
round: <N>
phase: QUESTIONS | ANSWERS | REPORT | REVIEW | TALLY | PLAN
runtime: subagents | degraded (no subagents)
rounds_completed: <list: round -> approvals>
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
<short control note: phase started, tally, hold, etc.>
## Session <S> closed <ts> | status <status>
```

## questions/round-N.md
```
# Round N questions | <ts>
## <agent-slug>
- REQ-N.1: <question> | why it matters: <one line>
  Answer: <user's verbatim answer or UNKNOWN>
```

## Agent phase outputs

### QUESTIONS
Exactly 3 questions, each with a one-line reason it matters. Questions that can be answered by reading the repo must be answered by reading the repo, not asked.

### REPORT (saved as reports/<agent>-round-N.md)
```
# <agent> | Round N | <ts>
SECURITY-BLOCK: YES | NO
(if YES: what the flaw is, why the idea as stated cannot proceed, what resolution looks like)
## Full opinion
<complete reasoning from this agent's lens>
## Pros
- ...
## Concerns
- ... (rank by severity)
## Assumptions made
<unanswered questions and what was assumed, or none>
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
<4 to 8 lines: what the project is, as understood after reading everyone>
## Stance change
<changed or not, and what changed it>
## Vote
VOTE: APPROVE | REJECT
Reason: <why this vote, specific, 3 to 6 sentences>
Conditions: <must-hold conditions if it passes, or none>
```

## vote.md
```
# Votes: <idea title>
## Round N | <ts>
### <agent>
VOTE: APPROVE | REJECT   (or VOID if security hold)
Reason: <verbatim>
Conditions: <verbatim or none>
...
Tally: <approvals>/5 -> PASS | CONTINUE | REJECTED | HELD (security)
## Final verdict (only on rejection)
```

## security-blockers.md
```
## SB-<n> | raised by <agent> | round <N> | phase <P> | session <S> | <ts>
Description: ...
Why it blocks: ...
Resolution looks like: ...
Status: OPEN | RESOLVED (<ts>, session <S>, justification)
```

## PLAN-SECTION duties
| Agent | Section |
|---|---|
| requirements-analyst | Goal, scope, out of scope, requirements, acceptance criteria (numbered AC-n) |
| architect | Architecture decisions, components, data flow, interfaces, sequencing constraints, alternatives rejected |
| feasibility-assessor | Work breakdown, ordered steps with dependencies and effort, resources, milestones, cost and operational burden |
| security-reviewer | Security requirements, threat mitigations, controls, secrets and data handling, security checks per step |
| devils-advocate | Failure modes, assumptions to validate early, kill criteria, rollback plan, what to monitor |

## plan.md template
```
# Plan: <idea title>
Approved: <tally> in round <N> | <ts>
## 1. Goal and scope
## 2. Requirements and acceptance criteria
## 3. Architecture
## 4. Execution steps
Numbered. Each step: what to do, depends on, verification, security check, effort estimate.
## 5. Security requirements
## 6. Risks, assumptions to validate, kill criteria, rollback
## 7. Vote conditions and how the plan satisfies each
## 8. Open conflicts between sections (if any)
## 9. Definition of done
```

## PLAN-SIGNOFF output
`PLAN-OK` or a list of required fixes, each naming the section and the reason. `SECURITY-BLOCK: YES | NO`.

## BLOCKER-CHECK output
Per blocker id: `RESOLVED` with justification, or `STILL BLOCKING` with what remains.
