// Live layer: a hash-chained JSONL log, one stream per brain under $MYCEL_ROOT/live/<brain>/events/,
// outside every worktree. The writer is the agent session id, not the pid — every hook
// call is a fresh process, but one session must keep one chain.
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";
import { type Brain, cacheBase, hasPersonalRoot, isSharedDir, remoteDirs, resolveBrain, rootDir, sanitizeName, stateDir } from "./brain";
import { currentActor, sanitizeActor } from "./actor";

export type LiveEvent = { type: string; ts: string; writer: string; seq: number; prev: string | null; actor?: string; machine?: string; [k: string]: unknown };
export type Cursor = { ts: string; touched: string[]; lastNext: string; warned?: string[]; seen?: string[]; nudged?: string[] };

// Groups: 1 date, 2 actor, 3 machine, 4 writer. Older `date.writer` and `date.actor.writer` segments still match.
export const SEGMENT = /^(\d{4}-\d{2}-\d{2})\.(?:([a-z0-9-]+)\.(?:([A-Za-z0-9-]+)\.)?)?([A-Za-z0-9-]+)\.jsonl$/;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const sanitize = sanitizeName;

/** Where a brain's segments are written and every place they are read: a shared brain also reads each remote actor's copy. */
function eventsDirs(brain: string | Brain): { writeDir: string; readDirs: string[] } {
  const b = resolveBrain(brain);
  if (b && isSharedDir(b.dir)) {
    const base = stateDir(b);
    const writeDir = join(base, "local", "events");
    return { writeDir, readDirs: [writeDir, ...remoteDirs(base, "events")] };
  }
  if (b && !b.isRoot && !hasPersonalRoot()) {
    const writeDir = join(stateDir(b), "events");
    return { writeDir, readDirs: [writeDir] };
  }
  // No personal root and no brain: keep to the cache, $MYCEL_ROOT is never created by standalone use.
  const writeDir = join(hasPersonalRoot() ? rootDir() : cacheBase(), "live", sanitize(typeof brain === "string" ? brain : brain.name), "events");
  return { writeDir, readDirs: [writeDir] };
}

/** Names this machine's segments, so one actor's writes from two machines never share a file. Kept in the cache, never synced. */
export function machineId(): string {
  if (process.env.MYCEL_MACHINE) return sanitize(process.env.MYCEL_MACHINE);
  const file = join(cacheBase(), "machine-id");
  const saved = () => { try { return sanitize(readFileSync(file, "utf8").trim()); } catch { return ""; } };
  if (!saved()) try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(4).toString("hex"), { flag: "wx" }); // parallel hooks: first one wins
  } catch {}
  return saved() || sha256(hostname()).slice(0, 8); // unwritable cache: a hook must not fail
}

// Include machine, actor, ts and prev hash so event ids never collide across days or machines.
export const eventId = (e: LiveEvent) =>
  `${e.writer}:${e.seq}:${sha256(`${e.ts}\0${e.actor ?? ""}\0${e.machine ?? ""}\0${e.writer}\0${e.seq}\0${e.type}\0${e.prev ?? ""}`).slice(0, 8)}`;

// Strictly increasing within this process, so same-millisecond appends keep their order.
let lastMs = 0;
function now(): string {
  lastMs = Math.max(Date.now(), lastMs + 1);
  return new Date(lastMs).toISOString();
}

function lines(file: string): string[] {
  return readFileSync(file, "utf8").split("\n").filter((l) => l !== "");
}

export function append(brain: string | Brain, writer: string, type: string, payload: Record<string, unknown>): LiveEvent {
  const d = eventsDirs(brain).writeDir;
  mkdirSync(d, { recursive: true });
  const w = sanitize(writer);
  const actor = sanitizeActor(String(payload.actor ?? currentActor()));
  const machine = machineId();
  const ts = now();
  const file = join(d, `${ts.slice(0, 10)}.${actor}.${machine}.${w}.jsonl`);
  // Short-lived processes: always take the chain head from disk.
  const prior = existsSync(file) ? lines(file) : [];
  const last = prior[prior.length - 1];
  let seq = prior.length;
  if (last) try { seq = Number(JSON.parse(last).seq) + 1; } catch {}
  const { type: _t, ts: _ts, writer: _w, seq: _s, prev: _p, actor: _a, machine: _m, ...rest } = payload;
  const event = { type, ts, writer: w, actor, machine, seq, prev: last ? sha256(last) : null, ...rest } as LiveEvent;
  appendFileSync(file, JSON.stringify(event) + "\n");
  return event;
}

/** Segment files across every read dir, oldest first; with fromDay, files named for an earlier day are skipped unopened. */
function files(brain: string | Brain, fromDay = ""): string[] {
  return eventsDirs(brain).readDirs.filter((d) => existsSync(d)).flatMap((d) =>
    readdirSync(d).filter((f) => SEGMENT.test(f) && f.slice(0, 10) >= fromDay).sort().map((f) => join(d, f)));
}

/** sinceTs is exclusive, fromTs inclusive. Shortcut: no pruning — old segments are skipped by filename, prune when live/ grows past what disk tolerates. */
export function read(brain: string | Brain, opts: { sinceTs?: string; fromTs?: string; excludeWriter?: string; types?: string[] } = {}): LiveEvent[] {
  const ex = opts.excludeWriter === undefined ? undefined : sanitize(opts.excludeWriter);
  const out: LiveEvent[] = [];
  const seen = new Set<string>();
  for (const f of files(brain, (opts.sinceTs ?? opts.fromTs ?? "").slice(0, 10))) {
    for (const line of lines(f)) {
      let e: LiveEvent;
      try { e = JSON.parse(line); } catch { continue; }
      if (!e || typeof e !== "object" || typeof e.ts !== "string") continue;
      e.writer = String(e.writer ?? "");
      e.seq = Number(e.seq ?? 0);
      // Keyed by segment name too: two machines may share actor, writer and seq.
      const key = `${basename(f)}|${e.actor ?? ""}|${e.writer}|${e.seq}`;
      if (seen.has(key)) continue; // the same segment synced into local and remotes
      seen.add(key);
      if (opts.sinceTs && !(e.ts > opts.sinceTs)) continue;
      if (opts.fromTs && e.ts < opts.fromTs) continue;
      if (ex !== undefined && e.writer === ex) continue;
      if (opts.types && !opts.types.includes(e.type)) continue;
      out.push(e);
    }
  }
  return out.sort((a, b) => a.ts.localeCompare(b.ts) || (a.actor ?? "").localeCompare(b.actor ?? "") || a.writer.localeCompare(b.writer) || a.seq - b.seq);
}

export function verify(brain: string | Brain): { ok: boolean; broken: string[] } {
  const broken: string[] = [];
  for (const f of files(brain)) {
    const m = basename(f).match(SEGMENT)!;
    const [actor, writer] = [m[2], m[4]];
    let prev: string | null = null;
    const ls = lines(f);
    for (let i = 0; i < ls.length; i++) {
      let e: { seq?: unknown; writer?: unknown; prev?: unknown; actor?: unknown };
      try { e = JSON.parse(ls[i]); } catch { broken.push(`${basename(f)}:${i}`); break; }
      if (e.seq !== i || e.writer !== writer || e.prev !== prev || (actor !== undefined && e.actor !== actor)) { broken.push(`${basename(f)}:${i}`); break; }
      prev = sha256(ls[i]);
    }
  }
  return { ok: broken.length === 0, broken };
}

// Cursors stay local to this machine, never under a shared brain's synced events or inbox.
function cursorPath(session: string, brain?: string | Brain): string {
  const b = brain ? resolveBrain(brain) : null;
  const base = hasPersonalRoot() ? join(rootDir(), "live") : b ? stateDir(b) : cacheBase();
  return join(base, ".cursors", `${sanitize(session)}.json`);
}

export function loadCursor(session: string, brain?: string | Brain | null): Cursor | null {
  try { return JSON.parse(readFileSync(cursorPath(session, brain ?? undefined), "utf8")); } catch { return null; }
}

export function saveCursor(session: string, c: Cursor, brain?: string | Brain | null): void {
  const p = cursorPath(session, brain ?? undefined);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(c));
}

const DAY = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString();

/** Files this session announced, from its own intent events — parallel hooks would race on a cursor list. */
export function myFiles(brain: string | Brain, session: string): string[] {
  const me = sanitize(session);
  return read(brain, { sinceTs: DAY(), types: ["intent"] }).filter((e) => e.writer === me).flatMap((e) => (e.files as string[]) ?? []);
}

/** Sibling intents (last 24h) on files this session touched; with a cursor, each (file, writer) pair reported once. */
export function collisions(brain: string | Brain, session: string, c?: Cursor): string[] {
  const rb = resolveBrain(brain);
  const shared = Boolean(rb && isSharedDir(rb.dir));
  const me = currentActor();
  const since = DAY();
  const touched = new Set(myFiles(brain, session));
  const warned = new Set(c?.warned ?? []);
  const out: string[] = [];
  for (const e of read(brain, { sinceTs: since, excludeWriter: session, types: ["intent"] })) {
    for (const f of (e.files as string[]) ?? []) {
      const key = `${f}|${e.writer}`;
      if (touched.has(f) && !warned.has(key)) {
        warned.add(key);
        out.push(`⚠ collision: ${f} (also touched by ${e.actor && (shared || e.actor !== me) ? `${e.actor}/` : ""}${e.writer.slice(0, 8)})`);
      }
    }
  }
  if (c) c.warned = [...warned];
  return out;
}
