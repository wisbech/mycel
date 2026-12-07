import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENTS_SNIPPET, FLOWS, PROJECT_TEMPLATES, ROOT_TEMPLATES, flowAsset } from "../src/assets";

const CORE = join(import.meta.dir, "..");
const md = (dir: string) => readdirSync(join(CORE, dir)).filter(f => f.endsWith(".md"));

test("every flow is embedded byte-for-byte", () => {
  const files = md("flows");
  expect(files.length).toBe(12);
  for (const f of files) expect(FLOWS[f.replace(/\.md$/, "")]).toBe(readFileSync(join(CORE, "flows", f), "utf8"));
});

test("every root template is embedded byte-for-byte", () => {
  for (const f of md("templates/root")) expect(ROOT_TEMPLATES[f]).toBe(readFileSync(join(CORE, "templates/root", f), "utf8"));
});

test("every project template is embedded byte-for-byte", () => {
  for (const f of md("templates/project")) expect(PROJECT_TEMPLATES[f]).toBe(readFileSync(join(CORE, "templates/project", f), "utf8"));
});

test("the AGENTS snippet is embedded byte-for-byte", () => {
  expect(AGENTS_SNIPPET).toBe(readFileSync(join(CORE, "adapters", "AGENTS.snippet.md"), "utf8"));
});

test("flowAsset trims and returns empty for unknown names", () => {
  expect(flowAsset("wrap")).toBe(FLOWS.wrap.trim());
  expect(flowAsset("nope")).toBe("");
});
