# Feeds

A feed is any executable that prints what is new since last time. `mycel feed run` executes each source, and every new item becomes an inbox capture. Scripts can be bash, Bun, Node or anything else that prints lines.

## The contract

A source gets the saved cursor as `$1` (empty on the first run) and prints JSON Lines to stdout:

```jsonl
{"id":"run-42","title":"build failed on main","kind":"alert"}
{"id":"7","title":"Parser notes","url":"https://example.com/parser","tags":["alpha"]}
{"cursor":"2026-12-03T09:00:00Z"}
```

- **Item line**: needs `id` (a string, unique within the source) and at least one non-empty `title`, `note` or `url`. Everything else is optional: `url` (a link, so events without one are fine), `note`, `kind` (defaults to `feed`), `tags` (a tag that names a brain routes the capture there), `ts`.
- **Cursor line**: `{"cursor": "..."}`, the last one wins. It is saved only after the whole source succeeds, and passed back as `$1` next run. Use whatever your source can resume from: a timestamp, a page token, a sequence number.
- Lines that are not JSON are ignored, so a source can log to stdout.
- A non-zero exit, or a run longer than `MYCEL_SOURCE_TIMEOUT_MS` (default 60000), marks the source failed. Its siblings still run.
- Dedup is by `<source name>:<id>`. Re-running a source never captures an item twice, so emitting the same items on every run is safe.

## Commands

```sh
mycel feed add ./github-issues.sh            # copy a script into the sources folder, executable
mycel feed add ./raindrop.ts bookmarks      # optional second argument sets the source name
mycel feed run                              # run every source once and capture what is new
```

Sources live in local state (`.git/mycel/sources/` for a standalone or shared git repo, `$MYCEL_ROOT/live/<brain>/sources/` for a personal child brain, `$MYCEL_ROOT/sources/` with a personal root, or the local cache otherwise) — never inside tracked `.mycel/`, so cloning a repo never auto-executes scripts. Cursors live in the local cache, not in the repo.

## Scheduling

Run `mycel feed run` on a timer:

- **cron**: `*/15 * * * * /path/to/mycel feed run`
- **launchd (macOS)**: see [launchd-feed.plist.example](launchd-feed.plist.example). Set `PATH` so launchd can find `bun` and `gh`.
- **GitHub Actions**: a `schedule:` trigger that runs `mycel feed run`. Keep cursors somewhere that survives between runs (for example an `actions/cache` entry), or every run starts from the beginning.

## Recipes

- [github-issues.sh](github-issues.sh): issues updated since the cursor, with `gh`.
- [raindrop.ts](raindrop.ts): Raindrop bookmarks, token from `RAINDROP_TOKEN` or the macOS Keychain.

Copy one, change it, and `mycel feed add` it. Start from a recipe: a source is a plain script, so it is easy to test by running it by hand with `./github-issues.sh ""`.
