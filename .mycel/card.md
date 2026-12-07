---
type: project
name: mycel
status: active
goal: any coding agent starts cold from a repo's .mycel/ brain alone — zero runtime required — with an optional zero-dep Node/Bun CLI for auto-brief hooks, generic feeds, and conflict-free git sync
goal_check: run: bun test && bun run build && node dist/mycel.mjs check --lint && node dist/mycel.mjs check --coldstart
---
## Why
Agents work in bursts, and a long session re-reads its whole transcript on every call, so cost climbs and context is lost when the session ends. Keeping the state in a brain instead of the transcript lets any session start fresh, short and cheap, with the context already on disk for it or for another person. Start here: README.md (and packages/core/src/brief.ts to change what a session sees on its first prompt). See notes/essence.md.
## Boundaries
- Standalone repos hold `.mycel/` only: runtime state stays in `.git/mycel/` or the OS cache, never in the repo and never in a `~/mycel-root`.
- The core product is Skill-first plus a zero-dep Node 20+ / Bun CLI; hooks never run a model turn and never fail a session.
- Shared brains (`shared: true`) never link into private brains; protected structural changes go through owner review / quorum.
- Tracked `.mycel/` is inert Markdown: no executable files, cursors or caches in it.
## Subgoals
- [x] [s1] Zero-dep Node 20+ / Bun ESM bundle and CI workflow
- [x] [s2] Generic JSONL feed runner with copyable examples
- [x] [s3] 6-verb CLI: `init`, `brief`, `distill`, `feed`, `sync`, `check`
- [x] [s4] `mycel.md` registry with `name:` frontmatter (legacy `brains.md` and `brain:` still read as fallback)
- [x] [s5] Typed `card.ts` fields (`next_step`, `start_here`, subgoal IDs)
- [x] [s6] Pure set-union sync, full-blob privacy firewall, optional `--sign` commit signing
- [x] [s7] Inert `.mycel/` lint (executable-file check, `.gitignore`-aware map drift) and `check --coldstart`
- [ ] [s8] Validate cold-start (>= 5/6) on a real repo other than mycel, from `.mycel/` alone
- [ ] [s9] Expand community `examples/feed/` recipes (GitHub PRs, CI webhooks, RSS/bookmarks)
## Next step
Tag v1.0.0 and push public when ready; run `node dist/mycel.mjs check --coldstart` across another repo using `.mycel/`.
## Levers
- test & bundle gate: check: `run: bun test && bun run build && node dist/mycel.mjs check --lint && node dist/mycel.mjs check --coldstart`
## Later
- Cross-machine live daemon / always-on feed runner.
- Signed GitHub attestation for quorum governance votes.
- Cryptographic identity verification for multi-maintainer `refs/mycel/<actor>` quorum.
## Goal trail
- 2026-12-03 goal: any coding agent starts cold from a repo's .mycel/ brain alone — zero runtime required — with an optional zero-dep Node/Bun CLI for auto-brief hooks, generic feeds, and conflict-free git sync · check: run: bun test && bun run build && node dist/mycel.mjs check --lint — reset mycel 1.0 onto a clean, self-contained public baseline
- 2026-12-07 goal: any coding agent starts cold from a repo's .mycel/ brain alone — zero runtime required — with an optional zero-dep Node/Bun CLI for auto-brief hooks, generic feeds, and conflict-free git sync · check: run: bun test && bun run build && node dist/mycel.mjs check --lint && node dist/mycel.mjs check --coldstart — wire check --coldstart into 1.0.0 release verification
