// Per-turn state: runs on every Stop (bursts are abandoned more often than closed), no model turn.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { learnedRules } from "./intent";
import { type Brain, hasPersonalRoot } from "./brain";
import { append, loadCursor, read, sanitize, saveCursor } from "./live";

type Line = { type?: string; message?: { content?: unknown } };

function textOf(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  if (content.some((c) => c?.type === "tool_result")) return null;
  const t = content.filter((c) => c?.type === "text").map((c) => String(c.text)).join("\n");
  return t || null;
}

/** The last `bytes` of a file, starting on a whole line. Transcripts grow to tens of MB; Stop runs every turn. */
export function readTail(path: string, bytes = 256 * 1024): string {
  const size = statSync(path).size;
  const start = Math.max(0, size - bytes);
  const buf = Buffer.alloc(size - start);
  const fd = openSync(path, "r");
  try { readSync(fd, buf, 0, buf.length, start); } finally { closeSync(fd); }
  const text = buf.toString("utf8");
  return start === 0 ? text : text.slice(text.indexOf("\n") + 1);
}

function last(transcriptPath: string, type: "user" | "assistant"): string {
  if (!existsSync(transcriptPath)) return "";
  const lines = readTail(transcriptPath).split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let l: Line;
    try { l = JSON.parse(lines[i]); } catch { continue; }
    if (l.type !== type) continue;
    const t = textOf(l.message?.content);
    if (t) return t;
  }
  return "";
}

/** Final paragraph of the last assistant message, ≤ 500 chars. */
export function lastAssistantText(transcriptPath: string): string {
  const paras = last(transcriptPath, "assistant").trim().split(/\n\s*\n/);
  return paras[paras.length - 1].trim().slice(0, 500);
}

/** The last thing the owner typed (not tool results), ≤ 16000 chars. */
export function lastUserText(transcriptPath: string): string {
  return last(transcriptPath, "user").trim().slice(0, 16000);
}

export function diffStat(cwd: string): string {
  try {
    return execFileSync("git", ["-C", cwd, "diff", "--stat", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().slice(0, 1000);
  } catch {
    return "";
  }
}

const blank = () => ({ ts: new Date().toISOString(), touched: [] as string[], lastNext: "" });

/** A scrape (Stop hook) is deduped per session; an explicit next step (`mycel end --next`) is always the owner's record. */
export function recordNext(brain: string | Brain, session: string, text: string, diff: string, explicit = false): boolean {
  const c = loadCursor(session, brain) ?? blank();
  if (!explicit && text === c.lastNext) return false;
  append(brain, session, "next", { text, diff, ...(explicit ? { explicit: true } : {}) });
  saveCursor(session, { ...c, lastNext: text }, brain);
  return true;
}

const IDEA = /\b(what if|idea|btw|i think we should|maybe we)\b/i;

/** Coarse retrospect (spec §4.0): an idea or link the owner voiced this turn that nobody captured. */
export function flagUncaptured(brain: string | Brain, session: string, userText: string): boolean {
  // A turn the harness wrote (a subagent's report, a task notice) is not the owner speaking.
  if (/<(agent-message|task-notification|cross-session-message|system-reminder|ci-monitor-event)\b/i.test(userText)) return false;
  const t = userText.toLowerCase();
  const learned = Object.entries(learnedRules()).some(([k, r]) => r === "capture" && k && t.includes(k));
  if (!(/https?:\/\//.test(t) || IDEA.test(userText) || learned)) return false;
  const since = (loadCursor(session, brain) ?? blank()).ts;
  const me = sanitize(session);
  // Captures go to the personal root's log, or to the brain's own in standalone and shared brains.
  const homes: (string | Brain)[] = hasPersonalRoot() ? ["root", brain] : [brain];
  if (homes.some((h) => read(h, { sinceTs: since, types: ["capture"] }).some((e) => e.writer === me))) return false;
  append(brain, session, "uncaptured", { text: userText.slice(0, 16000) });
  return true;
}

/** Closes an uncaptured thought: the owner captured it, or killed it. */
export function dismissUncaptured(brain: string | Brain, uncapturedId: string, writer: string, outcome: "captured" | "killed", reason?: string): void {
  append(brain, writer, "uncaptured_resolved", { uncaptured: uncapturedId, outcome, ...(reason ? { reason } : {}) });
}
