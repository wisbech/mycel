// Per-actor git ref sync (M2): each actor's events and inbox ride on refs/mycel/<actor>, built with plumbing
// so no working-tree file, index, branch or `.cursors/` is ever touched. Remote copies land in <state>/remotes/<actor>.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { currentActor, sanitizeActor } from "./actor";
import { type Brain, isSharedDir, sanitizeName, stateDir } from "./brain";
import { SEGMENT, verify } from "./live";
import { readFront } from "./front";
import { privateRefs, privateRefsInJsonl } from "./share";

export type SyncOptions = { remote?: string; pullOnly?: boolean; pushOnly?: boolean; dryRun?: boolean; actor?: string; sign?: boolean };
export type SyncResult = { brain: string; actor: string; remote: string; fetchedActors: string[]; pushed: boolean; commit?: string; brokenChains: string[]; privacyBlocks: string[]; offline?: boolean; unsignedRemotes?: string[] };

type Env = Record<string, string>;
const git = (repo: string, args: string[], o: { env?: Env; input?: string | Buffer } = {}): Buffer =>
  execFileSync("git", ["-C", repo, ...args], { env: { ...process.env, ...o.env }, input: o.input, stdio: ["pipe", "pipe", "pipe"], maxBuffer: 1 << 28 });
const out = (repo: string, args: string[], o?: { env?: Env; input?: string | Buffer }) => git(repo, args, o).toString().trim();
const tryOut = (repo: string, args: string[]): string | null => { try { return out(repo, args); } catch { return null; } };

function repoOf(brain: Brain): string {
  if (!isSharedDir(brain.dir)) throw new Error(`brain ${brain.name} is not shared (map.md needs shared: true); sync is for shared brains`);
  const repo = dirname(brain.dir);
  if (tryOut(repo, ["rev-parse", "--git-dir"]) === null) throw new Error(`${repo} is not inside a git repo; sync needs one`);
  return repo;
}

const names = (dir: string, ext: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext)).sort() : []);

/** Write a tree of path -> content through a throwaway index; returns the tree oid. */
function writeTree(repo: string, files: Map<string, Buffer>): string {
  const tmp = mkdtempSync(join(tmpdir(), "mycel-sync-"));
  try {
    const env = { GIT_INDEX_FILE: join(tmp, "index") };
    for (const [path, data] of files) {
      const oid = out(repo, ["hash-object", "-w", "--stdin"], { input: data });
      git(repo, ["update-index", "--add", "--cacheinfo", `100644,${oid},${path}`], { env });
    }
    return out(repo, ["write-tree"], { env });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

export const verifyCommitSignature = (repo: string, commit: string): boolean => tryOut(repo, ["verify-commit", commit]) !== null;

const commitTree = (repo: string, actor: string, tree: string, parents: string[], sign: boolean) =>
  out(repo, ["commit-tree", ...(sign ? ["-S"] : []), tree, ...parents.flatMap((p) => ["-p", p]), "-m", `mycel sync ${actor}`], {
    env: { GIT_AUTHOR_NAME: actor, GIT_AUTHOR_EMAIL: `${actor}@mycel.local`, GIT_COMMITTER_NAME: actor, GIT_COMMITTER_EMAIL: `${actor}@mycel.local` },
  });

/** events/* and inbox/* files of a commit, keyed by tree path. Anything deeper or elsewhere is ignored. */
function treeFiles(repo: string, commit: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  for (const rec of git(repo, ["ls-tree", "-r", "-z", commit]).toString().split("\0").filter(Boolean)) {
    const [meta, path] = [rec.slice(0, rec.indexOf("\t")), rec.slice(rec.indexOf("\t") + 1)];
    const [, type, oid] = meta.split(" ");
    if (type === "blob" && /^(events|inbox)\/[^/]+$/.test(path) && !path.includes("..")) files.set(path, git(repo, ["cat-file", "blob", oid]));
  }
  return files;
}

function materialize(repo: string, base: string, actor: string, commit: string): void {
  const remotes = join(base, "remotes");
  mkdirSync(remotes, { recursive: true });
  const staging = mkdtempSync(join(remotes, ".tmp-"));
  const dst = join(remotes, actor);
  const old = `${staging}-old`;
  try {
    for (const [path, data] of treeFiles(repo, commit)) {
      mkdirSync(join(staging, dirname(path)), { recursive: true });
      writeFileSync(join(staging, path), data);
    }
    if (existsSync(dst)) renameSync(dst, old);
    renameSync(staging, dst);
  } finally {
    rmSync(staging, { recursive: true, force: true });
    rmSync(old, { recursive: true, force: true });
  }
}

const remoteRefs = (repo: string): [string, string][] =>
  out(repo, ["for-each-ref", "--format=%(refname:strip=2) %(objectname)", "refs/mycel-remote"]).split("\n").filter(Boolean)
    .map((l) => l.split(" ") as [string, string]).filter(([a]) => /^[a-z0-9-]+$/.test(a));

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Same filename on both sides: extend if one is a prefix; on a true fork, re-chain remote's diverged events to a sibling segment. */
function mergeFiles(local: Map<string, Buffer>, remote: Map<string, Buffer>): Map<string, Buffer> {
  const merged = new Map(remote);
  for (const [path, mine] of local) {
    const theirs = remote.get(path);
    if (theirs && path.startsWith("events/")) {
      const [a, b] = [mine.toString(), theirs.toString()];
      if (b.startsWith(a) && b.length > a.length) merged.set(path, theirs);
      else if (a.startsWith(b)) merged.set(path, mine);
      else {
        merged.set(path, mine);
        const aLines = a.split("\n").filter(Boolean);
        const bLines = b.split("\n").filter(Boolean);
        let i = 0;
        while (i < aLines.length && i < bLines.length && aLines[i] === bLines[i]) i++;
        const m = path.slice("events/".length).match(SEGMENT);
        if (i < bLines.length && m) {
          const writer = m[4];
          const forkWriter = sanitizeName(`${writer.slice(0, 50)}-fork-${sha256(b).slice(0, 8)}`);
          let prev: string | null = null;
          const forked: string[] = [];
          for (const raw of bLines.slice(i)) {
            try {
              const parsed = JSON.parse(raw) as Record<string, unknown>;
              const line = JSON.stringify({ ...parsed, writer: forkWriter, seq: forked.length, prev, forked_from: writer });
              prev = sha256(line);
              forked.push(line);
            } catch {
              forked.push(raw);
            }
          }
          const forkPath = path.replace(/[^.]+\.jsonl$/, `${forkWriter}.jsonl`);
          if (forked.length && !merged.has(forkPath)) merged.set(forkPath, Buffer.from(forked.join("\n") + "\n"));
        }
      }
    } else merged.set(path, mine);
  }
  return merged;
}

export function sync(brain: Brain, opts: SyncOptions = {}): SyncResult {
  const repo = repoOf(brain);
  const actor = sanitizeActor(opts.actor ?? currentActor(repo));
  const remote = opts.remote ?? "origin";
  const base = stateDir(brain);
  const ref = `refs/mycel/${actor}`;
  const result: SyncResult = { brain: brain.name, actor, remote, fetchedActors: [], pushed: false, brokenChains: [], privacyBlocks: [] };
  const localEvents = join(base, "local", "events");
  const localInbox = join(base, "local", "inbox");

  const sign = opts.sign || tryOut(repo, ["config", "--get", "mycel.sign"]) === "true";

  if (!opts.pullOnly) {
    // Read once: what is scanned is exactly what gets committed, even if a hook appends meanwhile.
    const files = new Map<string, Buffer>();
    for (const [dir, leaf, ext, scan] of [[localEvents, "events", ".jsonl", privateRefsInJsonl], [localInbox, "inbox", ".md", privateRefs]] as const) {
      for (const f of names(dir, ext)) {
        const data = readFileSync(join(dir, f));
        const leaks = scan(data.toString(), brain);
        if (leaks.length) result.privacyBlocks.push(`${f}: ${leaks.join(", ")}`);
        files.set(`${leaf}/${f}`, data);
      }
    }
    if (result.privacyBlocks.length) return result;

    const tree = writeTree(repo, files);
    const prev = tryOut(repo, ["rev-parse", "--verify", "--quiet", ref]);
    // An unchanged tree reuses the last commit, unless signing was turned on since it was made.
    const reuse = prev && out(repo, ["rev-parse", `${ref}^{tree}`]) === tree && (!sign || /^gpgsig/m.test(out(repo, ["cat-file", "commit", prev])));
    if (reuse) result.commit = prev;
    else {
      result.commit = commitTree(repo, actor, tree, prev ? [prev] : [], sign);
      if (!opts.dryRun) git(repo, ["update-ref", ref, result.commit]);
    }
  }

  let offline = tryOut(repo, ["remote", "get-url", remote]) === null;
  if (!offline && !opts.pushOnly) {
    try {
      if (out(repo, ["ls-remote", "--refs", remote, "refs/mycel/*"]) && !opts.dryRun) git(repo, ["fetch", remote, "+refs/mycel/*:refs/mycel-remote/*"]);
    } catch { offline = true; }
    for (const [a, commit] of remoteRefs(repo)) {
      materialize(repo, base, a, commit);
      result.fetchedActors.push(a);
    }
    // Report only: unsigned copies are still read, the caller decides what they count for.
    if (readFront(readFileSync(join(brain.dir, "map.md"), "utf8")).meta.require_signed === "true")
      result.unsignedRemotes = remoteRefs(repo).filter(([, c]) => !verifyCommitSignature(repo, c)).map(([a]) => a);
  }
  if (offline) result.offline = true;

  if (!opts.pullOnly && !opts.dryRun && !offline && result.commit) {
    const push = () => git(repo, ["push", remote, `${ref}:${ref}`]);
    try { push(); } catch {
      // Another machine pushed this actor's ref: fast-forward if behind, else union both trees and record a merge commit.
      const mine = out(repo, ["rev-parse", ref]);
      git(repo, ["fetch", remote, `+${ref}:refs/mycel-remote/${actor}`]);
      const theirs = out(repo, ["rev-parse", `refs/mycel-remote/${actor}`]);
      const isBehind = tryOut(repo, ["merge-base", "--is-ancestor", mine, theirs]) !== null;
      const landed = isBehind ? treeFiles(repo, theirs) : mergeFiles(treeFiles(repo, mine), treeFiles(repo, theirs));
      result.commit = isBehind ? theirs : commitTree(repo, actor, writeTree(repo, landed), [mine, theirs], sign);
      git(repo, ["update-ref", ref, result.commit]);
      // Land merged files locally too, or the next sync would rebuild a smaller tree and drop them.
      for (const [path, data] of landed) {
        const dst = join(base, "local", path);
        if (!existsSync(dst) || !readFileSync(dst).equals(data)) { mkdirSync(dirname(dst), { recursive: true }); writeFileSync(dst, data); }
      }
      if (!isBehind) push();
    }
    result.pushed = true;
  }

  result.brokenChains = verify(brain).broken;
  return result;
}

export function syncStatus(brain: Brain): { brain: string; actor: string; localRef: string | null; remotes: { actor: string; commit: string; events: number; inbox: number; signed: boolean }[]; brokenChains: string[] } {
  const repo = repoOf(brain);
  const actor = sanitizeActor(currentActor(repo));
  const remotes = remoteRefs(repo).map(([a, commit]) => {
    const paths = out(repo, ["ls-tree", "-r", "--name-only", commit]).split("\n");
    return { actor: a, commit, events: paths.filter((p) => p.startsWith("events/")).length, inbox: paths.filter((p) => p.startsWith("inbox/")).length, signed: verifyCommitSignature(repo, commit) };
  });
  return { brain: brain.name, actor, localRef: tryOut(repo, ["rev-parse", "--verify", "--quiet", `refs/mycel/${actor}`]), remotes, brokenChains: verify(brain).broken };
}
