// Deterministic lint: broken refs, map over budget, notes without a type.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { type Brain, resolveRef } from "./brain";
import { MAP_CHARS } from "./brief";
import { isUrlRef, parseRefs, readFront } from "./front";
import { undeclaredGoal } from "./judge";
import { verify } from "./live";
import { privateRefs } from "./share";

export type Finding = { file: string; problem: "broken-ref" | "map-over-budget" | "missing-type" | "broken-chain" | "map-drift" | "undeclared-goal" | "missing-name" | "private-ref" | "executable-file"; detail: string };

const UNTYPED = new Set(["map.md", "ontology.md", "brains.md", "routing.md", "README.md", "mycel.md"]);
const SKIP_DIRS = new Set(["live", ".git", "node_modules", "dist", "build", "target", "out", "coverage"]);

function mdFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) out.push(...mdFiles(p)); }
    else if (name.endsWith(".md")) out.push(p);
  }
  return out;
}

/** Every regular file under dir that has an execute bit. lstat: symlinks and dirs are never flagged. */
function execFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) out.push(...execFiles(p)); }
    else if (st.isFile() && (st.mode & 0o111) !== 0) out.push(p);
  }
  return out;
}

/** The subset of names git ignores (`.gitignore`); empty outside a git repo or when git fails. */
function gitIgnored(repo: string, names: string[]): Set<string> {
  if (!names.length || !existsSync(join(repo, ".git"))) return new Set();
  // Trailing slash: the names are directories, so `dist/`-style patterns match them.
  const r = spawnSync("git", ["-C", repo, "check-ignore", "--stdin"], { input: names.map((n) => n + "/").join("\n"), encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] });
  // A non-zero exit means nothing is ignored; the matches come back on stdout either way.
  return new Set((r.stdout ?? "").split("\n").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean));
}

/** A project map's entries that point at nothing, and top-level repo dirs the map never mentions. */
export function mapDrift(brain: Brain): Finding[] {
  if (brain.isRoot) return [];
  const repo = dirname(brain.dir);
  const paths = readFront(readFileSync(join(brain.dir, "map.md"), "utf8")).body.split(/\r?\n/)
    .filter((l) => l.indexOf(":") > 0 && !l.startsWith("#"))
    .map((l) => l.slice(0, l.indexOf(":")).trim().replace(/\/$/, ""));
  const out: Finding[] = paths
    .filter((p) => !existsSync(join(repo, p)) && !existsSync(join(brain.dir, p)))
    .map((p) => ({ file: "map.md", problem: "map-drift" as const, detail: `missing ${p}` }));
  // The brain's own folder (`.mycel`, `.brain`, `mycel`) is state, not work: never flagged as unmapped.
  const unmapped = readdirSync(repo, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== basename(brain.dir) && !SKIP_DIRS.has(d.name))
    .map((d) => d.name)
    .filter((n) => !paths.some((p) => p === n || p.startsWith(n + "/")));
  const ignored = gitIgnored(repo, unmapped);
  for (const n of unmapped) if (!ignored.has(n)) out.push({ file: "map.md", problem: "map-drift" as const, detail: `unmapped ${n}/` });
  return out;
}

export function lint(brain: Brain): Finding[] {
  const out: Finding[] = verify(brain).broken.map((at) => ({ file: `live/${brain.name}`, problem: "broken-chain" as const, detail: at }));
  out.push(...mapDrift(brain));
  if (!brain.isRoot) for (const f of undeclaredGoal(brain)) out.push({ file: "card.md", problem: "undeclared-goal", detail: `${f} not declared by a decision (mycel decision --goal/--check)` });
  for (const p of execFiles(brain.dir)) out.push({ file: relative(brain.dir, p), problem: "executable-file", detail: "tracked brain files must not be executable" });
  for (const p of mdFiles(brain.dir)) {
    const file = relative(brain.dir, p);
    const text = readFileSync(p, "utf8");
    const { meta } = readFront(text);
    if (file === "map.md" && text.length > MAP_CHARS) out.push({ file, problem: "map-over-budget", detail: `${text.length} > ${MAP_CHARS} chars` });
    // brief, coldstart and lookups key on this name; without it the brain silently has none
    if (file === "map.md" && !brain.isRoot && !(meta.name || meta.brain)) out.push({ file, problem: "missing-name", detail: "no name: in frontmatter" });
    if (UNTYPED.has(file)) continue;
    if (!meta.type) out.push({ file, problem: "missing-type", detail: "no type: in frontmatter" });
    for (const ref of parseRefs(meta)) if (!isUrlRef(ref) && !resolveRef(ref, brain)) out.push({ file, problem: "broken-ref", detail: ref });
    for (const ref of privateRefs(text, brain)) out.push({ file, problem: "private-ref", detail: ref });
  }
  return out;
}
