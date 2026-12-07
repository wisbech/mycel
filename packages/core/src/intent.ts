// One door: coarse intent routing (spec §4.0). Deliberately still coarse — the fixes are
// indicators, not cleverness: the session's cwd brain is a work hint, verb openers and capture
// markers carry intent, the owner's learned `key: route` lines in $MYCEL_ROOT/routing.md outweigh
// everything (spec §2a), and every reading says why, so a misroute becomes one correctable rule.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flowAsset } from "./assets";
import { type Brain, listBrains, rootDir } from "./brain";
import { buildBrief, keywords, MAP_CHARS, truncate } from "./brief";
import { suggestBrain } from "./capture";

export const ROUTES = ["capture", "work", "decision", "end", "status"] as const;
export type Route = (typeof ROUTES)[number];
export type Reading = { route: Route; brain: string; confidence: number; alternatives: Route[]; why: string[] };

// null without a personal root: join("", file) would hit the cwd.
const routingPath = (): string | null => { const r = rootDir(); return r ? join(r, "routing.md") : null; };
const isRoute = (r: string): r is Route => (ROUTES as readonly string[]).includes(r);

export function learnedRules(): Record<string, Route> {
  const out: Record<string, Route> = {};
  const p = routingPath();
  if (!p || !existsSync(p)) return out;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    const r = line.slice(at + 1).trim();
    if (isRoute(r)) out[line.slice(0, at).trim().toLowerCase()] = r;
  }
  return out;
}

export function learn(key: string, route: Route): void {
  if (!isRoute(route)) throw new Error(`unknown route: ${route} (one of ${ROUTES.join(", ")})`);
  const p = routingPath();
  if (!p) throw new Error("no personal root configured; set MYCEL_ROOT or run mycel init --root");
  appendFileSync(p, `${key.toLowerCase()}: ${route}\n`);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const readIf = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");

/** Imperative openers that mean "do the work": `fix the router`, `build the pane`, `work on x`. */
const WORK_OPENER = /^(let'?s|work on|build|make|fix|add|remove|delete|refactor|implement|write|ship|start|continue|finish|update|change|clean up|cleanup|set up)\b/;
/** Openers that name the thought as a capture, so it is saved and filed, not started on. */
const CAPTURE_MARKER = /^(note|capture|idea|save|btw|link|read later)\b/;
/** Questions about state, not ideas: "did the judge pass?", "what's left?". */
const STATUS_QUESTION = /\b(where|status|what's left|whats left|left to do|next|remaining|pass|passing|done)\b/;
const DECISION_WORD = /\b(decided|we will|we decided|let's go with|from now on)\b/;
const END_WORD = /\b(done for now|stopping|wrap up|signing off)\b/;
/** Harness wrappers (system reminders, monitor events) are never thoughts to capture. */
export const HARNESS_TAG = /<(system-reminder|ci-monitor-event|agent-message|task-notification|cross-session-message)\b/i;
/** Bare meta words ask the door for state; they are not thoughts. */
const META_QUERY = /^(brains|inbox|status|help|list)$/i;
const NOISE_WORD = /^(ok|okay|yes|no|thanks|thank you|mycel)$/i;
export function isNoise(text: string): boolean {
  return HARNESS_TAG.test(text) || NOISE_WORD.test(text.trim());
}

export function classify(text: string, cwdBrain: string | null): Reading {
  const t = text.toLowerCase();
  const why: string[] = [];
  // Shorthand prompt prefix ('for <name>:') shows that project; never capture an empty thought.
  const only = t.trim().match(/^for ([\w-]+):?$/)?.[1];
  if (only && listBrains().some((b) => b.name === only)) return { route: "status", brain: only, confidence: 1, alternatives: [], why: ["for-prefix"] };
  if (isNoise(text)) return { route: "status", brain: cwdBrain ?? "root", confidence: 1, alternatives: [], why: ["noise/harness ignored"] };
  if (META_QUERY.test(text.trim())) return { route: "status", brain: cwdBrain ?? "root", confidence: 1, alternatives: [], why: ["meta query"] };
  const votes: Record<Route, number> = { capture: 0, work: 0, decision: 0, end: 0, status: 0 };
  const vote = (r: Route, n: number, tag: string) => { votes[r] += n; why.push(tag); };
  // Learned rules come first and hit harder than anything below; each key word must match whole.
  for (const [key, r] of Object.entries(learnedRules())) {
    if (key && key.split(/\s+/).every((w) => new RegExp(`\\b${escape(w)}\\b`).test(t))) vote(r, 2, `rule: ${key}→${r}`);
  }
  if (CAPTURE_MARKER.test(t.trim())) vote("capture", 1, "capture marker");
  if (/https?:\/\//.test(t)) vote("capture", 1, "link");
  if (DECISION_WORD.test(t)) vote("decision", 1, "decision words");
  if (END_WORD.test(t)) vote("end", 1, "end words");
  const opener = t.match(WORK_OPENER)?.[0];
  // "let's" alone is ambiguous ("let's go with" is a decision), so only a bare opener counts here.
  if (opener && !(opener.startsWith("let") && DECISION_WORD.test(t))) vote("work", 1, `opener: ${opener}`);
  if (t.trim().endsWith("?") && STATUS_QUESTION.test(t)) vote("status", 1, "question about state");
  // The room you are standing in is the strongest weak signal: text typed inside a repo is that repo's work until it says otherwise.
  if (cwdBrain) vote("work", 1, `cwd: ${cwdBrain}`);
  const best = suggestBrain(keywords(text));
  const workBrain = best.score >= 2 ? best.name : null;
  if (workBrain) vote("work", 1, `keywords → ${workBrain}`);
  const ranked = ROUTES.filter((r) => votes[r] > 0).sort((a, b) => votes[b] - votes[a]);
  const total = ranked.reduce((s, r) => s + votes[r], 0);
  const route = ranked[0] ?? "capture";
  return {
    route,
    brain: workBrain ?? cwdBrain ?? "root",
    confidence: total ? votes[route] / total : 0.5,
    alternatives: ranked.slice(1),
    why: ranked.length ? why : ["no signal: default is capture"],
  };
}

/** The fuller prompt the one door hands the session: reading, why, context, flow, the owner's words. */
export function expand(text: string, reading: Reading, brain: Brain | null, session: string): string {
  const target = listBrains().find((b) => b.name === reading.brain) ?? brain;
  const parts = [`## mycel read this as: ${reading.route} → ${reading.brain} (confidence ${reading.confidence.toFixed(2)})`];
  if (reading.why.length) parts[0] += `\nindicators: ${reading.why.join("; ")}`;
  if (reading.confidence < 0.6) {
    parts.push(`Uncertain — also possible: ${reading.alternatives.join(", ") || "none"}. Ask the owner one question, then run \`mycel learn <key> <route>\` with their answer.`);
  }
  if (reading.route === "work" || reading.route === "status") parts.push(buildBrief(target ?? null, text, session));
  else {
    const m = target ?? listBrains()[0];
    parts.push(truncate(m ? readIf(join(m.dir, "map.md")) : "", MAP_CHARS));
  }
  const flow = flowAsset(reading.route);
  parts.push(`## Flow\n${flow || "(no flow file for " + reading.route + " — proceed with judgment)"}`);
  parts.push(`## Owner's words\n${text}`);
  return parts.join("\n\n");
}
