import { expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// Verbs pruned from the CLI must not come back in the docs, skills, adapters or Claude commands.
const PRUNED = /mycel (misread|stats|mount|chatfile|pane|context)\b/;
const DIRS = [
  join(import.meta.dir, "..", "flows"),
  join(import.meta.dir, "..", "skills"),
  join(import.meta.dir, "..", "adapters"),
  join(import.meta.dir, "..", "..", "claude-code", "commands"),
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

test("no pruned verb appears in flows, skills, adapters or claude-code commands", () => {
  const hits = DIRS.flatMap((d) => files(d))
    .flatMap((p) => readFileSync(p, "utf8").split("\n").filter((l) => PRUNED.test(l)).map((l) => `${p}: ${l.trim()}`));
  expect(hits).toEqual([]);
});
