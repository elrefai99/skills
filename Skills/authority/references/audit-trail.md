# Audit Trail

All records live in the **target repo**, never in the skill directory.

## Layout
```
.authority/runs/<YYYYMMDD-HHMMSS>-<slug>/
  00-task.md          task verbatim from the President, timestamp
  00-plan-input.md    the plan under review (SHA-256 recorded in the ledger)
  shoura/<plan|package>/round-<n>/<role>.md   sealed ballots (architecture, code-quality, security, feasibility)
  shoura/revisions.md objection dispositions per plan version
  01-plan.md          decomposition, dependency order, G1 outcome
  ownership.json      exclusive file allowlist per Dev, plus QA test patterns
  02-contracts.md     frozen interfaces, DTOs, payloads, errors (versioned: v1, v2 on replan)
  wo-<n>-<owner>.md   work orders
  dev-<owner>.md      Dev reports
  qa-report.md        QA report (one section per round)
  evidence/           raw QA command output per round
  events.md           append-only human-readable timeline
  ledger.jsonl        hash-chained tamper-evident log (written only by scripts/authority.mjs)
  99-summary.md       delivery summary, G2 outcome
```

## events.md format
One line per event, append-only:
`<ISO 8601> | <agent> | <event> | <detail>`

Events to always log (use `A log`; President events are written only by `A start`, `A override`, `A reduced-team`, which verify the signature): shoura round start, tally result, deadlock escalation, signed presidential-override, signed reduced-team-authorized, president-key, snapshot, phase-report, signed president-start, G1 approved/vetoed, dispatch, scope-violation, contract-change request, replan, scope-change request, QA start/finish, QA boundary violation, failure round start (1 or 2), escalation, G2 approved/vetoed.

## Rules
- Never rewrite history. Corrections are new entries.
- Contracts change by adding a new version section, not editing the old one.
- Add `.authority/` to the repo's version control unless the President says otherwise.
- `ledger.jsonl` and sealed ballots are tamper-evident (`A verify-ledger`), not authenticated. They show that a record changed, not who wrote it.
