The goal check passed. Close the project so it stays closed.

0. Judge it: `mycel judge`. A `run:` check runs on a throwaway worktree of HEAD and records a verdict; on FAIL, stop and say what failed. A `human:` check prints what the owner judges. Levers with a `check:` are judged too and shown, but only the goal check passes or fails. Then ask the owner to ratify: `mycel decision --goal-check pass "<why>"` (refused for a `run:` check without a passing verdict).

1. Write `notes/lesson-<date>.md` in the brain folder (`.mycel/`, or `.brain/` in older projects) (`type: lesson`): what worked, what didn't, the final lever values, and what you'd do differently.
2. Ask the owner to ratify the levers and to mark the card `status: done`. Edit the card only after they confirm.
3. Run `mycel end --next "<what happens next, or: wrapped, nothing next>"`.
4. Suggest the next project: read the `## Later` sections of the root brain and the registered cards (`$MYCEL_ROOT/mycel.md`; a legacy `brains.md` is still read as a fallback), and offer the two or three that fit best.
