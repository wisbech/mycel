// Phase 2D: shared brains (docs/superpowers/specs/2026-10-27-mycel-phase2d-share.md).
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain } from "../../core/src/brain";
import { runHook } from "../../claude-code/src/hook";
import { lint } from "../../core/src/lint";
import { adapters, isShared, privateRefs, protectedChanges } from "../../core/src/share";
import { fixture } from "./fixture";

const SHARED_MAP = "---\nbrain: alpha\nshared: true\n---\nkernel/src/model.ts: levers\n";

/** The fixture's alpha brain, marked shared, with a notes folder. */
function shared() {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "map.md"), SHARED_MAP);
  mkdirSync(join(f.repo, ".brain", "notes"), { recursive: true });
  // a second, shared brain other brains may point at
  const pub = join(f.tmp, "pub", ".brain");
  mkdirSync(pub, { recursive: true });
  writeFileSync(join(pub, "map.md"), "---\nbrain: pub\nshared: true\n---\n");
  writeFileSync(join(pub, "a.md"), "");
  writeFileSync(join(f.root, "mycel.md"), `alpha: ${join(f.repo, ".brain")}\npub: ${pub}\n`);
  writeFileSync(join(f.root, "x.md"), "");
  return { ...f, brain: findBrain(f.repo)!, note: (n: string, t: string) => writeFileSync(join(f.repo, ".brain", "notes", n), t) };
}

test("shared: true in the map marks a brain shared; everything else is private", () => {
  const s = shared();
  expect(isShared(s.brain.dir)).toBe(true);
  expect(isShared(s.root)).toBe(false);
  expect(isShared(join(s.wt2, ".brain"))).toBe(false);
});

test("lint refuses a ref from a shared brain into a private one, known or not", () => {
  const s = shared();
  s.note("a.md", '---\ntype: pattern\nrefs: ["root:x", "secret:plan", "pub:a", "alpha:map", "map"]\n---\n');
  const found = lint(s.brain).filter((x) => x.problem === "private-ref").map((x) => x.detail).sort();
  expect(found).toEqual(["root:x", "secret:plan"]);
});

test("a private brain may link into a shared one", () => {
  const s = shared();
  writeFileSync(join(s.repo, ".brain", "map.md"), "---\nbrain: alpha\n---\nkernel/src/model.ts: levers\n");
  s.note("a.md", '---\ntype: pattern\nrefs: ["pub:a", "root:x"]\n---\n');
  expect(lint(s.brain).filter((x) => x.problem === "private-ref")).toEqual([]);
});

test("the PostToolUse hook blocks a private ref written into a shared brain", () => {
  const s = shared();
  const edit = (file: string) => JSON.stringify({ session_id: "s1", cwd: s.repo, tool_name: "Write", tool_input: { file_path: file } });
  const bad = join(s.repo, ".brain", "notes", "bad.md");
  writeFileSync(bad, '---\ntype: pattern\nrefs: ["root:x"]\n---\n');
  const out = JSON.parse(runHook("PostToolUse", edit(bad), s.repo));
  expect(out.decision).toBe("block");
  expect(out.reason).toContain("root:x");
  const ok = join(s.repo, ".brain", "notes", "ok.md");
  writeFileSync(ok, '---\ntype: pattern\nrefs: ["pub:a"]\n---\n');
  expect(runHook("PostToolUse", edit(ok), s.repo)).toBe("");
});

test("a shared brain's goal is declared by its committed goal trail, not this machine's log", () => {
  const s = shared();
  const card = (goal: string, trail: string) =>
    writeFileSync(join(s.repo, ".brain", "card.md"), `---\ntype: project\ngoal: ${goal}\ngoal_check: run: true\n---\n## Goal trail\n${trail}`);
  card("g2", "- 2026-10-01 goal: g1 · check: run: true — first\n- 2026-10-02 goal: g2 · check: run: true — finer, with a · dot — and a dash\n");
  expect(lint(s.brain).filter((x) => x.problem === "undeclared-goal")).toEqual([]);
  card("g3", "- 2026-10-01 goal: g2 · check: run: true — first\n");
  expect(lint(s.brain).filter((x) => x.problem === "undeclared-goal").map((x) => x.detail)).toEqual([expect.stringContaining("goal")]);
});

test("protected lists map, ontology and goal changes between a base and HEAD, not notes or subgoal ticks", () => {
  const s = shared();
  const g = (...a: string[]) => execFileSync("git", ["-C", s.repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a], { encoding: "utf8" });
  const card = (goal: string, tick: string) =>
    writeFileSync(join(s.repo, ".brain", "card.md"), `---\ntype: project\ngoal: ${goal}\ngoal_check: run: true\n---\n## Subgoals\n- [${tick}] one\n`);
  card("g1", " ");
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "base");
  const base = g("rev-parse", "HEAD").trim();
  card("g1", "x");
  s.note("n.md", "---\ntype: pattern\n---\n");
  g("add", "-A");
  g("commit", "-qm", "work");
  expect(protectedChanges(s.brain, base)).toEqual([]);
  card("g2", "x");
  writeFileSync(join(s.repo, ".brain", "map.md"), SHARED_MAP + "notes/: typed notes\n");
  writeFileSync(join(s.repo, ".brain", "ontology.md"), "# terms\n");
  g("add", "-A");
  g("commit", "-qm", "structure");
  expect(protectedChanges(s.brain, base).sort()).toEqual([".brain/card.md goal", ".brain/map.md", ".brain/ontology.md"]);
});

test("adapters write the snippet into AGENTS.md, CLAUDE.md and a Cursor rule, keeping the rest and rewriting in place", () => {
  const s = shared();
  writeFileSync(join(s.repo, "AGENTS.md"), "# house rules\nkeep me\n");
  adapters(s.repo, "## mycel\nv1\n");
  adapters(s.repo, "## mycel\nv2\n");
  const agents = readFileSync(join(s.repo, "AGENTS.md"), "utf8");
  expect(agents).toContain("keep me");
  expect(agents).toContain("v2");
  expect(agents).not.toContain("v1");
  expect(agents.match(/<!-- mycel -->/g)?.length).toBe(1);
  expect(readFileSync(join(s.repo, "CLAUDE.md"), "utf8")).toContain("v2");
  const rule = readFileSync(join(s.repo, ".cursor", "rules", "mycel.mdc"), "utf8");
  expect(rule.startsWith("---\n")).toBe(true);
  expect(rule).toContain("alwaysApply: true");
  expect(rule).toContain("v2");
});

test("privateRefs ignores an external https link; the Cursor rule points at .mycel/", () => {
  const s = shared();
  expect(privateRefs('---\ntype: pattern\nrefs: ["https://example.com/x", "root:x"]\n---\n', s.brain)).toEqual(["root:x"]);
  adapters(s.repo, "## mycel\n");
  expect(readFileSync(join(s.repo, ".cursor", "rules", "mycel.mdc"), "utf8")).toContain("description: mycel brain in .mycel/");
});

test("the plugin's opencode command and codex manifest stay in step with the package and snippet", () => {
  const here = join(import.meta.dir, "..", "..", "..");
  const pkg = JSON.parse(readFileSync(join(here, "packages", "codex", "package.json"), "utf8"));
  const codex = JSON.parse(readFileSync(join(here, "packages", "codex", ".codex-plugin", "plugin.json"), "utf8"));
  expect(codex.version).toBe(pkg.version);
  expect(codex.name).toBe("mycel");
  expect(existsSync(join(here, "packages", "opencode", ".opencode", "command", "mycel.md"))).toBe(true);
  expect(readFileSync(join(here, "packages", "opencode", ".opencode", "command", "mycel.md"), "utf8")).toContain("$ARGUMENTS");
  // the snippet carries the two 2D lines: a cold start without the CLI, and protected paths in a shared brain
  const snippet = readFileSync(join(here, "packages", "core", "adapters", "AGENTS.snippet.md"), "utf8");
  expect(snippet).toContain(".mycel/card.md");
  expect(snippet).toContain("shared: true");
});
