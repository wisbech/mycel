import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findBrain, listBrains } from "../../core/src/brain";
import { buildBrief, openUncapturedItems, triageCounts } from "../../core/src/brief";
import { capture } from "../../core/src/capture";
import { diffStat, dismissUncaptured, flagUncaptured, lastAssistantText, lastUserText, recordNext } from "../../core/src/end";
import { append, read, saveCursor } from "../../core/src/live";
import { fingerprint } from "../../core/src/news";
import { fixture } from "./fixture";

function transcript(dir: string): string {
  const p = join(dir, "t.jsonl");
  const lines = [
    { type: "user", message: { role: "user", content: "first ask" } },
    { type: "assistant", message: { content: [{ type: "text", text: "one\n\nold tail" }] } },
    { type: "user", message: { role: "user", content: "btw what if levers vote" } },
    { type: "user", message: { role: "user", content: [{ type: "tool_result", content: "ignored" }] } },
    { type: "assistant", message: { content: [{ type: "text", text: "did it\n\nNext: wire the hook" }] } },
  ];
  writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return p;
}

test("lastAssistantText is the last paragraph of the last assistant message", () => {
  const f = fixture();
  expect(lastAssistantText(transcript(f.tmp))).toBe("Next: wire the hook");
  expect(lastAssistantText(join(f.tmp, "missing.jsonl"))).toBe("");
});

test("lastUserText skips tool results", () => {
  const f = fixture();
  expect(lastUserText(transcript(f.tmp))).toBe("btw what if levers vote");
});

test("recordNext appends only when the text changes", () => {
  fixture();
  expect(recordNext("alpha", "s1", "a", "")).toBe(true);
  expect(recordNext("alpha", "s1", "a", "")).toBe(false);
  expect(read("alpha", { types: ["next"] }).length).toBe(1);
});

test("diffStat outside a repo is empty", () => {
  expect(diffStat(mkdtempSync(join(tmpdir(), "nogit-")))).toBe("");
});

test("flagUncaptured catches idea markers, not plain work", () => {
  fixture();
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  expect(flagUncaptured("alpha", "s1", "fix the test")).toBe(false);
  expect(flagUncaptured("alpha", "s1", "btw what if levers vote")).toBe(true);
});

test("flagUncaptured ignores a subagent's report delivered as a turn", () => {
  fixture();
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  expect(flagUncaptured("alpha", "s1", '<agent-message from="a1">btw what if levers vote</agent-message>')).toBe(false);
  expect(flagUncaptured("alpha", "s1", "<system-reminder>\nThe session finished, btw https://x</system-reminder>")).toBe(false);
});

test("flagUncaptured is quiet once the session captured this turn", () => {
  fixture();
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  capture("btw what if levers vote", { writer: "s1" });
  expect(flagUncaptured("alpha", "s1", "btw what if levers vote")).toBe(false);
});

test("brief lists uncaptured thoughts until they are captured", () => {
  const f = fixture();
  const brain = findBrain(f.repo)!;
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  flagUncaptured("alpha", "s1", "maybe we let levers vote");
  expect(buildBrief(brain, "", "s9")).toContain("maybe we let levers vote");
  capture("maybe we let levers vote", { writer: "s2" });
  append("root", "s9", "fp", { fp: fingerprint(listBrains()[0]) }); // the owner has seen the capture
  expect(buildBrief(brain, "", "s9")).not.toContain("maybe we let levers vote");
});

test("a long uncaptured thought is stored in full and previewed in the brief", () => {
  const f = fixture();
  const brain = findBrain(f.repo)!;
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  const long = "btw what if levers vote. " + "x".repeat(2500 - 25);
  expect(flagUncaptured("alpha", "s1", long)).toBe(true);
  expect(String(read("alpha", { types: ["uncaptured"] })[0].text).length).toBe(2500);
  const items = openUncapturedItems("alpha");
  expect(items.length).toBe(1);
  expect(items[0].text.length).toBe(2500);
  expect(items[0].truncated).toBe(true);
  expect(buildBrief(brain, "", "s9")).toContain(`mycel uncaptured ${items[0].id}`);
});

test("dismissing an uncaptured thought, killed or captured, closes it", () => {
  const f = fixture();
  const brain = findBrain(f.repo)!;
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  flagUncaptured("alpha", "s1", "btw what if levers vote");
  flagUncaptured("alpha", "s1", "maybe we drop the cache");
  const [a, b] = openUncapturedItems("alpha").map((u) => u.id);
  expect(triageCounts("alpha").uncaptured).toBe(2);
  dismissUncaptured("alpha", a, "s9", "killed", "not now");
  dismissUncaptured("alpha", b, "s9", "captured");
  expect(openUncapturedItems("alpha").length).toBe(0);
  expect(triageCounts("alpha").uncaptured).toBe(0);
  expect(buildBrief(brain, "", "s9")).not.toContain("levers vote");
  expect(read("alpha", { types: ["uncaptured_resolved"] }).map((e) => e.outcome)).toEqual(["killed", "captured"]);
});

test("ci-monitor-event harness messages are not uncaptured thoughts", () => {
  fixture();
  saveCursor("s1", { ts: new Date(0).toISOString(), touched: [], lastNext: "" });
  expect(flagUncaptured("alpha", "s1", '<ci-monitor-event>btw what if https://x</ci-monitor-event>')).toBe(false);
  expect(read("alpha", { types: ["uncaptured"] }).length).toBe(0);
});
