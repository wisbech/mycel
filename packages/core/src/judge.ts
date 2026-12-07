// Done you can trust (phase 2A spec): goal checks that run, verdicts in the log, goal changes as decisions.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Brain } from "./brain";
import { parseSections, readCard } from "./card";
import { writeFront } from "./front";
import { append, read } from "./live";
import { isShared } from "./share";

export type Check = { kind: "run" | "human"; text: string };

/** `run: <cmd>` or `human: <judgment>`; anything else is no goal check. */
export function parseCheck(v: unknown): Check | null {
  const m = String(v ?? "").match(/^(run|human):\s*(\S[\s\S]*)$/);
  return m ? { kind: m[1] as Check["kind"], text: m[2].trim() } : null;
}

const cardPath = (b: Brain) => join(b.dir, "card.md");
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();

function sh(cmd: string, cwd: string, timeout: number): { exit: number; tail: string } {
  const p = spawnSync("sh", ["-c", cmd], { cwd, timeout, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { exit: p.status ?? -1, tail: `${p.stdout ?? ""}${p.stderr ?? ""}${p.error ? String(p.error) : ""}`.slice(-2000) };
}

/** The latest verdict on this exact goal check, if any. */
export function latestVerdict(brain: string, check: unknown) {
  return read(brain, { types: ["verdict"] }).filter((e) => e.lever === undefined && e.check === String(check)).pop() ?? null;
}

export type Lever = { name: string; check: Check; pass?: boolean; exit?: number };

/** Lines under the card's `## Levers` that end in ``check: `run: <cmd>` `` or ``check: `human: <judgment>` ``: more than one way to move the goal. */
export function levers(body: string): Lever[] {
  const out: Lever[] = [];
  for (const m of (parseSections(body).levers ?? "").matchAll(/^- (.+?):.*check:\s*`([^`]+)`/gm)) {
    const check = parseCheck(m[2]);
    if (check) out.push({ name: m[1].trim(), check });
  }
  return out;
}

/** The latest verdict on a lever, if any. */
export const latestLeverVerdict = (brain: string, l: Lever) =>
  read(brain, { types: ["verdict"] }).filter((e) => e.lever === l.name && e.check === `${l.check.kind}: ${l.check.text}`).pop() ?? null;

/** Runs a `run:` goal check and every `run:` lever on a throwaway worktree of HEAD and records the verdicts. `human:` ones only report. Levers are signals: only the goal check passes or fails. */
export function judge(b: Brain, session: string): { kind: Check["kind"]; text: string; pass?: boolean; exit?: number; head?: string; tail?: string; levers: Lever[] } {
  const { meta, body } = readCard(b);
  const raw = meta.goal_check;
  const c = parseCheck(raw);
  if (!c) throw new Error("the card has no goal check (`run: <cmd>` or `human: <judgment>`); run the define move");
  const ls = levers(body);
  if (c.kind === "human" && !ls.some((l) => l.check.kind === "run")) return { ...c, levers: ls };
  const repo = dirname(b.dir);
  const head = git(repo, "rev-parse", "HEAD");
  const base = join(homedir(), ".cache", "mycel", b.name);
  mkdirSync(base, { recursive: true });
  const wt = mkdtempSync(join(base, "judge-"));
  let r;
  try {
    git(repo, "worktree", "add", "--detach", "-q", wt, head);
    const cwd = join(wt, git(repo, "rev-parse", "--show-prefix"));
    if (c.kind === "run") r = sh(c.text, cwd, 10 * 60 * 1000);
    for (const l of ls) {
      if (l.check.kind !== "run") continue;
      l.exit = sh(l.check.text, cwd, 10 * 60 * 1000).exit;
      l.pass = l.exit === 0;
      append(b.name, session, "verdict", { lever: l.name, check: `run: ${l.check.text}`, head, pass: l.pass, exit: l.exit });
    }
  } finally {
    try { git(repo, "worktree", "remove", "--force", wt); } catch {}
    rmSync(wt, { recursive: true, force: true });
  }
  if (!r) return { ...c, head, levers: ls };
  const pass = r.exit === 0;
  append(b.name, session, "verdict", { check: String(raw), head, pass, exit: r.exit, tail: r.tail });
  return { ...c, pass, exit: r.exit, head, tail: r.tail, levers: ls };
}

/** Ratifying a `run:` check as passed needs a passing verdict on that same check. */
export function assertRatifiable(b: Brain): void {
  const raw = readCard(b).meta.goal_check;
  if (parseCheck(raw)?.kind !== "run") return;
  if (latestVerdict(b.name, raw)?.pass !== true) throw new Error("no passing verdict on the current goal check; run `mycel judge` first");
}

/** The one way to set or change the goal or its check: card, `## Goal trail` and a decision event. */
export function setGoal(b: Brain, session: string, change: { goal?: string; check?: string }, why: string): void {
  if (change.check !== undefined && !parseCheck(change.check)) throw new Error("a goal check is `run: <cmd>` or `human: <judgment>`");
  const { meta, body } = readCard(b);
  if (change.goal !== undefined) meta.goal = change.goal;
  if (change.check !== undefined) meta.goal_check = change.check;
  const line = `- ${new Date().toISOString().slice(0, 10)} goal: ${meta.goal ?? ""} · check: ${meta.goal_check ?? ""} — ${why}`;
  const at = body.indexOf("## Goal trail\n");
  let next: string;
  if (at < 0) next = `${body.replace(/\s*$/, "\n")}## Goal trail\n${line}\n`;
  else {
    const end = body.indexOf("\n## ", at + 1);
    next = end < 0 ? `${body.replace(/\s*$/, "\n")}${line}\n` : `${body.slice(0, end).replace(/\s*$/, "\n")}${line}${body.slice(end)}`;
  }
  writeFileSync(cardPath(b), writeFront(meta, next));
  append(b.name, session, "decision", { text: why, ...change });
}

/** Card goal/goal_check values that no decision declared (template placeholders excepted). */
/** `- <date> goal: … · check: … — <why>` lines of the card's `## Goal trail`, oldest first. */
function trail(body: string): { goal: string; check: string }[] {
  const at = body.indexOf("## Goal trail\n");
  if (at < 0) return [];
  const end = body.indexOf("\n## ", at + 1);
  // shortcut: a goal containing " · check: " or a check containing " — " splits wrong; fine until one does
  return [...body.slice(at, end < 0 ? undefined : end).matchAll(/^- \S+ goal: (.*?) · check: (.*?) — /gm)].map((m) => ({ goal: m[1], check: m[2] }));
}

export function undeclaredGoal(b: Brain): string[] {
  const { meta, body } = readCard(b);
  // The live log is per machine; the committed, reviewed goal trail wins, so a fresh clone or CI passes.
  const t = trail(body);
  const ds: Record<string, unknown>[] = isShared(b.dir) || t.length ? t : read(b.name, { types: ["decision"] });
  const out: string[] = [];
  for (const [field, key] of [["goal", "goal"], ["goal_check", "check"]] as const) {
    const v = String(meta[field] ?? "");
    const declared = ds.filter((e) => e[key] !== undefined).pop();
    if (declared ? String(declared[key]) !== v : v !== "" && v !== "none yet") out.push(field);
  }
  return out;
}

/** Ticks open subgoals whose ``verify: `cmd` `` exits 0 in the repo root. CLI only: hooks never run commands. */
export function verifySubgoals(b: Brain, session: string): string[] {
  if (!existsSync(cardPath(b))) return [];
  const text = readFileSync(cardPath(b), "utf8");
  const ticked: string[] = [];
  const out = text.split("\n").map((l) => {
    const m = l.match(/^(\s*- )\[ \](.*verify:\s*`([^`]+)`.*)$/);
    if (!m || sh(m[3], dirname(b.dir), 2 * 60 * 1000).exit !== 0) return l;
    ticked.push(m[2].trim());
    append(b.name, session, "verdict", { subgoal: m[2].trim(), pass: true });
    return `${m[1]}[x]${m[2]}`;
  });
  if (ticked.length) writeFileSync(cardPath(b), out.join("\n"));
  return ticked;
}
