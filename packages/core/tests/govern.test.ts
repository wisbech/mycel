// M3 team governance: owners, quorum, ratify, materialize.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain, stateDir } from "../src/brain";
import { checkProtectedQuorum, governanceConfig, governanceStatus, materialize, proposeDecision, proposeSubgoalDone, ratify } from "../src/govern";
import { lint } from "../src/lint";
import { fixture } from "./fixture";

const mapOf = (extra: string) => `---\nbrain: alpha\nshared: true\n${extra}\n---\nkernel/src/model.ts: levers\n`;
const CARD = "---\ngoal: old goal\ngoal_check: human: looks right\n---\n## Subgoals\n- [ ] ship the parser\n- [ ] write docs\n\n## Goal trail\n- 2026-01-01 goal: old goal · check: human: looks right — start\n";

/** Shared alpha brain with owners alice+bob, quorum 2; runs `fn` with env restored after. */
function team(fn: (s: ReturnType<typeof fixture> & { brain: NonNullable<ReturnType<typeof findBrain>>; as: (a: string) => void }) => void) {
  const saved = { a: process.env.MYCEL_ACTOR, r: process.env.MYCEL_ROOT, c: process.env.MYCEL_CACHE, cwd: process.cwd() };
  try {
    const f = fixture();
    writeFileSync(join(f.repo, ".brain", "map.md"), mapOf('owners: ["alice", "bob"]\nquorum: 2'));
    writeFileSync(join(f.repo, ".brain", "card.md"), CARD);
    const brain = findBrain(f.repo)!;
    fn({ ...f, brain, as: (a) => { process.env.MYCEL_ACTOR = a; } });
  } finally {
    for (const [k, v] of [["MYCEL_ACTOR", saved.a], ["MYCEL_ROOT", saved.r], ["MYCEL_CACHE", saved.c]] as const) v === undefined ? delete process.env[k] : (process.env[k] = v);
    process.chdir(saved.cwd);
  }
}

test("governanceConfig parses owners, owner and quorum", () => {
  const saved = process.cwd();
  try {
    const f = fixture();
    const dir = join(f.repo, ".brain");
    const cfg = (extra: string) => { writeFileSync(join(dir, "map.md"), mapOf(extra)); return governanceConfig(dir); };
    expect(cfg('owners: ["alice", "bob", "alice"]')).toEqual({ shared: true, owners: ["alice", "bob"], quorum: 1 });
    expect(cfg("owners: alice, bob")).toMatchObject({ owners: ["alice", "bob"] });
    expect(cfg("owner:  carol ")).toMatchObject({ owners: ["carol"] });
    expect(cfg("quorum: 2").quorum).toBe(2);
    expect(cfg("quorum: 0")).toMatchObject({ quorum: 1, owners: [] });
  } finally { process.chdir(saved); }
});

test("quorum: non-owner votes are ignored, protected items need quorum, others need one", () => {
  team((s) => {
    s.as("charlie");
    const sub = proposeSubgoalDone(s.brain, "c1", "ship the parser");
    const dec = proposeDecision(s.brain, "c1", { text: "new goal", goal: "new goal" });
    ratify(s.brain, "c1", sub, "approve");
    ratify(s.brain, "c1", dec, "approve");
    const st = () => Object.fromEntries(governanceStatus(s.brain).items.map((i) => [i.id, i]));
    expect(st()[sub].status).toBe("pending");
    expect(st()[dec]).toMatchObject({ status: "pending", protected: true, quorum: 2, approvals: [] });
    s.as("alice");
    ratify(s.brain, "a1", sub, "approve");
    ratify(s.brain, "a1", dec, "approve");
    expect(st()[sub].status).toBe("approved");
    expect(st()[dec].status).toBe("pending");
    s.as("bob");
    ratify(s.brain, "b1", dec, "approve");
    expect(st()[dec]).toMatchObject({ status: "approved", approvals: ["alice", "bob"] });
    expect(() => ratify(s.brain, "b1", "nope:9", "approve")).toThrow();
    expect(() => proposeDecision(s.brain, "c1", { text: "x", check: "bogus" })).toThrow();
  });
});

test("materialize previews, applies once, and leaves a lint-clean brain", () => {
  team((s) => {
    s.as("charlie");
    const sub = proposeSubgoalDone(s.brain, "c1", "ship the parser", "tests green");
    const dec = proposeDecision(s.brain, "c1", { text: "sharper goal", goal: "new goal" });
    for (const [a, w] of [["alice", "a1"], ["bob", "b1"]] as const) { s.as(a); ratify(s.brain, w, sub, "approve"); ratify(s.brain, w, dec, "approve"); }
    const card = join(s.brain.dir, "card.md");
    const before = readFileSync(card, "utf8");
    const preview = materialize(s.brain, "m1");
    expect(preview.plan).toHaveLength(2);
    expect(preview.applied).toEqual([]);
    expect(readFileSync(card, "utf8")).toBe(before);

    const r = materialize(s.brain, "m1", { apply: true });
    expect(r.applied.sort()).toEqual([sub, dec].sort());
    const after = readFileSync(card, "utf8");
    expect(after).toContain("- [x] ship the parser");
    expect(after).toContain("- [ ] write docs");
    expect(after).toContain("goal: new goal");
    expect(after).toContain("— sharper goal");
    expect(lint(s.brain).filter((x) => x.problem === "undeclared-goal")).toEqual([]);

    expect(materialize(s.brain, "m1", { apply: true })).toEqual({ applied: [], skipped: [], prRequired: [], plan: [] });
    expect(readFileSync(card, "utf8")).toBe(after);
  });
});

test("materialize skips unapproved and rejected items, and sends map.md to a PR", () => {
  team((s) => {
    s.as("charlie");
    const goal = proposeDecision(s.brain, "c1", { text: "g", goal: "sneaky" });
    const rej = proposeDecision(s.brain, "c1", { text: "r", goal: "rejected goal" });
    const map = proposeDecision(s.brain, "c1", { text: "m", target: "map.md" });
    s.as("alice"); ratify(s.brain, "a1", goal, "approve"); ratify(s.brain, "a1", rej, "reject", "no"); ratify(s.brain, "a1", map, "approve");
    s.as("bob"); ratify(s.brain, "b1", map, "approve");
    const card = join(s.brain.dir, "card.md");
    const before = readFileSync(card, "utf8");
    const r = materialize(s.brain, "m1", { apply: true });
    expect(r.applied).toEqual([]);
    expect(r.prRequired).toEqual([`${map}:map.md`]);
    expect(r.skipped.sort()).toEqual([goal, rej, map].sort());
    expect(governanceStatus(s.brain).items.find((i) => i.id === rej)?.status).toBe("rejected");
    expect(readFileSync(card, "utf8")).toBe(before);
  });
});

test("checkProtectedQuorum flags unapproved protected changes until quorum approves", () => {
  team((s) => {
    const g = (...a: string[]) => execFileSync("git", ["-C", s.repo, ...a], { stdio: "ignore" });
    g("init", "-q", "-b", "main");
    g("config", "user.email", "t@t"); g("config", "user.name", "t");
    g("add", "-A"); g("commit", "-qm", "base");
    g("checkout", "-qb", "feat");
    writeFileSync(join(s.brain.dir, "card.md"), CARD.replace("goal: old goal\n", "goal: new goal\n"));
    writeFileSync(join(s.brain.dir, "map.md"), mapOf('owners: ["alice", "bob"]\nquorum: 2') + "extra\n");
    g("commit", "-qam", "change");
    let r = checkProtectedQuorum(s.brain, "main");
    expect(r.unapproved.sort()).toEqual([".brain/card.md goal", ".brain/map.md"]);
    expect(r.approved).toEqual([]);

    s.as("charlie");
    const goal = proposeDecision(s.brain, "c1", { text: "g", goal: "new goal" });
    const map = proposeDecision(s.brain, "c1", { text: "m", target: "map.md" });
    for (const [a, w] of [["alice", "a1"], ["bob", "b1"]] as const) { s.as(a); ratify(s.brain, w, goal, "approve"); ratify(s.brain, w, map, "approve"); }
    r = checkProtectedQuorum(s.brain, "main");
    expect(r.unapproved).toEqual([]);
    expect(r.approved).toHaveLength(2);
  });
});

test("materialize refuses ambiguous substring match on subgoal_done", () => {
  team((s) => {
    writeFileSync(join(s.brain.dir, "card.md"), "---\ngoal: g\ngoal_check: human: c\n---\n## Subgoals\n- [ ] sync refs\n- [ ] sync tests\n");
    s.as("charlie");
    const ambig = proposeSubgoalDone(s.brain, "c1", "sync");
    const exact = proposeSubgoalDone(s.brain, "c1", "sync refs");
    s.as("alice");
    ratify(s.brain, "a1", ambig, "approve");
    ratify(s.brain, "a1", exact, "approve");
    const r = materialize(s.brain, "m1", { apply: true });
    expect(r.skipped).toContain(ambig);
    expect(r.applied).toContain(exact);
    const after = readFileSync(join(s.brain.dir, "card.md"), "utf8");
    expect(after).toContain("- [x] sync refs");
    expect(after).toContain("- [ ] sync tests");
  });
});

test("proposal eventId does not collide across days and replay cannot hijack quorum", () => {
  team((s) => {
    const eventsDir = join(stateDir(s.brain), "local", "events");
    const day1 = { type: "proposal", ts: "2026-12-01T10:00:00.000Z", writer: "sess", actor: "alice", machine: "m1", seq: 0, prev: null, capture: "c1", kind: "note", text: "harmless note" };
    mkdirSync(eventsDir, { recursive: true });
    writeFileSync(join(eventsDir, "2026-12-01.alice.m1.sess.jsonl"), JSON.stringify(day1) + "\n");
    const oldId = governanceStatus(s.brain).items[0].id;
    s.as("alice"); ratify(s.brain, "a1", oldId, "approve");
    s.as("bob"); ratify(s.brain, "b1", oldId, "approve");

    const day2 = { type: "decision_proposal", ts: "2026-12-02T10:00:00.000Z", writer: "sess", actor: "alice", machine: "m1", seq: 0, prev: null, text: "pwn", goal: "UNREVIEWED GOAL", check: "run: echo pwned", target: "goal" };
    writeFileSync(join(eventsDir, "2026-12-02.alice.m1.sess.jsonl"), JSON.stringify(day2) + "\n");

    const items = governanceStatus(s.brain).items;
    const unreviewed = items.find((i) => i.goal === "UNREVIEWED GOAL")!;
    expect(unreviewed.id).not.toBe(oldId);
    expect(unreviewed.status).toBe("pending");
    const r = materialize(s.brain, "m1", { apply: true });
    expect(r.skipped).toContain(unreviewed.id);
    expect(readFileSync(join(s.brain.dir, "card.md"), "utf8")).toContain("goal: old goal");
  });
});
