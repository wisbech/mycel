// What is new in the inbox since the owner last saw it: a root fingerprint plus an `fp` live event per seen brief.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { type Brain, hasPersonalRoot, listBrains, rootDir } from "./brain";
import { readFront } from "./front";
import { append, read, sanitize } from "./live";

const SHOWN = 10;
const NOT_OWNER = ["digest", "coldstart"]; // their briefs are not read by the owner

export function fingerprint(b: Brain): string {
  const h = createHash("sha256");
  const walk = (rel: string) => {
    for (const e of readdirSync(join(b.dir, rel), { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith(".") || (b.isRoot && !rel && (e.name === "live" || e.name === "knowledge"))) continue;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) h.update(`${p}\0${readFileSync(join(b.dir, p), "utf8")}\0`);
    }
  };
  walk("");
  return h.digest("hex");
}

/** Captures since the last brief that recorded an `fp`; "" when nothing changed or anything fails (hooks never throw). */
export function newSince(session: string): string {
  try {
    if (!hasPersonalRoot()) return ""; // no personal inbox to report on
    const root = listBrains()[0];
    const last = read("root", { types: ["fp"] }).filter((e) => !NOT_OWNER.includes(e.writer)).pop();
    const fp = fingerprint(root);
    if (last?.fp === fp) return "";
    const since = last?.ts ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const inbox = join(rootDir(), "inbox");
    const items = (existsSync(inbox) ? readdirSync(inbox).filter((f) => f.endsWith(".md")) : [])
      .map((f) => ({ id: f.slice(0, -3), ...readFront(readFileSync(join(inbox, f), "utf8")) }))
      .filter((c) => String(c.meta.date) > since)
      .sort((a, b) => String(b.meta.date).localeCompare(String(a.meta.date)) || b.id.localeCompare(a.id));
    const groups = new Map<string, string[]>();
    for (const c of items.slice(0, SHOWN)) {
      const kind = String(c.meta.kind || c.meta.type || "capture");
      const title = String(c.meta.title || c.body.trim().split("\n")[0].slice(0, 80));
      const note = String(c.meta.note ?? "");
      groups.set(kind, [...(groups.get(kind) ?? []), `- ${title}${note ? ` — "${note}"` : ""} (${c.id})`]);
    }
    if (!groups.size) return "";
    const out = [...groups].map(([k, ls]) => `${k}:\n${ls.join("\n")}`).join("\n");
    if (!NOT_OWNER.includes(sanitize(session))) append("root", session, "fp", { fp });
    return items.length > SHOWN ? `${out}\n+${items.length - SHOWN} more` : out;
  } catch { return ""; }
}
