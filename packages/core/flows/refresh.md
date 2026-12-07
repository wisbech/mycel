Bring the map and card back in line with the repo. Never rewrite the goal or the goal check.

1. Run `mycel lint` and fix every `map-drift` finding in the brain's `map.md` (`.mycel/`, or `.brain/` in older projects): repoint or drop entries to missing files, and add a line for each unmapped dir. Keep the map within 2k tokens.
2. Read the recent `decision` events (`mycel live --since <7 days ago, ISO>`) and `git log --oneline -20`. Propose card changes they imply (subgoals done or new, boundaries, Later) to the owner as a short list. Edit the card only for the ones they accept.
3. Run `mycel lint` again until it's clean.
