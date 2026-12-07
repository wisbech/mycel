---
name: mycel
description: Use in any folder with a .mycel/ or .brain/ (or a mycel root brain): read the brief and the map before grepping, route ideas, decisions and links through the one door (mycel -), and leave the next step before stopping.
---
## mycel

This project has a mycel brain in `.mycel/` (`.brain/` in older projects). Navigate it; don't guess. (`mycel adapters` writes this section; edit `packages/core/adapters/AGENTS.snippet.md` in the mycel repo instead; `skills/mycel/SKILL.md` carries the same text.)

0. **Without the `mycel` CLI**, work from the brain alone: read `.mycel/card.md` (goal, boundaries, next step), then `.mycel/map.md`. Skip the commands below.

1. **With the CLI**, the loop is six verbs: `mycel init` (set up `.mycel/` and agent adapters), `mycel brief <keywords>` (orient a fresh session), `mycel distill` (sort intake into approved changes), `mycel feed run` (pull new items from feed scripts into intake), `mycel sync` (move your `refs/mycel/<actor>` on a shared brain), `mycel check` (verify the goal check, refs, map and quorum). `mycel help --all` lists the rest.
2. Before your first reply, run `mycel brief <the user's keywords>` and read it. In Claude Code with the mycel plugin, this happens automatically. If it ends with `## Next move`, do that move first (`mycel next` prints its steps). If the user declines it, run `mycel skip <move>`.
3. Read `.mycel/map.md` before grepping. Follow `refs: ["brain:path"]` links.
4. Before editing a file, run `mycel intent <file>`, so sibling sessions in other worktrees see it. When working beside other sessions, run `mycel live` before each reply, and raise any `⚠ collision` with the user.
5. **One door, for you as well:** when the user voices a decision, an idea or a link, or you have one yourself, run `mycel -` with the words on stdin, then follow the `## Flow` it prints. With no words, `mycel -` prints the next move for this folder. Spawn a fresh critic subagent if you can; otherwise skip the critic and say so.
6. Before you stop, run `mycel end --next "<the one next step>"`.
7. When the user corrects mycel's routing, run `mycel learn <key word> <route>`. mycel learns each person coarse → fine.
8. **A shared brain** (`shared: true` in `.mycel/map.md`) is shared through git. Either work on a branch and open a PR (never push to the default branch), or run `mycel sync`, which moves your own `refs/mycel/<actor>` so syncing has zero merge conflicts. Changes to `.mycel/map.md`, `.mycel/ontology.md` or the card's `goal:`/`goal_check:` need the owner: propose them with `mycel propose --done <subgoal>` or `mycel propose --decision <why>`, the owner decides with `mycel ratify <proposalId> approve|reject`, and `mycel materialize --apply` writes ratified changes into `card.md`. `mycel protected <base>` still lists them for a PR. Never add a `refs:` from a shared brain into a private one.
