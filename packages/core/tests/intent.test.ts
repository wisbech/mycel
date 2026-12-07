import { expect, test } from "bun:test";
import { classify, isNoise, learn } from "../../core/src/intent";
import { fixture } from "./fixture";

test("a link reads as capture", () => {
  fixture();
  expect(classify("https://github.com/x/y cool loop", null).route).toBe("capture");
});

test("decided reads as decision", () => {
  fixture();
  expect(classify("decided: no MCP in v1", null).route).toBe("decision");
});

test("project keywords read as work in that brain", () => {
  fixture();
  const r = classify("alpha sizing children", null);
  expect([r.route, r.brain]).toEqual(["work", "alpha"]);
});

test("a bare 'for <brain>:' (the for-prefix shorthand) shows that brain", () => {
  fixture();
  expect(classify("for alpha: ", null)).toEqual({ route: "status", brain: "alpha", confidence: 1, alternatives: [], why: ["for-prefix"] });
  expect(classify("for nobody:", null).route).not.toBe("status");
});

test("the cwd brain is a work indicator even with no keywords", () => {
  fixture();
  const r = classify("hmm what about the pane", "alpha");
  expect([r.route, r.brain]).toEqual(["work", "alpha"]);
  expect(r.why.join(";")).toContain("cwd: alpha");
});

test("verb openers read as work; capture markers and state questions do not", () => {
  fixture();
  expect(classify("fix: the router leaks when empty", null).route).toBe("work");
  expect(classify("note: raindrop token lives in the keychain", "alpha").route).toBe("capture");
  expect(classify("btw what if levers could vote", null).route).toBe("capture");
  expect(classify("did the judge pass?", null).route).toBe("status");
});

test("a decision phrase never splits into work via 'let's'", () => {
  fixture();
  const r = classify("let's go with the hash-chained log", null);
  expect(r.route).toBe("decision");
});

test("a tie is uncertain and lists the alternative", () => {
  fixture();
  const r = classify("decided https://x.io", null);
  expect(r.confidence).toBe(0.5);
  expect(r.alternatives.length).toBe(1);
});

test("a learned rule outweighs the idea default", () => {
  fixture();
  learn("Team", "work");
  expect(classify("team again", null).route).toBe("work");
});

test("empty text is a capture and does not throw", () => {
  fixture();
  expect(classify("", null).route).toBe("capture");
});

test("learn rejects an unknown route", () => {
  fixture();
  expect(() => learn("foo", "bogus" as never)).toThrow();
});

test("bare meta words route to status with confidence 1", () => {
  fixture();
  for (const word of ["brains", "inbox", "status", "help", "list"]) {
    expect(classify(word, null)).toMatchObject({ route: "status", confidence: 1 });
  }
});

test("harness reminders, filler and 'mycel' are noise: never a capture", () => {
  fixture();
  const noise = ["<system-reminder>context</system-reminder>", "<ci-monitor-event>build red</ci-monitor-event>", "ok", "thanks", "mycel"];
  for (const text of noise) {
    expect(isNoise(text)).toBe(true);
    expect(classify(text, null)).toMatchObject({ route: "status", confidence: 1 });
  }
});

test("an unknown word still captures", () => {
  fixture();
  expect(isNoise("frobnicate")).toBe(false);
  expect(classify("frobnicate", null).route).toBe("capture");
});
