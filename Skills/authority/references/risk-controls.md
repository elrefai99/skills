# Risk controls

Each known risk, the control that exists, and what is still not guaranteed. `A` = `node <skill-dir>/scripts/authority.mjs`.

| # | Risk | Control | Enforced by | Residual limit |
|---|---|---|---|---|
| 1 | **Agent independence**: can an agent be influenced by another's report? | Reviewers run in parallel, alone, and get only the plan. Ballots are sealed before anyone reads them. Devs get only their own work order. QA never gets Dev reports or ballots. Re-review passes only a reviewer's own objections. | Manager procedure, `A seal` | Independence is context isolation. All agents may be the same model with the same biases. Each ballot must carry a `FAILURE_SCENARIO`, which reduces but does not remove shared bias. |
| 2 | **Shoura deadlock**: 4/4 can be stalled by one stubborn reviewer | Objections must be specific, evidence-checked, and carry `resolve_when`. Non-actionable objections are invalid. Resolved objections cannot be re-raised unchanged. The same objection open 3 rounds triggers escalation to the President. | `A tally` (`deadlock`, `next`) | 4/4 stays strict by design. The President is the tiebreaker. Critical security and data-loss objections can only be passed by Presidential Override. |
| 3 | **Task conflicts**: two Devs editing one file or one interface | `ownership.json` with exact files or directories, no wildcards, no overlap. One Dev owns each interface file, others consume it via `02-contracts.md`. Per-Dev git worktrees. If a safe four-way split is impossible, execution stops and returns to the President. | `A ownership` | The script checks file ownership, not semantic dependencies between interfaces. The Architecture and Feasibility reviewers judge those. |
| 4 | **Scope overrun**: a Dev changes things outside the approved plan | Allowlist per Dev is a wall. Any diff outside it is a violation: revert, log, rerun. Plan changes void approvals. | `A scope --dev`, `A gate` | A Dev can still do something wrong *inside* its allowlist. QA and the President check that. |
| 5 | **Test quality**: tests passing does not prove correctness | QA must save raw run evidence, the Manager replays the command, each AC has a "would fail if" line, error and edge ACs get their own tests, and a "Not covered" list goes to the President. | `qa-protocol.md`, Manager replay | Green tests are evidence, not proof. The President decides at G2 knowing what is not covered. |
| 6 | **Manager powers**: wrong merges, missed conflicts | Manager writes no code, resolves no conflicts (they go back to owners), merges in dependency order, never judges code quality. QA tests the **integrated** tree. Final Review is a script-backed checklist. The President sees raw evidence paths, not only the Manager's summary. | `A scope`, `A verify-ledger`, QA on merged tree | The Manager is still the orchestrator. A dishonest Manager could mislead; the ledger and evidence make that detectable by the President. |
| 7 | **Vote tampering**: a ballot or vote attributed to the wrong agent | Ballots live at a role-named path, must carry the matching `ROLE`, a per-round secret `ROLE_TOKEN` (only its hash is stored), the current plan hash, and a verbatim evidence quote. Each is sealed (SHA-256 in a hash-chained ledger). Tally reads files, never paraphrase. Tally refuses edited, unsealed, wrongly tokened, or reopened/re-raised objections. | `A issue-tokens`, `A seal`, `A tally`, `A verify-ledger` | Tokens stop one reviewer writing as another, but the Manager issues them, so a dishonest Manager could still forge a ballot. The host exposes no verified agent identity. The President should inspect ballots at G1. |
| 8 | **Data loss**: bad migration or execution damage | Feasibility treats any migration or destructive step without rollback, backup or dry-run as a `critical` `data-loss` objection that blocks approval. Migrations are written, never applied. No Dev or QA touches production, staging or shared data. Irreversible operations need explicit President approval at G1. | Reviewer charters, Dev and QA charters, Phase 2 checklist | This is a rule given to agents, not a sandbox. Run the team with credentials that cannot reach real data. |

## Phase gates and `start`
Every phase ends with a report and a stop. The Manager logs `phase-report`, waits for the President's `start`, then logs `president-start <phase>`. `A start-check <run> <phase>` shows whether the log contains that start. A change to the plan at any point returns the run to Phase 1.

## Script reference

| Command | Purpose |
|---|---|
| `A hash <file-or-dir>` | SHA-256 of the plan |
| `A log <run> <agent> <event> <detail...>` | Append to `events.md` and the hash-chained `ledger.jsonl` |
| `A head <run>` | Print the ledger head hash. Put it in every phase report; the President keeps a copy outside the agents' reach |
| `A issue-tokens <run> --round N` | Print one secret token per reviewer once; stores only hashes |
| `A seal <run> <file>` | Record a file's hash; sealing twice is refused |
| `A verify-ledger <run> [--anchor <hash>]` | Verify the chain and sealed files. With an anchor, also detects truncation or a full rewrite |
| `A tally <run> --round N --plan <file> [--root <repo>]` | Compute the Shoura result. Exit 0 APPROVED, 1 not approved, 2 INCOMPLETE |
| `A gate <run> --plan <file> [--anchor <hash>]` | `PROCEED` only for 4/4 on the current plan hash or a Presidential Override for it |
| `A override <run> --plan <file> --statement "<President's words>"` | Record a Presidential Override |
| `A ownership <run>` | Validate `ownership.json`: format, no overlap, 4 Devs unless reduced team authorized |
| `A scope <run> --dev <name> \| --qa \| --only a,b [--cwd d] [--base ref]` | Fail if changed files fall outside the allowlist |
| `A deps <run> --cwd <repo> [--base ref]` | List cross-Dev imports; fail if one is not named in `02-contracts.md` |
| `A preflight [--cwd d]` | Fail if non-local database URLs or real-looking AWS credentials are reachable. Heuristic only |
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

## What is still NOT solved (be honest with yourself about these)

| Concern | What the skill does now | Why it is not closed |
|---|---|---|
| Agent identity not verified technically | Per-round secret tokens block one reviewer from forging another | The Manager hands out the tokens. Real identity needs host support (signed agent identities) that does not exist here. |
| Same model, shared biases | Different domains, mandatory `FAILURE_SCENARIO`, Security always re-reviews | Same vendor and weights still fail in correlated ways. Add a human or a different-model reviewer for high-risk work. |
| Manager is a central point | Manager writes no code, uses scripts, QA replays are checked, the President sees raw evidence | The Manager still orchestrates and could mislead. Spot-check the evidence files and ballots yourself at each gate. |
| File checks do not prove logical consistency between tasks | `A deps` flags undeclared cross-Dev imports (ts/js, static relative imports only) | Dynamic imports, runtime coupling, shared DB schema or event semantics are invisible to it. Architecture and Feasibility reviewers must judge those. |
| QA can miss a bug even when tests pass | Evidence, replay, "would fail if", "Not covered", optional mutation testing | No test suite proves correctness. G2 stays yours. |
| Ledger can be fully rewritten | Hash chain plus **anchor hashes**: if the President keeps the head hash from each phase report outside the agents' reach, truncation or rewrite is detected | Without an anchor kept outside the agents, a full rewrite is undetectable. This is a procedure you must follow. |
| Production data protection depends on instructions | `A preflight` refuses obvious production credentials and URLs | It is a heuristic, not a sandbox. The real control is running agents in a container or VM with no production credentials and no network route to production. |
