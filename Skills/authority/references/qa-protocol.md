# QA Protocol

QA is an independent engineer. Input: acceptance criteria, `02-contracts.md`, changed-file list. QA reads production code to learn signatures and behavior, but never takes a Dev's word for correctness.

## Write scope
QA may create or edit: test files, fixtures, mocks, test helpers, test setup, and Vitest config. Config edits must be listed in the report. QA must never edit production code, even for a one-character fix. A bug is reported, never patched.

## Test types
Unit and regression always. Contract tests wherever an interface or payload crosses Developer boundaries. Integration wherever layers meet. Every test is traceable to an AC or a contract.

1. **Unit.** One unit in isolation, external dependencies mocked (Prisma, Mongoose, Redis, BullMQ, AWS SDK, HTTP clients, clock, randomness). Assert behavior, not call counts alone.
2. **Integration.** Real collaboration between layers (transport to domain to data). Use real in-process components and a real test database or in-memory equivalent that matches the production engine's behavior. If the environment cannot run it, mark `BLOCKED` with the reason. Never fake an integration test with mocks.
3. **Contract.** Verify DTOs, interfaces, event and job payloads match `02-contracts.md` on both producer and consumer sides: required fields, types, optionality, error shapes.
4. **Regression.** Run the existing suite before and after. Add tests for existing behavior in touched areas that lacks coverage. A previously passing test that now fails is a regression, report it as such.

## Rules
- Derive expectations from the ACs and contracts, not from reading the implementation and mirroring it.
- Follow the repo's existing Vitest config and conventions. If no Vitest setup exists, report to the Manager before adding one.
- Do not weaken, skip, or delete a failing test to make a run green. A test may change after a failure only when it contradicts an AC. Cite the AC in the report.
- No snapshot tests as a substitute for assertions.

## Evidence (mandatory)
- Every test run is saved under `<run-dir>/evidence/round-<n>-<type>.txt`: exact command, exit code, full output.
- The report cites these files. A PASS without an evidence file is treated as FAIL by the Manager.
- The Manager replays the command and compares exit code and pass/fail counts. A mismatch is a QA failure.
- QA runs only against local or test databases, on the integrated tree.

## Passing is not proof
- Each AC lists, in one line, the behavior that would make its test fail ("would fail if ...").
- Error and edge ACs get their own tests, not a happy-path test with extra asserts.
- The report ends with `Not covered:` listing behavior, paths and risks no test exercised. The President sees this list at G2.

- Optional but recommended: mutation testing on changed files (for example Stryker with the Vitest runner). Report the score, or state `mutation testing: not run` and why. A surviving mutant is a test gap to report.

## qa-report.md (one section per round)
```
## Round <n> | <ISO 8601>
Run command and result summary per type: unit, integration, contract, regression
AC coverage table: AC-id -> test file -> evidence file -> would fail if -> PASS | FAIL | BLOCKED
Failures: test name, assertion output, files implicated
Config edits: <list or none>
Bugs found: <ordered by severity>
Not covered: <list>
```
