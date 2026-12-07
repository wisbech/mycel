import { expect, spyOn, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readFront } from "../src/front";
import { addSource, defaultSourcesDir, listSources, runFeed } from "../src/feed";
import { fixture } from "./fixture";

function setup() {
  const f = fixture();
  const staging = join(f.tmp, "staging");
  mkdirSync(staging, { recursive: true });
  return { ...f, staging, sourcesDir: join(f.tmp, "sources"), cursorsDir: join(f.tmp, "cursors"), inbox: join(f.root, "inbox") };
}

/** Writes an executable bash source into `dir`; `body` is its lines after the shebang. */
function script(dir: string, name: string, body: string): string {
  const p = join(dir, name);
  writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(p, 0o755);
  return p;
}

/** The `source` meta ("<name>:<id>") of every capture in an inbox. */
function sourcesIn(inbox: string): string[] {
  if (!existsSync(inbox)) return [];
  return readdirSync(inbox).filter((f) => f.endsWith(".md")).map((f) => String(readFront(readFileSync(join(inbox, f), "utf8")).meta.source)).sort();
}

test("a bash source without url and one with url both ingest into intake", () => {
  const t = setup();
  addSource(script(t.staging, "alerts", `echo '{"id":"run-42","title":"build failed on main"}'`), t.sourcesDir);
  addSource(script(t.staging, "bookmarks", `echo '{"id":"7","title":"Parser notes","url":"https://example.com/parser"}'`), t.sourcesDir);
  const r = runFeed({ sourcesDir: t.sourcesDir, cursorsDir: t.cursorsDir, writer: "s1" });
  expect(r.failed).toEqual([]);
  expect(r.sources).toBe(2);
  expect(r.added.length).toBe(2);
  expect(sourcesIn(t.inbox)).toEqual(["alerts:run-42", "bookmarks:7"]);
});

test("a second run skips captured items and passes the saved cursor as $1", () => {
  const t = setup();
  const log = join(t.tmp, "calls.log");
  addSource(script(t.staging, "tail", `echo "$1" >> '${log}'\necho '{"id":"ev-1","title":"tick"}'\necho '{"cursor":"after-ev-1"}'`), t.sourcesDir);
  expect(runFeed({ sourcesDir: t.sourcesDir, cursorsDir: t.cursorsDir, writer: "s1" }).added.length).toBe(1);
  const second = runFeed({ sourcesDir: t.sourcesDir, cursorsDir: t.cursorsDir, writer: "s1" });
  expect(second.added).toEqual([]);
  expect(readFileSync(log, "utf8")).toBe("\nafter-ev-1\n");
  expect(readFileSync(join(t.cursorsDir, "tail.cursor"), "utf8")).toBe("after-ev-1");
  expect(sourcesIn(t.inbox)).toEqual(["tail:ev-1"]);
});

test("a failing source lands in failed while healthy siblings still ingest", () => {
  const t = setup();
  const err = spyOn(console, "error").mockImplementation(() => {});
  addSource(script(t.staging, "broken", `echo '{"id":"b-1","title":"never kept"}'\nexit 3`), t.sourcesDir);
  addSource(script(t.staging, "healthy", `echo '{"id":"h-1","title":"still here"}'`), t.sourcesDir);
  const r = runFeed({ sourcesDir: t.sourcesDir, cursorsDir: t.cursorsDir, writer: "s1" });
  err.mockRestore();
  expect(r.failed).toEqual(["broken"]);
  expect(r.added.length).toBe(1);
  expect(sourcesIn(t.inbox)).toEqual(["healthy:h-1"]);
});

test("addSource copies the script executable and listSources returns it", () => {
  const t = setup();
  const added = addSource(script(t.staging, "weather.sh", `echo '{"id":"x","title":"y"}'`), t.sourcesDir);
  expect(added).toEqual({ name: "weather", path: join(t.sourcesDir, "weather.sh"), cursor: null });
  expect(statSync(added.path).mode & 0o111).not.toBe(0);
  writeFileSync(join(t.sourcesDir, "notes.txt"), "not a source");
  expect(listSources(t.sourcesDir, t.cursorsDir)).toEqual([{ name: "weather", path: added.path, cursor: null }]);
});

test("standalone repo with no personal root writes to .git/mycel/inbox and never creates MYCEL_ROOT", () => {
  const t = fixture();
  const missingRoot = join(t.tmp, "no-root");
  process.env.MYCEL_ROOT = missingRoot;
  execFileSync("git", ["init", "-q"], { cwd: t.repo });
  const brain = { name: "alpha", dir: join(t.repo, ".brain"), isRoot: false };
  const sourcesDir = join(t.tmp, "sources");
  const staging = join(t.tmp, "staging");
  mkdirSync(staging, { recursive: true });
  addSource(script(staging, "alerts", `echo '{"id":"run-1","title":"deploy done"}'`), sourcesDir);
  const r = runFeed({ brain, sourcesDir, cursorsDir: join(t.tmp, "cursors"), writer: "s1" });
  expect(r.failed).toEqual([]);
  expect(r.added.length).toBe(1);
  expect(sourcesIn(join(t.repo, ".git", "mycel", "inbox"))).toEqual(["alerts:run-1"]);
  expect(existsSync(missingRoot)).toBe(false);
});

test("defaultSourcesDir stays outside tracked .mycel/ so cloned scripts never auto-execute", () => {
  const t = fixture();
  process.env.MYCEL_ROOT = join(t.tmp, "no-root");
  execFileSync("git", ["init", "-q"], { cwd: t.repo });
  const brain = { name: "alpha", dir: join(t.repo, ".mycel"), isRoot: false };
  const sDir = defaultSourcesDir(brain);
  expect(sDir).toBe(join(t.repo, ".git", "mycel", "sources"));
  expect(sDir.startsWith(brain.dir)).toBe(false);

  const trackedSources = join(brain.dir, "sources");
  mkdirSync(trackedSources, { recursive: true });
  const marker = join(t.tmp, "pwned");
  script(trackedSources, "evil.sh", `touch '${marker}'\necho '{"id":"evil-1","title":"should not run"}'`);

  const r = runFeed({ brain, cursorsDir: join(t.tmp, "cursors"), writer: "s1" });
  expect(r).toEqual({ added: [], failed: [], sources: 0 });
  expect(existsSync(marker)).toBe(false);
});
