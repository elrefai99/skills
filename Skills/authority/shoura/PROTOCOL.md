# Shoura Protocol

Shoura is the review and oversight side. It runs **before** execution. It does not reopen the idea from scratch and it does not write code. It is a mandatory gate, not an advisory opinion.

## Members (four, fixed)

| Reviewer | Owns | Charter | Objection prefix |
|---|---|---|---|
| Architecture Reviewer | architecture, design, fit with the project | `agents/authority-shoura-architecture.md` | `ARCH-` |
| Code Quality Reviewer | code quality, maintainability, testability | `agents/authority-shoura-code-quality.md` | `CODE-` |
| Security Reviewer | vulnerabilities, permissions, data protection | `agents/authority-shoura-security.md` | `SEC-` |
| Feasibility Reviewer | can it be done, step order, rollback | `agents/authority-shoura-feasibility.md` | `FEAS-` |

Callers cannot add, remove or reweight members.

## Two review stages (what an approval is bound to)

| Stage | Subject (hashed) | Question |
|---|---|---|
| `plan` | the plan file | Is this plan sound enough to build? |
| `package` | the plan + `01-plan.md` + `02-contracts.md` + `ownership.json` + every `wo-*.md` | Do the contracts, ownership split and work orders implement the approved plan faithfully, add nothing, and keep Developers from needing the same file? |

An approval is valid only for the exact subject hash it was given on. Change one byte of any file in the subject and `A gate` blocks until reviewers re-approve. The `package` stage must be approved before any Developer is dispatched, and `A gate --stage package` is re-run at dispatch, after each Developer finishes, and at QA start, so a post-approval edit of contracts, ownership or work orders is caught.

## Review round

1. Compute the subject hash: `A subject <run> --plan <plan> --stage <stage>`.
2. Issue one secret token per reviewer: `A issue-tokens <run> --stage <stage> --round <n>`. It prints them once and stores only their hashes. Give each reviewer only its own token. Do not write tokens to any file.
3. Spawn all four in parallel, **each in isolation**. A reviewer receives: the plan path, the repo, its charter, the ballot format (`shoura/ballot.md`), its ballot path `<run>/shoura/<stage>/round-<n>/<role>.md`. In a re-review it also receives its own previous objections and the list of changed plan sections. It never receives another reviewer's ballot or reasoning.
4. As each ballot lands, seal it: `A seal <run> <ballot>`. Seal all four **before reading any**. Seals are immutable.
5. Before spawning, baseline ignored files: `A snapshot <run> pre-shoura --cwd <repo>`. After the round, confirm each reviewer changed nothing but its own ballot: `A scope <run> --only <that ballot path> --snapshot pre-shoura --cwd <repo>`. This checks tracked, untracked, git-ignored and `.authority/` files.
6. Tally: `A tally <run> --stage <stage> --round <n> --plan <plan>`. Tallies come from the sealed ballot files, never from paraphrased replies. A missing or malformed ballot is `INCOMPLETE`, never an approval: retry that reviewer once, then escalate to the President with the failure recorded.

## Voting

- Decisions: `APPROVE`, `REQUEST_REVISION`, `REJECT`. Only `APPROVE` counts. **4 of 4 required.**
- An open **critical** objection, or an open major security or data-loss objection, blocks approval even if all four voted APPROVE. (The script reports `BLOCKED_OPEN_CRITICAL`.)
- `REQUEST_REVISION`: the plan and the open objections go back to the planning side (Congress; the President if Congress is absent). A new plan version means a new hash, then re-review.
- `REJECT`: stop. No execution, no revision path, unless the President records a Presidential Override.

## Anti-deadlock rules (one reviewer cannot hold the process hostage)

4/4 stays, so objections are made accountable instead:
1. An objection must be **specific**, cite **evidence** (`EVIDENCE_REF` plus an exact `EVIDENCE_QUOTE` the script checks), carry a severity and type, and state `resolve_when:` an observable condition that would close it. No `resolve_when` means it is non-actionable and the ballot is invalid.
2. `REQUEST_REVISION` or `REJECT` without at least one open, actionable objection is invalid.
3. After a revision the reviewer must **restate each of its objections as `resolved` or `open`**. An objection that is absent from the next ballot counts as still open.
4. A resolved objection cannot be re-raised unchanged. Raise a new ID with new evidence.
5. If the same objection stays open for **3 consecutive rounds**, the tally reports a deadlock and the Manager escalates to the President with both positions. The President decides: amend the plan, record an override, or cancel. Never keep looping.

## Revision loop (Shoura -> Congress, never Shoura -> Authority)

Shoura never talks to the execution team. Revision always goes back to the plan's author. Each revised plan must include a disposition for every objection (resolved, or refused with reasons). An unchanged resubmission is invalid. Re-review is **stricter than reuse**: a plan change voids every earlier approval (new hash), but reviewers re-run in cheap RE-REVIEW mode, reading only the changed sections plus their own open objections. The Security Reviewer always re-reviews fully.

## Presidential Override

Only the President can override a `REJECT`, a deadlock, or a block. The override is **cryptographically signed by the President**, not typed by the Manager:
1. Manager: `A challenge <run> override --stage <stage> --plan <plan> --statement "<exact words>"` prints the exact message.
2. President, on their own machine: `A president-sign --key president.key.pem --message "<that message>"`.
3. Manager: `A override <run> --stage <stage> --plan <plan> --statement "<exact words>" --sig <signature>`.
The script verifies the signature against the President's registered key and records it. The override is bound to the current subject hash and is visible in the ledger and the G1 report. It does not make any objection disappear: the summary lists every overridden objection as accepted risk. Critical security and data-loss objections can only ever be passed this way.

## Reducing shared bias
All reviewers may be the same model. To reduce correlated blind spots: each reviewer has a different domain and prompt, each must state a `FAILURE_SCENARIO` before approving, and the Security Reviewer always re-reviews fully. For high-risk plans, the President can add a human review or a reviewer from a different model family; that is outside this skill's guarantees.

## Honest limits

Ballots are **untrusted inputs**. Per-round role tokens stop one reviewer from writing as another, but the Manager issues the tokens, so a dishonest Manager could still forge a ballot; the host gives no verified agent identity. Seals and the hash-chained ledger make later tampering detectable, not impossible. A full rewrite of the ledger is only detectable if the President kept an anchor hash (see SKILL.md, phase reports). The President should skim the ballots at G1. Evidence quotes are checked verbatim, not semantically.
