import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findBrain } from "../../core/src/brain";
import { BRIEF_CHARS, buildBrief, keywords, resolveKeywords } from "../../core/src/brief";
import { append, eventId } from "../../core/src/live";
import { fixture } from "./fixture";

const card = (body = "") =>
  `---\ntype: project\nname: alpha\nstatus: active\ngoal: grow cheap levers\ngoal_check: bun test\n---\n## Boundaries\nkernel only\n## Subgoals\n- [x] closed one\n- [ ] open one\n## Levers\n- lines: wc -l (threshold 3)\n${body}`;

function setup() {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "card.md"), card());
  return { ...f, brain: findBrain(f.repo)! };
}

test("brief has goal, open subgoals under Open and closed ones under Done", () => {
  const { brain } = setup();
  const b = buildBrief(brain, "sizing", "s1");
  expect(b).toContain("## mycel brief: alpha");
  expect(b).toContain("grow cheap levers");
  expect(b).toMatch(/## Open subgoals\n- \[ \] open one\n\n/);
  expect(b).toMatch(/## Done\n- \[x\] closed one\n/);
});

test("Done names every wrapped project", () => {
  const f = setup();
  const other = join(f.tmp, "other", ".brain");
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, "map.md"), "---\nbrain: other\n---\n");
  writeFileSync(join(other, "card.md"), "---\ntype: project\nstatus: done\n---\n");
  writeFileSync(join(f.root, "mycel.md"), `alpha: ${join(f.repo, ".brain")}\nother: ${other}\n`);
  expect(buildBrief(f.brain, "", "s1")).toContain("other projects done: other");
});

test("pending proposals show until resolved", () => {
  const { brain } = setup();
  const p = append("alpha", "s2", "proposal", { capture: "c1", kind: "subgoal", text: "try contrast" });
  expect(buildBrief(brain, "", "s1")).toContain("try contrast");
  append("alpha", "s1", "resolved", { proposal: eventId(p), outcome: "applied" });
  expect(buildBrief(brain, "", "s1")).not.toContain("try contrast");
});

test("sibling activity shows other writers only", () => {
  const { brain } = setup();
  append("alpha", "s2", "intent", { files: ["kernel/src/model.ts"] });
  append("alpha", "s1", "intent", { files: ["mine.ts"] });
  const b = buildBrief(brain, "", "s1");
  expect(b).toContain("model.ts");
  expect(b).not.toContain("mine.ts");
});

test("keywords resolve to map entries", () => {
  const { brain } = setup();
  expect(buildBrief(brain, "sizing children", "s1")).toContain("kernel/src/model.ts");
});

test("huge card is truncated to the budget", () => {
  const f = setup();
  writeFileSync(join(f.repo, ".brain", "card.md"), card("x".repeat(50000)));
  const b = buildBrief(f.brain, "", "s1");
  expect(b.length).toBeLessThanOrEqual(BRIEF_CHARS);
  expect(b.endsWith("…[truncated]")).toBe(true);
});

test("keywords are literal, lowercased, capped at 20", () => {
  const k = keywords("Sizing (children) [x]* " + "word ".repeat(100));
  expect(k).toContain("sizing");
  expect(k).toContain("children");
  expect(k.length).toBeLessThanOrEqual(20);
});

test("no brain gives the root brief", () => {
  setup();
  expect(buildBrief(null, "x", "s1").startsWith("## mycel brief: root")).toBe(true);
});

test("the brief carries the card's why, right after the goal", () => {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "card.md"), "---\ntype: project\ngoal: g\n---\n## Why\nbecause bursts burn cache\n## Boundaries\nb\n");
  const b = buildBrief(findBrain(f.repo)!, "", "s1");
  expect(b).toContain("## Why\nbecause bursts burn cache");
  expect(b.indexOf("## Why")).toBeLessThan(b.indexOf("## Boundaries"));
});

test("the next step is the latest explicit one; a newer scrape shows only as unconfirmed", () => {
  const { brain } = setup();
  append("alpha", "s2", "next", { text: "scraped old" });
  append("alpha", "s2", "next", { text: "build the pane", explicit: true });
  let b = buildBrief(brain, "", "s1");
  expect(b).toContain("## Next step\nbuild the pane");
  expect(b).not.toContain("scraped old");
  expect(b).not.toContain("unconfirmed");
  append("alpha", "s2", "next", { text: "half a sentence" });
  b = buildBrief(brain, "", "s1");
  expect(b).toContain("## Next step\nbuild the pane");
  expect(b).toContain("## Last thing said (unconfirmed)\nhalf a sentence");
});

test("with no explicit next step, the scrape is the unconfirmed fallback", () => {
  const { brain } = setup();
  append("alpha", "s2", "next", { text: "just talk" });
  const b = buildBrief(brain, "", "s1");
  expect(b).not.toContain("## Next step");
  expect(b).toContain("## Last thing said (unconfirmed)\njust talk");
});

test("card ## Next step is used as fallback until an explicit live next event overrides it", () => {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "card.md"), card("## Next step\nship npm release\n"));
  const brain = findBrain(f.repo)!;
  expect(buildBrief(brain, "", "s1")).toContain("## Next step\nship npm release");
  append("alpha", "s2", "next", { text: "run cold-start audit", explicit: true });
  const updated = buildBrief(brain, "", "s1");
  expect(updated).toContain("## Next step\nrun cold-start audit");
  expect(updated).not.toContain("ship npm release");
});

test("brief: start_here joins Why once, and map frontmatter is never a place to look", () => {
  const f = fixture();
  writeFileSync(join(f.repo, ".brain", "map.md"), "---\nname: alpha\n---\nkernel/: alpha levers\n");
  writeFileSync(join(f.repo, ".brain", "card.md"), "---\nstart_here: README.md\nnext_step: go\n---\n## Why\nbecause\n");
  const b = findBrain(f.repo)!;
  const out = buildBrief(b, "", "s1");
  expect(out).toContain("## Why\nbecause\nStart here: README.md");
  expect(out).toContain("## Next step\ngo");
  expect(resolveKeywords(b, ["alpha"])).toEqual(["kernel/"]);
});
