import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { capture, outcome, propose, route, UnknownBrain } from "../../core/src/capture";
import { readFront } from "../../core/src/front";
import { read } from "../../core/src/live";
import { fixture } from "./fixture";

test("capture saves the raw text and suggests the matching brain", () => {
  fixture();
  const c = capture("alpha sizing children idea", { writer: "s1" });
  const { meta, body } = readFront(readFileSync(c.path, "utf8"));
  expect(body).toBe("alpha sizing children idea");
  expect(meta.type).toBe("inspiration");
  expect(c.suggested).toBe("alpha");
  expect(read("root", { types: ["capture"] }).length).toBe(1);
});

test("no matching words suggests root", () => {
  fixture();
  expect(capture("zebra quokka", { writer: "s1" }).suggested).toBe("root");
});

test("route to an unknown brain throws and logs nothing", () => {
  fixture();
  const c = capture("x y z", { writer: "s1" });
  expect(() => route(c.id, "nope", "s1")).toThrow(UnknownBrain);
  expect(read("root", { types: ["routed"] }).length).toBe(0);
});

test("route sets brain in frontmatter and logs suggested vs chosen", () => {
  fixture();
  const c = capture("zebra", { writer: "s1" });
  route(c.id, "alpha", "s1");
  expect(readFront(readFileSync(c.path, "utf8")).meta.brain).toBe("alpha");
  const r = read("root", { types: ["routed"] })[0];
  expect([r.suggested, r.chosen]).toEqual(["root", "alpha"]);
});

test("propose to an unknown brain throws and writes nothing", () => {
  fixture();
  expect(() => propose("nope", "c", "subgoal", "x", "s1")).toThrow(UnknownBrain);
  expect(read("nope").length).toBe(0);
});

test("propose returns the event id and lands in the target stream", () => {
  fixture();
  const id = propose("alpha", "c1", "subgoal", "x", "s1");
  expect(id).toMatch(/^s1:\d+:[0-9a-f]{8}$/);
  expect(read("alpha", { types: ["proposal"] }).length).toBe(1);
});

test("killing a capture requires a reason", () => {
  fixture();
  const c = capture("meh", { writer: "s1" });
  expect(() => outcome(c.id, "killed", "s1")).toThrow();
  outcome(c.id, "killed", "s1", "duplicate of alpha");
  expect(readFront(readFileSync(c.path, "utf8")).meta.status).toBe("killed");
});
