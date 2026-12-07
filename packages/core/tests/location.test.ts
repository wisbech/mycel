// Brains where they live: .mycel (the default), .brain and ./mycel (older); plus link.
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { type Brain, findBrain, registerBrain } from "../../core/src/brain";
import { fixture } from "./fixture";

// A standalone repo (fixture() brings its own .brain, which would shadow a ./mycel test).
function project(brainDir: string): { cwd: string; brain: Brain } {
  const f = fixture();
  const repo = join(f.root, "..", `repo-${brainDir.replace(/\./g, "")}`);
  mkdirSync(repo, { recursive: true });
  const dir = join(repo, brainDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "map.md"), "---\nbrain: myco\n---\nsrc/: the work\n");
  writeFileSync(join(dir, "card.md"), "---\ntype: project\nname: myco\nstatus: active\ngoal: done means green\n---\n## Why\nstate over transcript\n");
  const cwd = mkdirSync(join(repo, "src"), { recursive: true });
  return { cwd, brain: findBrain(cwd)! };
}

describe("brain folders", () => {
  test(".brain still found", () => {
    expect(findBrain(project(".brain").cwd)?.name).toBe("myco");
  });
  test("./mycel found", () => {
    expect(findBrain(project("mycel").cwd)?.name).toBe("myco");
  });
  test(".mycel found, and wins over an older folder beside it", () => {
    const { cwd } = project(".brain");
    const dir = join(cwd, "..", ".mycel");
    mkdirSync(dir);
    writeFileSync(join(dir, "map.md"), "---\nbrain: fresh\n---\n");
    expect(findBrain(cwd)?.name).toBe("fresh");
  });
  test("registerBrain refuses a taken name and a mapless dir; link then works", () => {
    const f = fixture();
    const dir = join(f.repo, "mycel");
    mkdirSync(dir, { recursive: true });
    expect(() => registerBrain("myco", dir)).toThrow(); // no map.md yet
    writeFileSync(join(dir, "map.md"), "---\nbrain: myco\n---\n");
    registerBrain("myco-2", dir); // free name, now a brain
    expect(() => registerBrain("myco-2", dir)).toThrow(); // taken
  });
});
