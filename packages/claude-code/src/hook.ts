// Claude Code adapter: hook stdin JSON -> core calls -> stdout (injected as context).
// Never breaks the session: every error is logged to live/.errors.log and the hook prints nothing.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { cacheBase, findBrain, hasPersonalRoot, repoRelative, rootDir } from "../../core/src/brain";
import { buildBrief, liveSince } from "../../core/src/brief";
import { diffStat, flagUncaptured, lastAssistantText, lastUserText, readTail, recordNext } from "../../core/src/end";
import { append, collisions, loadCursor, myFiles, saveCursor } from "../../core/src/live";
import { newSince } from "../../core/src/news";
import { moves, next, nextMoveSection } from "../../core/src/next";
import { privateRefs } from "../../core/src/share";

type HookInput = { session_id?: string; cwd?: string; prompt?: string; transcript_path?: string; tool_input?: { file_path?: string } };

/** Context of the transcript's last call: input + cache read + cache creation tokens; null without usage. */
function lastContext(transcript: string): number | null {
  if (!transcript || !existsSync(transcript)) return null;
  const lines = readTail(transcript).split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let u;
    try { u = JSON.parse(lines[i])?.message?.usage; } catch { continue; }
    if (u) return (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  }
  return null;
}

function logError(event: string, e: unknown): void {
  try {
    // Standalone hooks never create $MYCEL_ROOT.
    const log = hasPersonalRoot() ? join(rootDir(), "live", ".errors.log") : join(cacheBase(), "errors.log");
    mkdirSync(dirname(log), { recursive: true });
    appendFileSync(log, `${new Date().toISOString()} ${event} ${e instanceof Error ? e.message : String(e)}\n`);
  } catch {}
}

export function runHook(event: string, stdin: string, cwd: string): string {
  try {
    const input: HookInput = JSON.parse(stdin);
    const session = process.env.MYCEL_WRITER || input.session_id || "unknown";
    const dir = input.cwd ?? cwd;
    const transcript = input.transcript_path ?? "";
    const brain = findBrain(dir);
    const cursor = loadCursor(session, brain);
    const now = new Date().toISOString();
    if (!brain) {
      // A folder with no brain hears from mycel once, and only to seed it.
      if (event !== "UserPromptSubmit" || cursor) return "";
      const n = next(dir, lastContext(transcript));
      const news = newSince(session);
      const out = [n.move === "seed" ? nextMoveSection(n) : "", news ? `## New since you were here\n${news}` : ""].filter(Boolean).join("\n\n");
      if (out) saveCursor(session, { ts: now, touched: [], lastNext: "" }, brain);
      return out;
    }
    switch (event) {
      case "UserPromptSubmit": {
        if (!cursor) {
          saveCursor(session, { ts: now, touched: [], lastNext: "" }, brain);
          return buildBrief(brain, input.prompt ?? "", session, nextMoveSection(next(dir, lastContext(transcript))));
        }
        const live = liveSince(brain, session, cursor.ts, cursor.seen ?? [], now);
        const lines = [live.text, ...collisions(brain, session, cursor)].filter(Boolean);
        // Only handoff and triage may interrupt later prompts, once per session each.
        const nudged = new Set(cursor.nudged ?? []);
        const nudge = moves(dir, lastContext(transcript)).find((m) => (m.move === "handoff" || m.move === "triage") && !nudged.has(m.move));
        if (nudge) {
          nudged.add(nudge.move);
          lines.push(`→ next move: ${nudge.move}: ${nudge.reason} (${nudge.command})`);
        }
        saveCursor(session, { ...cursor, ts: now, seen: live.seen, nudged: [...nudged] }, brain);
        return lines.length ? `## mycel live\n${lines.join("\n")}` : "";
      }
      case "PostToolUse": {
        const p = input.tool_input?.file_path;
        if (!p) return "";
        // Privacy guard: a shared brain never links into a private one; block feeds the reason back to the agent.
        const abs = resolve(dir, p);
        const leaks = abs.startsWith(brain.dir + "/") && abs.endsWith(".md") && existsSync(abs) ? privateRefs(readFileSync(abs, "utf8"), brain) : [];
        const f = repoRelative(brain, dir, p);
        if (f !== null && !myFiles(brain, session).includes(f)) append(brain, session, "intent", { files: [f] });
        return leaks.length ? JSON.stringify({ decision: "block", reason: `mycel: ${brain.name} is a shared brain; remove refs into private brains: ${leaks.join(", ")}` }) : "";
      }
      case "Stop": {
        const t = input.transcript_path ?? "";
        recordNext(brain, session, lastAssistantText(t), diffStat(dir));
        flagUncaptured(brain, session, lastUserText(t));
        return "";
      }
      default:
        return "";
    }
  } catch (e) {
    logError(event, e);
    return "";
  }
}
