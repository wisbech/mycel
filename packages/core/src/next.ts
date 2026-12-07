// The workflow (workflow spec): the next move by folder state, from rules only, no model.
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { type Brain, findBrain, isKnowledge, listBrains, setting } from "./brain";
import { liveSince, triageCounts } from "./brief";
import { readCard } from "./card";
import { latestVerdict, parseCheck } from "./judge";
import { mapDrift } from "./lint";
import { collisions, read } from "./live";

export const MOVES = ["seed", "define", "triage", "refresh", "handoff", "wrap", "work"] as const;
export type Move = (typeof MOVES)[number];
export type Next = { move: Move; reason: string; command: string };

// The 40% rule: past ~40% of the context window a model starts acting dumb, so that is where
// mycel stops adding and says handoff. The window comes from the agent's adapter (--window),
// MYCEL_CONTEXT_WINDOW, or defaults to 200k — the brief itself stays small; this only moves the trigger.
export const LOAD_FRACTION = 0.4;
export const DEFAULT_WINDOW = 200_000;
export function contextWindow(w?: number | null): number {
  return w && w > 0 ? w : Number(process.env.MYCEL_CONTEXT_WINDOW) || DEFAULT_WINDOW;
}
export function handoffTokens(w?: number | null): number {
  return Math.floor(contextWindow(w) * LOAD_FRACTION);
}
const DAY = 24 * 3600 * 1000;
const command = (m: Move) => (m === "work" ? "/mycel:mycel <words>" : `/mycel:${m}`);

/** Shortcut: top-level files only; walk deeper if nested doc folders go unseeded. */
const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };
/** Where stray files pile up: never a project, even with a .git. */
const neverSeed = () => new Set(["/tmp", tmpdir(), homedir()].map(real));
/** `roots: ~/code, ~/projects` in the config (or MYCEL_ROOTS): seeds are offered only below these. */
const seedRoots = () => (process.env.MYCEL_ROOTS ?? setting("roots") ?? "").split(",").map((r) => r.trim().replace(/^~(?=\/|$)/, homedir())).filter(Boolean).map(real);

/** No roots set: only git repos. Roots set: only below them, where a folder of docs counts too. An explicit seed works anywhere. */
function seedable(cwd: string): boolean {
  const at = real(cwd);
  if (neverSeed().has(at)) return false;
  const roots = seedRoots();
  if (roots.length && !roots.some((r) => at.startsWith(`${r}/`))) return false;
  if (existsSync(join(cwd, ".git"))) return true;
  if (!roots.length) return false;
  try { return readdirSync(cwd).filter((f) => /\.(md|pdf|txt)$/i.test(f)).length >= 3; } catch { return false; }
}

/** Three declines within 7 days silence a move until 7 days after the last of them. Seed declines count per folder. */
function suppressed(brain: string | Brain, move: Move, cwd: string): boolean {
  const now = Date.now();
  const ts = read(brain, { sinceTs: new Date(now - 14 * DAY).toISOString(), types: ["skip"] })
    .filter((e) => e.move === move && (move !== "seed" || e.dir === cwd))
    .map((e) => Date.parse(e.ts));
  for (let i = 2; i < ts.length; i++) if (ts[i] - ts[i - 2] <= 7 * DAY && ts[i] > now - 7 * DAY) return true;
  return false;
}

/** The latest decision that judged or changed the goal says it passes: a goal or check change clears an older pass. */
function goalCheckPassed(brain: string | Brain): boolean {
  const judged = read(brain, { types: ["decision"] }).filter((e) => e.goal_check !== undefined || e.goal !== undefined || e.check !== undefined);
  return judged[judged.length - 1]?.goal_check === "pass";
}

/** Every move whose state holds here, in the table's order, minus declined ones. `context`: the last call's context tokens; `windowTokens`: the agent's context window. */
export function moves(cwd: string, context: number | null = null, windowTokens?: number | null): Next[] {
  const brain = findBrain(cwd);
  const out: Next[] = [];
  const add = (move: Move, reason: string) => {
    if (!suppressed(brain ?? "root", move, cwd)) out.push({ move, reason, command: command(move) });
  };
  const card = brain && !brain.isRoot ? readCard(brain).meta : null;
  if (!brain) {
    if (seedable(cwd)) add("seed", "this folder has no brain yet");
  } else {
    if (card && card.status !== "done" && (!card.goal || !parseCheck(card.goal_check))) add("define", "the card has no goal, or its goal check is neither `run: <cmd>` nor `human: <judgment>`");
    const t = triageCounts(brain);
    if (t.proposals + t.uncaptured + t.unrouted) add("triage", `${t.proposals} pending proposals, ${t.uncaptured} uncaptured, ${t.unrouted} unrouted captures`);
    const drift = mapDrift(brain);
    if (drift.length) add("refresh", `map drift: ${drift.slice(0, 3).map((f) => f.detail).join(", ")}${drift.length > 3 ? ", …" : ""}`);
  }
  const win = contextWindow(windowTokens);
  if (context != null && context > handoffTokens(win))
    add("handoff", `the last call used ${Math.round((context / win) * 100)}% of the ${Math.round(win / 1000)}k window (fresh at ${LOAD_FRACTION * 100}%)`);
  if (brain && card?.status === "active" && !isKnowledge(brain)) {
    if (goalCheckPassed(brain)) add("wrap", "the goal check passed");
    else if (latestVerdict(brain.name, card.goal_check)?.pass === true) add("wrap", "the goal check's verdict passed; the owner ratifies");
  }
  return out;
}

export function next(cwd: string, context: number | null = null, windowTokens?: number | null): Next {
  return moves(cwd, context, windowTokens)[0] ?? { move: "work", reason: "nothing pending", command: command("work") };
}

/** The brief's last section: the move and the instruction to make it. Empty for plain work. */
export function nextMoveSection(n: Next): string {
  if (n.move === "work") return "";
  return `## Next move
${n.move}: ${n.reason} (${n.command})
Do this move now, briefly, before the owner's request, unless the request clearly conflicts. Then continue with the request. \`mycel next\` prints its steps. If the owner declines it, run \`mycel skip ${n.move}\`.`;
}

/** The contract for UIs (`mycel status --json`). */
export function status(cwd: string, session: string, context: number | null = null, windowTokens?: number | null) {
  const brain = findBrain(cwd);
  let card = null;
  if (brain && !brain.isRoot) {
    const { meta, subgoals } = readCard(brain);
    card = { status: meta.status ?? null, goal: meta.goal ?? null, goal_check: meta.goal_check ?? null, open: subgoals.filter((g) => !g.done).length };
  }
  const scores = brain ? read(brain, { types: ["coldstart"] }) : [];
  const win = contextWindow(windowTokens);
  return {
    brain: brain?.name ?? null,
    brains: listBrains().map((b) => b.name),
    card,
    next: next(cwd, context, win),
    window: win,
    load_pct: context != null ? Math.round((context / win) * 1000) / 10 : null,
    siblings: brain ? liveSince(brain, session, new Date(Date.now() - DAY).toISOString(), [], new Date().toISOString()).text.split("\n").filter(Boolean) : [],
    collisions: brain ? collisions(brain, session) : [],
    inbox: brain ? triageCounts(brain) : null,
    context,
    coldstart: scores.length ? Number(scores[scores.length - 1].score) : null,
  };
}
