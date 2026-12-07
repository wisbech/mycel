import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keywords } from "../../core/src/brief";
import { capture, route } from "../../core/src/capture";
import { readTail } from "../../core/src/end";
import { append, read } from "../../core/src/live";
import { fixture } from "./fixture";

test("readTail returns only the last window of a large file, starting on a whole line", () => {
  const f = fixture();
  const p = join(f.tmp, "big.jsonl");
  writeFileSync(p, "HEAD-MARKER\n" + "x".repeat(300_000) + "\nlast line\n");
  const t = readTail(p, 1000);
  expect(t).not.toContain("HEAD-MARKER");
  expect(t.trim().endsWith("last line")).toBe(true);
});

test("read with sinceTs skips segment files dated before it", () => {
  const f = fixture();
  const d = join(f.root, "live", "alpha", "events");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "2020-01-01.old.jsonl"), JSON.stringify({ type: "intent", ts: "2099-01-01T00:00:00.000Z", writer: "old", seq: 0, prev: null }) + "\n");
  expect(read("alpha", { sinceTs: "2026-01-01T00:00:00.000Z" }).length).toBe(0);
});

test("a capture id that escapes the inbox is rejected", () => {
  fixture();
  expect(() => route("../../../etc/x", "root", "s1")).toThrow();
});

test("valid JSON that is not an event does not kill the stream", () => {
  const f = fixture();
  append("alpha", "s1", "intent", { files: ["a"] });
  const d = join(f.root, "live", "alpha", "events");
  const file = join(d, require("node:fs").readdirSync(d)[0]);
  appendFileSync(file, "null\n5\n{}\n");
  expect(read("alpha").length).toBe(1);
});

test("keywords keep non-ASCII letters", () => {
  expect(keywords("møde planlægning")).toEqual(["møde", "planlægning"]);
});

test("capture ids are still accepted by route", () => {
  fixture();
  const c = capture("zebra", { writer: "s1" });
  route(c.id, "root", "s1");
});

test("a Danish capture gets a safe id and can be routed", () => {
  fixture();
  const c = capture("møde om planlægning", { writer: "s1" });
  expect(c.id).toMatch(/^[A-Za-z0-9-]+$/);
  route(c.id, "root", "s1");
});
