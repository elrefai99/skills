# Risk controls

Each known risk, the control that exists, and what is still not guaranteed. `A` = `node <skill-dir>/scripts/authority.mjs`.

| # | Risk | Control | Enforced by | Residual limit |
|---|---|---|---|---|
| 1 | **Agent independence**: can an agent be influenced by another's report? | Reviewers run in parallel, alone, and get only the plan. Ballots are sealed before anyone reads them. Devs get only their own work order. QA never gets Dev reports or ballots. Re-review passes only a reviewer's own objections. | Manager procedure, `A seal` | Independence is context isolation. All agents may be the same model with the same biases, and the Manager is a single point that sees everything. |
| 2 | **Shoura deadlock**: 4/4 can be stalled by one stubborn reviewer | Objections must be specific, evidence-checked, and carry `resolve_when`. Non-actionable objections are invalid. Resolved objections cannot be re-raised unchanged. The same objection open 3 rounds triggers escalation to the President. | `A tally` (`deadlock`, `next`) | 4/4 stays strict by design. The President is the tiebreaker. Critical security and data-loss objections can only be passed by Presidential Override. |
| 3 | **Task conflicts**: two Devs editing one file or one interface | `ownership.json` with exact files or directories, no wildcards, no overlap. One Dev owns each interface file, others consume it via `02-contracts.md`. Per-Dev git worktrees. If a safe four-way split is impossible, execution stops and returns to the President. | `A ownership` | The script checks file ownership, not semantic dependencies between interfaces. The Architecture and Feasibility reviewers judge those. |
| 4 | **Scope overrun**: a Dev changes things outside the approved plan | Allowlist per Dev is a wall. Any diff outside it is a violation: revert, log, rerun. Plan changes void approvals. | `A scope --dev`, `A gate` | A Dev can still do something wrong *inside* its allowlist. QA and the President check that. |
| 5 | **Test quality**: tests passing does not prove correctness | QA must save raw run evidence, the Manager replays the command, each AC has a "would fail if" line, error and edge ACs get their own tests, and a "Not covered" list goes to the President. | `qa-protocol.md`, Manager replay | Green tests are evidence, not proof. The President decides at G2 knowing what is not covered. |
| 6 | **Manager powers**: wrong merges, missed conflicts | Manager writes no code, resolves no conflicts (they go back to owners), merges in dependency order, never judges code quality. QA tests the **integrated** tree. Final Review is a script-backed checklist. The President sees raw evidence paths, not only the Manager's summary. | `A scope`, `A verify-ledger`, QA on merged tree | The Manager is still the orchestrator. A dishonest Manager could mislead; the ledger and evidence make that detectable by the President. |
| 7 | **Vote tampering**: a ballot or vote attributed to the wrong agent | Ballots live at a role-named path, must carry the matching `ROLE`, the current plan hash, and a verbatim evidence quote. Each is sealed (SHA-256 in a hash-chained ledger). Tally reads files, never paraphrase. Tally refuses edited or unsealed ballots. | `A seal`, `A tally`, `A verify-ledger` | **Not authentication.** The host exposes no verified agent identity. Seals detect later edits only. The President should inspect ballots at G1. |
| 8 | **Data loss**: bad migration or execution damage | Feasibility treats any migration or destructive step without rollback, backup or dry-run as a `critical` `data-loss` objection that blocks approval. Migrations are written, never applied. No Dev or QA touches production, staging or shared data. Irreversible operations need explicit President approval at G1. | Reviewer charters, Dev and QA charters, Phase 2 checklist | This is a rule given to agents, not a sandbox. Run the team with credentials that cannot reach real data. |

## Phase gates and `start`
Every phase ends with a report and a stop. The Manager logs `phase-report`, waits for the President's `start`, then logs `president-start <phase>`. `A start-check <run> <phase>` shows whether the log contains that start. A change to the plan at any point returns the run to Phase 1.

## Script reference

| Command | Purpose |
|---|---|
| `A hash <file-or-dir>` | SHA-256 of the plan |
| `A log <run> <agent> <event> <detail...>` | Append to `events.md` and the hash-chained `ledger.jsonl` |
| `A seal <run> <file>` | Record a file's hash; sealing twice is refused |
| `A verify-ledger <run>` | Verify the chain and that sealed files are unmodified |
| `A tally <run> --round N --plan <file> [--root <repo>]` | Compute the Shoura result. Exit 0 APPROVED, 1 not approved, 2 INCOMPLETE |
| `A gate <run> --plan <file>` | `PROCEED` only for 4/4 on the current plan hash or a Presidential Override for it |
| `A override <run> --plan <file> --statement "<President's words>"` | Record a Presidential Override |
| `A ownership <run>` | Validate `ownership.json`: format, no overlap, 4 Devs unless reduced team authorized |
| `A scope <run> --dev <name> \| --qa \| --only a,b [--cwd d] [--base ref]` | Fail if changed files fall outside the allowlist |
| `A start-check <run> <phase>` | Was `president-start` logged for this phase |

`ownership.json`:
```json
{
  "devs": {
    "dev-1": { "allow": ["src/routes/", "src/dto/user.ts"] },
    "dev-2": { "allow": ["src/services/"] },
    "dev-3": { "allow": ["src/db/", "prisma/migrations/"] },
    "dev-4": { "allow": ["docker/", "src/queues/"] }
  },
  "qa": { "allow": ["tests/", "*.test.ts", "*.spec.ts"] }
}
```
