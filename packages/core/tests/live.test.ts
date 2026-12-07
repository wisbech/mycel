import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { append, eventId, loadCursor, machineId, read, sanitize, saveCursor, verify } from "../../core/src/live";
import { fixture } from "./fixture";

const segDir = (root: string) => join(root, "live", "alpha", "events");

test("appends chain seq and prev, and verify passes", () => {
  const f = fixture();
  const a = append("alpha", "s1", "intent", { files: ["a"] });
  const b = append("alpha", "s1", "intent", { files: ["b"] });
  const c = append("alpha", "s1", "decision", { text: "x", seq: 99, writer: "evil" });
  expect([a.seq, b.seq, c.seq]).toEqual([0, 1, 2]);
  expect(c.writer).toBe("s1");
  const file = join(segDir(f.root), readdirSync(segDir(f.root))[0]);
  const line0 = readFileSync(file, "utf8").split("\n")[0];
  expect(b.prev).toBe(createHash("sha256").update(line0).digest("hex"));
  expect(a.prev).toBeNull();
  expect(verify("alpha").ok).toBe(true);
  expect(eventId(b)).toMatch(/^s1:1:[0-9a-f]{8}$/);
  expect(eventId(a)).not.toBe(eventId(b));
});

test("editing an earlier line breaks verify", () => {
  const f = fixture();
  append("alpha", "s1", "intent", { files: ["a"] });
  append("alpha", "s1", "intent", { files: ["b"] });
  const file = join(segDir(f.root), readdirSync(segDir(f.root))[0]);
  writeFileSync(file, readFileSync(file, "utf8").replace('"a"', '"z"'));
  expect(verify("alpha").ok).toBe(false);
});

test("two writers get two segments; read merges them in ts order", () => {
  const f = fixture();
  append("alpha", "s1", "intent", { files: ["1"] });
  append("alpha", "s2", "intent", { files: ["2"] });
  append("alpha", "s1", "intent", { files: ["3"] });
  expect(readdirSync(segDir(f.root)).length).toBe(2);
  expect(read("alpha").map((e) => (e.files as string[])[0])).toEqual(["1", "2", "3"]);
});

test("read can exclude a writer and filter by type", () => {
  fixture();
  append("alpha", "s1", "intent", { files: ["1"] });
  append("alpha", "s2", "decision", { text: "d" });
  expect(read("alpha", { excludeWriter: "s1" }).map((e) => e.writer)).toEqual(["s2"]);
  expect(read("alpha", { types: ["intent"] }).length).toBe(1);
});

test("a garbage line is skipped, not thrown", () => {
  const f = fixture();
  append("alpha", "s1", "intent", { files: ["1"] });
  const file = join(segDir(f.root), readdirSync(segDir(f.root))[0]);
  appendFileSync(file, "{not json\n");
  expect(read("alpha").length).toBe(1);
});

test("cursors round-trip; unknown session is null", () => {
  fixture();
  expect(loadCursor("nobody")).toBeNull();
  saveCursor("a/b c", { ts: "t", touched: ["x"], lastNext: "n" });
  expect(loadCursor("a/b c")).toEqual({ ts: "t", touched: ["x"], lastNext: "n" });
});

test("sanitize keeps [A-Za-z0-9-] and caps at 64", () => {
  expect(sanitize("a/b c_d")).toBe("a-b-c-d");
  expect(sanitize("x".repeat(100)).length).toBe(64);
});

test("machine id: env wins, else 8 hex persisted per cache dir", () => {
  const f = fixture();
  const saved = process.env.MYCEL_MACHINE;
  try {
    delete process.env.MYCEL_MACHINE;
    const first = machineId();
    expect(first).toMatch(/^[0-9a-f]{8}$/);
    expect(machineId()).toBe(first);
    expect(readFileSync(join(f.tmp, "cache", "machine-id"), "utf8")).toBe(first);
    process.env.MYCEL_CACHE = join(f.tmp, "cache2");
    expect(machineId()).not.toBe(first);
    process.env.MYCEL_MACHINE = "my.lap top";
    expect(machineId()).toBe("my-lap-top");
  } finally {
    saved === undefined ? delete process.env.MYCEL_MACHINE : (process.env.MYCEL_MACHINE = saved);
  }
});
