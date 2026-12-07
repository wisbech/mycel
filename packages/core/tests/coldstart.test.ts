import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkColdStart } from "../src/coldstart";
import { fixture } from "./fixture";

const COMPLETE = `---
type: card
status: active
goal: ship the thing
goal_check: run: bun test
---
## Why
We need it. Start here: README.md

## Boundaries
- Keep it small.

## Subgoals
- [x] first
- [ ] second

## Next step
do the second
`;

test("a complete card passes all 6 cold-start checks", () => {
  const f = fixture();
  mkdirSync(join(f.repo, ".brain"), { recursive: true });
  writeFileSync(join(f.repo, ".brain", "card.md"), COMPLETE);
  writeFileSync(join(f.repo, ".brain", "map.md"), "---\nbrain: alpha\n---\nkernel/: x\n");
  const r = checkColdStart({ name: "alpha", dir: join(f.repo, ".brain"), isRoot: false });
  expect([r.score, r.total, r.ok]).toEqual([6, 6, true]);
});

test("a bare card fails the cold-start checks", () => {
  const f = fixture();
  mkdirSync(join(f.repo, ".brain"), { recursive: true });
  writeFileSync(join(f.repo, ".brain", "card.md"), "---\ntype: card\n---\n");
  const r = checkColdStart({ name: "alpha", dir: join(f.repo, ".brain"), isRoot: false });
  expect(r.ok).toBe(false);
  expect(r.score).toBeLessThan(5);
  expect(r.checks.find((c) => c.id === "start-here")!.pass).toBe(false);
});

test("the repo's own .mycel brain is cold-start ok", () => {
  fixture();
  const dir = join(import.meta.dir, "..", "..", "..", ".mycel");
  const r = checkColdStart({ name: "mycel", dir, isRoot: false });
  expect(r.ok).toBe(true);
});
