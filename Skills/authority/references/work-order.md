# Work Order Template

File: `<run-dir>/wo-<n>-<owner>.md`

```
# WO-<n>: <short title>
Timestamp: <ISO 8601>
Owner: Dev-Transport | Dev-Domain | Dev-Data | Dev-Infra
Depends on: <WO ids or none>

## Objective
One paragraph. The outcome, not the steps.

## Allowed files (exclusive, copied from ownership.json)
- exact file paths or directories ending in `/`. No wildcards. No other Dev may be given any of these.
Nothing outside this list may be changed.

## Primary scope
Layer areas this Dev is expected to change.

## Contracts
- Consumes: <contract names from 02-contracts.md>
- Produces: <contract names from 02-contracts.md>

## Acceptance criteria
- AC-1: observable, testable statement
- AC-2: ...

## Out of scope
Explicit exclusions, including any destructive data operation (migrations are written, not applied).

## Report
Write to <run-dir>/dev-<owner>.md
```

## Rules
- Every AC must be testable by someone who has not seen the implementation. No "clean", "good", "robust".
- Error cases and edge cases get their own AC, not a footnote.
- Allowlists across work orders must not overlap. The Manager runs `A ownership <run-dir>` before dispatch.
- Contracts are referenced by name, never redefined inside a work order.
- A work order never tells a Dev how to implement, only what must be true afterwards.
