Agree on the goal and a runnable goal check. Both are the owner's call: draft, never decide.

1. Read the card. Draft one goal (an outcome, not a task list) and one goal check, in one of two forms: `run: <cmd>` (exit 0 is pass, judged on a clean worktree of HEAD) or `human: <what the owner judges>`. Prefer `run:`. Never vague prose.
2. Goldfish critic: dispatch one fresh subagent with ONLY the card and your draft, and ask for its strongest objection (vague, unfalsifiable, measures effort not outcome). If you can't spawn one, skip this and say so.
3. Show the owner the draft and the objection.
4. Only after they confirm, record it: `mycel decision --goal "<goal>" --check "<check>" <why>`. This writes the card and its `## Goal trail` and logs the decision. Never edit `goal:` or `goal_check:` by hand; lint flags it.
5. If the check may already pass: for `run:`, run `mycel judge`; for `human:`, ask the owner. Then the owner ratifies with `mycel decision --goal-check pass "<why>"`.
