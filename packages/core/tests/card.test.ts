import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendSubgoal, cardNextStep, cardStartHere, parseSubgoals, readCard, tickSubgoal } from "../src/card";

const CARD = `---
goal: g
start_here: README.md
---
## Subgoals
- [ ] [s1] Ship the parser verify: \`bun test\`
  - [ ] sync refs
- [ ] sync tests
- [X] write docs

## Next step
parse it
`;

function card(text = CARD): string {
  const p = join(mkdtempSync(join(tmpdir(), "mycel-card-")), "card.md");
  writeFileSync(p, text);
  return p;
}

test("readCard parses sections and subgoals; a missing card is empty", () => {
  const c = readCard(card());
  expect(c.meta.goal).toBe("g");
  expect(c.sections["next step"]).toBe("parse it");
  expect(c.subgoals.map((s) => [s.id, s.done, s.text])).toEqual([
    ["s1", false, "Ship the parser verify: `bun test`"],
    [undefined, false, "sync refs"],
    [undefined, false, "sync tests"],
    [undefined, true, "write docs"],
  ]);
  expect(c.subgoals[0].verify).toBe("bun test");
  expect(c.subgoals[1].raw).toBe("  - [ ] sync refs");
  expect(readCard("/nope/card.md")).toMatchObject({ meta: {}, body: "", sections: {}, subgoals: [] });
});

test("parseSubgoals reads only the Subgoals section, and a markdown link is not an id", () => {
  const s = parseSubgoals("## Subgoals\r\n- [ ] [docs](x.md) read\r\n## Later\r\n- [ ] no\r\n");
  expect(s.map((g) => [g.id, g.text])).toEqual([[undefined, "[docs](x.md) read"]]);
});

test("tickSubgoal: by id, exact text, unique substring; refuses ambiguity", () => {
  const p = card();
  expect(tickSubgoal(p, "sync")).toBe("ambiguous");
  expect(tickSubgoal(p, "nothing here")).toBe("not_found");
  expect(tickSubgoal(p, "")).toBe("not_found");
  expect(tickSubgoal(p, "write docs")).toBe("already_done");
  expect(readFileSync(p, "utf8")).toBe(CARD);
  expect(tickSubgoal(p, "S1")).toBe("ticked");
  expect(tickSubgoal(p, "Sync Refs ")).toBe("ticked");
  expect(tickSubgoal(p, "tests")).toBe("ticked");
  expect(tickSubgoal(p, "ship the parser")).toBe("already_done");
  expect(readFileSync(p, "utf8")).toBe(CARD.replaceAll("- [ ]", "- [x]"));
});

test("appendSubgoal adds to the section, or creates it", () => {
  const p = card();
  appendSubgoal(p, "next one");
  expect(readFileSync(p, "utf8")).toContain("- [X] write docs\n- [ ] next one\n\n## Next step");
  const bare = card("## Why\nx\n");
  appendSubgoal(bare, "first");
  expect(readFileSync(bare, "utf8")).toBe("## Why\nx\n\n## Subgoals\n- [ ] first\n");
});

test("cardNextStep prefers frontmatter over the section; cardStartHere reads frontmatter", () => {
  expect(cardNextStep(readCard(card()))).toBe("parse it");
  expect(cardNextStep(readCard(card("---\nnext_step: now\n---\n## Next step\nlater\n")))).toBe("now");
  expect(cardStartHere(readCard(card()))).toBe("README.md");
  expect(cardStartHere(readCard(card("")))).toBe("");
});

test("short id query never falls back to substring matching another subgoal", () => {
  const p = card("## Subgoals\n- [ ] [s10] migrate s1 data\n");
  expect(tickSubgoal(p, "s1")).toBe("not_found");
  expect(tickSubgoal(p, "[s1]")).toBe("not_found");
  expect(readFileSync(p, "utf8")).toContain("- [ ] [s10] migrate s1 data");
  expect(tickSubgoal(p, "s10")).toBe("ticked");
});
