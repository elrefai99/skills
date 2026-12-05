# Ballot format

Write to `<run>/shoura/<stage>/round-<n>/<role>.md`, where `<stage>` is `plan` or `package`. `<role>` is one of `architecture`, `code-quality`, `security`, `feasibility`. Field names are matched at the start of a line. Do not use the `|` character inside objection text.

```
ROLE: security
STAGE: plan | package
ROUND: 1
SUBJECT_SHA256: <hash given by the Manager: what you are approving>
ROLE_TOKEN: <secret token given only to you in your prompt>
DECISION: APPROVE | REQUEST_REVISION | REJECT
JUSTIFICATION: why, in your domain only
FAILURE_SCENARIO: the strongest concrete way this plan could still fail in your domain (required even when you APPROVE)
EVIDENCE_CLASSIFICATION: VERIFIED_FACT | UNVERIFIED_ASSUMPTION | TECHNICAL_OPINION | RECOMMENDATION | RISK
EVIDENCE_REF: <file#heading>
EVIDENCE_QUOTE: "<exact excerpt, copied verbatim from that file>"
OBJECTION: SEC-1 | critical | security | open | <specific problem> | resolve_when: <observable condition that closes it>
OBJECTION: SEC-2 | minor | other | resolved | <problem from earlier round> | resolve_when: <what closed it>
```

Rules
- Objection fields: `ID | severity (critical, major, minor) | type (security, data-loss, other) | status (open, resolved) | text | resolve_when: ...`.
- ID must start with your prefix: `ARCH-`, `CODE-`, `SEC-`, `FEAS-`.
- `APPROVE` may carry only open `minor` objections.
- `REQUEST_REVISION` and `REJECT` need at least one open objection with `resolve_when`.
- In a re-review, restate every earlier objection of yours as `open` or `resolved`.
- `critical` is for exploitable security problems, unrecoverable data loss, or a plan that cannot work. Do not inflate severity.
- `ROLE_TOKEN` is secret. Copy it only into your own ballot. Never print it elsewhere. A wrong or missing token makes the ballot invalid.
- `FAILURE_SCENARIO` is required on every ballot. It forces each reviewer to attack the plan before approving it.
- An objection that was `resolved` cannot be reopened under the same ID, and a new objection that closely repeats the wording of a resolved one is rejected. Bring new evidence under a new ID.
- `SUBJECT_SHA256` is the hash of exactly what you review. Stage `plan`: the plan. Stage `package`: the plan plus `01-plan.md`, `02-contracts.md`, `ownership.json` and every work order. If any of those files changes later, your approval is void.
