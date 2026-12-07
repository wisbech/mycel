import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runHook } from "../../claude-code/src/hook";
import { append } from "../../core/src/live";
import { next } from "../../core/src/next";
import { fixture } from "./fixture";

function setup(goalCheck = "human: owner marks it") {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "card.md"), `---\ntype: project\nstatus: active\ngoal: ship\ngoal_check: ${goalCheck}\n---\n## Subgoals\n- [ ] one\n`);
  return f;
}

const transcript = (dir: string, tokens: number) => {
  const p = join(dir, "t.jsonl");
  writeFileSync(p, JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 10, cache_read_input_tokens: tokens, cache_creation_input_tokens: 0 } } }) + "\n");
  return p;
};

test("seed: a git repo, or below a configured root a folder of docs too; never home or temp", () => {
  const f = setup();
  const git = join(f.tmp, "g");
  mkdirSync(join(git, ".git"), { recursive: true });
  expect(next(git).move).toBe("seed");
  const docs = join(f.tmp, "d");
  mkdirSync(docs);
  for (const n of ["a.md", "b.txt", "c.pdf"]) writeFileSync(join(docs, n), "");
  expect(next(docs).move).toBe("work"); // no roots: loose notes are not a project
  process.env.MYCEL_ROOTS = `${f.tmp}/elsewhere, ${f.tmp}`;
  try {
    expect(next(docs).move).toBe("seed");
    expect(next(f.tmp).move).not.toBe("seed"); // a root itself is not a project
    process.env.MYCEL_ROOTS = join(f.tmp, "d-other"); // prefix of no path segment: /d is not below /d-other
    expect(next(git).move).toBe("work");
  } finally { process.env.MYCEL_ROOTS = ""; }
  // home is never seeded, even with a .git (a child process, as homedir() is cached)
  const asHome = Bun.spawnSync(["bun", join(import.meta.dir, "..", "src", "cli.ts"), "next"], { cwd: git, env: { ...process.env, HOME: git } });
  expect(asHome.stdout.toString()).not.toContain("seed");
  expect(next("/tmp").move).not.toBe("seed");
  const bare = join(f.tmp, "bare");
  mkdirSync(bare);
  expect(next(bare).move).toBe("work");
});
test("define: no card, or a card with no goal check", () => {
  expect(next(fixture().repo).move).toBe("define");
  expect(next(setup("none yet").repo).move).toBe("define");
});

test("triage: a pending proposal", () => {
  const f = setup();
  append("alpha", "s1", "proposal", { capture: "c", kind: "note", text: "x" });
  expect(next(f.repo)).toMatchObject({ move: "triage", command: "/mycel:triage" });
});

test("refresh: a map entry to a missing file, or an unmapped dir", () => {
  const f = setup();
  mkdirSync(join(f.repo, "docs"));
  expect(next(f.repo)).toMatchObject({ move: "refresh", reason: "map drift: unmapped docs/" });
});

test("handoff: the 40% rule — the last call passed 40% of the window", () => {
  const f = setup();
  // Default window is 200k, so handoff starts at 80k; --window overrides it.
  expect(next(f.repo, 81_000).move).toBe("handoff");
  expect(next(f.repo, 79_999).move).toBe("work");
  expect(next(f.repo, 90_000, 300_000).move).toBe("work"); // a bigger window moves the line
  expect(next(f.repo, 130_000, 300_000).move).toBe("handoff");
  expect(next(f.repo).move).toBe("work");
});

test("wrap: the latest goal-check decision says pass", () => {
  const f = setup();
  append("alpha", "s1", "decision", { text: "it works", goal_check: "pass" });
  expect(next(f.repo).move).toBe("wrap");
  append("alpha", "s1", "decision", { text: "regressed", goal_check: "fail" });
  expect(next(f.repo).move).toBe("work");
});

test("wrap: a goal or check change after the pass clears it", () => {
  const f = setup();
  append("alpha", "s1", "decision", { text: "it works", goal_check: "pass" });
  append("alpha", "s1", "decision", { text: "finer goal", check: "human: the owner uses the pane" });
  expect(next(f.repo).move).toBe("work");
});

test("three declines silence a move", () => {
  const f = fixture();
  for (let i = 0; i < 3; i++) append("alpha", "s1", "skip", { move: "define", dir: f.repo });
  expect(next(f.repo).move).toBe("work");
});

const prompt = (session: string, cwd: string, extra = {}) => JSON.stringify({ session_id: session, cwd, prompt: "go", ...extra });

test("the first-prompt brief ends with the next move", () => {
  const f = fixture();
  const out = runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  expect(out).toContain("## mycel brief: alpha");
  expect(out).toMatch(/## Next move\ndefine: .*\nDo this move now/);
});

test("an unseeded repo hears once, to seed it", () => {
  const f = fixture();
  const git = join(f.tmp, "g");
  mkdirSync(join(git, ".git"), { recursive: true });
  expect(runHook("UserPromptSubmit", prompt("s1", git), git)).toContain("seed: this folder has no brain yet");
  expect(runHook("UserPromptSubmit", prompt("s1", git), git)).toBe("");
});

test("later prompts nudge triage and handoff once each", () => {
  const f = setup();
  runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  append("alpha", "s2", "proposal", { capture: "c", kind: "note", text: "x" });
  const t = { transcript_path: transcript(f.tmp, 200_000) };
  const out = runHook("UserPromptSubmit", prompt("s1", f.repo, t), f.repo);
  expect(out).toContain("→ next move: triage");
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo, t), f.repo)).toContain("→ next move: handoff");
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo, t), f.repo)).not.toContain("next move");
});
