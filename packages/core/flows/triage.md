Clear what is waiting for this brain. The brief lists it under Pending proposals and Uncaptured; `mycel status --json` gives the counts.

1. **Pending proposals:** for each one, apply it (edit the card or write the note) or reject it, then run `mycel resolve <brain> <proposalId> applied|rejected [reason]`.
2. **Uncaptured:** for each thought, ask the owner in one line whether to keep it. Keep: run `mycel capture "<words>"` and route it. Dismiss: capture it, then run `mycel outcome <id> killed "<reason>"`, because killed ideas are knowledge too.
3. **Unrouted captures** (root `inbox/` files with no route yet): run `mycel route <id> <brain>`, or `mycel outcome <id> parked|killed [reason]`.

Keep it brief. Batch questions to the owner and don't start any of the work.
