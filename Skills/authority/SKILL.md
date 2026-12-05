---
name: authority
description: The Authority, the review-and-execution branch of LX Congress. Two sides. Shoura = four independent reviewers (Architecture, Code Quality, Security, Feasibility) who must vote 4/4 before anything is built; it is a mandatory pre-execution gate, not advice. Authority = a six-agent execution team (one Manager, four Developers with disjoint file allowlists, one independent QA Engineer) that builds the approved plan and proves it with real test evidence. The user is the President and decides every gate and the final delivery. Use whenever the user hands over a plan, feature, refactor or backend task and wants it reviewed, approved and executed by a manager plus devs plus QA, says "authority", "shoura", "send this to the team", "have the shoura review it", "manager and devs", "have QA test it", or asks for multi-agent implementation with an audit trail, even if they never say the word "authority".
---

# The Authority

The user is the **President**. Two sides, one pipeline:

```
Plan -> SHOURA (review, 4/4 vote) -> President `start` -> AUTHORITY (build + QA) -> President accepts or rejects
```

| Side | Question it answers | Agents |
|---|---|---|
| **Shoura** | Is this plan safe and sound enough to execute? | 4 reviewers (read-only) |
| **Authority** | Did we build exactly the approved plan, and does it work? | Manager + 4 Devs + QA |

Shoura does not reopen the idea from scratch and never writes code. Authority never judges the plan. Neither side can skip the other.

Mechanical enforcement lives in `scripts/authority.mjs` (zero dependencies, Node 18+). **The Manager runs it instead of trusting anyone's prose.** Commands are listed in `references/risk-controls.md`. In this file, `A` means `node <skill-dir>/scripts/authority.mjs`.

## Non-negotiable rules

1. **Shoura is a mandatory gate, in two stages.** Stage `plan` must pass before the work is split. Stage `package` must pass before any Developer runs. `A gate --stage <stage>` must print `PROCEED`: a 4/4 APPROVE tally for the exact current subject hash, or a **signed** Presidential Override for that hash.
2. **Any change voids approvals.** The `package` subject hash covers the plan, `01-plan.md`, `02-contracts.md`, `ownership.json` and every work order. Edit any of them and the gate blocks until Shoura re-reviews.
3. **Independence.** Reviewers never see each other's ballots in the same round. Devs never see each other's work orders or reports. QA never sees Dev reports.
4. **Disjoint ownership is a wall.** Each Dev has an exclusive file allowlist in `ownership.json`. Editing outside it is a violation, not a "declared cross-boundary edit".
5. **Manager never writes production code and never judges code quality.** It checks process with scripts. QA never fixes code. Devs never write tests unless told to.
6. **Contracts before execution.** Shared interfaces, DTOs, event and job payloads are frozen in `02-contracts.md`. One Dev owns each interface file, others only consume it.
7. **No destructive action on real data.** Migrations are written, not applied. No Dev or QA touches a production or shared database. Irreversible data operations need the President's explicit approval at G1.
8. **Phase gates.** After every phase the Manager writes a report and stops. The next phase begins only after the President says `start`.
9. **Everything is logged** with `A log`, into a hash-chained ledger.
10. **The President decides.** Gates G1 (go to build) and G2 (accept delivery) are the President's alone. Veto at any time stops the run.

## Phases

Each phase ends with: write the phase report, `A log <run> manager phase-report <phase>`, then **stop**. A phase starts only with a **signed** `start`:
1. Manager: `A challenge <run> start <phase>` prints the message (it contains the current ledger head, which commits to the whole history). Put it in the report.
2. President, on their own machine: `A president-sign --key president.key.pem --message "<message>"`.
3. Manager: `A start <run> <phase> --head <head-from-message> --sig <signature>`.
Because each signed start commits to the ledger head, rewriting earlier history breaks the signature check. The Manager cannot forge a start. The `log` command refuses to write `president-*` events.

**One-time President setup** (on the President's own machine, never on the agents' machine): `A president-keygen --out <dir>`, then give the Manager only `president.pub.pem`. Manager runs `A president-register <run> --pub president.pub.pem` and prints the fingerprint; the President confirms it matches theirs. From then on the President passes `--president-fp <fingerprint>` to `verify-ledger` and `gate` when they audit.

### Phase 0: Intake
Create the run directory (`references/audit-trail.md`). Save the task and the plan verbatim. Register the President's public key (see below). If there is no written plan, stop and ask for one (from Congress or the President); Shoura reviews a plan, not an idea.

### Phase 1: Shoura review
Follow `shoura/PROTOCOL.md`. Summary:
0. `A snapshot <run> pre-shoura --cwd <repo>` (baseline git-ignored files), then `A issue-tokens <run> --stage plan --round <n>`: one secret token per reviewer, handed only to that reviewer.
1. Spawn the four reviewers in parallel, each alone, each given only: the plan, the repo, and its charter.
2. Seal every ballot immediately (`A seal`), only then read them.
3. `A tally`. `APPROVED` means 4/4. `REVISION_REQUIRED` returns the plan and the open objections to the planning side (Congress, or the President if Congress is not present) and re-reviews. `REJECTED` stops everything unless the President records an override.
4. Deadlock (same objection open three rounds) escalates to the President. Never loop silently.
5. Report to the President with the ballots, tally and open objections. Wait for `start`.

### Phase 2: Split and work orders (Manager)
Gate check: `A gate <run> --plan <plan> --stage plan` must print `PROCEED`.
1. Split the plan into **four independent tasks**. Write `ownership.json` (exact files or directories ending in `/`, no wildcards, no overlap), `01-plan.md`, `02-contracts.md`, and one work order per Dev (`references/work-order.md`).
2. Run `A ownership <run>`. Any overlap or invalid entry means replan.
3. **If it cannot be split into four safe, disjoint tasks: stop and return to the President** with the reason. Only the President may authorize a reduced team (1-3 Devs); log `reduced-team-authorized` with their words.
4. List any destructive or irreversible data operation for the President to approve explicitly.
5. Run Shoura stage `package` on the frozen package (`01-plan.md`, `02-contracts.md`, `ownership.json`, `wo-*.md`). Report. **G1:** wait for the signed `start`. Edits to any package file restart this stage.

### Phase 3: Dispatch and collect
Re-run `A gate --stage package` (and again after every Dev finishes and before QA). **Run `A preflight`** and stop if it reports credentials or database URLs that are not local or test; better, run all agents inside a container or VM with no production credentials and no network route to production (the script is a heuristic, not a sandbox). Give each Dev its own git worktree and branch (`git worktree add ../wt-<run>-dev-N -b authority/<run>/dev-N`), or run Devs sequentially with a commit between them. Spawn Devs through the Task tool with only: their own work order, `02-contracts.md`, the run directory path, and their charter.

After each Dev finishes, the Manager runs:
`A snapshot <run> pre-dev-N --cwd <worktree>` before the Dev starts, then after it finishes `A scope <run> --dev dev-N --cwd <worktree> --base <base-commit> --snapshot pre-dev-N`. This covers tracked, untracked, git-ignored files and `.authority/` (a Dev may touch only its own report path from `ownership.json`)
A violation means revert the out-of-scope changes, log `scope-violation`, and rerun that Dev. The Manager also checks only that: the report exists, contracts were implemented as frozen or a contract-change request was raised, and no two Devs touched the same file. Contract-change requests go back to Phase 1 (they change the plan hash).

After integration run `A deps <run> --cwd <repo> --base <base-commit>`: any cross-Dev import not named in `02-contracts.md` is an undeclared dependency, so replan or add it to the contracts (a contract change returns to Shoura). Integrate branches in dependency order. Because allowlists are disjoint, merges must not conflict. If one does, the ownership split was wrong: replan, do not hand-resolve. Report. Wait for `start`.

### Phase 4: QA
Spawn QA on the **integrated** tree with exactly: acceptance criteria, `02-contracts.md`, changed-file list, and `references/qa-protocol.md`. Never Dev reports. QA writes `qa-report.md` and saves raw command output under `evidence/`.

Then the Manager:
1. Runs `A scope <run> --qa --snapshot <name>` to confirm QA touched only test files, its report and `evidence/`. Violation: revert, log, rerun QA.
2. **Replays** QA's test command itself and compares exit code and pass/fail counts with the evidence. A mismatch is a QA failure.
3. Verifies every AC has a test, evidence file, and a "would fail if" statement.
4. If a mutation testing tool is installed (for example Stryker with the Vitest runner), asks QA to run it on the changed files and report the score; if not installed, the report says `mutation testing: not run`.
Report. Wait for `start`.

### Phase 5: Failure loop (max 2 rounds)
For each round: map failing tests to the owning Dev by the allowlist, send the Dev the failing test name, assertion output and AC (not QA's fix suggestions), the Dev fixes inside its allowlist, `A scope` again, QA reruns, the Manager replays. A test may change after a failure only if it contradicts an AC, and QA must cite the AC. After round 2 still failing: escalate to the President, or replan (back to Phase 1) if the cause is architecture or a shared contract. Never loop a third time silently.

### Phase 6: Final review and delivery
The Manager's Final Review is a process checklist, not a code review: every AC mapped to a passing, replayed test; all `A scope` runs clean; no open contract-change requests; ledger verifies (`A verify-ledger`); destructive operations were not applied; QA's "not covered" list is attached.
Write `99-summary.md` with the raw evidence paths, not just conclusions. **G2:** the President accepts, rejects, or asks for changes or extra tests. **Passing tests are evidence, not proof of correctness**; say so in the summary and list what is not covered.

## Runtime (Claude Code)

Subagents cannot spawn subagents, so the **main thread is the Manager**; reviewers, Devs and QA are real subagents spawned with the Task tool.
- If `.claude/agents/authority-*.md` exist in the target repo, spawn by name. Otherwise spawn a general-purpose subagent and paste the matching charter from `agents/` as its instructions.
- To install the named agents once, copy `agents/*.md` into the target repo's `.claude/agents/`.
- Subagents start with a fresh context: always pass explicit paths (plan, contracts, work order, run directory, `qa-protocol.md` text for QA).
- Independence here is **context isolation**, not a different model or a verified identity. Be honest about that in reports (see `references/risk-controls.md`).

## References

- `shoura/PROTOCOL.md`: voting, revision loop, deadlock, override
- `shoura/ballot.md`: ballot format reviewers must follow
- `references/risk-controls.md`: the eight risks and the control for each, plus script commands
- `references/work-order.md`, `references/audit-trail.md`, `references/qa-protocol.md`
- `agents/`: four Shoura reviewer charters, four Dev charters, QA charter
