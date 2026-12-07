// Brains: the root brain at $MYCEL_ROOT, child brains registered in its mycel.md.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { readFront, splitRef } from "./front";

export type Brain = { name: string; dir: string; isRoot: boolean };

export const REGISTRY_FILE = "mycel.md";
export const LEGACY_REGISTRY_FILE = "brains.md"; // still read, never written

const isFile = (p: string) => existsSync(p) && statSync(p).isFile();

/** `key: value` from ~/.config/mycel/config, so every tool finds the same folders, not only Claude Code's env. */
export function setting(key: string, file = join(homedir(), ".config", "mycel", "config")): string | undefined {
  if (!isFile(file)) return undefined;
  const line = readFileSync(file, "utf8").split("\n").find((l) => l.startsWith(`${key}:`));
  const v = line?.slice(key.length + 1).trim();
  return v ? v.replace(/^~(?=\/)/, homedir()) : undefined;
}

export function rootDir(): string {
  // Set but empty means "no personal root": the config file must not fill it back in.
  if (process.env.MYCEL_ROOT !== undefined) return process.env.MYCEL_ROOT;
  return setting("root") || join(homedir(), "mycel-root");
}

export function cacheBase(): string {
  return process.env.MYCEL_CACHE || join(homedir(), ".cache", "mycel");
}

/** A personal root exists only once its map.md does; without it mycel runs standalone and never creates $MYCEL_ROOT. */
export function hasPersonalRoot(): boolean {
  const r = rootDir();
  return Boolean(r) && isFile(join(r, "map.md"));
}

/** The repo's shared .git dir (the same from every sibling worktree), or null outside git. */
export function gitCommonDir(dir: string): string | null {
  try {
    const raw = execFileSync("git", ["-C", dir, "rev-parse", "--git-common-dir"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 1500 }).trim();
    return raw ? resolve(dir, raw) : null;
  } catch { return null; }
}

export function sanitizeName(id: string): string {
  return id.replace(/[^A-Za-z0-9-]/g, "-").slice(0, 64);
}

/** `shared: true` on the map: the brain is read and written by several actors. */
export function isSharedDir(dir: string): boolean {
  const map = join(dir, "map.md");
  return isFile(map) && readFront(readFileSync(map, "utf8")).meta.shared === "true";
}

/** Where a brain's live events, inbox and cursors live, outside every worktree's tracked files. */
export function stateDir(b: Brain): string {
  if (b.isRoot) return join(b.dir, "live", "root");
  const local = () => `${sanitizeName(b.name)}-${createHash("sha256").update(resolve(b.dir)).digest("hex").slice(0, 8)}`;
  const shared = isSharedDir(b.dir);
  if (shared || !hasPersonalRoot()) {
    const common = gitCommonDir(dirname(b.dir));
    if (common) return join(common, "mycel");
    return join(cacheBase(), shared ? "shared" : "standalone", local());
  }
  return join(rootDir(), "live", sanitizeName(b.name));
}

function brainName(dir: string): string {
  const { meta } = readFront(readFileSync(join(dir, "map.md"), "utf8"));
  return String(meta.name ?? meta.brain ?? "");
}

/** `kind: knowledge` on the map is part of the brain format. */
export function isKnowledge(b: Brain): boolean {
  const map = join(b.dir, "map.md");
  return isFile(map) && readFront(readFileSync(map, "utf8")).meta.kind === "knowledge";
}

// Folder names a brain can live in, first match wins. `.mycel` is the init default (hidden);
// `.brain` and `mycel` stay supported for older or visible brains.
export const BRAIN_DIRS = [".mycel", ".brain", "mycel"] as const;

/** `name: dir` in mycel.md; throws when the name is taken or the dir has no map.md. */
export function registerBrain(name: string, rawDir: string): void {
  if (!/^[A-Za-z0-9-]+$/.test(name)) throw new Error(`bad brain name: ${name}`);
  const dir = resolve(rawDir);
  if (!isFile(join(dir, "map.md"))) throw new Error(`no map.md in ${dir} — a brain is a folder with map.md`);
  if ([{ name: "root" }, ...registered()].some((b) => b.name === name)) throw new Error(`a brain named ${name} is already registered`);
  if (!rootDir()) throw new Error("MYCEL_ROOT is empty: there is no personal root to register in");
  const reg = join(rootDir(), REGISTRY_FILE);
  if (!existsSync(reg)) writeFileSync(reg, "");
  appendFileSync(reg, `${name}: ${dir}\n`);
}

/** Brains registered in mycel.md (then the legacy brains.md) whose dir has a map.md; the first of a name wins. */
function registered(): Brain[] {
  const root = rootDir();
  const out: Brain[] = [];
  if (!root) return out; // join("", file) would read the cwd
  for (const reg of [REGISTRY_FILE, LEGACY_REGISTRY_FILE].map((f) => join(root, f))) {
    if (!isFile(reg)) continue;
    for (const line of readFileSync(reg, "utf8").split(/\r?\n/)) {
      const at = line.indexOf(":");
      if (at <= 0) continue;
      const name = line.slice(0, at).trim();
      const dir = line.slice(at + 1).trim();
      if (!out.some((b) => b.name === name) && isFile(join(dir, "map.md"))) out.push({ name, dir, isRoot: false });
    }
  }
  return out;
}

/** With a personal root: it plus the registered brains plus the brain around cwd (auto-bridge). Standalone: just the brain around cwd. */
export function listBrains(cwd = process.cwd()): Brain[] {
  const here = findBrain(cwd);
  // Standalone: no root brain is invented; a stray registry without a map.md still lists what it registers.
  const out: Brain[] = [...(hasPersonalRoot() ? [{ name: "root", dir: rootDir(), isRoot: true }] : []), ...registered()];
  if (here && !here.isRoot && !out.some((b) => resolve(b.dir) === resolve(here.dir) || b.name === here.name)) out.push(here);
  return out;
}

export function resolveBrain(brain: string | Brain, cwd = process.cwd()): Brain | null {
  if (typeof brain !== "string") return brain;
  const found = listBrains(cwd).find((b) => b.name === brain);
  if (found) return found;
  return brain === "root" && hasPersonalRoot() ? { name: "root", dir: rootDir(), isRoot: true } : null;
}

/** Where captures are written and read for a brain; a shared brain also reads every remote actor's inbox. */
export function inboxDirs(brain?: string | Brain | null, cwd = process.cwd()): { writeDir: string; readDirs: string[]; shared: boolean } {
  const b = brain ? resolveBrain(brain, cwd) : null;
  if (b && isSharedDir(b.dir)) {
    const base = stateDir(b);
    const writeDir = join(base, "local", "inbox");
    return { writeDir, readDirs: [writeDir, ...remoteDirs(base, "inbox")], shared: true };
  }
  if (b && !b.isRoot && !hasPersonalRoot()) {
    const writeDir = join(stateDir(b), "inbox");
    return { writeDir, readDirs: [writeDir], shared: false };
  }
  const writeDir = join(hasPersonalRoot() ? rootDir() : cacheBase(), "inbox"); // standalone never creates $MYCEL_ROOT
  return { writeDir, readDirs: [writeDir], shared: false };
}

/** `<base>/remotes/<actor>/<leaf>` dirs that exist: other actors' synced copies. */
export function remoteDirs(base: string, leaf: string): string[] {
  const remotes = join(base, "remotes");
  if (!existsSync(remotes)) return [];
  return readdirSync(remotes).sort().map((a) => join(remotes, a, leaf)).filter((d) => existsSync(d));
}

/** Walk up from cwd to the first brain dir (.mycel, .brain or mycel) with a map.md; else the root brain when cwd is under the root; else null. */
export function findBrain(cwd: string): Brain | null {
  for (let d = resolve(cwd); ; d = dirname(d)) {
    for (const n of BRAIN_DIRS) {
      const dir = join(d, n);
      if (isFile(join(dir, "map.md"))) return { name: brainName(dir), dir, isRoot: false };
    }
    if (dirname(d) === d) break;
  }
  const root = resolve(rootDir());
  const c = resolve(cwd);
  return hasPersonalRoot() && (c === root || c.startsWith(root + "/")) ? { name: "root", dir: root, isRoot: true } : null;
}

/** A file path as the brain's repo sees it (relative to the .brain's parent), or null when it lies outside. */
export function repoRelative(brain: Brain, cwd: string, file: string): string | null {
  const rel = relative(dirname(brain.dir), resolve(cwd, file));
  return rel === "" || rel.startsWith("../") || rel === ".." ? null : rel;
}

/** Absolute path a ref points to (`<dir>/<path>`, then `<dir>/<path>.md`), or null. */
export function resolveRef(ref: string, from: Brain): string | null {
  const { brain, path } = splitRef(ref);
  // A self-ref stays in this checkout, even when the registry has the same name elsewhere.
  const target = brain === null || brain === from.name ? from : listBrains().find((b) => b.name === brain);
  if (!target) return null;
  // A project brain's map lists repo paths, so its refs also resolve against the repo root (the .brain's parent).
  const bases = target.isRoot ? [target.dir] : [target.dir, dirname(target.dir)];
  for (const base of bases) {
    for (const p of [resolve(base, path), resolve(base, path + ".md")]) {
      if (p.startsWith(resolve(base) + "/") && isFile(p)) return p;
    }
  }
  return null;
}
