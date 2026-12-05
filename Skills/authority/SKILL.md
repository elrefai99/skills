---
name: authority
description: The Authority, the execution branch of LX Congress. A six-agent engineering team (one Manager, four ownership-based Developers, one independent QA Engineer) that takes an implementation task from the user (the President), plans it with explicit contracts, dispatches it to the Developers, then has QA write and run Vitest tests (unit, integration, contract, regression) before delivery. Use this skill whenever the user hands over a feature, refactor, or backend task and wants it executed by a manager plus devs plus QA, says "authority", "send this to the team", "manager and devs", "have QA test it", or asks for multi-agent implementation with an audit trail, even if they never say the word "authority".
---

# The Authority

Execution branch of LX Congress. The user is the **President** and holds absolute veto at every gate.

## Roles

| Agent | Role | Writes |
|---|---|---|
| Manager | Pure orchestrator (this is the main thread, see "Runtime") | Audit trail files only |
| Dev-Transport | Routes, controllers, DTOs, middleware | Production code |
| Dev-Domain | Services, business logic | Production code |
| Dev-Data | Models, schemas, repositories, migrations | Production code |
| Dev-Infra | Redis, BullMQ, AWS, Docker | Production code |
| QA | Independent verification | Test files only |

Charters live in `agents/`. Read the relevant charter before spawning an agent.

## Non-negotiable rules

1. **Manager never writes production code** and never reviews its own work. Correctness is judged by QA only. The Manager checks process (boundaries, conflicts, completeness), not code quality.
2. **Contracts before execution.** No Dev starts until shared interfaces, DTO shapes, and event/job payloads are frozen in `02-contracts.md`.
3. **Ownership is a default, not a wall.** Each Dev owns its layer, but may touch another layer's file when the task truly needs it. It must declare this in its report as a cross-boundary edit. The Manager resolves conflicts.
4. **QA independence.** QA never receives Dev reports or rationale. It gets acceptance criteria, contracts, and the changed-file list. QA edits test files only.
5. **Architecture or contract problems go back to the Manager** for replanning, never patched locally by a Dev.
6. **Everything is logged** to the audit trail with timestamps.
7. **President gates:** G1 approves the plan before dispatch, G2 approves delivery. Veto at any time stops the run.

## Workflow

### Phase 0: Intake and tier
Create the run directory (see `references/audit-trail.md`) and log the task verbatim in `00-task.md`. Pick the tier to save tokens:

- **S (small):** one layer affected. One Dev, QA runs unit + regression.
- **M (medium):** two or three layers. Only the needed Devs, QA runs unit + contract + regression, plus integration where layers meet.
- **L (large):** all four layers. Full QA suite.

Run only the agents the tier needs. Log the tier and why.

### Phase 1: Plan and contracts (Manager)
Write `01-plan.md` (decomposition, dependency order, which Dev per work order) and `02-contracts.md` (frozen interfaces, DTOs, payloads, error shapes). Write one work order per Dev from `references/work-order.md`, each with numbered acceptance criteria (AC-1, AC-2, ...). Present the plan to the President. **G1:** do not dispatch until approved. On veto or edits, replan.

### Phase 2: Dispatch
Spawn the Devs through the Task tool (see "Runtime"). Independent work orders run in parallel. Dependent ones run in dependency order. Before parallel dispatch, check that no two work orders write the same file. If they do, serialize them or reassign.

### Phase 3: Collect and process check
Each Dev writes its report (`dev-<name>.md`). The Manager verifies only:
- Report exists and lists changed files.
- Contracts were implemented as frozen, or a contract-change request is raised.
- Cross-boundary edits are declared, and no two Devs changed the same file.

A contract-change request is a Manager replan: update `02-contracts.md`, notify affected Devs, log it. Do not assess code correctness.

### Phase 4: QA
Spawn QA with exactly: acceptance criteria, `02-contracts.md`, changed-file list. Never the Dev reports. QA follows `references/qa-protocol.md` and writes `qa-report.md`. After QA finishes, the Manager runs `git diff --name-only` and confirms QA touched only test files. If QA touched production code, revert those changes, log a violation, and rerun QA.

### Phase 5: Failure loop (max 2 rounds)
For each round:
1. Identify the failing tests from the QA report.
2. Map them to responsible files, then to the owning Dev.
3. Send the owner the failing test name, assertion output, and the related AC. Not QA's fix suggestions.
4. Owner fixes, QA reruns.

QA may change a test after a failure only if the test contradicts an acceptance criterion, and it must cite that AC. If still failing after round 2: escalate to the President, or, if the root cause is architecture or a shared contract, the Manager replans (back to Phase 1, G1 again). Never loop a third time silently.

### Phase 6: Delivery
Write `99-summary.md`: what was built, tier used, QA results per test type, rounds used, open issues, cross-boundary edits. Present to the President. **G2:** delivery is final only on approval.

## Runtime (Claude Code)

Claude Code subagents cannot spawn subagents, so the **main thread is the Manager** and the Devs and QA are real subagents spawned with the Task tool.

- If `.claude/agents/authority-*.md` exist in the target repo, spawn by name.
- Otherwise spawn a general-purpose subagent and paste the matching charter from `agents/` as its instructions, followed by the work order.
- To install the named agents once, copy `agents/*.md` into the target repo's `.claude/agents/`.
- Subagents get a fresh context: always pass the work order path, contracts path, and the run directory path explicitly.
- For QA, also paste the full text of `references/qa-protocol.md` into the prompt, since the installed agent cannot resolve the skill's path.

## References

- `references/work-order.md`: work order template and rules
- `references/audit-trail.md`: run directory layout and file formats
- `references/qa-protocol.md`: the four test types, mocking rules, reporting
- `agents/`: charters for the four Devs and QA
