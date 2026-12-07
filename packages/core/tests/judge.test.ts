import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBrain } from "../../core/src/brain";
import { parseCheck } from "../../core/src/judge";
import { lint } from "../../core/src/lint";
import { next } from "../../core/src/next";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");

/** A git repo with a project brain whose card has the given check, committed. */
function env(check: string, subgoals = "- [ ] one\n") {
  const tmp = mkdtempSync(join(tmpdir(), "mycel-judge-"));
  const root = join(tmp, "root");
  const repo = join(tmp, "repo");
  const run = (args: string[]) => {
    const p = Bun.spawnSync(["bun", CLI, ...args], { cwd: repo, env: { ...process.env, MYCEL_ROOT: root, HOME: tmp } });
    const out = p.stdout.toString();
    return { code: p.exitCode, out, err: p.stderr.toString(), json: JSON.parse(out.trim().split("\n").pop()!) };
  };
  execFileSync("mkdir", ["-p", repo]);
  run(["init", "root"]);
  run(["init", "project", "p", "--dir", repo]);
  const card = join(repo, ".mycel", "card.md"); // init project lives at .mycel
  writeFileSync(card, `---\ntype: project\nstatus: active\ngoal: g\ngoal_check: ${check}\n---\n## Subgoals\n${subgoals}`);
  const g = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" });
  g("init", "-q");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init", "--allow-empty");
  g("add", "-A");
  g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "brain");
  process.env.MYCEL_ROOT = root;
  return { tmp, repo, card, run };
}

test("a goal check is run: or human:, anything else sends you to define", () => {
  expect(parseCheck("run: bun test")).toEqual({ kind: "run", text: "bun test" });
  expect(parseCheck("human: owner likes it")).toMatchObject({ kind: "human" });
  expect(parseCheck("tests pass")).toBeNull();
  expect(next(env("tests pass").repo).move).toBe("define");
  expect(next(env("run: true").repo).move).not.toBe("define");
});

test("judge runs on HEAD in a throwaway worktree, records the verdict, and gates ratification", () => {
  const e = env("run: test -f committed.txt");
  writeFileSync(join(e.repo, "committed.txt"), ""); // uncommitted: must not count
  expect(e.run(["decision", "--goal-check", "pass", "looks", "done"]).code).toBe(1);
  const fail = e.run(["judge"]);
  expect(fail.code).toBe(1);
  expect(fail.json).toMatchObject({ pass: false });
  expect(e.run(["decision", "--goal-check", "pass", "looks", "done"]).code).toBe(1);
  execFileSync("git", ["-C", e.repo, "add", "committed.txt"]);
  execFileSync("git", ["-C", e.repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "c"]);
  expect(e.run(["judge"]).code).toBe(0);
  expect(next(e.repo)).toMatchObject({ move: "wrap", reason: expect.stringContaining("ratifies") });
  expect(e.run(["decision", "--goal-check", "pass", "owner", "ratified"]).code).toBe(0);
  expect(readdirSync(join(e.tmp, ".cache", "mycel", "p"))).toEqual([]);
  expect(execFileSync("git", ["-C", e.repo, "worktree", "list"], { encoding: "utf8" }).trim().split("\n")).toHaveLength(1);
});

test("a human check only reports", () => {
  const e = env("human: the owner reads it");
  const r = e.run(["judge"]);
  expect(r.code).toBe(0);
  expect(r.out).toContain("ask the owner");
});

test("goal changes go through a decision: card, trail, event; lint flags undeclared ones", () => {
  const e = env("human: c");
  const brain = () => findBrain(e.repo)!;
  expect(lint(brain()).filter((f) => f.problem === "undeclared-goal").map((f) => f.detail.split(" ")[0])).toEqual(["goal", "goal_check"]);
  expect(e.run(["decision", "--check", "vague prose", "why"]).code).toBe(1);
  expect(e.run(["decision", "--goal", "g", "--check", "run: true", "first", "check"]).code).toBe(0);
  expect(e.run(["decision", "--check", "run: bun test", "finer"]).code).toBe(0);
  const card = readFileSync(e.card, "utf8");
  expect(card).toContain("goal_check: run: bun test");
  expect(card).toMatch(/## Goal trail\n- \d{4}-\d\d-\d\d goal: g · check: run: true — first check\n- .* check: run: bun test — finer\n/);
  expect(lint(brain()).filter((f) => f.problem === "undeclared-goal")).toEqual([]);
  writeFileSync(e.card, card.replace("run: bun test", "run: false"));
  expect(lint(brain()).map((f) => f.problem)).toContain("undeclared-goal");
});

test("next ticks subgoals whose verify: command passes", () => {
  const e = env("human: c", "- [ ] ok verify: `true`\n- [ ] no verify: `false`\n- [ ] plain\n");
  expect(e.run(["next"]).out).toContain("verified: ok");
  const card = readFileSync(e.card, "utf8");
  expect(card).toContain("- [x] ok verify: `true`");
  expect(card).toContain("- [ ] no verify: `false`");
});

test("coldstart --min passes on the latest recorded score", () => {
  const e = env("human: c");
  expect(e.run(["coldstart", "--min", "5"]).code).toBe(1);
  e.run(["coldstart", "--record", "5"]);
  expect(e.run(["coldstart", "--min", "5"]).code).toBe(0);
});

test("coldstart --brain --at-head counts only scores taken at that brain's HEAD", () => {
  const e = env("human: c");
  expect(e.run(["coldstart", "--record", "5"]).code).toBe(0);
  expect(e.run(["coldstart", "--brain", "p", "--min", "5", "--at-head"]).code).toBe(0);
  execFileSync("git", ["-C", e.repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "later", "--allow-empty"]);
  expect(e.run(["coldstart", "--brain", "p", "--min", "5", "--at-head"]).code).toBe(1);
  expect(e.run(["coldstart", "--brain", "p", "--min", "5"]).code).toBe(0);
  expect(e.run(["coldstart", "--brain", "nope", "--min", "5"]).code).toBe(1);
});

test("a goal carries several levers: judge runs each run: lever on HEAD, the brief shows its verdict, only the goal check gates", () => {
  const e = env("human: a fresh reader gets it");
  const { readFront, writeFront } = require("../../core/src/front");
  const { meta, body } = readFront(readFileSync(e.card, "utf8"));
  writeFileSync(e.card, writeFront(meta, `${body}## Levers\n- structure: sections in place, check: \`run: true\`\n- idea lab: check: \`run: false\`\n- fresh reader: check: \`human: owner reads it cold\`\n- tokens per call (\`mycel stats\`): baseline 291k\n`));
  execFileSync("git", ["-C", e.repo, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qam", "levers"]);
  const v = e.run(["judge"]);
  expect(v.code).toBe(0); // human goal check: levers never fail the judge
  expect(v.out).toContain("lever structure: PASS");
  expect(v.out).toContain("lever idea lab: FAIL");
  expect(v.out).toContain("lever fresh reader: human");
  const brief = Bun.spawnSync(["bun", CLI, "brief"], { cwd: e.repo, env: { ...process.env, MYCEL_ROOT: join(e.tmp, "root"), HOME: e.tmp } }).stdout.toString();
  expect(brief).toMatch(/- structure: .*\(PASS at \w{8}\)/);
  expect(brief).toMatch(/- idea lab: .*\(FAIL at \w{8}\)/);
  expect(brief).toContain("- tokens per call (`mycel stats`): baseline 291k\n");
  expect(next(e.repo).move).not.toBe("wrap"); // a lever pass is not a goal pass
});
