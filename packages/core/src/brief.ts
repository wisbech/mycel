// The brief: what a fresh session reads first, built from the brain without a model turn.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { currentActor } from "./actor";
import { type Brain, hasPersonalRoot, inboxDirs, isSharedDir, listBrains, resolveBrain, rootDir } from "./brain";
import { cardNextStep, cardStartHere, readCard } from "./card";
import { readFront } from "./front";
import { type GovernanceItem, governanceStatus } from "./govern";
import { latestLeverVerdict, levers } from "./judge";
import { eventId, read } from "./live";
import { newSince } from "./news";

export const BRIEF_CHARS = 12000; // ≈ 3k tokens
export const LIVE_CHARS = 4000; // ≈ 1k tokens
export const MAP_CHARS = 8000; // ≈ 2k tokens
export const MARK = "…[truncated]";

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - MARK.length) + MARK;
}

// Coarse stoplist (spec §2a): words that match everything and route nothing.
const STOP = new Set("the and with only then that this for you are was but not any all can has have from into just what your our out its".split(" "));

export function keywords(prompt: string, max = 20): string[] {
  return prompt.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)).slice(0, max);
}

const readIf = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");

/** The Levers section, each lever with a check tagged by its latest verdict. */
function leverLines(brain: string, body: string, text: string): string {
  const ls = levers(body);
  return text.split("\n").map((line) => {
    const l = ls.find((x) => line.startsWith(`- ${x.name}:`));
    const v = l && latestLeverVerdict(brain, l);
    return v ? `${line} (${v.pass ? "PASS" : "FAIL"} at ${String(v.head).slice(0, 8)})` : line;
  }).join("\n");
}

function candidates(b: Brain, prefix: string): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  for (const line of readFront(readIf(join(b.dir, "map.md"))).body.split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at > 0 && !line.startsWith("#")) out.push({ path: prefix + line.slice(0, at).trim(), text: line.toLowerCase() });
  }
  const notes = join(b.dir, "notes");
  if (existsSync(notes)) for (const f of readdirSync(notes).filter((n) => n.endsWith(".md"))) {
    const title = String(readFront(readFileSync(join(notes, f), "utf8")).meta.title ?? "");
    out.push({ path: `${prefix}notes/${f}`, text: `${f} ${title}`.toLowerCase() });
  }
  return out;
}

/** Up to 10 paths whose map line, note filename or title contains the most keywords; ties go to the shorter path. */
export function resolveKeywords(brain: Brain, words: string[]): string[] {
  if (!words.length) return [];
  const root = listBrains().find((b) => b.isRoot);
  const pool = [...candidates(brain, ""), ...(brain.isRoot || !root ? [] : candidates(root, "root:"))];
  return pool
    .map((c) => ({ path: c.path, score: words.filter((w) => c.text.includes(w)).length }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.path.length - b.path.length)
    .slice(0, 10)
    .map((c) => c.path);
}

export type UncapturedItem = { id: string; text: string; preview: string; truncated: boolean; ts: string };
export const UNCAPTURED_PREVIEW_CHARS = 240;

/** `uncaptured` events of the last 7 days that nobody resolved and no later capture covers (same first 40 chars). */
export function openUncapturedItems(brain: string | Brain): UncapturedItem[] {
  const week = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const dismissed = new Set(read(brain, { types: ["uncaptured_resolved"] }).map((e) => String(e.uncaptured ?? "")));
  const name = typeof brain === "string" ? brain : brain.name;
  const homes: (string | Brain)[] = [brain, ...(hasPersonalRoot() && name !== "root" ? ["root"] : [])];
  const caps = homes.flatMap((b) => read(b, { sinceTs: week, types: ["capture"] })).map((e) => ({
    ts: e.ts,
    fromUncaptured: String(e.from_uncaptured ?? ""),
    head: readFront(readIf(String(e.path))).body.trim().slice(0, 40).toLowerCase(),
  }));
  return read(brain, { sinceTs: week, types: ["uncaptured"] })
    .filter((u) => !dismissed.has(eventId(u)))
    .filter((u) => !caps.some((c) => c.fromUncaptured === eventId(u)))
    .filter((u) => !caps.some((c) => c.ts > u.ts && c.head === String(u.text).trim().slice(0, 40).toLowerCase()))
    .map((u) => {
      const id = eventId(u);
      const text = String(u.text ?? "");
      const truncated = text.length > UNCAPTURED_PREVIEW_CHARS;
      const preview = truncated ? `${text.slice(0, UNCAPTURED_PREVIEW_CHARS)}… [truncated; full: mycel uncaptured ${id}]` : text;
      return { id, text, preview, truncated, ts: u.ts };
    });
}

export function openUncaptured(brain: string | Brain): string[] {
  return openUncapturedItems(brain).map((u) => `- ${u.preview}`);
}

/** `proposal` events with no matching `resolved`. */
export function pendingProposals(brain: string | Brain) {
  const resolved = new Set(read(brain, { types: ["resolved"] }).map((e) => String(e.proposal)));
  return read(brain, { types: ["proposal"] }).filter((e) => !resolved.has(eventId(e)));
}

/** Root inbox captures with no `brain:` and no outcome, suggested for this brain, alone or in a tie (all of them for root). */
export function unroutedCaptures(brain: string | Brain): string[] {
  const rb = resolveBrain(brain);
  const name = typeof brain === "string" ? brain : brain.name;
  const dirs = new Set([...inboxDirs(rb).readDirs, ...(hasPersonalRoot() && !(rb && isSharedDir(rb.dir)) ? [join(rootDir(), "inbox")] : [])]);
  const seen = new Set<string>();
  return [...dirs].filter((d) => existsSync(d)).flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".md")).filter((f) => {
    if (seen.has(f)) return false;
    const { meta } = readFront(readFileSync(join(d, f), "utf8"));
    const open = !meta.brain && !meta.status && (name === "root" || String(meta.suggested ?? "").split("|").includes(name));
    if (open) seen.add(f);
    return open;
  }));
}

/** What the triage move walks. */
export function triageCounts(brain: string | Brain): { proposals: number; uncaptured: number; unrouted: number } {
  const rb = resolveBrain(brain);
  let governance = 0;
  // `proposal` events are already in pendingProposals; only the governance-only kinds are added here.
  if (rb && isSharedDir(rb.dir)) {
    try {
      governance = governanceStatus(rb).items.filter((i) => i.status === "pending" && (i.kind === "subgoal_done" || i.kind === "decision_proposal")).length;
    } catch {}
  }
  return { proposals: pendingProposals(brain).length + governance, uncaptured: openUncaptured(brain).length, unrouted: unroutedCaptures(brain).length };
}

/** Registered brains whose card says `status: done`, as one line. */
function projectsDone(self: string): string {
  const done = listBrains().filter((b) => !b.isRoot && b.name !== self && readCard(b).meta.status === "done").map((b) => b.name);
  return done.length ? `other projects done: ${done.join(", ")}` : "";
}

function describe(e: { type: string; writer: string; actor?: string; [k: string]: unknown }, shared: boolean, me: string): string {
  const what = Array.isArray(e.files) ? (e.files as string[]).join(", ") : String(e.text ?? "");
  const who = e.actor && (shared || e.actor !== me) ? `${e.actor}/` : "";
  return `[${e.type}] ${who}${e.writer.slice(0, 8)}: ${what}`;
}

/**
 * Other writers' events at or after sinceTs that are not in `seen`, for a cursor.
 * Inclusive + seen ids: an event stamped in the same millisecond as the cursor is neither lost nor repeated.
 */
export function liveSince(brain: string | Brain, session: string, sinceTs: string, seen: string[], nextTs: string): { text: string; seen: string[] } {
  const skip = new Set(seen);
  const evs = read(brain, { fromTs: sinceTs, excludeWriter: session, types: ["intent", "decision"] })
    .filter((e) => !skip.has(eventId(e)));
  const rb = resolveBrain(brain);
  const shared = Boolean(rb && isSharedDir(rb.dir));
  const me = currentActor();
  return {
    text: truncate(evs.map((e) => describe(e, shared, me)).join("\n"), LIVE_CHARS),
    seen: evs.filter((e) => e.ts >= nextTs).map(eventId),
  };
}

/** Open `stale` events (the feed writes them) for this brain, or every brain from root or no brain. Never throws: the hook calls it. */
export function openStale(b: Brain | null): string[] {
  const pool = b && !b.isRoot ? [b] : listBrains().filter((x) => !x.isRoot);
  return pool.flatMap((k) => {
    try {
      const last = read(k.name, { types: ["stale", "fresh"] }).pop();
      return last?.type === "stale" ? [String(last.text)] : [];
    } catch { return []; }
  });
}

/** `tail` (the next move) is kept whole: the rest is truncated to make room for it. */
export function buildBrief(brain: Brain | null, prompt: string, session: string, tail = ""): string {
  const words = keywords(prompt);
  const parts: [string, string][] = [];
  if (!brain) {
    const root = listBrains().find((b) => b.isRoot);
    parts.push(["mycel brief: root", hasPersonalRoot() ? readIf(join(rootDir(), "map.md")).split(/\r?\n/).slice(0, 40).join("\n").trim() : ""]);
    parts.push(["New since you were here", newSince(session)]);
    parts.push(["Knowledge brains", openStale(brain).join("\n")]);
    parts.push(["Where to look", root ? resolveKeywords(root, words).join("\n") : ""]);
  } else {
    const card = readCard(brain);
    const { meta, body, sections: s } = card;
    const startHere = cardStartHere(card);
    const why = [s.why ?? "", startHere && !s.why?.includes(startHere) ? `Start here: ${startHere}` : ""].filter(Boolean).join("\n");
    const goals = (done: boolean) => card.subgoals.filter((g) => g.done === done).map((g) => g.raw);
    const check = String(meta.goal_check ?? "none yet");
    // How done is decided, said in every brief: a cold start can't infer mycel's mechanism from the card.
    const how = check.startsWith("run:") ? "`mycel judge` runs it on HEAD; the owner ratifies"
      : check.startsWith("human:") ? "the owner judges it" : "the define move agrees a `run:` or `human:` check with the owner";
    const goal = meta.goal ? `${meta.goal}\ncheck: ${check} (${how})` : "";
    const nexts = read(brain, { types: ["next"] });
    const chosen = nexts.filter((e) => e.explicit === true).pop();
    // The Stop-hook scrape is only a fallback: shown when newer than the explicit step, and marked as such.
    const scraped = nexts.filter((e) => e.explicit !== true && (!chosen || e.ts > chosen.ts)).pop();
    const pending = pendingProposals(brain);
    // Hooks call buildBrief and must never throw, so a bad governance read just leaves this section empty.
    let govItems: GovernanceItem[] = [];
    if (isSharedDir(brain.dir)) {
      try { govItems = governanceStatus(brain).items.filter((i) => i.status === "pending"); } catch {}
    }
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const uncaptured = openUncaptured(brain);
    parts.push(
      [`mycel brief: ${brain.name}`, meta.status ? `status: ${meta.status}` : ""],
      ["Goal", goal],
      ["Why", why],
      ["Boundaries", [s.boundaries ?? "", "- An idea outside the goal: `mycel capture <words>`, or a line under Later on the card. Never into the work."].filter(Boolean).join("\n")],
      ["Open subgoals", goals(false).join("\n")],
      ["Done", [...goals(true), projectsDone(brain.name)].filter(Boolean).join("\n")],
      ["Levers", leverLines(brain.name, body, s.levers ?? "")],
      ["Next step", String(chosen?.text ?? cardNextStep(card) ?? "")],
      ["Last thing said (unconfirmed)", String(scraped?.text ?? "")],
      ["Pending proposals", pending.map((e) => `${eventId(e)} (${e.kind}) ${e.text}`).join("\n")],
      ["Pending governance", govItems.map((i) => `${i.id} (${i.kind}, ${i.status}, ${i.approvals.length}/${i.quorum}) ${i.text}`).join("\n")],
      ["Uncaptured", uncaptured.join("\n")],
      ["New since you were here", newSince(session)],
      ["Knowledge brains", openStale(brain).join("\n")],
      ["Sibling activity", liveSince(brain, session, since, [], new Date().toISOString()).text],
      ["Where to look", resolveKeywords(brain, words).join("\n")],
    );
  }
  const text = parts
    .filter(([h, b], i) => i === 0 || b.trim() !== "")
    .map(([h, b]) => `## ${h}\n${b}`.trim())
    .join("\n\n");
  return tail ? `${truncate(text, BRIEF_CHARS - tail.length - 2)}\n\n${tail}` : truncate(text, BRIEF_CHARS);
}
