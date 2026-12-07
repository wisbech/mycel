<p align="center">
  <img src="docs/assets/logo.png" width="96" alt="mycel logo" />
</p>

<h1 align="center">mycel</h1>

<p align="center">
  <strong>Point any coding agent at a repo — it reads <code>.mycel/</code> in 2 KB and carries on.</strong><br/>
  Zero required runtime · Plain Markdown state · Zero-conflict Git sync
</p>

<p align="center">
  <a href="https://wisbech.github.io/mycel/">Website</a> ·
  <a href="https://github.com/wisbech/mycel/releases/tag/v1.0.0">Download v1.0.0</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="LICENSE">MIT License</a>
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="mycel v1.0.0 demo" width="840" />
</p>

---

Long-running AI sessions get expensive and lose context when the chat ends. **mycel** stores your project's state on disk in plain Markdown — what the goal is, how "done" is verified, what never to touch, and the single next step — so every fresh session starts cheap and picks up cold.

- **Zero runtime to start.** Two Markdown files + a Skill file. Works in Claude Code, Codex, Cursor, OpenCode, or any agent.
- **2 KB cold start instead of 200k-token re-reads.** Fresh sessions stay fast and cheap.
- **Optional zero-dep CLI (Node 20+ or Bun).** A single `156 KB` ESM file adds auto-brief hooks, feeds, deterministic checks, and team Git sync.
- **No server, no database.** Runtime state stays out of your working tree (`.git/mycel/` or `~/.cache/mycel`).

## Start in 30 seconds (no CLI required)

Drop these two files into `.mycel/` in any repo:

**`.mycel/card.md`** — your goal, checkable proof of done, boundaries, subgoals, and next step:

```markdown
---
type: project
status: active
goal: ship reliable API migrations with zero downtime
goal_check: run: bun test
---
## Why
Fresh sessions read only this folder. Start here: README.md.
## Boundaries
- Keep changes inside packages/api. Off-goal ideas go under Later.
## Subgoals
- [ ] [s1] Add lock-timeout guard
## Next step
Wire retry backoff into worker pool.
```

**`.mycel/map.md`** — `path: what it is`, so agents navigate instead of grepping blindly:

```markdown
---
name: acme-api
---
card.md: goal, boundaries, subgoals, next step
README.md: setup and local commands
src/: application source
tests/: test suite
```

Point your agent at [`packages/core/skills/mycel/SKILL.md`](packages/core/skills/mycel/SKILL.md) (or paste [`AGENTS.snippet.md`](packages/core/adapters/AGENTS.snippet.md) into `AGENTS.md`). That's it — nothing to install.

## Optional CLI & Claude Code hook (Node 20+ or Bun)

Download the pre-built zero-dependency release bundles (no clone or Bun install needed):

```bash
mkdir -p ~/.local/bin
curl -fsSL https://github.com/wisbech/mycel/releases/download/v1.0.0/mycel.mjs -o ~/.local/bin/mycel
curl -fsSL https://github.com/wisbech/mycel/releases/download/v1.0.0/mycel-hook.mjs -o ~/.local/bin/mycel-hook.mjs
chmod +x ~/.local/bin/mycel ~/.local/bin/mycel-hook.mjs

cd your-project && mycel init
```

<details>
<summary>Or build locally from source with Bun</summary>

```bash
git clone https://github.com/wisbech/mycel && cd mycel
bun install && bun run build              # writes dist/mycel.mjs + dist/mycel-hook.mjs
ln -sf "$PWD/dist/mycel.mjs" ~/.local/bin/mycel
ln -sf "$PWD/dist/mycel-hook.mjs" ~/.local/bin/mycel-hook.mjs
node dist/mycel.mjs init
```

</details>

For Claude Code, install the `mycel@mycel` plugin from `packages/claude-code`: its hooks (`47 KB`) inject the brief on your first prompt and stay silent otherwise. Hooks never run a model turn and never fail a session.

### Daily CLI loop (6 verbs + one door)

| Verb | What it does |
|---|---|
| `mycel init` | Set up `.mycel/` and adapters (`--root` creates an opt-in cross-project `mycel.md` registry) |
| `mycel brief` | Orient a fresh session: goal, next move, sibling activity, where to look |
| `mycel distill` | Sort intake into approved changes (`apply`) or dismiss noise |
| `mycel feed` | Run continuous scripts that print JSONL into intake |
| `mycel sync` | Move your ref on a shared project (`--sign` to sign commits) |
| `mycel check` | Verify refs, map, executable guard (`--lint`), goal check (`--judge`), or 6/6 `--coldstart` |

`mycel <words>` (or `/mycel <words>` in Claude Code) is one door for free text: say an idea, link, decision, or question and mycel routes it.

---

## Power features (opt-in)

Everything below is optional and only activates if you configure it:

### Cross-project registry (`mycel.md`)
A project folder works standalone. To link multiple repos on your machine, run `mycel init --root` to create `$MYCEL_ROOT/mycel.md` (`name: path` per line, default `~/mycel-root`). Legacy `brains.md`, `.brain/`, and `brain:` keys are still read quietly as fallbacks. Set `MYCEL_ROOT=""` to disable global lookup in CI or clean environments.

### Generic JSONL feeds
Any executable script printing JSON Lines + a cursor feeds into intake via `mycel feed run`. Recipes live in [`examples/feed/`](examples/feed/) (`gh` issues, Raindrop bookmarks, `launchd`). See the [feed contract](docs/architecture.md#generic-jsonl-feed-contract).

### Team sync & governance over Git (`shared: true`)
Add `shared: true` to `.mycel/map.md` to collaborate over Git with no server:
- `mycel sync` pushes your own `refs/mycel/<actor>` with per-machine segments (`<day>.<actor>.<machine>.<writer>.jsonl`), so merges are pure set union with zero conflicts.
- A full-blob privacy firewall scans both `events/` and `inbox/` (including `links:`) and blocks any leak into a private project.
- `mycel sync --sign` enables Git commit signing (`gpg`/`ssh`).
- Structural changes to `map.md`, `ontology.md`, `goal`, or `goal_check` are proposals ratified by owner quorum and written via `mycel materialize --apply`.

### Checks: inert lint & deterministic cold-start
```bash
bun test && bun run build && node dist/mycel.mjs check --lint && node dist/mycel.mjs check --coldstart
```
- `check --lint` enforces inert `.mycel/` (flags accidental `+x` scripts), valid `refs:`, `8000`-char map budget, `.gitignore`-aware `mapDrift`, and declared goals.
- `check --coldstart` scores whether the brief alone answers all six questions in [`.mycel/notes/cold-start.md`](.mycel/notes/cold-start.md) (`5/6` or `6/6` passes, zero LLM calls).

## Layout

| Path | What it holds |
|---|---|
| `.mycel/card.md` | goal, goal check, boundaries, subgoals, next step |
| `.mycel/map.md` | `name:` and where things live; `shared: true` for team projects |
| `.mycel/notes/` | lessons, decisions, and patterns (one fact per file) |
| `packages/core` | core brain/card format, brief, routing, lint, coldstart, feed, sync, skill |
| `packages/claude-code` | hooks (`47 KB`) and slash commands |
| `packages/codex`, `packages/opencode` | Codex plugin manifest; OpenCode `/mycel` command |
| `examples/feed/` | copyable JSONL feed scripts |
| `docs/` | GitHub Pages site (`index.html`), assets, and [`architecture.md`](docs/architecture.md) |

## What mycel deliberately leaves out

- **Vector search or RAG memory.** mycel keeps current project state, not an archive of every fact.
- **A central server or daemon.** Team sync rides on standard Git refs.
- **A required runtime.** Markdown + Skill works without installing anything.
