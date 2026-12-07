---
type: pattern
title: mycel in one page
date: 2026-12-03
refs: ["mycel:card"]
---
## The problem
You work with AI agents in bursts: a thought, a link, a few keywords. Each burst lands in a long-running session, because that session "knows the context". That has four costs:
- **Money.** Every call re-reads the whole session, so a long session costs far more per call than a fresh one.
- **Lost thoughts.** Ideas get typed into whatever project is open, so they land in the wrong place or nowhere.
- **No finish line.** Projects start and never wrap, because "done" was never defined and tangents always win.
- **Context lives in one place only.** It sits in that one transcript. Nobody else, not another agent, a teammate, or you next week, can pick the work up.

## The idea
**Make the brain the state, not the transcript.** Then every session can be short, fresh and cheap, and anyone can start one.

A **brain** is a folder of plain markdown in the repo, `.mycel/`. It holds:
- **`card.md`**, the state: the goal, the check that says "done", boundaries, open subgoals, levers (measurements), and a Later list for ideas outside the goal.
- **`map.md`**, the navigation: `path: what it is`, so an agent reads the map instead of grepping and guessing.
- **`notes/`**, the memory: decisions, lessons and patterns, linked with `refs: ["brain:path"]`.

## Skill-first, zero runtime
The workflow is a Skill (`packages/core/skills/mycel/SKILL.md`) plus an AGENTS snippet, so any coding agent can read the brain cold with nothing installed. The CLI is optional: a zero-dependency Node 20+ / Bun program with six verbs:
- `init` sets up `.mycel/` and the agent adapters.
- `brief` orients a fresh session.
- `distill` analyzes intake and applies or dismisses it.
- `feed` runs scripts that print new items into intake.
- `sync` shares a brain over git refs, one ref per actor.
- `check` verifies the goal check, the refs and the map.

Claude Code gets hooks on top: the first prompt of a session gets a short brief, and hooks never run a model turn or fail a session.

## How a day works
1. **Open a fresh session in a repo.** Its first prompt gets a brief built from the card, the map and the last next step. No resuming, no compaction.
2. **Say anything through one door: `mycel <words>`.** mycel sorts it as a capture, work, a decision, an end or a status question, and saves the raw words first. Ideas go to the right brain, or onto the card's Later list.
3. **Feeds bring in outside events.** A feed is any executable that prints JSON lines; each new item becomes an intake capture.
4. **Shared brains sync over git.** Each person's changes live on their own ref, so merges stay conflict-free.

## How "done" is decided
Not by a checklist. The card holds a goal check: a runnable command that tests the goal, such as `bun test`. `check` runs it, so "done" is a result anyone can rerun.

## Principles
- **Coarse to fine.** Routing and relevance start as simple readable rules, and corrections refine them.
- **Ideas are proposals.** Nothing writes into another brain directly; the receiving project accepts or rejects.
- **Plain files first.** mycel is markdown plus a small CLI; any agent can use it, and Claude Code gets hooks on top.
- **The workspace stays clean.** A project is its repo plus `.mycel/`. Runtime state lives outside the repo.

## What's next
1.0 is the minimum-friction release: copy `.mycel/` and `SKILL.md`, or build the one-file CLI. Next, pass the cold-start test on real repos: a fresh session that read only the brief answers the six questions in `notes/cold-start.md`, at least 5 of 6, checked with `mycel check --coldstart`.
