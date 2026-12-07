import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHook } from "../../claude-code/src/hook";
import { append, read } from "../../core/src/live";
import { fixture } from "../../core/tests/fixture";

const prompt = (session: string, cwd: string, text = "sizing") =>
  JSON.stringify({ session_id: session, cwd, prompt: text, hook_event_name: "UserPromptSubmit" });
const edit = (session: string, cwd: string, file: string) =>
  JSON.stringify({ session_id: session, cwd, tool_name: "Edit", tool_input: { file_path: file } });

test("first prompt in a brain injects the brief", () => {
  const f = fixture();
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo)).toContain("## mycel brief: alpha");
});

test("later prompts carry sibling activity only", () => {
  const f = fixture();
  runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  append("alpha", "s2", "intent", { files: ["kernel/src/model.ts"] });
  const out = runHook("UserPromptSubmit", prompt("s1", f.repo, "next"), f.repo);
  expect(out).toContain("model.ts");
  expect(out).not.toContain("## mycel brief");
});

test("an edit records intent once, relative to the repo root", () => {
  const f = fixture();
  runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  runHook("PostToolUse", edit("s1", f.repo, join(f.repo, "kernel", "src", "model.ts")), f.repo);
  runHook("PostToolUse", edit("s1", f.repo, join(f.repo, "kernel", "src", "model.ts")), f.repo);
  const intents = read("alpha", { types: ["intent"] });
  expect(intents.length).toBe(1);
  expect(intents[0].files).toEqual(["kernel/src/model.ts"]);
});

test("both sessions get warned when they touch the same file", () => {
  const f = fixture();
  for (const s of ["s1", "s2"]) runHook("UserPromptSubmit", prompt(s, f.repo), f.repo);
  runHook("PostToolUse", edit("s1", f.repo, join(f.repo, "a.ts")), f.repo);
  runHook("PostToolUse", edit("s2", f.wt2, join(f.wt2, "a.ts")), f.wt2);
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo, "go"), f.repo)).toContain("⚠ collision: a.ts");
  expect(runHook("UserPromptSubmit", prompt("s2", f.wt2, "go"), f.wt2)).toContain("⚠ collision: a.ts");
  expect(runHook("UserPromptSubmit", prompt("s2", f.wt2, "again"), f.wt2)).not.toContain("⚠ collision");
});

test("garbage stdin is silent and logged", () => {
  const f = fixture();
  expect(runHook("UserPromptSubmit", "not json", f.repo)).toBe("");
  expect(readFileSync(join(f.root, "live", ".errors.log"), "utf8").trim().split("\n").length).toBe(1);
});

test("outside any brain the hooks stay silent", () => {
  fixture();
  const out = mkdtempSync(join(tmpdir(), "mycel-nobrain-"));
  expect(runHook("UserPromptSubmit", prompt("s1", out), out)).toBe("");
  expect(runHook("Stop", JSON.stringify({ session_id: "s1", cwd: out }), out)).toBe("");
});

test("stop records the next step from the transcript", () => {
  const f = fixture();
  const t = join(f.tmp, "t.jsonl");
  writeFileSync(t, JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Next: pilot" }] } }) + "\n");
  runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  runHook("Stop", JSON.stringify({ session_id: "s1", cwd: f.repo, transcript_path: t }), f.repo);
  expect(read("alpha", { types: ["next"] }).map((e) => e.text)).toEqual(["Next: pilot"]);
  expect(existsSync(join(f.root, "live", ".errors.log"))).toBe(false);
});

test("an event in the same millisecond as the cursor is not lost, and shown once", () => {
  const f = fixture();
  runHook("UserPromptSubmit", prompt("s1", f.repo), f.repo);
  const c = JSON.parse(readFileSync(join(f.root, "live", ".cursors", "s1.json"), "utf8"));
  const seg = join(f.root, "live", "alpha", "events", `${c.ts.slice(0, 10)}.s2.jsonl`);
  require("node:fs").mkdirSync(join(f.root, "live", "alpha", "events"), { recursive: true });
  writeFileSync(seg, JSON.stringify({ type: "intent", ts: c.ts, writer: "s2", seq: 0, prev: null, files: ["same-ms.ts"] }) + "\n");
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo, "go"), f.repo)).toContain("same-ms.ts");
  expect(runHook("UserPromptSubmit", prompt("s1", f.repo, "go"), f.repo)).not.toContain("same-ms.ts");
});
