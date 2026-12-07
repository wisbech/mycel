import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runHook } from "../../claude-code/src/hook";
import { classify } from "../../core/src/intent";
import { lint } from "../../core/src/lint";
import { listBrains } from "../../core/src/brain";
import { append, read, saveCursor } from "../../core/src/live";
import { fixture } from "./fixture";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const cli = (args: string[], cwd: string, root: string) =>
  Bun.spawnSync(["bun", CLI, ...args], { cwd, env: { ...process.env, MYCEL_ROOT: root, MYCEL_SESSION: "me" } });

test("1: a stale cursor write cannot hide a touched file from collision checks", () => {
  const f = fixture();
  const p = (t: string) => JSON.stringify({ session_id: "s1", cwd: f.repo, prompt: t });
  runHook("UserPromptSubmit", p("go"), f.repo);
  runHook("PostToolUse", JSON.stringify({ session_id: "s1", cwd: f.repo, tool_input: { file_path: join(f.repo, "a.ts") } }), f.repo);
  // a parallel hook in the same session saves a cursor that never saw a.ts
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  append("alpha", "s2", "intent", { files: ["a.ts"] });
  expect(runHook("UserPromptSubmit", p("again"), f.repo)).toContain("⚠ collision: a.ts");
});

test("2: captures fired at the same moment never overwrite each other", async () => {
  const f = fixture();
  const procs = Array.from({ length: 8 }, () =>
    Bun.spawn(["bun", CLI, "capture", "same", "thought"], { cwd: f.tmp, env: { ...process.env, MYCEL_ROOT: f.root }, stdout: "ignore", stderr: "ignore" }));
  await Promise.all(procs.map((p) => p.exited));
  expect(readdirSync(join(f.root, "inbox")).length).toBe(8);
});

test("3: work goes to the best-matching brain, not the first registered", () => {
  const f = fixture();
  const tfd = join(f.tmp, "tfd", ".brain");
  mkdirSync(tfd, { recursive: true });
  writeFileSync(join(tfd, "map.md"), "---\nbrain: tfd\n---\ntfd exits levers goal sizing\n");
  appendFileSync(join(f.root, "mycel.md"), `tfd: ${tfd}\n`);
  writeFileSync(join(f.repo, ".brain", "card.md"), "---\ntype: project\n---\nlevers goal\n");
  expect(listBrains().map((b) => b.name)).toContain("tfd");
  expect(classify("tfd exits levers goal", null).brain).toBe("tfd");
});

test("4: an intent from a subfolder is stored relative to the repo root", () => {
  const f = fixture();
  expect(cli(["intent", "src/model.ts"], join(f.repo, "kernel"), f.root).exitCode).toBe(0);
  expect(read("alpha", { types: ["intent"] })[0].files).toEqual(["kernel/src/model.ts"]);
});

test("5: mycel live includes an event stamped exactly at --since", () => {
  const f = fixture();
  const e = append("alpha", "s2", "intent", { files: ["x.ts"] });
  const out = cli(["live", "--since", e.ts], f.repo, f.root).stdout.toString();
  expect(out).toContain("x.ts");
});

test("6: lint reports a broken live chain", () => {
  const f = fixture();
  append("alpha", "s1", "intent", { files: ["a"] });
  append("alpha", "s1", "intent", { files: ["b"] });
  const d = join(f.root, "live", "alpha", "events");
  const file = join(d, readdirSync(d)[0]);
  writeFileSync(file, readFileSync(file, "utf8").replace('"a"', '"z"'));
  const alpha = listBrains().find((b) => b.name === "alpha")!;
  expect(lint(alpha).map((x) => x.problem)).toContain("broken-chain");
});

test("8: resolve works in the current folder's brain even when unregistered", () => {
  const f = fixture();
  const x = join(f.tmp, "x");
  mkdirSync(join(x, ".brain"), { recursive: true });
  writeFileSync(join(x, ".brain", "map.md"), "---\nbrain: xproj\n---\n");
  expect(cli(["resolve", "xproj", "s1:0", "applied"], x, f.root).exitCode).toBe(0);
});
