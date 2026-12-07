Seed a brain for this folder, so the next fresh session starts warm.

1. Run `mycel seed --scan`. It writes `scan.json` to `~/.cache/mycel/<name>/` (scratch) and prints its path. Read it: kind (code or knowledge), README, AGENTS/CLAUDE.md, docs headings, test command, the last 30 commits, TODO and "not in v1" lines.
2. Run `mycel init project <name>`, using the folder name unless the owner gives another. Then draft:
   - `.mycel/map.md`: keep the `name: <name>` front matter that init wrote, then `path: what it is`, one per line, every top-level dir covered, within 2k tokens.
   - `.mycel/card.md`: goal, `## Why` (ending in `Start here: <file>`, the file to open first), `## Boundaries`, `## Subgoals`, `## Later`, and `goal_check: none yet`. Don't invent a goal check; that's the define move.
   - `.mycel/notes/essence.md` (`type: pattern`): what this is and why, in one page, for someone who wasn't there.
   - For a knowledge folder: the map is an index by topic, plus one short `type: inspiration` source note per document, at most 50 in this first pass. If the folder already keeps its own notes (sources, concepts), index them instead of copying them.
   - Map lines are parsed as `path: text`, and every path must exist. Put prose, contracts and command tables in the essence note.
3. Goldfish critic: dispatch one fresh subagent with ONLY the drafts plus the README, and ask what a newcomer would still get wrong. Fix what holds up. If you can't spawn one, skip this and say so.
4. Cold-start test: run `mycel coldstart`, and give its output, and nothing else, to a fresh subagent (Haiku if you can choose). Mark each answer against the card, then run `mycel coldstart --record <n>`. Seeding is done at 5 of 6 or better; otherwise fix what the misses show and test again.
5. Run `mycel lint`, then hand off to the define move.
