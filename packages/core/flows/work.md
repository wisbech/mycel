The brief above is the context. Start from it: the goal, open subgoals, the next step and pending proposals. Anything under "Last thing said (unconfirmed)" is a scrape of a past session's last words: check it before acting on it.

- Read the files under "Where to look" before grepping widely.
- Apply or reject each pending proposal, with `mycel resolve <brain> <proposalId> applied|rejected [reason]`, after editing the card if it was applied.
- Offer to capture anything listed under "Uncaptured".
- Stay inside the card's boundaries. A tangent goes through the one door as a capture, not into this work.
- When the goal check may pass, run `mycel judge` (a `run:` check) or ask the owner (a `human:` check). The next session then offers to wrap. A change to the goal or its check is `mycel decision --goal/--check`, only after the owner confirms.
- A subgoal may end in ``verify: `<cmd>` ``; `mycel next` ticks it when the command passes.
- Two brains picked as context say conflicting things: show both side by side with their sources and let the owner decide; record it as a decision. Never smooth it over.
