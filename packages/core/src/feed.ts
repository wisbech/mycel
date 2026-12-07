// Feed: generic continuous sources. Each executable in a sources dir prints JSONL items, then an optional
// {"cursor": ...} line; runFeed captures the new items as inbox captures. Node and Bun portable.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { type Brain, cacheBase, hasPersonalRoot, inboxDirs, listBrains, rootDir, sanitizeName, stateDir } from "./brain";
import { capture } from "./capture";
import { readFront } from "./front";

export type FeedItem = { id: string; title?: string; note?: string; url?: string; kind?: string; tags?: string[]; ts?: string };
export type FeedSource = { name: string; path: string; cursor: string | null };

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 200);

/** Sources are executable scripts, so defaults live in local state outside the tracked repo — cloning a repo can never auto-execute code. */
export function defaultSourcesDir(brain: Brain | null): string {
  if (brain && !brain.isRoot) return join(stateDir(brain), "sources");
  if (hasPersonalRoot()) return join(rootDir(), "sources");
  return join(cacheBase(), "sources");
}

/** Cursors live in the local cache, never in a repo, so they never dirty git. */
export function cursorDir(brain: Brain | null): string {
  return join(cacheBase(), "feed", sanitizeName(brain?.name ?? "root"));
}

export function listSources(sourcesDir: string, cursorsDir?: string): FeedSource[] {
  if (!existsSync(sourcesDir)) return [];
  return readdirSync(sourcesDir).filter((f) => !f.startsWith(".")).sort().flatMap((file) => {
    const path = join(sourcesDir, file);
    const st = statSync(path);
    if (!st.isFile() || (st.mode & 0o111) === 0) return [];
    const name = basename(file, extname(file));
    const saved = cursorsDir ? join(cursorsDir, `${name}.cursor`) : "";
    const cursor = saved && existsSync(saved) ? readFileSync(saved, "utf8") || null : null;
    return [{ name, path, cursor }];
  });
}

export function addSource(scriptPath: string, sourcesDir: string, name?: string): FeedSource {
  if (!existsSync(scriptPath) || !statSync(scriptPath).isFile()) throw new Error(`no such script: ${scriptPath}`);
  const target = name ?? basename(scriptPath);
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(target)) throw new Error(`bad source name: ${target}`);
  mkdirSync(sourcesDir, { recursive: true });
  const path = join(sourcesDir, target);
  copyFileSync(scriptPath, path);
  chmodSync(path, 0o755);
  return { name: basename(target, extname(target)), path, cursor: null };
}

export function runFeed(opts: { brain?: Brain | null; sourcesDir?: string; cursorsDir?: string; writer: string }): { added: string[]; failed: string[]; sources: number } {
  const brain = opts.brain ?? null;
  const sDir = opts.sourcesDir ?? defaultSourcesDir(brain);
  const cDir = opts.cursorsDir ?? cursorDir(brain);
  const sources = listSources(sDir, cDir);
  if (!sources.length) return { added: [], failed: [], sources: 0 };

  // Dedup by `source` meta ("<name>:<id>") across every inbox this run can write to or read from.
  const inboxes = [...inboxDirs(brain).readDirs, ...(hasPersonalRoot() ? [join(rootDir(), "inbox")] : [])].filter((d) => existsSync(d));
  const seen = new Set<string>();
  for (const dir of inboxes) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".md"))) {
      const source = readFront(readFileSync(join(dir, f), "utf8")).meta.source;
      if (source) seen.add(String(source));
    }
  }

  const brains = listBrains().filter((b) => !b.isRoot).map((b) => b.name);
  const timeout = Number(process.env.MYCEL_SOURCE_TIMEOUT_MS) || 60_000;
  const out = { added: [] as string[], failed: [] as string[], sources: sources.length };

  for (const { name, path, cursor: prev } of sources) {
    try {
      const stdout = execFileSync(path, [prev ?? ""], { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "pipe"] });
      let next: string | undefined;
      for (const line of stdout.split("\n")) {
        let it: Partial<FeedItem> & { cursor?: unknown };
        try { it = JSON.parse(line); } catch { continue; }
        if (!it || typeof it !== "object") continue;
        if (typeof it.cursor === "string") { next = it.cursor; continue; }
        if (typeof it.id !== "string") continue;
        if (![it.title, it.note, it.url].some((v) => typeof v === "string" && v.length > 0)) continue;

        const key = `${name}:${it.id}`;
        if (seen.has(key)) continue;
        const body = [it.note, it.title, it.url].filter(Boolean).join("\n\n");
        const links = it.url ? [it.url] : [];
        const tag = (Array.isArray(it.tags) ? it.tags : []).find((t) => brains.includes(String(t).toLowerCase()));
        const c = capture(body, {
          brain,
          links,
          source: key,
          writer: opts.writer,
          ...(tag ? { suggested: String(tag).toLowerCase() } : {}),
          meta: { kind: it.kind || "feed", title: oneLine(it.title || it.note || it.url || it.id), note: oneLine(it.note || "") },
        });
        out.added.push(c.id);
        seen.add(key);
      }
      if (next !== undefined) {
        mkdirSync(cDir, { recursive: true });
        writeFileSync(join(cDir, `${name}.cursor`), next);
      }
    } catch (e) {
      const err = e as { stderr?: string; message: string };
      console.error(`feed ${name}: ${String(err.stderr || err.message).trim().split("\n")[0]}`);
      out.failed.push(name);
    }
  }
  return out;
}
