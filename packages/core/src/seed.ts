// Seed scan (workflow spec): what an agent needs to draft a brain, gathered without a model.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { truncate } from "./brief";

const MANIFESTS: Record<string, string> = { "package.json": "", "pyproject.toml": "pytest", "Cargo.toml": "cargo test", "go.mod": "go test ./..." };
const DOC = /\.(md|pdf|txt)$/i;
const TEXT_CHARS = 4000;
const readIf = (p: string) => (existsSync(p) ? truncate(readFileSync(p, "utf8"), TEXT_CHARS) : "");

/** Repo-relative file paths, skipping dot entries and node_modules. Shortcut: capped at 5000. */
function walk(dir: string, rel = "", out: string[] = []): string[] {
  for (const d of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (out.length >= 5000) break;
    if (d.name.startsWith(".") || d.name === "node_modules") continue;
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) walk(dir, p, out);
    else out.push(p);
  }
  return out;
}

function git(dir: string, args: string[]): string {
  try { return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; }
}

function testCommand(dir: string): string {
  if (existsSync(join(dir, "package.json"))) {
    try { return String(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).scripts?.test ?? ""); } catch { return ""; }
  }
  return Object.entries(MANIFESTS).find(([m]) => existsSync(join(dir, m)))?.[1] ?? "";
}

export function scan(at: string) {
  const dir = resolve(at);
  const files = walk(dir);
  const docs = files.filter((f) => DOC.test(f));
  const isGit = existsSync(join(dir, ".git"));
  const manifest = Object.keys(MANIFESTS).some((m) => existsSync(join(dir, m)));
  const tests = ["tests", "test", "__tests__", "spec"].some((t) => existsSync(join(dir, t)));
  const kind = (isGit && manifest) || tests ? "code" : docs.length * 2 > files.length ? "knowledge" : "unknown";
  const log = git(dir, ["log", "-30", "--name-only", "--format=%x1e%s"]).split("\x1e").filter((c) => c.trim()).map((c) => {
    const [subject, ...paths] = c.trim().split("\n").filter(Boolean);
    return { subject, areas: [...new Set(paths.map((p) => p.split("/")[0]))] };
  });
  return {
    name: basename(dir),
    dir,
    kind,
    readme: readIf(join(dir, files.find((f) => /^readme(\.|$)/i.test(f)) ?? "README.md")),
    agents: Object.fromEntries(["AGENTS.md", "CLAUDE.md"].filter((f) => existsSync(join(dir, f))).map((f) => [f, readIf(join(dir, f))])),
    docsHeadings: docs.filter((f) => f.startsWith("docs/") && f.endsWith(".md")).slice(0, 50)
      .map((f) => ({ file: f, headings: readFileSync(join(dir, f), "utf8").split("\n").filter((l) => /^#{1,3} /.test(l)).slice(0, 15) })),
    testCommand: testCommand(dir),
    log,
    todos: isGit ? git(dir, ["grep", "-n", "-I", "-i", "-E", "TODO|not in v1"]).split("\n").filter(Boolean).slice(0, 50).map((l) => l.slice(0, 200)) : [],
    docs: docs.slice(0, 200),
  };
}

/** Writes ~/.cache/mycel/<name>/scan.json (scratch, outside the workspace) and returns its path. */
export function writeScan(at: string): { path: string; scan: ReturnType<typeof scan> } {
  const s = scan(at);
  const out = join(homedir(), ".cache", "mycel", s.name);
  mkdirSync(out, { recursive: true });
  const path = join(out, "scan.json");
  writeFileSync(path, JSON.stringify(s, null, 2));
  return { path, scan: s };
}
