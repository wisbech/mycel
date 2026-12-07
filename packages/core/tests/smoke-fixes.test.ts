import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBrain } from "../../core/src/brain";
import { keywords, liveSince, resolveKeywords } from "../../core/src/brief";
import { append } from "../../core/src/live";
import { fixture } from "./fixture";

test("comment lines in map.md are not entries", () => {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "map.md"), "---\nbrain: alpha\n---\n# alpha map — `path: what it is`\nkernel/src/model.ts: sizing levers\n");
  expect(resolveKeywords(findBrain(f.repo)!, ["path", "sizing"])).toEqual(["kernel/src/model.ts"]);
});

test("common short words are not keywords", () => {
  expect(keywords("the sizing and the children with only")).toEqual(["sizing", "children"]);
});

test("sibling feed carries intents and decisions, not per-turn next text, with short writer ids", () => {
  fixture();
  append("alpha", "d464532e-6102-4111-8b57-a7766b681855", "next", { text: "ok" });
  append("alpha", "d464532e-6102-4111-8b57-a7766b681855", "intent", { files: ["a.ts"] });
  const t = liveSince("alpha", "s1", "1970-01-01T00:00:00.000Z", [], new Date().toISOString()).text;
  expect(t).toBe("[intent] d464532e: a.ts");
});

test("the one door saves the raw words before asking, when it reads a capture or is unsure", () => {
  const f = fixture();
  const CLI = join(import.meta.dir, "..", "src", "cli.ts");
  const p = Bun.spawnSync(["bun", CLI, "-"], { cwd: f.repo, env: { ...process.env, MYCEL_ROOT: f.root }, stdin: Buffer.from("decided https://x.io maybe") });
  expect(p.exitCode).toBe(0);
  expect(readdirSync(join(f.root, "inbox")).length).toBe(1);
  expect(p.stdout.toString()).toContain("Saved raw as");
});

test("the one door does not save plain work", () => {
  const f = fixture();
  const CLI = join(import.meta.dir, "..", "src", "cli.ts");
  Bun.spawnSync(["bun", CLI, "alpha", "sizing", "children"], { cwd: f.repo, env: { ...process.env, MYCEL_ROOT: f.root } });
  let n = 0;
  try { n = readdirSync(join(f.root, "inbox")).length; } catch {}
  expect(n).toBe(0);
});
