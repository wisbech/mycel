import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { findBrain, listBrains, registerBrain, resolveRef, setting } from "../../core/src/brain";
import { fixture } from "./fixture";

test("findBrain walks up to the nearest .brain/map.md", () => {
  const f = fixture();
  expect(findBrain(join(f.repo, "kernel", "src"))?.name).toBe("alpha");
});

test("a sibling worktree with the same brain name resolves to the same brain", () => {
  const f = fixture();
  expect(findBrain(f.wt2)?.name).toBe("alpha");
});

test("findBrain outside any brain and outside the root is null", () => {
  fixture();
  expect(findBrain("/tmp")).toBeNull();
});

test("resolveRef finds <path>.md in the named brain, or null", () => {
  const f = fixture();
  const root = listBrains().find((b) => b.isRoot)!;
  expect(resolveRef("alpha:card", root)).toBeNull();
  writeFileSync(join(f.repo, ".brain", "card.md"), "---\ntype: project\n---\n");
  expect(resolveRef("alpha:card", root)).toBe(join(f.repo, ".brain", "card.md"));
});

test("listBrains skips registry lines whose dir has no map.md", () => {
  fixture();
  expect(listBrains().map((b) => b.name).sort()).toEqual(["alpha", "root"]);
});

test("a ref into a project brain also resolves against its repo root", () => {
  const f = fixture();
  const root = listBrains().find((b) => b.isRoot)!;
  writeFileSync(join(f.repo, "kernel", "src", "seats.ts"), "");
  expect(resolveRef("alpha:kernel/src/seats.ts", root)).toBe(join(f.repo, "kernel", "src", "seats.ts"));
  expect(resolveRef("root:../../etc/passwd", root)).toBeNull();
});

test("setting: key: value lines from the config file, ~ expanded, absent is undefined", () => {
  const f = fixture();
  const file = join(f.tmp, "config");
  expect(setting("root", file)).toBeUndefined();
  writeFileSync(file, "root: ~/brains\nknowledge:\n");
  expect(setting("root", file)).toBe(join(homedir(), "brains"));
  expect(setting("knowledge", file)).toBeUndefined();
});

const brainAt = (dir: string, front: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "map.md"), `---\n${front}\n---\n`);
  return dir;
};

test("registrations are written to mycel.md; brains.md is still read, mycel.md wins a name", () => {
  const f = fixture();
  const old = brainAt(join(f.tmp, "old", ".mycel"), "name: old");
  const legacy = `old: ${old}\nalpha: ${old}\n`;
  writeFileSync(join(f.root, "brains.md"), legacy);
  registerBrain("fresh", brainAt(join(f.tmp, "fresh", ".mycel"), "name: fresh"));
  expect(readFileSync(join(f.root, "mycel.md"), "utf8")).toContain("fresh: ");
  expect(readFileSync(join(f.root, "brains.md"), "utf8")).toBe(legacy);
  expect(listBrains().map((b) => b.name)).toEqual(["root", "alpha", "fresh", "old"]);
  expect(listBrains().find((b) => b.name === "alpha")!.dir).toBe(join(f.repo, ".brain"));
  expect(() => registerBrain("old", old)).toThrow(/already registered/);
});

test("the brain's name comes from name:, falling back to brain:", () => {
  const f = fixture();
  brainAt(join(f.tmp, "n", ".mycel"), "name: new\nbrain: stale");
  brainAt(join(f.tmp, "b", ".mycel"), "brain: legacy");
  expect(findBrain(join(f.tmp, "n"))?.name).toBe("new");
  expect(findBrain(join(f.tmp, "b"))?.name).toBe("legacy");
});

test("a self-ref resolves in this checkout, not in the registered one of the same name", () => {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "card.md"), "");
  writeFileSync(join(f.wt2, ".brain", "card.md"), "");
  const wt = findBrain(f.wt2)!;
  expect(resolveRef("alpha:card", wt)).toBe(join(f.wt2, ".brain", "card.md"));
});

test('MYCEL_ROOT="" disables the config file root and never reads the cwd as a root', () => {
  const f = fixture();
  mkdirSync(join(f.tmp, ".config", "mycel"), { recursive: true });
  writeFileSync(join(f.tmp, ".config", "mycel", "config"), `root: ${f.root}\n`);
  writeFileSync(join(f.tmp, "map.md"), "stray");
  writeFileSync(join(f.tmp, "mycel.md"), `alpha: ${join(f.repo, ".brain")}\n`);
  const src = join(import.meta.dir, "../src/brain.ts");
  const run = (env: Record<string, string | undefined>) => JSON.parse(Bun.spawnSync(
    ["bun", "-e", `import * as b from ${JSON.stringify(src)}; console.log(JSON.stringify([b.rootDir(), b.hasPersonalRoot(), b.listBrains().length]))`],
    { cwd: f.tmp, env: { ...process.env, HOME: f.tmp, ...env } }).stdout.toString());
  expect(run({ MYCEL_ROOT: undefined })).toEqual([f.root, true, 2]);
  expect(run({ MYCEL_ROOT: "" })).toEqual(["", false, 0]);
});
