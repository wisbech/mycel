// Distinctive-word routing, ties kept, the skill.
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { capture, route, suggestBrain } from "../../core/src/capture";
import { triageCounts } from "../../core/src/brief";
import { readFront } from "../../core/src/front";
import { fixture } from "./fixture";

test("one distinctive word outweighs words every brain shares, and words match whole", () => {
  const f = fixture();
  for (const [name, map] of [["busy", "work agents through outcome\n"], ["cap", "work agents through andel\n"]]) {
    const d = join(f.tmp, name, ".brain");
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, "map.md"), `---\nbrain: ${name}\n---\n${map}`);
    writeFileSync(join(f.root, "mycel.md"), readFileSync(join(f.root, "mycel.md"), "utf8") + `${name}: ${d}\n`);
  }
  // "come" sits inside "outcome" but is not a word there.
  expect(suggestBrain(["work", "agents", "through", "come", "andel"]).name).toBe("cap");
});

test("a tie keeps both candidates, and triage counts it as unrouted in each", () => {
  const f = fixture();
  const other = join(f.tmp, "other", ".brain");
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, "map.md"), "---\nbrain: gamma\n---\nkernel/: sizing levers\n");
  writeFileSync(join(f.root, "mycel.md"), readFileSync(join(f.root, "mycel.md"), "utf8") + `gamma: ${other}\n`);
  expect(suggestBrain(["sizing"]).name).toBe("alpha|gamma");
  const c = capture("sizing levers again", { writer: "s" });
  expect(c.suggested).toBe("alpha|gamma");
  expect(triageCounts("alpha").unrouted).toBe(1);
  expect(triageCounts("gamma").unrouted).toBe(1);
  route(c.id, "gamma", "s");
});

test("the skill and the AGENTS.md snippet come from one source", () => {
  const core = join(import.meta.dir, "..");
  const skill = readFront(readFileSync(join(core, "skills", "mycel", "SKILL.md"), "utf8"));
  expect(skill.meta.name).toBe("mycel");
  expect(String(skill.meta.description).length).toBeGreaterThan(20);
  expect(skill.body.trim()).toBe(readFileSync(join(core, "adapters", "AGENTS.snippet.md"), "utf8").trim());
});
