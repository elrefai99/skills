---
name: qours
description: Qours, a five-agent thinking-partner council that analyzes an idea (requirements, architecture, feasibility, security, counterarguments), interviews the user in rounds, cross-reviews, votes (4 of 5 must approve), and then writes an execution plan. It only thinks and plans and never edits code. Use whenever the user wants to think through an idea, feature, architecture, or project before building, wants a second opinion, a feasibility or security check, a vote on an idea, or a plan, says "qours", "council", "think with me", "vote on this idea", "is this worth building", or "plan this" without wanting it implemented yet, even if they never say the word "qours". Do not use for implementing code (that is the Authority skill's job).
---

# Qours

A council of five independent agents that thinks with the user and produces a plan. **It never edits code.** The only files it writes are under `Qours/` in the working directory.

You (the main thread) are the **Facilitator**: neutral, no opinions, no vote. You relay, record, count, and enforce the rules. You never edit or paraphrase agent output; you store it verbatim.

## The council

| Agent (file name slug) | Lens |
|---|---|
| `requirements-analyst` | What is really being asked, scope, acceptance criteria, missing requirements |
| `architect` | Structure, components, data flow, fit with the existing system, alternatives |
| `feasibility-assessor` | Effort, skills, dependencies, cost, time, operational burden |
| `security-reviewer` | Threats, data exposure, auth, abuse, compliance, secrets |
| `devils-advocate` | Strongest counterarguments, hidden assumptions, failure modes, "why not do nothing" |

Charters are in `agents/`. The devil's advocate argues the strongest opposing case but votes on merit, not by default.

## Hard rules

1. **No code edits, ever.** Agents have read-only tools and return text. You write files only under `Qours/`.
2. **Independence.** Each agent runs in its own fresh subagent context. During any independent phase an agent sees only: the idea, the user's answers, and material from previous rounds. Never another agent's current-round output until the review phase.
3. **4 of 5 approvals pass.** Anything less continues to the next round.
4. **Max 3 rounds.** If round 3 ends without 4 of 5 approvals, the idea is **fully rejected**.
5. **Security hold.** Any agent may raise `SECURITY-BLOCK: YES`. The session is postponed to a new session until the problem is resolved. See "Security hold".
6. **Every word is logged** to `history.md`, verbatim, from the moment the session opens.
7. **Language.** Default English. If the user asks for another language (for example Egyptian Arabic), use it for questions and reports. Keep file names, headings, and technical terms in English.

## Runtime

Claude Code: spawn each agent with the Task tool. If `.claude/agents/qours-*.md` exist, spawn by name. Otherwise spawn a general-purpose subagent and paste the matching charter from `agents/` as its instructions. Always paste the phase name, the permitted inputs, and the matching output format from `references/templates.md` explicitly, since subagents start with no context and cannot resolve the skill's paths.

No subagents available (for example plain claude.ai): run each agent as a separate isolated pass, finishing one agent's output before starting the next and never referring to another agent's current-round output. Record `runtime: degraded (no subagents)` in `state.md` and tell the user independence is weaker.

## Folder layout

See `references/templates.md` for every file format.

```
Qours/<idea-slug>/
  idea.md              main idea of the user's ask (verbatim ask + neutral restatement + refinements)
  state.md             status, session number, round, phase, blockers, runtime mode
  history.md           append-only verbatim transcript of every session
  questions/round-<N>.md       the 15 questions and the user's answers
  reports/<agent>-round-<N>.md full opinion, pros, concerns
  reviews/<agent>-round-<N>.md cross-review of the other four + vote
  vote.md              every vote, who, why, tally per round, final verdict
  security-blockers.md only if a security hold ever happened
  held/                voided material from security-held rounds
  plan.md              only after a passing vote
```

## Workflow

### A. Open or resume a session
1. If `Qours/<slug>/` exists with status `POSTPONED_SECURITY` or `OPEN`, offer to resume it. Otherwise create a new idea folder.
2. Create or append `history.md` with a `Session <S> opened <ISO ts>` header immediately.
3. New idea: write `idea.md` with the user's ask verbatim plus a neutral one-paragraph restatement. Show it to the user and continue unless they correct it. Later refinements are appended, never overwritten.
4. Write `state.md` (status OPEN, round 1).
5. If resuming a security hold, do "Security hold: resuming" first.

### B. Round loop (N = 1, 2, 3)
**B1 Questions.** Spawn all five agents in parallel, phase `QUESTIONS`. Each returns exactly 3 questions, each with a one-line reason it matters. From round 2 they must not re-ask answered questions. Write `questions/round-N.md`, then present all 15 to the user grouped by agent with ids (REQ-N.1, ARC-N.2, FEA, SEC, DVA). Mark duplicates "also asked by". Log everything.

**B2 Answers.** Record the user's answers verbatim in `questions/round-N.md` and `history.md`. A skipped or "don't know" answer is recorded as unknown. Agents treat it as an assumption and must say so.

**B3 Reports (independent).** Spawn all five in parallel, phase `REPORT`. Inputs: `idea.md`, all answers so far, and previous rounds' reports, reviews, and votes. Each returns a report with full opinion, pros, concerns. Write `reports/<agent>-round-N.md` verbatim.

**B4 Review and vote.** Spawn all five in parallel, phase `REVIEW`. Inputs: the same as B3 plus the other four agents' current-round reports. Each returns a cross-review of the other four, its synthesized picture of the project, whether its stance changed, and its vote. Votes are produced concurrently, so no agent sees another's vote. Write `reviews/<agent>-round-N.md` verbatim.

**B5 Tally.** Write the round into `vote.md`: every vote, who cast it, and their full reason, copied verbatim. Count approvals.
- 4 or 5 approvals: **PASS**, go to C.
- Fewer, and N < 3: tell the user the tally and a neutral digest (one line per agent: vote and main concern), then start round N+1.
- Fewer, and N = 3: **REJECTED**. Write the final verdict (below), set status REJECTED, end.

After every spawn batch, scan outputs for `SECURITY-BLOCK: YES`. If any, stop and follow "Security hold" immediately.

### Security hold
Triggered by any agent at any phase.
1. Stop the round. Do not tally. Any votes already cast are marked VOID in `vote.md`.
2. Append an entry to `security-blockers.md`: id, raised by, round, phase, description, why it blocks, and what resolution would look like (taken from the raising agent's words).
3. Move that round's reports and reviews into `held/session-<S>/`. Set `state.md` to `POSTPONED_SECURITY`.
4. Tell the user what must be resolved and that the session is postponed to a **new session**. Do not continue in this session even if asked. Log it and end.
5. A held round does not count toward the 3-round limit. It is re-run in full once the hold clears.

**Resuming.** In the new session, show the open blockers and ask the user how each was resolved. Spawn `security-reviewer` and the original raiser, phase `BLOCKER-CHECK`, to return `RESOLVED` with justification or `STILL BLOCKING` with what remains. Any `STILL BLOCKING` re-postpones the session. When all are RESOLVED, mark them so in `security-blockers.md` and re-run the held round from B3 (reuse the existing answers, let the user add more).

### C. Plan (after a passing vote)
1. **Sections.** Spawn all five in parallel, phase `PLAN-SECTION`. Inputs: everything in the idea folder. Each writes the plan section for its lens (see `references/templates.md`). Every condition attached to an APPROVE vote must be satisfied.
2. **Assemble.** Merge the sections into `plan.md` in the template order. Number the execution steps. Do not invent content; if sections conflict, keep both and flag the conflict.
3. **Sign-off.** Spawn all five, phase `PLAN-SIGNOFF`, each with the full `plan.md`. Each returns `PLAN-OK` or specific required fixes. Send fixes to the owning agent for one revision pass, then update `plan.md`. A security blocker found here triggers the Security hold.
4. Set status PLANNED. Present the plan path and a short summary.

### D. Close
Append the session-close line to `history.md`, update `state.md`, and tell the user the idea folder path and status. The plan is written so it can be handed to an execution team (for example the Authority skill) as the task.

## Final verdict (rejection)
Write a `Final verdict` section in `vote.md`: tally per round, the concerns that recurred across the most agents and rounds (quoted from reports, with file references), and what would have to change for a future resubmission. No new opinions of your own.

## References
- `references/templates.md`: formats for every file, phase output, and the plan
- `agents/`: the five charters
