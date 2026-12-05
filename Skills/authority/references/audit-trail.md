# Audit Trail

All records live in the **target repo**, never in the skill directory.

## Layout
```
.authority/runs/<YYYYMMDD-HHMMSS>-<slug>/
  00-task.md          task verbatim from the President, timestamp
  01-plan.md          decomposition, dependency order, tier and why, G1 outcome
  02-contracts.md     frozen interfaces, DTOs, payloads, errors (versioned: v1, v2 on replan)
  wo-<n>-<owner>.md   work orders
  dev-<owner>.md      Dev reports
  qa-report.md        QA report (one section per round)
  events.md           append-only timeline
  99-summary.md       delivery summary, G2 outcome
```

## events.md format
One line per event, append-only:
`<ISO 8601> | <agent> | <event> | <detail>`

Events to always log: tier chosen, G1 approved/vetoed, dispatch, contract-change request, replan, cross-boundary edit, QA start/finish, QA boundary violation, failure round start (1 or 2), escalation, G2 approved/vetoed.

## Rules
- Never rewrite history. Corrections are new entries.
- Contracts change by adding a new version section, not editing the old one.
- Add `.authority/` to the repo's version control unless the President says otherwise.
