# Core ontology — every brain inherits these; a brain may add local types.

| Type | Meaning |
|---|---|
| inspiration | A raw capture: words, link, image, with date and source |
| project | Has intent, boundaries, goal check, levers, status (active · frozen · done · killed), next step |
| subgoal | A refinement of a project goal, coarse → fine |
| lever | A cheap measurement that predicts the goal check (lever check format); a goal may carry several, each card line ending in ``check: `run: <cmd>` `` or ``check: `human: …` `` gets judged by `mycel judge` beside the goal check |
| boundary | What a project or brain may and may not touch |
| decision | A choice made, with reason and date |
| pattern | A reusable way of working (actor-critic, goldfish, design patterns, Propose–Probe–Compose) |
| lesson | What was learned when something wrapped or died |

Notes: `key: value` frontmatter with `type:` and optional `refs: ["brain:path", ...]`.
