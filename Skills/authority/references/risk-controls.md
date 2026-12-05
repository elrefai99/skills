# Risk controls

Each known risk, the control that exists, and what is still not guaranteed. `A` = `node <skill-dir>/scripts/authority.mjs`.

| # | Risk | Control | Enforced by | Residual limit |
|---|---|---|---|---|
| 1 | **Agent independence**: can an agent be influenced by another's report? | Reviewers run in parallel, alone, and get only the plan. Ballots are sealed before anyone reads them. Devs get only their own work order. QA never gets Dev reports or ballots. Re-review passes only a reviewer's own objections. | Manager procedure, `A seal` | Independence is context isolation. All agents may be the same model with the same biases. Each ballot must carry a `FAILURE_SCENARIO`, which reduces but does not remove shared bias. |
| 2 | **Shoura deadlock**: 4/4 can be stalled by one stubborn reviewer | Objections must be specific, evidence-checked, and carry `resolve_when`. Non-actionable objections are invalid. Resolved objections cannot be re-raised unchanged. The same objection open 3 rounds triggers escalation to the President. | `A tally` (`deadlock`, `next`) | 4/4 stays strict by design. The President is the tiebreaker. Critical security and data-loss objections can only be passed by Presidential Override. |
| 3 | **Task conflicts**: two Devs editing one file or one interface | `ownership.json` with exact files or directories, no wildcards, no overlap. One Dev owns each interface file, others consume it via `02-contracts.md`. Per-Dev git worktrees. If a safe four-way split is impossible, execution stops and returns to the President. | `A ownership` | The script checks file ownership, not semantic dependencies between interfaces. The Architecture and Feasibility reviewers judge those. |
| 4 | **Scope overrun**: a Dev changes things outside the approved plan | Allowlist per Dev is a wall. Any diff outside it is a violation: revert, log, rerun. Approvals are bound to a hash of the plan **and** the execution package (`01-plan.md`, `02-contracts.md`, `ownership.json`, every work order), so changing any of them voids approval. Scope checks include tracked, untracked, git-ignored and `.authority/` files. | `A scope --dev`, `A snapshot`, `A gate --stage package` | A Dev can still do something wrong *inside* its allowlist. QA and the President check that. |
| 5 | **Test quality**: tests passing does not prove correctness | QA must save raw run evidence, the Manager replays the command, each AC has a "would fail if" line, error and edge ACs get their own tests, and a "Not covered" list goes to the President. | `qa-protocol.md`, Manager replay | Green tests are evidence, not proof. The President decides at G2 knowing what is not covered. |
| 6 | **Manager powers**: wrong merges, missed conflicts | Manager writes no code, resolves no conflicts (they go back to owners), merges in dependency order, never judges code quality. QA tests the **integrated** tree. Final Review is a script-backed checklist. Phase starts are signed by the President, so the Manager cannot start a phase for them. The President sees raw evidence paths, not only the Manager's summary. | `A scope`, `A verify-ledger`, QA on merged tree | The Manager is still the orchestrator. A dishonest Manager could mislead; the ledger and evidence make that detectable by the President. |
| 7 | **Vote tampering**: a ballot or vote attributed to the wrong agent | Ballots live at a role-named path, must carry the matching `ROLE`, a per-round secret `ROLE_TOKEN` (only its hash is stored), the current plan hash, and a verbatim evidence quote. Each is sealed (SHA-256 in a hash-chained ledger). Tally reads files, never paraphrase. Tally refuses edited, unsealed, wrongly tokened, or reopened/re-raised objections. | `A issue-tokens`, `A seal`, `A tally`, `A verify-ledger` | Tokens stop one reviewer writing as another, but the Manager issues them, so a dishonest Manager could still forge a ballot. The host exposes no verified agent identity. The President should inspect ballots at G1. |
| 8 | **Data loss**: bad migration or execution damage | Feasibility treats any migration or destructive step without rollback, backup or dry-run as a `critical` `data-loss` objection that blocks approval. Migrations are written, never applied. No Dev or QA touches production, staging or shared data. Irreversible operations need explicit President approval at G1. | Reviewer charters, Dev and QA charters, Phase 2 checklist | This is a rule given to agents, not a sandbox. Run the team with credentials that cannot reach real data. |

## Phase gates and signed `start`
Every phase ends with a report and a stop. The next phase begins only with a `start` signed by the President's private key (`A challenge`, `A president-sign` on the President's machine, then `A start`). The signed message contains the ledger head, so it also commits to the whole history so far. `A start-check <run> <phase>` re-verifies the ledger and signatures before answering. A plan or package change at any point returns the run to the matching Shoura stage.

## Script reference

`A` = `node <skill-dir>/scripts/authority.mjs`. Exit code 0 = pass.

| Command | Purpose |
|---|---|
| `A subject <run> --plan <f> --stage plan\|package` | Print the approval subject hash |
| `A issue-tokens <run> --stage s --round N` | One secret token per reviewer, printed once; only hashes stored |
| `A seal <run> <file>` | Record a file's hash; sealing twice is refused |
| `A tally <run> --stage s --round N --plan <f> [--root repo]` | Shoura result. 0 APPROVED, 1 not approved, 2 INCOMPLETE |
| `A gate <run> --plan <f> --stage s [--anchor h] [--president-fp fp]` | `PROCEED` only for 4/4 on the current subject hash, or a signed override |
| `A president-keygen --out dir` | President, own machine: make an Ed25519 key pair |
| `A president-sign --key k --message m` | President, own machine: sign a challenge |
| `A president-register <run> --pub p` | Register the President's public key once; prints fingerprint |
| `A challenge <run> start <phase>` / `override --stage --plan --statement` / `reduced-team <n>` | Print the exact message to sign |
| `A start <run> <phase> --head h --sig s` | Record a signed phase start |
| `A override <run> --stage s --plan f --statement w --sig s` | Record a signed Presidential Override |
| `A reduced-team <run> <n> --sig s` | Record a signed authorization for fewer than 4 Developers |
| `A head <run>` | Print the ledger head hash |
| `A verify-ledger <run> [--anchor h] [--president-fp fp]` | Verify chain, seals, President signatures, anchor, key fingerprint |
| `A log <run> <agent> <event> <detail>` | Append a plain event. Reserved events (seal, tally, president-*, ...) are refused |
| `A ownership <run>` | Validate `ownership.json` |
| `A snapshot <run> <name> --cwd d` | Baseline git-ignored files before an agent runs |
| `A scope <run> --dev n \| --qa \| --only a,b [--cwd d] [--base ref] [--snapshot name] [--tolerate dirs]` | Fail if any changed file (tracked, untracked, git-ignored, `.authority/`) is outside the allowlist |
| `A deps <run> --cwd d [--base ref]` | List cross-Dev imports; fail if not named in `02-contracts.md` |
| `A preflight [--cwd d]` | Fail if non-local database URLs or real-looking AWS credentials are reachable |
| `A start-check <run> <phase>` | Was a valid signed start recorded for this phase |

`ownership.json`:
```json
{
  "devs": {
    "dev-1": { "allow": ["src/routes/", "src/dto/user.ts"], "report": ".authority/runs/<run>/dev-1.md" },
    "dev-2": { "allow": ["src/services/"], "report": ".authority/runs/<run>/dev-2.md" },
    "dev-3": { "allow": ["src/db/", "prisma/migrations/"], "report": ".authority/runs/<run>/dev-3.md" },
    "dev-4": { "allow": ["docker/", "src/queues/"], "report": ".authority/runs/<run>/dev-4.md" }
  },
  "qa": { "allow": ["tests/", "*.test.ts", "*.spec.ts"] }
}
```

## What is still NOT solved

| Concern | What the skill does now | Why it is not closed |
|---|---|---|
| Agent identity not verified technically (P1) | Per-stage, per-round secret tokens stop one reviewer from writing as another. Ballots are sealed. | The Manager hands out the tokens, so a dishonest Manager can forge a ballot. Real identity needs per-agent keys held by the host, which Claude Code does not provide. The President should read ballots at G1. |
| Presidential Override | **Now technical**: Ed25519 signature by a key that never leaves the President's machine, bound to the exact subject hash and statement. The Manager cannot forge it. | The signature proves *someone holding the key* signed. If the President's key is stolen or the President signs without reading, nothing helps. If the Manager registers its own key at intake, the fingerprint printed at registration must be checked by the President, and passed later as `--president-fp`. |
| Ledger can be rewritten | The chain plus signed starts: each signed start commits to the ledger head, so rewriting any earlier history breaks verification, and signed entries cannot be recreated without the key. | Entries *after* the last signed start can still be dropped or rewritten, and the whole ledger can be rebuilt with a different President key unless you pass `--president-fp`. Keep each signed message and the fingerprint outside the agents' reach. |
| Same model, shared biases | Different domains, mandatory `FAILURE_SCENARIO`, Security always re-reviews | Same weights fail in correlated ways. Add a human or different-model reviewer for high-risk work. |
| Manager is a central point | Writes no code, uses scripts, QA replays checked, signed starts, President sees raw evidence | It still orchestrates. Spot-check evidence and ballots at each gate. |
| File checks do not prove logical consistency | `A deps` flags undeclared cross-Dev imports (ts/js static relative imports only); the `package` stage has Architecture and Feasibility review the split | Dynamic imports, runtime coupling, shared schema and event semantics are invisible to the script. |
| QA can miss a bug | Evidence, replay, "would fail if", "Not covered", optional mutation testing | No test suite proves correctness. G2 stays with the President. |
| Production data protection | `A preflight` refuses obvious production credentials and URLs | Heuristic, not a sandbox. The real control is a container or VM with no production credentials and no route to production. |
| Git-ignored file checks | Ignored files outside common build and dependency dirs are baselined with `snapshot` and compared by mtime | Changes inside tolerated dirs (`node_modules/`, `dist/`, `build/`, ...) are not inspected, and an ignored directory is compared by its directory mtime. Use `--tolerate` carefully. |
