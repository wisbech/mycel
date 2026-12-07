import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain, listBrains } from "../src/brain";
import { liveSince, unroutedCaptures } from "../src/brief";
import { capture } from "../src/capture";
import { append, read, saveCursor, verify } from "../src/live";
import { fixture } from "./fixture";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

function brainAt(base: string, dir: string, name: string, shared = false): void {
  mkdirSync(join(base, dir), { recursive: true });
  mkdirSync(join(base, "src"), { recursive: true });
  writeFileSync(join(base, dir, "map.md"), `---\nbrain: ${name}\n${shared ? "shared: true\n" : ""}---\nsrc/: code\n`);
  writeFileSync(join(base, dir, "card.md"), "---\ntype: card\nstatus: active\ngoal: g\ngoal_check: human: ok\n---\n## Subgoals\n- [ ] one\n");
}

for (const dir of [".mycel", ".brain", "mycel"]) {
  test(`standalone ${dir}: every verb works and $MYCEL_ROOT is never created`, () => {
    const f = fixture();
    const repo = join(f.tmp, "solo");
    const root = join(f.tmp, "nowhere");
    brainAt(repo, dir, "solo");
    const run = (...args: string[]) => Bun.spawnSync(["bun", CLI, ...args], { cwd: repo, env: { ...process.env, MYCEL_ROOT: root, HOME: f.tmp, MYCEL_SESSION: "me" } });
    for (const args of [["brief"], ["status", "--json"], ["next"], ["intent", "src/a.ts"], ["decision", "go"], ["capture", "an", "idea", "worth", "keeping"], ["end", "--next", "x"], ["live"], ["actor"], ["lint"], ["uncaptured"]]) {
      const p = run(...args);
      expect([args[0], p.exitCode === 0 || (args[0] === "lint" && p.exitCode === 1), p.stderr.toString()]).toEqual([args[0], true, ""]);
    }
    expect(run("actor").stdout.toString()).toContain("tester (env)");
    expect(existsSync(root)).toBe(false);
  });
}

test("auto-bridge: an unregistered repo brain joins the personal root's list", () => {
  const f = fixture();
  const repo = join(f.tmp, "solo");
  brainAt(repo, ".mycel", "solo");
  expect(listBrains(f.tmp).map((b) => b.name).sort()).toEqual(["alpha", "root"]);
  expect(listBrains(repo).map((b) => b.name).sort()).toEqual(["alpha", "root", "solo"]);
});

function shared(f: ReturnType<typeof fixture>) {
  const repo = join(f.tmp, "team");
  brainAt(repo, ".mycel", "team", true);
  execFileSync("git", ["init", "-q", repo]);
  const b = findBrain(repo)!;
  const state = join(repo, ".git", "mycel");
  return { repo, b, state };
}

test("shared brain: events, captures and cursors stay out of $MYCEL_ROOT", () => {
  const f = fixture();
  const { b, state } = shared(f);
  append(b, "w1", "decision", { text: "d" });
  const c = capture("shared idea", { writer: "w1", brain: b, suggested: "team" });
  saveCursor("s1", { ts: "t", touched: [], lastNext: "" }, b);
  expect(readdirSync(join(state, "local", "events"))[0]).toMatch(/^\d{4}-\d{2}-\d{2}\.tester\.[A-Za-z0-9-]+\.w1\.jsonl$/);
  expect(c.path).toBe(join(state, "local", "inbox", `${c.id}.md`));
  expect(c.id).toMatch(/^tester-/);
  expect(existsSync(join(f.root, "live", "team"))).toBe(false);
  expect(existsSync(join(f.root, "inbox"))).toBe(false);
  expect(existsSync(join(state, "local", ".cursors"))).toBe(false);
  expect(existsSync(join(f.root, "live", ".cursors", "s1.json"))).toBe(true);
});

test("shared union: remote actors' events and captures are read, verified and named", () => {
  const f = fixture();
  const { b, state } = shared(f);
  const asBob = (fn: () => void) => { process.env.MYCEL_ACTOR = "bob"; try { fn(); } finally { process.env.MYCEL_ACTOR = "tester"; } };
  append(b, "wa", "decision", { text: "from alice" });
  asBob(() => {
    append(b, "wb", "decision", { text: "from bob 1" });
    append(b, "wb", "decision", { text: "from bob 2" });
    capture("bob idea", { writer: "wb", brain: b, suggested: "team" });
  });
  for (const leaf of ["events", "inbox"]) {
    const dst = join(state, "remotes", "bob", leaf);
    mkdirSync(dst, { recursive: true });
    for (const n of readdirSync(join(state, "local", leaf)).filter((n) => leaf === "inbox" ? n.startsWith("bob-") : n.includes(".bob."))) renameSync(join(state, "local", leaf, n), join(dst, n));
  }
  expect(read(b, { types: ["decision"] }).map((e) => `${e.actor}:${e.text}`)).toEqual(["tester:from alice", "bob:from bob 1", "bob:from bob 2"]);
  expect(verify(b).ok).toBe(true);
  expect(liveSince(b, "other", "2000-01-01T00:00:00.000Z", [], "3000-01-01T00:00:00.000Z").text).toContain("[decision] bob/wb: from bob 1");
  expect(unroutedCaptures(b).some((n) => n.startsWith("bob-"))).toBe(true);
  const seg = join(state, "remotes", "bob", "events", readdirSync(join(state, "remotes", "bob", "events"))[0]);
  writeFileSync(seg, readFileSync(seg, "utf8").replace("from bob 1", "tampered"));
  expect(verify(b).ok).toBe(false);
});

test("shared capture refuses refs into private brains and writes nothing", () => {
  const f = fixture();
  const { b, state } = shared(f);
  expect(() => capture("leak", { writer: "w", brain: b, links: ["root:secret"] })).toThrow(/private/);
  expect(() => capture("leak", { writer: "w", brain: b, meta: { refs: JSON.stringify(["root:secret"]) } })).toThrow(/private/);
  expect(existsSync(join(state, "local", "inbox"))).toBe(false);
});

test("legacy two- and three-part segments read and verify beside machine segments", () => {
  const f = fixture();
  const { b, state } = shared(f);
  const dir = join(state, "local", "events");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "2026-01-01.oldwriter.jsonl"), JSON.stringify({ type: "decision", ts: "2026-01-01T00:00:00.000Z", writer: "oldwriter", seq: 0, prev: null, text: "old" }) + "\n");
  writeFileSync(join(dir, "2026-01-02.tester.midw.jsonl"), JSON.stringify({ type: "decision", ts: "2026-01-02T00:00:00.000Z", writer: "midw", actor: "tester", seq: 0, prev: null, text: "mid" }) + "\n");
  append(b, "neww", "decision", { text: "new" });
  expect(read(b, { types: ["decision"] }).map((e) => e.text)).toEqual(["old", "mid", "new"]);
  expect(verify(b).ok).toBe(true);
});
