import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain } from "../../core/src/brain";
import { lint } from "../../core/src/lint";
import { fixture } from "./fixture";

function setup() {
  const f = fixture();
  mkdirSync(join(f.repo, ".brain", "notes"), { recursive: true });
  return { ...f, brain: findBrain(f.repo)!, note: (n: string, t: string) => writeFileSync(join(f.repo, ".brain", "notes", n), t) };
}

test("a clean brain has no findings", () => {
  const s = setup();
  s.note("a.md", '---\ntype: pattern\nrefs: ["alpha:map"]\n---\n');
  expect(lint(s.brain)).toEqual([]);
});

test("broken ref and missing type are found", () => {
  const s = setup();
  s.note("a.md", '---\ntype: pattern\nrefs: ["alpha:missing"]\n---\n');
  s.note("b.md", "no frontmatter");
  expect(lint(s.brain).map((x) => x.problem).sort()).toEqual(["broken-ref", "missing-type"]);
});

test("an external https ref is not a broken or private ref, even from a shared brain", () => {
  const s = setup();
  s.note("a.md", '---\ntype: pattern\nrefs: ["https://example.com/x"]\n---\n');
  expect(lint(s.brain).filter((x) => x.problem === "broken-ref")).toEqual([]);
  writeFileSync(join(s.repo, ".brain", "map.md"), "---\nbrain: alpha\nshared: true\n---\nkernel/: x\n");
  expect(lint(s.brain).filter((x) => x.problem === "private-ref")).toEqual([]);
});

test("an oversized map is flagged", () => {
  const s = setup();
  writeFileSync(join(s.repo, ".brain", "map.md"), "---\nbrain: alpha\n---\nkernel/: " + "x".repeat(9000));
  expect(lint(s.brain).map((x) => x.problem)).toEqual(["map-over-budget"]);
});

test("a project map without its brain name is flagged", () => {
  const s = setup();
  writeFileSync(join(s.repo, ".brain", "map.md"), "kernel/: the kernel\n");
  expect(lint(s.brain).map((x) => x.problem)).toContain("missing-name");
});

test("a project map named with name: instead of brain: is accepted", () => {
  const s = setup();
  writeFileSync(join(s.repo, ".brain", "map.md"), "---\nname: alpha\n---\nkernel/: the kernel\n");
  expect(lint(s.brain).filter((x) => x.problem === "missing-name")).toEqual([]);
});

test("mycel.md is an untyped brain file, like brains.md", () => {
  const s = setup();
  writeFileSync(join(s.repo, ".brain", "mycel.md"), "no frontmatter");
  expect(lint(s.brain).filter((x) => x.problem === "missing-type")).toEqual([]);
});

test("an executable file in the brain is flagged", () => {
  const s = setup();
  const evil = join(s.repo, ".brain", "evil.sh");
  writeFileSync(evil, "#!/bin/sh\n");
  chmodSync(evil, 0o755);
  expect(lint(s.brain)).toContainEqual({ file: "evil.sh", problem: "executable-file", detail: "tracked brain files must not be executable" });
});

test("build output dirs such as dist/ do not trigger map-drift", () => {
  const s = setup();
  mkdirSync(join(s.repo, "dist"), { recursive: true });
  expect(lint(s.brain).filter((x) => x.problem === "map-drift")).toEqual([]);
});

test("a gitignored top-level dir does not trigger map-drift; an unignored one still does", () => {
  const s = setup();
  execFileSync("git", ["init", "-q"], { cwd: s.repo });
  writeFileSync(join(s.repo, ".gitignore"), "custom-build/\n");
  mkdirSync(join(s.repo, "custom-build"), { recursive: true });
  mkdirSync(join(s.repo, "other-dir"), { recursive: true });
  const drift = lint(s.brain).filter((x) => x.problem === "map-drift").map((x) => x.detail);
  expect(drift).toEqual(["unmapped other-dir/"]);
});
