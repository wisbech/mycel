Review a PR into a shared brain (`shared: true` in `.mycel/map.md`, or `.brain/` in older projects). The owner merges; you never do.

1. Check out the PR branch. Run `mycel protected <base branch>` and `mycel lint`. A `private-ref` finding must be fixed before merge.
2. Goldfish critic: dispatch one fresh subagent with ONLY the PR diff, `.mycel/card.md` and the `protected` output, and ask for its strongest objection (does it serve the goal, does it break a boundary, would a cold start now get something wrong). If you can't spawn one, skip this and say so.
3. Tell the owner the objection and name each protected change. Goal or check changes go through `mycel decision --goal/--check` so the trail matches; map and ontology changes need the owner's explicit yes.
4. The owner merges or asks for changes on the PR.
