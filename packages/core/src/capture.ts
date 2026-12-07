// Capture: save the raw thought first, then route it. Writes into another brain are proposals.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { currentActor, sanitizeActor } from "./actor";
import { type Brain, findBrain, hasPersonalRoot, inboxDirs, isSharedDir, listBrains, rootDir } from "./brain";
import { keywords } from "./brief";
import { type Meta, parseRefs, readFront, writeFront } from "./front";
import { append, eventId } from "./live";
import { privateRefs } from "./share";

export class UnknownBrain extends Error {
  constructor(name: string) { super(`unknown brain: ${name}`); this.name = "UnknownBrain"; }
}

/** The brain whose inbox takes captures made here: a shared or standalone brain; else null, the personal root's inbox. */
function inboxBrain(brain: Brain | null): Brain | null {
  return brain && (isSharedDir(brain.dir) || (!brain.isRoot && !hasPersonalRoot())) ? brain : null;
}

/** Where a capture lives: its first existing home, else (new captures) the write dir. */
function inboxPath(id: string, create = false): string {
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error(`bad capture id: ${id}`);
  const dirs = inboxDirs(inboxBrain(findBrain(process.cwd())));
  if (create) return join(dirs.writeDir, `${id}.md`);
  const all = [...dirs.readDirs, ...(hasPersonalRoot() ? [join(rootDir(), "inbox")] : [])];
  return join(all.find((d) => existsSync(join(d, `${id}.md`))) ?? dirs.writeDir, `${id}.md`);
}
const readIf = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");

function assertBrain(name: string): void {
  if (findBrain(process.cwd())?.name === name) return;
  const b = listBrains().find((x) => x.name === name);
  if (!b) throw new UnknownBrain(name);
}

function setMeta(id: string, fields: Meta): void {
  const p = inboxPath(id);
  const { meta, body } = readFront(readFileSync(p, "utf8"));
  writeFileSync(p, writeFront({ ...meta, ...fields }, body));
}

/** The non-root brain whose map.md + card.md hold most of these words, whole words only; none gives root, a tie gives `a|b` (triage asks).
 * A word counts 1/(brains holding it), so one distinctive word ("andel") outweighs words every brain has ("work", "agents"). */
export function suggestBrain(words: string[]): { name: string; score: number } {
  const brains = listBrains().filter((b) => !b.isRoot).map((b) => ({
    name: b.name,
    words: new Set(keywords(readIf(join(b.dir, "map.md")) + " " + readIf(join(b.dir, "card.md")), Infinity)),
  }));
  const df = (w: string) => brains.filter((b) => b.words.has(w)).length;
  const unique = [...new Set(words)];
  const scored = brains.map((b) => ({ name: b.name, score: unique.filter((w) => b.words.has(w)).reduce((s, w) => s + 1 / df(w), 0) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score === 0) return { name: "root", score: 0 };
  return { name: scored.filter((s) => s.score === scored[0].score).map((s) => s.name).join("|"), score: scored[0].score };
}

export function capture(text: string, opts: { links?: string[]; source?: string; writer: string; suggested?: string; meta?: Meta; brain?: Brain | null; actor?: string }): { id: string; path: string; suggested: string } {
  const d = new Date().toISOString();
  const stamp = d.slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  const slug = keywords(text).slice(0, 5).join("-").normalize("NFKD").replace(/[^A-Za-z0-9-]/g, "") || "capture";
  const target = inboxBrain(opts.brain !== undefined ? opts.brain : findBrain(process.cwd()));
  const actor = sanitizeActor(opts.actor ?? currentActor());
  const suggested = opts.suggested ?? suggestBrain(keywords(text)).name;
  const meta: Meta = { type: "inspiration", date: d, source: opts.source ?? opts.writer, links: JSON.stringify(opts.links ?? []), suggested, actor, ...opts.meta };
  const content = writeFront(meta, text);
  // A shared inbox is read by other people: refs (links or meta) into private brains stay out.
  if (target && isSharedDir(target.dir)) {
    const refs = JSON.stringify([...(opts.links ?? []), ...parseRefs(meta)]);
    const leaks = privateRefs(writeFront({ ...meta, refs }, text), target);
    if (leaks.length) throw new Error(`${target.name} is a shared brain; remove refs into private brains: ${leaks.join(", ")}`);
  }
  const dir = inboxDirs(target).writeDir;
  mkdirSync(dir, { recursive: true });
  // Exclusive create: two sessions capturing in the same second must both keep their thought.
  let id = `${actor}-${stamp}-${slug}`;
  for (let n = 2; ; n++) {
    try { writeFileSync(join(dir, `${id}.md`), content, { flag: "wx" }); break; }
    catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; id = `${actor}-${stamp}-${slug}-${n}`; }
  }
  const path = join(dir, `${id}.md`);
  append(target ?? "root", opts.writer, "capture", { id, path, actor, ...(meta.from_uncaptured ? { from_uncaptured: meta.from_uncaptured } : {}) });
  return { id, path, suggested };
}

export function route(id: string, chosen: string, writer: string): void {
  assertBrain(chosen);
  const { meta } = readFront(readFileSync(inboxPath(id), "utf8"));
  setMeta(id, { brain: chosen });
  append("root", writer, "routed", { capture: id, suggested: String(meta.suggested ?? "root"), chosen });
}

export function propose(brain: string, captureId: string, kind: "subgoal" | "note", text: string, writer: string): string {
  assertBrain(brain);
  return eventId(append(brain, writer, "proposal", { capture: captureId, kind, text }));
}

export function resolve(brain: string, proposalId: string, outcome: "applied" | "rejected", writer: string, reason?: string): void {
  assertBrain(brain);
  append(brain, writer, "resolved", { proposal: proposalId, outcome, ...(reason ? { reason } : {}) });
}

export function outcome(id: string, result: "parked" | "proposed" | "killed", writer: string, reason?: string): void {
  if (result === "killed" && !reason) throw new Error("killing a capture needs a reason — killed ideas are knowledge");
  setMeta(id, { status: result });
  append("root", writer, "outcome", { capture: id, outcome: result, ...(reason ? { reason } : {}) });
}
