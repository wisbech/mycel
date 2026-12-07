import { expect, test } from "bun:test";
import { parseRefs, readFront, splitRef, writeFront } from "../../core/src/front";

test("readFront parses key: value frontmatter, numbers become numbers", () => {
  expect(readFront("---\na: 1\nb: x\n---\nbody")).toEqual({ meta: { a: 1, b: "x" }, body: "body" });
});

test("readFront without frontmatter returns the whole text as body", () => {
  expect(readFront("just text")).toEqual({ meta: {}, body: "just text" });
});

test("parseRefs reads a JSON array of strings", () => {
  expect(parseRefs({ refs: '["alpha:levers/x", "notes/y"]' })).toEqual(["alpha:levers/x", "notes/y"]);
});

test("parseRefs returns [] for invalid or missing refs", () => {
  expect(parseRefs({ refs: "not json" })).toEqual([]);
  expect(parseRefs({})).toEqual([]);
});

test("splitRef separates brain prefix from path", () => {
  expect(splitRef("alpha:levers/x")).toEqual({ brain: "alpha", path: "levers/x" });
  expect(splitRef("notes/y")).toEqual({ brain: null, path: "notes/y" });
});

test("writeFront round-trips through readFront", () => {
  expect(readFront(writeFront({ a: 1 }, "b"))).toEqual({ meta: { a: 1 }, body: "b" });
});
