// Shared brains (phase 2D spec): the shared: marker, the privacy guard, protected paths, agent adapters.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { type Brain, listBrains } from "./brain";
import { isUrlRef, parseRefs, readFront, splitRef } from "./front";

/** A brain is shared when its map.md says `shared: true`; every other brain, the root included, is private. */
export function isShared(dir: string): boolean {
  const map = join(dir, "map.md");
  return existsSync(map) && readFront(readFileSync(map, "utf8")).meta.shared === "true";
}

/** The `brain:path` refs that point outside `from` into a private brain (an unknown brain counts as private). */
export function privateBrainRefs(refs: string[], from: Brain, brains = listBrains()): string[] {
  return refs.filter((ref) => {
    if (isUrlRef(ref)) return false;
    const { brain } = splitRef(ref);
    if (brain === null || brain === from.name) return false;
    const target = brains.find((b) => b.name === brain);
    return !target || !isShared(target.dir);
  });
}

/** Refs (or links) in this note text that point from a shared brain into a private one. */
export function privateRefs(text: string, from: Brain): string[] {
  if (!isShared(from.dir)) return [];
  const { meta } = readFront(text);
  return privateBrainRefs([...parseRefs(meta), ...parseRefs({ refs: meta.links ?? "" })], from);
}

const REF_FIELDS = ["ref", "target", "source", "source_ref"];

/** privateRefs for an event segment: `refs` arrays at any depth, plus single-ref fields whose value is shaped like `brain:path`. */
export function privateRefsInJsonl(text: string, from: Brain): string[] {
  if (!isShared(from.dir)) return [];
  const brains = listBrains();
  const found = new Set<string>();
  // Free-form fields also hold prose, times and URIs: only a bare token counts, and a digit-led name only if registered.
  const shaped = (v: string) => {
    const m = v.match(/^([^\s:]+):(?!\/\/)\S+$/);
    return Boolean(m && (/^[A-Za-z-][A-Za-z0-9-]*$/.test(m[1]) || brains.some((b) => b.name === m[1])));
  };
  const walk = (v: unknown): void => {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "refs" || k === "links") {
        const refs = Array.isArray(x) ? x.filter((r) => typeof r === "string") : parseRefs({ refs: String(x) });
        for (const r of refs) found.add(r);
      } else if (REF_FIELDS.includes(k) && typeof x === "string" && shaped(x)) found.add(x);
      walk(x);
    }
  };
  for (const line of text.split("\n")) {
    try { walk(JSON.parse(line)); } catch {} // blank or torn line: read() ignores it too
  }
  return privateBrainRefs([...found], from, brains);
}

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });

/** Protected changes in this brain between `base` (merge base) and HEAD: map.md, ontology.md, the card's goal and goal_check. */
export function protectedChanges(b: Brain, base: string): string[] {
  const repo = dirname(b.dir);
  const d = `${basename(b.dir)}/`; // .mycel/, or .brain/ or mycel/ in older brains
  const rel = git(repo, "rev-parse", "--show-prefix").trim() + d;
  const changed = git(repo, "diff", "--name-only", `${base}...HEAD`, "--", `${d}map.md`, `${d}ontology.md`).split("\n").filter(Boolean);
  const out = changed.map((f) => f.replace(rel, d));
  const card = (rev: string) => {
    try { return readFront(git(repo, "show", `${rev}:./${d}card.md`)).meta; } catch { return {}; }
  };
  const mb = git(repo, "merge-base", base, "HEAD").trim();
  const [was, now] = [card(mb), card("HEAD")];
  for (const k of ["goal", "goal_check"]) if (String(was[k] ?? "") !== String(now[k] ?? "")) out.push(`${d}card.md ${k}`);
  return out;
}

const OPEN = "<!-- mycel -->";
const CLOSE = "<!-- /mycel -->";

/** Puts the snippet between the mycel markers, replacing an earlier block and keeping the rest of the file. */
function block(file: string, snippet: string): void {
  const old = existsSync(file) ? readFileSync(file, "utf8") : "";
  const mine = `${OPEN}\n${snippet.trim()}\n${CLOSE}`;
  const [a, z] = [old.indexOf(OPEN), old.indexOf(CLOSE)];
  const next = a >= 0 && z > a ? old.slice(0, a) + mine + old.slice(z + CLOSE.length) : `${old}${old && !old.endsWith("\n\n") ? (old.endsWith("\n") ? "\n" : "\n\n") : ""}${mine}\n`;
  writeFileSync(file, next);
}

/** The one AGENTS snippet into AGENTS.md, CLAUDE.md and a Cursor rule in `repo`. */
export function adapters(repo: string, snippet: string): string[] {
  block(join(repo, "AGENTS.md"), snippet);
  block(join(repo, "CLAUDE.md"), snippet);
  mkdirSync(join(repo, ".cursor", "rules"), { recursive: true });
  writeFileSync(join(repo, ".cursor", "rules", "mycel.mdc"), `---\ndescription: mycel brain in .mycel/ — read it before working\nglobs:\nalwaysApply: true\n---\n\n${snippet.trim()}\n`);
  return ["AGENTS.md", "CLAUDE.md", ".cursor/rules/mycel.mdc"];
}
