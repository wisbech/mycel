import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

// Spec §3: add-ons import core; core imports no add-on; an add-on never imports another add-on. Tests may cross.
const PKGS = join(import.meta.dir, "..", "..");
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? (["node_modules", "tests"].includes(e.name) ? [] : files(join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);

test("core imports no add-on, and no add-on imports another add-on", () => {
  const crossing = readdirSync(PKGS).flatMap((pkg) => files(join(PKGS, pkg)).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/from "(\.[^"]+)"/g)].flatMap((m) => {
      const to = resolve(f, "..", m[1]).slice(PKGS.length + 1).split("/")[0];
      return to === pkg || (to === "core" && pkg !== "core") ? [] : [`${f.slice(PKGS.length + 1)} → ${m[1]}`];
    })));
  expect(crossing).toEqual([]);
});
