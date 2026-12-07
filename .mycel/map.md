---
name: mycel
---
# mycel brain map — `path: what it is`. Paths are relative to the repo.
LICENSE: MIT license for the whole repo
card.md: goal, cold-start goal check, boundaries, subgoals, levers, Later (in .mycel/)
notes/essence.md: what mycel is and why, in one page, for someone who wasn't there (in .mycel/)
notes/cold-start.md: the 6 questions a fresh session must answer from the brain alone (in .mycel/)
notes/seed-lessons.md: lessons from seeding real brains: what the brief and map must carry (in .mycel/)
notes/hindsight.md: architectural retrospective, and which of its items 1.0 landed (in .mycel/)
README.md: install, first use, a burst
package.json: Bun workspaces root, bin entry, test and build scripts
docs/: GitHub Pages site (index.html), logo and demo GIF (assets/), and architecture overview
src/cli.ts: shim to the core CLI for the bin entry and older callers
scripts/build.ts: bundles the CLI and the Claude hook into dependency-free dist/*.mjs for Node 20+ and Bun
examples/feed/: copyable feed sources and a launchd example (README.md explains the contract)
packages/core/src/: the core: brain, brief, intent, capture, feed, sync, govern, judge, lint, next, seed, cli
packages/core/src/cli.ts: the 6 verbs (init, brief, distill, feed, sync, check) and the one door: free text routes to the right move
packages/core/src/cli-helpers.ts: shared CLI argument parsing and error guard (keeps add-ons decoupled from core entrypoint)
packages/core/src/brain.ts: brain folders (.mycel, .brain, mycel), findBrain, refs, mycel.md registry (legacy brains.md still read)
packages/core/src/card.ts: typed card.md parse: goal, next_step, start_here, subgoals with optional [id]
packages/core/src/brief.ts: builds the brief, the text every session sees on its first prompt (goal, Done, Next step); MAP_CHARS and BRIEF_CHARS budgets
packages/core/src/coldstart.ts: deterministic cold-start check: can the brief alone answer the six questions
packages/core/src/live.ts: live layer: hash-chained jsonl per brain, cursors
packages/core/src/capture.ts: inbox capture, brain suggestion, proposals, outcomes
packages/core/src/feed.ts: generic JSONL feed runner: runs sources, saves cursors, turns items into captures
packages/core/src/intent.ts: coarse intent routing with named indicators, learned routing, expansion
packages/core/src/sync.ts: per-actor git ref sync (refs/mycel/<actor>), pure set-union segments, privacy firewall, optional signing
packages/core/src/govern.ts: event-sourced governance, owner quorum ratification, card.md materialization
packages/core/src/judge.ts: goal checks (run: / human:), judge on a throwaway worktree of HEAD, Goal trail
packages/core/src/lint.ts: broken refs, map budget, map drift (respects .gitignore), missing types, undeclared goals, executable files
packages/core/src/share.ts: shared brains: refs from a shared brain into a private one are flagged
packages/core/src/actor.ts: human actor identity: env, config, cache, git, os
packages/core/src/assets.ts: flows, templates and the AGENTS snippet embedded for single-file binaries
packages/core/src/end.ts: per-turn next step, uncaptured retrospect
packages/core/src/next.ts: the workflow: next move by state, status --json, the 40%-of-window handoff rule
packages/core/src/seed.ts: seed scan (no model) to ~/.cache/mycel/<name>/scan.json
packages/core/src/news.ts: fingerprint and the brief's New since you were here section
packages/core/src/front.ts: front matter parsing and refs
packages/core/flows/: per-route and per-move instructions (capture, decision, define, end, handoff, refresh, review, seed, status, triage, work, wrap)
packages/core/templates/: what `mycel init` copies for a project or root brain
packages/core/adapters/AGENTS.snippet.md: how any non-Claude agent uses mycel
packages/core/skills/mycel/SKILL.md: the agent-neutral floor: the AGENTS snippet as an Agent Skill
packages/core/tests/: core bun test suites; fixture.ts builds a temp brain for tests
packages/claude-code/: Claude Code adapter: hooks, slash commands, bin/mycel-hook.ts
packages/claude-code/src/: hook.ts injects the brief and the next step; cli.ts
packages/claude-code/commands/: Claude Code slash commands: /mycel and one thin wrapper per move
packages/claude-code/hooks/hooks.json: the Claude Code hooks wiring (UserPromptSubmit, PostToolUse, Stop)
packages/claude-code/tests/: hook tests
packages/codex/: Codex adapter package
packages/opencode/: OpenCode adapter package
.github/workflows/ci.yml: CI: tests and the bundle build
