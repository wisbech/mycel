// card.md, parsed once: sections, subgoals, and the two edits mycel makes to the subgoal list.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Brain } from "./brain";
import { type Meta, readFront } from "./front";

/** `text` is the label without checkbox and `[id]` (a `verify:` stays); `lineIndex` counts within the parsed string. */
export type Subgoal = { id?: string; done: boolean; text: string; verify?: string; raw: string; lineIndex: number };
export type CardData = { path: string; meta: Meta; body: string; sections: Record<string, string>; subgoals: Subgoal[] };

/** `## Heading` (lowercased) -> section text. */
export function parseSections(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let cur = "";
  for (const line of body.split(/\r?\n/)) {
    const h = line.match(/^##\s+(.*)$/);
    if (h) { cur = h[1].trim().toLowerCase(); out[cur] = ""; }
    else if (cur) out[cur] += line + "\n";
  }
  for (const k in out) out[k] = out[k].trim();
  return out;
}

/** The `## Subgoals` section's lines [from, to); from is -1 when missing. */
function bounds(lines: string[]): { from: number; to: number } {
  const from = lines.findIndex((l) => /^##\s+subgoals\s*$/i.test(l));
  if (from < 0) return { from, to: lines.length };
  const next = lines.findIndex((l, i) => i > from && /^##\s/.test(l));
  return { from, to: next < 0 ? lines.length : next };
}

export function parseSubgoals(body: string): Subgoal[] {
  const lines = body.split(/\r?\n/);
  const { from, to } = bounds(lines);
  if (from < 0) return [];
  const out: Subgoal[] = [];
  for (let i = from + 1; i < to; i++) {
    const m = lines[i].match(/^\s*- \[([ xX])\](?:\s+(.*))?$/);
    if (!m) continue;
    const tag = (m[2] ?? "").match(/^\[([\w.-]+)\](?:\s+|$)/);
    const text = (m[2] ?? "").slice(tag?.[0].length ?? 0).trim();
    out.push({ id: tag?.[1], done: m[1] !== " ", text, verify: text.match(/verify:\s*`([^`]+)`/)?.[1], raw: lines[i], lineIndex: i });
  }
  return out;
}

const readIf = (p: string) => (existsSync(p) ? readFileSync(p, "utf8") : "");

export function readCard(brainOrPath: Brain | string): CardData {
  const path = typeof brainOrPath === "string" ? brainOrPath : join(brainOrPath.dir, "card.md");
  const { meta, body } = readFront(readIf(path));
  return { path, meta, body, sections: parseSections(body), subgoals: parseSubgoals(body) };
}

export const cardNextStep = (card: CardData): string => String(card.meta.next_step ?? "").trim() || card.sections["next step"] || "";
export const cardStartHere = (card: CardData): string => String(card.meta.start_here ?? "").trim();

/** By id, then exact text, then substring; an open subgoal wins over a done one, and two substring hits are never guessed. */
export function matchSubgoal(subgoals: Subgoal[], query: string): Subgoal | "ambiguous" | "not_found" {
  const norm = (s: string) => s.trim().toLowerCase();
  const want = norm(query);
  if (!want) return "not_found";
  const idOnly = /^\[[^\]]+\]$/.test(want) || (/^[a-z]\d+$/.test(want) && subgoals.some((s) => s.id !== undefined));
  const tiers: ((s: Subgoal) => boolean)[] = [
    (s) => s.id !== undefined && [norm(s.id), `[${norm(s.id)}]`].includes(want),
    ...(idOnly ? [] : [
      (s: Subgoal) => [s.text, s.text.replace(/\s*verify:\s*`[^`]+`/, ""), `[${s.id}] ${s.text}`].some((t) => norm(t) === want),
      (s: Subgoal) => norm(s.text).includes(want),
    ]),
  ];
  for (const [i, hit] of tiers.entries()) {
    const all = subgoals.filter(hit);
    if (!all.length) continue;
    const open = all.filter((s) => !s.done);
    const pool = open.length ? open : all;
    return i === 2 && pool.length > 1 ? "ambiguous" : pool[0];
  }
  return "not_found";
}

export function tickSubgoal(cardPath: string, query: string): "ticked" | "already_done" | "ambiguous" | "not_found" {
  const text = readIf(cardPath);
  const hit = matchSubgoal(parseSubgoals(text), query);
  if (typeof hit === "string") return hit;
  if (hit.done) return "already_done";
  const lines = text.split("\n");
  lines[hit.lineIndex] = lines[hit.lineIndex].replace("- [ ]", "- [x]");
  writeFileSync(cardPath, lines.join("\n"));
  return "ticked";
}

export function appendSubgoal(cardPath: string, text: string): void {
  const lines = readIf(cardPath).split("\n");
  let { from, to } = bounds(lines);
  if (from < 0) {
    while (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push("", "## Subgoals");
    to = lines.length;
  } else while (to > from + 1 && lines[to - 1].trim() === "") to--; // keep the blank line before the next section
  lines.splice(to, 0, `- [ ] ${text}`);
  writeFileSync(cardPath, lines.join("\n").replace(/\n*$/, "\n"));
}
