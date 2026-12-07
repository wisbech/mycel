import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBrain } from "../src/brain";
import { flagUncaptured } from "../src/end";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const CARD = "---\ngoal: old goal\ngoal_check: human: looks right\n---\n## Subgoals\n- [ ] ship the parser\n- [ ] write docs\n";

function env() {
  const tmp = mkdtempSync(join(tmpdir(), "mycel-cli-"));
  const root = join(tmp, "root");
  const repo = join(tmp, "repo");
  mkdirSync(repo);
  // MYCEL_ACTOR is blanked (empty means unset) so a leaked value never picks the identity; `extra` sets it per call.
  const run = (args: string[], cwd = tmp, stdin?: string, extra: Record<string, string> = {}) => {
    const p = Bun.spawnSync(["bun", CLI, ...args], { cwd, env: { ...process.env, MYCEL_ROOT: root, MYCEL_ACTOR: "", ...extra }, stdin: stdin === undefined ? "ignore" : Buffer.from(stdin) });
    const out = p.stdout.toString();
    const lines = out.trim().split("\n");
    return { code: p.exitCode, out, json: (() => { try { return JSON.parse(lines[lines.length - 1]); } catch { return null; } })() };
  };
  return { tmp, root, repo, run };
}

test("init root + init project, then brief resolves the project brain", () => {
  const e = env();
  expect(e.run(["init", "root"]).code).toBe(0);
  expect(e.run(["init", "project", "alpha", "--dir", e.repo]).code).toBe(0);
  const r = e.run(["brief", "sizing"], e.repo);
  expect(r.code).toBe(0);
  expect(r.json.brain).toBe("alpha");
});

test("route to an unknown brain exits 1", () => {
  const e = env();
  e.run(["init", "root"]);
  expect(e.run(["route", "x", "nope"]).code).toBe(1);
});

test("an unknown verb is free text; a bare call is a usage error", () => {
  const e = env();
  e.run(["init", "root"]);
  expect(e.run([]).code).toBe(2);
  expect(e.run(["frobnicate"]).json.route).toBe("capture");
});

test("init root twice keeps an edited map", () => {
  const e = env();
  e.run(["init", "root"]);
  writeFileSync(join(e.root, "map.md"), "---\nbrain: root\n---\nmine\n");
  e.run(["init", "root"]);
  expect(readFileSync(join(e.root, "map.md"), "utf8")).toContain("mine");
});

test("stdin text routes and expands with a Flow section", () => {
  const e = env();
  e.run(["init", "root"]);
  const r = e.run(["-"], e.tmp, "decided: x");
  expect(r.json.route).toBe("decision");
  expect(r.out).toContain("## Flow");
  expect(r.out).toContain("## Owner's words");
});

test("learn with a bogus route exits 2", () => {
  const e = env();
  e.run(["init", "root"]);
  expect(e.run(["learn", "foo", "bogus"]).code).toBe(2);
});

test("goal check, cold-start score and next move show in status --json", () => {
  const e = env();
  e.run(["init", "root"]);
  e.run(["init", "project", "alpha", "--dir", e.repo]);
  expect(e.run(["status", "--json"], e.repo).json).toMatchObject({ brain: "alpha", next: { move: "define" }, coldstart: null });
  writeFileSync(join(e.repo, ".mycel", "card.md"), "---\ntype: project\nstatus: active\ngoal: g\ngoal_check: human: c\n---\n");
  expect(e.run(["decision", "--goal-check", "pass", "owner", "confirmed"], e.repo).code).toBe(0);
  expect(e.run(["coldstart", "--record", "5"], e.repo).code).toBe(0);
  expect(e.run(["coldstart", "--record", "9"], e.repo).code).toBe(2);
  const s = e.run(["status", "--json"], e.repo).json;
  expect(s).toMatchObject({ next: { move: "wrap" }, coldstart: 5, card: { status: "active", goal: "g" } });
  expect(e.run(["next"], e.repo).out).toContain("## Flow");
  expect(e.run(["coldstart"], e.repo).out).toContain("What is this for, and why?");
  expect(e.run(["status", "--brain", "alpha", "--json"]).json).toMatchObject({ brain: "alpha", next: { move: "wrap" }, coldstart: 5 });
  expect(e.run(["status", "--brain", "nobody", "--json"]).code).not.toBe(0);
});

test("seed --scan writes scan.json to the cache, outside the folder", () => {
  const e = env();
  writeFileSync(join(e.repo, "package.json"), JSON.stringify({ scripts: { test: "bun test" } }));
  mkdirSync(join(e.repo, ".git"));
  const p = Bun.spawnSync(["bun", CLI, "seed", "--scan"], { cwd: e.repo, env: { ...process.env, MYCEL_ROOT: e.root, HOME: e.tmp } });
  const json = JSON.parse(p.stdout.toString().trim().split("\n").pop()!);
  expect(json).toMatchObject({ path: join(e.tmp, ".cache", "mycel", "repo", "scan.json"), kind: "code" });
  expect(JSON.parse(readFileSync(json.path, "utf8")).testCommand).toBe("bun test");
});

test("end --next records an explicit next step, even when a scrape said the same", () => {
  const e = env();
  e.run(["init", "root"]);
  e.run(["init", "project", "alpha", "--dir", e.repo]);
  expect(e.run(["end", "--next", "ship it", "--session", "s1"], e.repo).json.appended).toBe(true);
  expect(e.run(["end", "--next", "ship it", "--session", "s1"], e.repo).json.appended).toBe(true);
  expect(e.run(["brief"], e.repo).out).toContain("## Next step\nship it");
});

test("1.0: flow prints a move's markdown; help lists add-on verbs; a PATH add-on runs git-style", () => {
  const e = env();
  expect(e.run(["flow", "seed"]).out).toContain("Seed a brain");
  expect(e.run(["flow", "nosuch"]).code).toBe(1);
  expect(e.run(["help"]).out).toContain("mycel distill");
  expect(e.run(["help", "--all"]).out).toMatch(/add-on verbs: .*hook/);
  const bin = join(e.tmp, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "mycel-zzstub"), "#!/bin/sh\necho stub \"$@\"\nexit 3\n", { mode: 0o755 });
  const p = Bun.spawnSync(["bun", CLI, "zzstub", "a", "--x", "y"], { cwd: e.tmp, env: { ...process.env, MYCEL_ROOT: e.root, PATH: `${bin}:${process.env.PATH}` } });
  expect(p.stdout.toString().trim()).toBe("stub a --x y");
  expect(p.exitCode).toBe(3);
});

test("actor reads MYCEL_ACTOR; uncaptured lists an open thought until it is dismissed", () => {
  const e = env();
  e.run(["init", "root"]);
  e.run(["init", "project", "alpha", "--dir", e.repo]);
  expect(e.run(["actor"], e.tmp, undefined, { MYCEL_ACTOR: "Alice Smith" }).json).toMatchObject({ actor: "alice-smith", source: "env" });

  const saved = process.env.MYCEL_ROOT;
  process.env.MYCEL_ROOT = e.root;
  try { flagUncaptured(findBrain(e.repo)!, "s1", "what if the brief reads the card first"); } finally { process.env.MYCEL_ROOT = saved; }
  const [item] = e.run(["uncaptured"], e.repo).json.items;
  expect(item.text).toContain("what if the brief");
  expect(e.run(["uncaptured", "--dismiss", item.id, "not now"], e.repo).code).toBe(0);
  expect(e.run(["uncaptured"], e.repo).json.items).toEqual([]);
});

/** A git repo whose .mycel brain is shared (owners alice and bob, quorum 2), with a base commit on main. */
function sharedRepo(e: ReturnType<typeof env>) {
  const g = (...args: string[]) => execFileSync("git", ["-C", e.repo, ...args], { stdio: "ignore" });
  g("init", "-q", "-b", "main");
  g("config", "user.email", "t@t");
  g("config", "user.name", "t");
  e.run(["init", "root"]);
  e.run(["init", "project", "alpha", "--dir", e.repo]);
  writeFileSync(join(e.repo, ".mycel", "map.md"), '---\nbrain: alpha\nshared: true\nowners: ["alice", "bob"]\nquorum: 2\n---\nkernel/src/model.ts: levers\n');
  writeFileSync(join(e.repo, ".mycel", "card.md"), CARD);
  g("add", "-A");
  g("commit", "-qm", "base");
  return g;
}

test("sync --status reads a shared brain; a sync with no remote records the local ref", () => {
  const e = env();
  sharedRepo(e);
  const alice = { MYCEL_ACTOR: "alice" };
  expect(e.run(["sync", "--status"], e.repo, undefined, alice).json).toMatchObject({ actor: "alice", localRef: null, remotes: [], brokenChains: [] });
  expect(e.run(["sync"], e.repo, undefined, alice).json).toMatchObject({ actor: "alice", offline: true, pushed: false, privacyBlocks: [], brokenChains: [] });
  expect(e.run(["sync", "--status"], e.repo, undefined, alice).json.localRef).toMatch(/^[0-9a-f]{40}$/);
  expect(e.run(["sync", "--status", "--remote", "nowhere"], e.repo, undefined, alice).code).toBe(0);
});

test("governance from the CLI: propose, ratify, the quorum gate, then materialize preview and apply", () => {
  const e = env();
  const g = sharedRepo(e);
  g("checkout", "-qb", "feat");
  writeFileSync(join(e.repo, ".mycel", "card.md"), CARD.replace("goal: old goal\n", "goal: new goal\n"));
  g("commit", "-qam", "new goal");
  const alice = { MYCEL_ACTOR: "alice" };
  const bob = { MYCEL_ACTOR: "bob" };
  const gate = () => e.run(["protected", "main", "--quorum"], e.repo);

  expect(e.run(["protected", "main"], e.repo).json.protected).toEqual([".mycel/card.md goal"]);
  expect(gate().code).toBe(1);
  expect(gate().json.unapproved).toEqual([".mycel/card.md goal"]);

  const sub = e.run(["propose", "--done", "ship the parser", "--evidence", "tests green"], e.repo).json.id;
  const dec = e.run(["propose", "--decision", "sharper goal", "--goal", "new goal"], e.repo).json.id;
  expect(e.run(["brief"], e.repo).out).toContain(`${sub} (subgoal_done, pending, 0/1) ship the parser`);
  expect(e.run(["ratify", sub, "maybe"], e.repo, undefined, alice).code).toBe(2);
  expect(e.run(["ratify", "nope:9", "approve"], e.repo, undefined, alice).code).toBe(1);
  expect(e.run(["ratify", sub, "approve"], e.repo, undefined, alice).code).toBe(0);
  expect(e.run(["ratify", dec, "approve"], e.repo, undefined, alice).code).toBe(0);
  expect(gate().code).toBe(1); // one owner of two
  expect(e.run(["ratify", dec, "approve"], e.repo, undefined, bob).code).toBe(0);
  const passed = gate();
  expect(passed.code).toBe(0);
  expect(passed.json).toMatchObject({ approved: [".mycel/card.md goal"], unapproved: [] });

  const card = join(e.repo, ".mycel", "card.md");
  const before = readFileSync(card, "utf8");
  const preview = e.run(["materialize"], e.repo);
  expect(preview.out).toContain("plan:");
  expect(preview.json.plan).toHaveLength(2);
  expect(readFileSync(card, "utf8")).toBe(before);

  const applied = e.run(["materialize", "--apply"], e.repo);
  expect(applied.json.applied.sort()).toEqual([sub, dec].sort());
  expect(readFileSync(card, "utf8")).toContain("- [x] ship the parser");
  expect(readFileSync(card, "utf8")).toContain("goal: new goal");
});

test("6 verbs: help hides plumbing, help --all lists it; init <name>; distill status/dismiss/apply; check --lint", () => {
  const e = env();
  const h = e.run(["help"]).out;
  expect(h).toContain("mycel check");
  expect(h).not.toContain("materialize");
  expect(e.run(["help", "--all"]).out).toContain("materialize");
  e.run(["init", "--root"]);
  expect(e.run(["init", "alpha", "--dir", e.repo]).code).toBe(0);
  expect(findBrain(e.repo)?.name).toBe("alpha");
  const saved = process.env.MYCEL_ROOT;
  process.env.MYCEL_ROOT = e.root;
  try { flagUncaptured(findBrain(e.repo)!, "s1", "btw what if levers vote"); } finally { process.env.MYCEL_ROOT = saved; }
  const st = e.run(["distill", "status"], e.repo);
  expect(st.code).toBe(0);
  expect(st.json.uncaptured.length).toBe(1);
  expect(e.run(["distill", "dismiss", st.json.uncaptured[0].id, "noise"], e.repo).code).toBe(0);
  expect(e.run(["distill"], e.repo).json.uncaptured.length).toBe(0);
  expect(e.run(["distill", "apply"], e.repo).code).toBe(0);
  expect(e.run(["check", "--lint"], e.repo).code).toBe(0);
});

test("feed add, list and run ingest a bash JSONL script via the CLI", () => {
  const e = env();
  e.run(["init", "--root"]);
  e.run(["init", "alpha", "--dir", e.repo]);
  const script = join(e.tmp, "alerts.sh");
  writeFileSync(script, '#!/bin/sh\necho \'{"id":"a1","title":"CI alert","note":"build green","kind":"alert"}\'\necho \'{"cursor":"c1"}\'\n', { mode: 0o755 });
  expect(e.run(["feed", "add", script], e.repo).json.name).toBe("alerts");
  expect(e.run(["feed", "list"], e.repo).json.sources.map((s: { name: string }) => s.name)).toEqual(["alerts"]);
  const r = e.run(["feed", "run"], e.repo);
  expect(r.code).toBe(0);
  expect(r.json.added.length).toBe(1);
  expect(e.run(["feed", "run"], e.repo).json.added.length).toBe(0);
});

test("check --coldstart exits 0 on a complete card and 1 on an incomplete one", () => {
  const e = env();
  e.run(["init", "--root"]);
  e.run(["init", "alpha", "--dir", e.repo]);
  const card = join(e.repo, ".mycel", "card.md");
  writeFileSync(card, "---\ntype: card\nstatus: active\ngoal: g\ngoal_check: run: true\n---\n## Why\nNeeded. Start here: README.md\n\n## Boundaries\n- small\n\n## Subgoals\n- [ ] one\n\n## Next step\ndo one\n");
  const full = e.run(["check", "--coldstart"], e.repo);
  expect(full.code).toBe(0);
  expect(full.json.score).toBe(6);
  expect(full.out).toContain("cold-start: 6/6");
  writeFileSync(card, "---\ntype: card\n---\n");
  expect(e.run(["check", "--coldstart"], e.repo).code).toBe(1);
  expect(e.run(["check", "--coldstart"]).code).toBe(1); // no project brain
});

test("init --root writes the mycel.md registry, not brains.md", () => {
  const e = env();
  expect(e.run(["init", "--root"]).code).toBe(0);
  expect(existsSync(join(e.root, "mycel.md"))).toBe(true);
  expect(existsSync(join(e.root, "brains.md"))).toBe(false);
});

test("MYCEL_ROOT empty runs standalone: config ignored, nothing written to cwd or ~/mycel-root", () => {
  const e = env();
  const home = join(e.tmp, "home");
  const configured = join(e.tmp, "configured");
  mkdirSync(join(home, ".config", "mycel"), { recursive: true });
  mkdirSync(configured);
  writeFileSync(join(configured, "map.md"), "---\nname: root\n---\n");
  writeFileSync(join(home, ".config", "mycel", "config"), `root: ${configured}\n`);
  const alone = { MYCEL_ROOT: "", MYCEL_CACHE: "", HOME: home };
  const bareDir = join(e.tmp, "My_Bare_App");
  mkdirSync(bareDir);
  expect(e.run(["init"], bareDir, undefined, alone).code).toBe(0);
  expect(readFileSync(join(bareDir, ".mycel", "map.md"), "utf8")).toContain("name: my-bare-app");
  const init = e.run(["init", "alpha", "--dir", e.repo], e.tmp, undefined, alone);
  expect(init.code).toBe(0);
  expect(init.json.registered).toBe(false);
  expect(e.run(["brief"], e.repo, undefined, alone).json.brain).toBe("alpha");
  expect(e.run(["check", "--lint"], e.repo, undefined, alone).code).toBe(0);
  const c = e.run(["capture", "a", "stray", "idea"], e.repo, undefined, alone);
  expect(e.run(["outcome", c.json.id, "parked"], e.repo, undefined, alone).code).toBe(0);
  expect(e.run(["learn", "foo", "work"], e.repo, undefined, alone).code).toBe(1);
  expect(e.run(["init", "--root"], e.repo, undefined, alone).code).toBe(1);
  expect(readdirSync(e.repo)).toEqual([".mycel"]);
  expect(readdirSync(configured)).toEqual(["map.md"]);
  expect(existsSync(join(home, "mycel-root"))).toBe(false);
});

test("sync reports an unsigned remote actor when the brain requires signing", () => {
  const e = env();
  const g = sharedRepo(e);
  const bare = join(e.tmp, "bare.git");
  execFileSync("git", ["init", "-q", "--bare", bare]);
  g("remote", "add", "origin", bare);
  expect(e.run(["sync"], e.repo, undefined, { MYCEL_ACTOR: "bob" }).code).toBe(0);
  const map = join(e.repo, ".mycel", "map.md");
  writeFileSync(map, readFileSync(map, "utf8").replace("shared: true\n", "shared: true\nrequire_signed: true\n"));
  const alice = { MYCEL_ACTOR: "alice" };
  const r = e.run(["sync"], e.repo, undefined, alice);
  expect(r.out).toContain("unsigned remotes: bob");
  expect(r.code).toBe(1);
  expect(e.run(["sync", "--status"], e.repo, undefined, alice).out).toContain("bob (unsigned)");
});
