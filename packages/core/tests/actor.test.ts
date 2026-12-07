import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cacheBase, resolveActor, sanitizeActor } from "../src/actor";

test("sanitizeActor lowercases, slugs symbols and spaces", () => {
  expect(sanitizeActor("Ada Lovelace")).toBe("ada-lovelace");
  expect(sanitizeActor("Bob_the.Builder!!")).toBe("bob-the-builder");
  expect(sanitizeActor("--mixed--")).toBe("mixed");
});

test("sanitizeActor folds diacritics and unicode to ascii", () => {
  expect(sanitizeActor("Érik Åström")).toBe("erik-astrom");
  expect(sanitizeActor("李")).toBe("local");
});

test("sanitizeActor truncates to 39 chars without a trailing dash", () => {
  const long = `${"a".repeat(38)} bbbb`;
  const out = sanitizeActor(long);
  expect(out.length).toBeLessThanOrEqual(39);
  expect(out).toBe("a".repeat(38));
});

test("sanitizeActor falls back to local when nothing survives", () => {
  expect(sanitizeActor("")).toBe("local");
  expect(sanitizeActor("!!!---")).toBe("local");
});

test("cacheBase respects MYCEL_CACHE", () => {
  const prev = process.env.MYCEL_CACHE;
  try {
    process.env.MYCEL_CACHE = "/tmp/custom-mycel-cache";
    expect(cacheBase()).toBe("/tmp/custom-mycel-cache");
  } finally {
    if (prev === undefined) delete process.env.MYCEL_CACHE;
    else process.env.MYCEL_CACHE = prev;
  }
});

test("resolveActor precedence: env > config > cache > git", () => {
  const prevActor = process.env.MYCEL_ACTOR;
  try {
    const dir = mkdtempSync(join(tmpdir(), "actor-test-"));
    const cacheDir = join(dir, "cache");
    const configFile = join(dir, "config");
    const repo = join(dir, "repo");
    mkdirSync(repo);
    execFileSync("git", ["init", "-q", repo]);
    execFileSync("git", ["-C", repo, "config", "user.name", "Git Person"]);
    mkdirSync(cacheDir);
    writeFileSync(join(cacheDir, "actor"), "Cached Name\n");
    writeFileSync(configFile, "actor: Config Name\n");

    delete process.env.MYCEL_ACTOR;
    expect(resolveActor({ cwd: repo, cacheDir, configFile })).toEqual({ actor: "config-name", source: "config" });

    process.env.MYCEL_ACTOR = "  Env Name  ";
    expect(resolveActor({ cwd: repo, cacheDir, configFile })).toEqual({ actor: "env-name", source: "env" });

    delete process.env.MYCEL_ACTOR;
    const noConfig = join(dir, "missing");
    expect(resolveActor({ cwd: repo, cacheDir, configFile: noConfig })).toEqual({ actor: "cached-name", source: "cache" });

    const emptyCache = join(dir, "empty-cache");
    expect(resolveActor({ cwd: repo, cacheDir: emptyCache, configFile: noConfig })).toEqual({ actor: "git-person", source: "git" });
  } finally {
    if (prevActor === undefined) delete process.env.MYCEL_ACTOR;
    else process.env.MYCEL_ACTOR = prevActor;
  }
});
