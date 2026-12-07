import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain } from "../src/brain";
import { unroutedCaptures } from "../src/brief";
import { capture } from "../src/capture";
import { append, read, saveCursor, verify } from "../src/live";
import { privateRefsInJsonl } from "../src/share";
import { sync, syncStatus, verifyCommitSignature } from "../src/sync";
import { fixture } from "./fixture";

const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const ID = ["-c", "user.name=t", "-c", "user.email=t@t"];

/** A bare remote plus `n` clones of a repo with a committed shared brain. */
function world(n: number, withRemote = true) {
  const f = fixture();
  const seed = join(f.tmp, "seed");
  mkdirSync(join(seed, ".mycel"), { recursive: true });
  writeFileSync(join(seed, ".mycel", "map.md"), "---\nbrain: team\nshared: true\n---\nsrc/: code\n");
  git(f.tmp, "init", "-q", "-b", "main", seed);
  git(seed, "add", "-A");
  git(seed, ...ID, "commit", "-qm", "init");
  const bare = join(f.tmp, "remote.git");
  git(f.tmp, "clone", "-q", "--bare", seed, bare);
  const clones = Array.from({ length: n }, (_, i) => {
    const dir = join(f.tmp, `clone${i}`);
    git(f.tmp, "clone", "-q", bare, dir);
    if (!withRemote) git(dir, "remote", "remove", "origin");
    return { dir, brain: findBrain(dir)! };
  });
  return { ...f, bare, clones };
}

/** Run fn as `actor` from inside `dir`, restoring env and cwd. */
function as<T>(actor: string, dir: string, fn: () => T): T {
  const saved = { a: process.env.MYCEL_ACTOR, r: process.env.MYCEL_ROOT, c: process.env.MYCEL_CACHE, cwd: process.cwd() };
  process.env.MYCEL_ACTOR = actor;
  try { process.chdir(dir); return fn(); } finally {
    process.chdir(saved.cwd);
    for (const [k, v] of [["MYCEL_ACTOR", saved.a], ["MYCEL_ROOT", saved.r], ["MYCEL_CACHE", saved.c]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

test("two actors converge on the union; main and working trees stay untouched", () => {
  const w = world(2);
  const [a, b] = w.clones;
  const heads = () => [a.dir, b.dir, w.bare].map((d) => git(d, "rev-parse", "main"));
  const before = heads();
  as("alice", a.dir, () => {
    append(a.brain, "wa", "intent", { text: "alice intent" });
    append(a.brain, "wa", "decision", { text: "alice decision" });
    append(a.brain, "wa", "proposal", { text: "alice proposal" });
    capture("alice idea", { writer: "wa", brain: a.brain, suggested: "team" });
  });
  as("bob", b.dir, () => {
    append(b.brain, "wb", "intent", { text: "bob intent" });
    append(b.brain, "wb", "decision", { text: "bob decision" });
    capture("bob idea", { writer: "wb", brain: b.brain, suggested: "team" });
  });
  for (const [actor, c] of [["alice", a], ["bob", b], ["alice", a]] as const) {
    const r = as(actor, c.dir, () => sync(c.brain));
    expect(r.privacyBlocks).toEqual([]);
  }
  for (const [actor, c, other] of [["alice", a, "bob"], ["bob", b, "alice"]] as const) as(actor, c.dir, () => {
    const events = read(c.brain).map((e) => `${e.actor}:${e.type}`);
    expect(events).toEqual(expect.arrayContaining(["alice:intent", "alice:decision", "alice:proposal", "bob:intent", "bob:decision"]));
    expect(unroutedCaptures(c.brain).filter((n) => n.startsWith(`${other}-`)).length).toBe(1);
    expect(unroutedCaptures(c.brain).length).toBe(2);
    expect(git(c.dir, "status", "--porcelain")).toBe("");
  });
  expect(heads()).toEqual(before);
});

test("same actor on two clones auto-merges refs/mycel/alice", () => {
  const w = world(2);
  const [a, b] = w.clones;
  as("alice", a.dir, () => { append(a.brain, "s1", "decision", { text: "one" }); expect(sync(a.brain).pushed).toBe(true); });
  as("alice", b.dir, () => {
    append(b.brain, "s2", "decision", { text: "two" });
    const r = sync(b.brain);
    expect(r.pushed).toBe(true);
    expect(r.brokenChains).toEqual([]);
    expect(readdirSync(join(b.brain.dir, "..", ".git", "mycel", "local", "events")).length).toBe(2);
    expect(verify(b.brain).ok).toBe(true);
  });
  as("alice", a.dir, () => {
    expect(sync(a.brain).pushed).toBe(true);
    expect(read(a.brain, { types: ["decision"] }).map((e) => e.text).sort()).toEqual(["one", "two"]);
    expect(verify(a.brain).ok).toBe(true);
  });
  expect(git(w.bare, "rev-parse", "refs/mycel/alice")).toBe(git(a.dir, "rev-parse", "refs/mycel/alice"));
});

test("privacy firewall blocks a private ref and pushes nothing", () => {
  const w = world(1);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    const inbox = join(a.dir, ".git", "mycel", "local", "inbox");
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(inbox, "alice-x.md"), '---\nrefs: ["root:secret"]\n---\nleak\n');
    const r = sync(a.brain);
    expect(r.pushed).toBe(false);
    expect(r.privacyBlocks.length).toBe(1);
  });
  expect(git(w.bare, "for-each-ref", "refs/mycel")).toBe("");
});

test("privacy firewall blocks a private ref in inbox links: and pushes nothing", () => {
  const w = world(1);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    const inbox = join(a.dir, ".git", "mycel", "local", "inbox");
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(inbox, "alice-links.md"), '---\nlinks: ["secret:note"]\n---\nleak\n');
    const r = sync(a.brain);
    expect(r.pushed).toBe(false);
    expect(r.privacyBlocks.length).toBe(1);
  });
  expect(git(w.bare, "for-each-ref", "refs/mycel")).toBe("");
});

test(".cursors never enter the ref", () => {
  const w = world(1);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    append(a.brain, "s1", "decision", { text: "d" });
    saveCursor("s1", { ts: "t", touched: [], lastNext: "" }, a.brain);
    sync(a.brain);
    const files = git(a.dir, "ls-tree", "-r", "--name-only", "refs/mycel/alice");
    expect(files).toContain("events/");
    expect(files).not.toContain("cursor");
  });
});

test("a tampered chain pushed by another actor is reported", () => {
  const w = world(2);
  const [a, b] = w.clones;
  as("bob", b.dir, () => {
    append(b.brain, "wb", "decision", { text: "first" });
    append(b.brain, "wb", "decision", { text: "second" });
    const dir = join(b.dir, ".git", "mycel", "local", "events");
    const f = join(dir, readdirSync(dir)[0]);
    writeFileSync(f, readFileSync(f, "utf8").replace("first", "forged"));
    sync(b.brain);
  });
  as("alice", a.dir, () => {
    const r = sync(a.brain);
    expect(r.fetchedActors).toContain("bob");
    expect(r.brokenChains.length).toBeGreaterThan(0);
    expect(syncStatus(a.brain).brokenChains.length).toBeGreaterThan(0);
    expect(syncStatus(a.brain).remotes[0]).toMatchObject({ actor: "bob", events: 1, inbox: 0 });
  });
});

test("no origin: runs offline, commits locally, pushes nothing", () => {
  const w = world(1, false);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    append(a.brain, "s1", "decision", { text: "d" });
    const r = sync(a.brain);
    expect(r).toMatchObject({ offline: true, pushed: false });
    expect(r.commit).toBe(git(a.dir, "rev-parse", "refs/mycel/alice"));
    expect(syncStatus(a.brain).localRef).toBe(r.commit!);
  });
});

test("diverged same-actor segments with identical writer id preserve both events cleanly", () => {
  const w = world(2);
  const [a, b] = w.clones;
  as("alice", a.dir, () => {
    append(a.brain, "shared-sess", "decision", { text: "clone A decision" });
    expect(sync(a.brain).pushed).toBe(true);
  });
  as("alice", b.dir, () => {
    append(b.brain, "shared-sess", "decision", { text: "clone B decision" });
    const r = sync(b.brain);
    expect(r.pushed).toBe(true);
    expect(r.brokenChains).toEqual([]);
    expect(verify(b.brain).ok).toBe(true);
    expect(read(b.brain, { types: ["decision"] }).map((e) => e.text).sort()).toEqual(["clone A decision", "clone B decision"]);
  });
  as("alice", a.dir, () => {
    const r = sync(a.brain);
    expect(r.pushed).toBe(true);
    expect(r.brokenChains).toEqual([]);
    expect(read(a.brain, { types: ["decision"] }).map((e) => e.text).sort()).toEqual(["clone A decision", "clone B decision"]);
  });
});

test("same actor and writer on two machines merges by set union, with no fork files", () => {
  const w = world(2);
  const [a, b] = w.clones;
  const saved = process.env.MYCEL_MACHINE;
  const on = <T>(machine: string, c: typeof a, fn: () => T) => as("alice", c.dir, () => { process.env.MYCEL_MACHINE = machine; return fn(); });
  try {
    on("laptop", a, () => { append(a.brain, "cli", "decision", { text: "laptop 1" }); sync(a.brain); });
    on("desktop", b, () => { append(b.brain, "cli", "decision", { text: "desktop 1" }); sync(b.brain); });
    on("laptop", a, () => { append(a.brain, "cli", "decision", { text: "laptop 2" }); sync(a.brain); });
    for (const [machine, c] of [["desktop", b], ["laptop", a]] as const) on(machine, c, () => {
      expect(sync(c.brain).brokenChains).toEqual([]);
      expect(read(c.brain, { types: ["decision"] }).map((e) => e.text).sort()).toEqual(["desktop 1", "laptop 1", "laptop 2"]);
    });
    const files = git(w.bare, "ls-tree", "-r", "--name-only", "refs/mycel/alice");
    expect(files).toContain(".alice.laptop.cli.jsonl");
    expect(files).toContain(".alice.desktop.cli.jsonl");
    expect(files).not.toContain("-fork-");
  } finally {
    saved === undefined ? delete process.env.MYCEL_MACHINE : (process.env.MYCEL_MACHINE = saved);
  }
});

test("privacy firewall blocks a private ref inside an event segment and pushes nothing", () => {
  const w = world(1);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    append(a.brain, "s1", "decision", { text: "d", refs: ["root:secret"] });
    const r = sync(a.brain);
    expect(r.pushed).toBe(false);
    expect(r.commit).toBeUndefined();
    expect(r.privacyBlocks).toEqual([expect.stringMatching(/\.s1\.jsonl: root:secret$/)]);
    expect(git(a.dir, "for-each-ref", "refs/mycel")).toBe("");
  });
  expect(git(w.bare, "for-each-ref", "refs/mycel")).toBe("");
});

test("event refs: single-ref fields count; URLs, times, prose and own brain do not", () => {
  const w = world(1);
  const [a] = w.clones;
  as("alice", a.dir, () => {
    const leak = (e: object) => privateRefsInJsonl(`${JSON.stringify(e)}\nnot json\n`, a.brain);
    for (const k of ["ref", "target", "source", "source_ref"]) expect(leak({ [k]: "root:x" })).toEqual(["root:x"]);
    expect(leak({ meta: { refs: JSON.stringify(["root:nested"]) } })).toEqual(["root:nested"]);
    expect(leak({ ts: "2026-01-01T12:30:00Z", text: "note: see root:x", source: "12:30", target: "map.md", ref: "ssh://h/p" })).toEqual([]);
    expect(leak({ source: "re: the plan", refs: ["https://x.dev/a", "team:src", "plain.md"] })).toEqual([]);
  });
});

test("signing is off by default and mycel.sign signs, including an unchanged tree", () => {
  const w = world(2);
  const [a, b] = w.clones;
  as("alice", a.dir, () => {
    append(a.brain, "s1", "decision", { text: "d" });
    const unsigned = sync(a.brain).commit!;
    expect(verifyCommitSignature(a.dir, unsigned)).toBe(false);
    expect(syncStatus(a.brain).remotes).toEqual([]);
    sync(a.brain);
    expect(syncStatus(a.brain).remotes[0]).toMatchObject({ actor: "alice", signed: false });
  });
  const key = join(w.tmp, "key");
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
  writeFileSync(join(w.tmp, "signers"), `alice@mycel.local ${readFileSync(`${key}.pub`, "utf8")}`);
  for (const c of [a, b]) {
    git(c.dir, "config", "gpg.format", "ssh");
    git(c.dir, "config", "gpg.ssh.allowedSignersFile", join(w.tmp, "signers"));
  }
  git(a.dir, "config", "user.signingkey", key);
  git(a.dir, "config", "mycel.sign", "true");
  as("alice", a.dir, () => {
    const r = sync(a.brain);
    expect(verifyCommitSignature(a.dir, r.commit!)).toBe(true);
    expect(sync(a.brain).commit).toBe(r.commit!);
    expect(syncStatus(a.brain).remotes[0].signed).toBe(true);
  });
  writeFileSync(join(b.brain.dir, "map.md"), "---\nbrain: team\nshared: true\nrequire_signed: true\n---\n");
  as("bob", b.dir, () => {
    expect(sync(b.brain).unsignedRemotes).toEqual([]);
    expect(sync(b.brain).unsignedRemotes).toEqual(["bob"]);
  });
});
