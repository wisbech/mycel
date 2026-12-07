# Architecture

mycel keeps a project's state in plain files, so any coding agent can pick the work up
cold. It has two layers. The first needs nothing installed; the second is optional and
adds automation on top of the same files.

## Layer 1: zero-install core

A brain is a folder of Markdown in the project:

```
.mycel/
  card.md       goal, goal check, boundaries, subgoals, next step
  map.md        name: <brain>, then what lives where; `shared: true` marks a team brain
  notes/        lessons, decisions, patterns (one fact per file, with refs)
```

`SKILL.md` (or the `AGENTS.md` section it is copied into) tells the agent how to read
these files. With no CLI, the agent reads `card.md`, then `map.md`, and works from them.
This runs in any agent that reads Markdown: nothing to install, no runtime, no daemon.

**Typed card.** The CLI parses `card.md` once (`packages/core/src/card.ts`). Machine-read
frontmatter is `goal`, `goal_check`, `status`, `next_step` and `start_here`. Subgoals are
checkboxes under `## Subgoals`, and an optional `[id]` (for example `[s1]`) makes one
addressable, so ticking it is unambiguous. The Markdown body stays for people and models.

**Legacy names.** `map.md`'s `brain:` key and a root `brains.md` registry are still read as
quiet fallbacks, so older brains keep working. New brains write `name:` and `mycel.md`.

## Layer 2: optional CLI

`mycel` (also `dist/mycel.mjs`) is a single zero-dependency ESM file for Node 20+ or
Bun. It adds:

- **Silent Claude Code hooks.** The plugin's hooks inject the brief on the first prompt,
  track which files a session touches, and stop a session cleanly. Hooks never run a
  model turn and never break a session.
- **Deterministic checks.** `mycel check` lints refs and the map, and runs the goal check
  (`run:` on a throwaway worktree of HEAD; `human:` is a judgment the owner records).
- **Generic feed ingestion.** `mycel feed run` executes feed scripts and turns their
  output into inbox captures (see the contract below).
- **Personal cross-project root.** `mycel init --root` creates an opt-in root brain
  (`~/mycel-root`, or `$MYCEL_ROOT`) for knowledge that spans projects. Its `mycel.md`
  registers child brains. `MYCEL_ROOT=""` switches the global lookup off entirely.
- **Conflict-free sync.** `mycel sync` moves each actor's work on its own Git ref.
- **Inert lint.** `mycel check --lint` reads only: broken refs, map budget, map drift
  (which respects `.gitignore`), missing types, undeclared goals and executable files in
  the tracked `.mycel/` folder.
- **Cold-start check.** `mycel check --coldstart` is deterministic. It asks whether the
  brief alone answers the six questions in `notes/cold-start.md`; a score of 5 or 6 passes.

## The loop

Six verbs cover the daily work, and `mycel [words]` is the one door for everything else:

| Verb | What it does |
|---|---|
| `init` | Set up `.mycel/` in a project, or the root (`--root`), and write agent adapters |
| `brief` | Orient a fresh session: goal, next move, siblings, where to look |
| `distill` | Sort intake into approved changes; dismiss noise |
| `feed` | Run feed scripts and capture what is new |
| `sync` | Move your ref on a shared brain (`--pull`, `--push`, `--status`) |
| `check` | Verify the goal check, refs, map and quorum (`--lint`, `--judge`) |

`mycel -` (or `/mycel <words>`) takes an idea, a link, a decision or a question on stdin,
routes it to a brain, and prints the flow the session should follow next. `/mycel continue`
asks for the next move.

## Standalone and personal-root modes

A project works in two modes, and the difference is where runtime state goes.

- **Standalone (default).** No personal root exists, so mycel never creates one. Runtime
  state (live events, inbox, cursors) goes under the repo's `.git/mycel/` directory, or
  under the OS cache (`~/.cache/mycel`, or `$MYCEL_CACHE`) when there is no Git directory.
  Nothing outside the project's `.mycel/` folder is written into the working tree.
- **Personal root (opt-in).** After `mycel init --root`, captures and cross-project notes
  go to `$MYCEL_ROOT` and each project's brain links into it. A brain only writes to
  itself; writes into another brain are proposals that its next session applies or rejects.

## Generic JSONL feed contract

A feed source is any executable. It receives the saved cursor as `$1` (empty on the first
run) and prints one JSON object per line:

```jsonl
{"id":"run-42","title":"build failed on main","kind":"alert","tags":["alpha"]}
{"id":"7","title":"Parser notes","url":"https://example.com/parser"}
{"cursor":"2026-12-03T09:00:00Z"}
```

- **Item:** `id` (unique within the source) and at least one of `title`, `note` or `url`.
  Optional: `kind` (default `feed`), `tags` (a tag naming a brain routes the capture
  there), `ts`.
- **Cursor:** `{"cursor": "..."}`. The last one wins, and it is saved only after the whole
  source succeeds.
- Non-JSON lines are ignored, so a source may log to stdout.
- Dedup is by `<source>:<id>`, so re-emitting items is safe.

## Shared brains over Git

A brain marked `shared: true` in `map.md` syncs through Git with no server.

- **Per-actor refs.** Each actor's events and inbox ride on `refs/mycel/<actor>`, written
  with low-level Git commands. No working-tree file, index or branch is touched.
- **Pure set-union segments.** Each machine writes its own segments, named
  `<day>.<actor>.<machine>.<writer>.jsonl`. A sync is a set union of segments, so no line is
  merged and no segment is overwritten; a true fork becomes a sibling segment.
- **Privacy firewall.** The firewall scans the whole blob that is pushed: `events/` and
  `inbox/`. A shared brain may not reference a private brain. Capture and lint refuse such
  `refs:` (`privateRefs`), so private material cannot leak into shared state.
- **Optional signing.** `mycel sync --sign` signs sync commits with Git commit signing
  (`gpg` or `ssh`). Readers still accept unsigned copies; with `require_signed: true` in
  `map.md`, sync reports the unsigned actors so the caller decides what they count for.
- **Cursors stay local.** The `.cursors/` directory is never synced.
- **Governance.** Changes to the map, ontology, and the card's goal or goal check are
  proposals. Each proposal is an event; approvals and rejections are events too; a proposal
  applies once it reaches the brain's quorum. `mycel materialize --apply` writes ratified changes
  into `card.md`.
