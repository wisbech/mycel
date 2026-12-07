---
type: lesson
title: what seeding a code repo and a knowledge repo taught
refs: ["mycel:card", "mycel:packages/core/flows/seed.md"]
---
- **The map's front matter is the brain's name.** Overwriting `map.md` dropped `brain: <name>`, and the brief and coldstart silently showed an empty name. Lint now reports `missing-name`, and the seed flow says to keep the front matter.
- **A brief must say how mycel itself works, not only the card.** A code repo's first cold start scored 3/6. It missed where ideas go, how done is decided, and where to start. None of these is project knowledge. The brief now says how the check is decided after `check:`, adds the idea rule to Boundaries, and only lists *other* brains' done projects (a code repo's reader took "projects done: another project" as its own).
- **"Which file first" needs a line on the card.** The brief carries no map, so a `Start here:` line in the card's Why answers Q6. The seed flow should ask for it.
- **The map is parsed.** Each line `path: text` must name a path that exists. Prose, contracts and command tables belong in the essence note, and headings start with `#`.
- **A knowledge repo that already has notes is indexed, not copied.** A knowledge repo already had about 25 source notes, 65 concepts and 17 claims. Copying them as `type: inspiration` notes would have duplicated them, so the map indexes the shelves by topic instead.
- **A folder without git can't pin a score.** A knowledge repo with no git history got local git with no remote, so its cold-start scores could be pinned to a commit.
- **Seeded goals are drafts.** The card's goal stays `undeclared-goal` in lint until the define move agrees it with the owner. That is expected after a seed.
- **The goldfish critic earns its place.** Both critics found real gaps: exit codes, byte-identical files, and the routing of owner answers.
