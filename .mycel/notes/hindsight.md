---
type: lesson
title: how we would build mycel differently with 1.0 hindsight
date: 2026-12-04
refs: ["card", "notes/essence", "notes/seed-lessons", "docs/architecture.md"]
---
> **Landed in v1.0.0:** item 1 (part a: `.mycel/` is standalone by default, and the personal root is opt-in with no implicit fallback), items 4 (verb budget and one registry), 5 (pure set-union sync, full-blob privacy firewall, optional commit signing), 6 (tracked `.mycel/` is inert, and `mapDrift` respects `.gitignore`), 7 (typed `card.md` and `map.md` parsing), 8 (generic feeds), and 9 (zero-state cold-start check, `check --coldstart`, and the adversarial pass). Left as clean post-1.0 boundaries: the standalone Project Brain kernel split (item 2) and the strict Node-only source rewrite (item 3).

What building mycel through personal multi-project roots, distributed git sync, and the 1.0 public simplification taught us — and what a clean-sheet rebuild would do differently from commit one.

## 1. Start standalone & Skill-first; treat `$MYCEL_ROOT` as an optional layer
Mycel began as a personal cross-project root (`$MYCEL_ROOT`) with Bun hooks, a UI pane, chatfile scraping, mounts, and hardcoded feeds, then had to retrofit standalone mode and prune ~20% of the codebase so a repo could stand on its own.
- **Next time:** Make `.mycel/{card.md, map.md, notes/}` + `SKILL.md` + local `.git/mycel/` state the *only* Layer 1. Keep cross-project personal federation as an explicit opt-in layer that never falls back implicitly via `~/.config/mycel/config` in tests or fresh clones (and never overrides `resolveRef` on the current worktree when a global `brains.md` registers the same brain name at another checkout).

## 2. Separate the two products: Project Brain vs. Personal Intake/Routing
Roughly half of the core (`intent.ts` keyword/stopword scoring, learned routing, `uncaptured` retrospect, `news.ts` fingerprints, `unroutedCaptures`, 40%-window handoff heuristics) serves cross-project personal capture & routing. Meanwhile, the universal high-leverage product is much smaller: any agent cold-starts from `.mycel/` in ~2 KB and scores 6/6.
- **Next time:** Ship a tiny (~800-line) **Project Brain kernel** (`card.md`, `map.md`, `notes/`, `brief`, `check`, `sync`) with zero `hasPersonalRoot()` branches, and layer **Intake + Feeds + Routing** cleanly on top.

## 3. Target standard Node 20+ ESM from line one
Coupling early code to `Bun.stdin`, `Bun.which`, `import.meta.dir`, `with { type: "text" }`, and `bun build --compile` produced a 62 MB unsigned binary per platform and required build-time patching to emit the portable 147 KB `dist/mycel.mjs` bundle.
- **Next time:** Write core in strict `node:*` APIs from commit one, generate embedded text assets in a tiny build step, and ship a single zero-dep ESM bundle for `npx mycel` (using Bun as a fast dev/test runner, not a runtime requirement).

## 4. Lock the 6-verb CLI surface early and generate docs from one source
The CLI grew to 25+ top-level verbs before being collapsed into 6 front-door verbs (`init`, `brief`, `distill`, `feed`, `sync`, `check`) plus one free-text door — leaving compatibility aliases and stale verb references in flows (`misread`, `stats`) that had to be hunted down later.
- **Next time:** Fix the public verb budget on day one, keep internal operations as subcommands or library functions, and verify/generate CLI usage, `SKILL.md`, and flow verb mentions from a single registry so dead commands cannot drift into Markdown flows.

## 5. Make sync pure set-union over unique event segments, with full-blob privacy & optional signatures
Per-actor git refs (`refs/mycel/<actor>`) avoided working-tree and branch conflicts, but same-actor divergence across two machines exposed silent remote loss when two clones wrote the same segment filename/writer ID. Governance also trusts self-declared actor strings, and privacy scanning checked `inbox/` rather than every blob pushed to a shared ref.
- **Next time:** Give every segment or event a globally unique `(actor, machine-id, session-id)` or content-addressed filename so cross-machine merge is **always pure set union** with zero in-file line merging. Enforce the `privateRefs` firewall on *all* synced blobs (`events/` and `inbox/`), and support optional git commit-signing (`gpg`/`ssh`) for maintainer quorum.

## 6. Codify the trust boundary: tracked `.mycel/` is strictly inert data
Placing default feed sources in `.mycel/sources/` turned `mycel feed run` in a cloned repo into an arbitrary-code-execution hazard because git preserves `+x`. Likewise, `mapDrift` flagged ignored build directories like `dist/` until hardcoded into `SKIP_DIRS`.
- **Next time:** Enforce one invariant everywhere: **tracked `.mycel/` holds inert Markdown only** — never executable scripts, cursors, caches, or machine-local logs. Put all executable/ephemeral state under `.git/mycel/` or OS cache, and let `mapDrift` respect `.gitignore` (`git check-ignore`) instead of maintaining a static blocklist.

## 7. Parse `card.md` and `map.md` once through a typed schema (while keeping plain Markdown)
Regex-parsing `card.md` across `brief.ts`, `judge.ts`, `govern.ts`, and `next.ts` caused subtle bugs: substring matching on `## Subgoals` could collide in governance, `## Goal trail` vs. live events diverged on fresh clones (`undeclared-goal`), and colons inside prose broke `map.md`.
- **Next time:** Put machine-read state (`goal`, `goal_check`, `status`, `next_step`, `start_here`, `owners`, `quorum`) in one shared typed frontmatter parser, assign short stable IDs to subgoals for unambiguous ticking, and leave the Markdown body purely for humans and models.

## 8. Keep feeds generic from commit one
Building a provider-specific `packages/feed/` (hardcoded auth, Keychain, `launchd`) created throwaway code that was ultimately replaced by a 111-line generic JSONL + `$1` cursor runner (`feed.ts`) and copyable examples.
- **Next time:** Define the executable JSONL stdin/stdout contract first and keep every provider integration outside core as a copyable script.

## 9. Gate every milestone on zero-state Cold-Start and an adversarial critic
184 passing unit tests did not catch a 4/6 cold-start regression on a fresh clone (missing `## Next step` fallback and Q6 file pointer), the `.mycel/sources/` code-execution risk, or same-actor fork loss in `sync.ts` — the adversarial Goldfish pass caught all of them.
- **Next time:** Run a deterministic zero-live-state cold-start check in CI alongside `check --lint`, and make an adversarial security / sync-fork / cold-start audit a mandatory gate at the end of every milestone, not a final cleanup pass.
