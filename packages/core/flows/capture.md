A thought is a fleeting asset. Make the most of it, but keep it cheap.

1. Save it raw first. If the expansion begins "Saved raw as <id>", that is already done; use that id. Otherwise run `mycel capture "<the owner's words>" [--link <url>]…` and note the `id` and `suggested` it returns.
2. For each link, read only the README or abstract, just enough to place it on the map above.
3. Say which brain it belongs to ("this looks like <suggested>"), and let the owner confirm or correct it in one word. Then run `mycel route <id> <brain>`. If they corrected you, also run `mycel learn <key word> capture` or the route they meant. A `suggested` of `a|b` is a tie: name both brains and ask which.
4. Ask exactly one clarifying question, anchored in that brain's map.
5. If it is a call to action, talk it through while it is hot. Then dispatch one fresh subagent, the goldfish critic. Give it ONLY the owner's words and your fit note, never this conversation, and ask for its strongest objection. Share the objection with the owner.
6. Write the fit note to the root brain's `notes/<id>-fit.md`, with frontmatter `type: inspiration` and `refs: [...]`. It covers the closest existing work, what is genuinely new, and where it would plug in.
7. Close it out with `mycel outcome <id> parked|proposed|killed [reason]`. A killed idea needs a reason. For a new subgoal, also run `mycel propose <brain> <id> subgoal "<text>"`; that brain's next session applies or rejects it.
