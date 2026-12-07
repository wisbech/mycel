// Team governance (M3): event-sourced proposals, ratification votes and quorum on a shared brain.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isSharedDir, type Brain } from "./brain";
import { appendSubgoal, matchSubgoal, readCard, tickSubgoal } from "./card";
import { readFront } from "./front";
import { parseCheck, setGoal } from "./judge";
import { append, eventId, read, type LiveEvent } from "./live";
import { protectedChanges } from "./share";

export type GovernanceConfig = { shared: boolean; owners: string[]; quorum: number };
export type GovernanceItem = {
  id: string; kind: "proposal" | "subgoal_done" | "decision_proposal"; actor: string; ts: string; text: string;
  target?: string; goal?: string; check?: string; proposalKind?: string; evidence?: string;
  protected: boolean; approvals: string[]; rejections: string[]; quorum: number; status: "pending" | "approved" | "rejected";
};

const KINDS = ["proposal", "subgoal_done", "decision_proposal"];
const PROTECTED_TARGETS = ["goal", "goal_check", "map.md", "ontology.md"];

function list(v: unknown): string[] {
  const s = String(v ?? "").trim();
  let parts: unknown[] = [];
  if (s.startsWith("[")) { try { parts = JSON.parse(s); } catch {} } else parts = s.split(",");
  return [...new Set((Array.isArray(parts) ? parts : []).map((p) => String(p).trim()).filter(Boolean))];
}

export function governanceConfig(brainDir: string): GovernanceConfig {
  const map = join(brainDir, "map.md");
  const meta = readFront(existsSync(map) ? readFileSync(map, "utf8") : "").meta;
  const owners = meta.owners !== undefined ? list(meta.owners) : meta.owner !== undefined ? list(String(meta.owner)) : [];
  const q = Math.floor(Number(meta.quorum ?? 1));
  return { shared: isSharedDir(brainDir), owners, quorum: Number.isFinite(q) && q >= 1 ? q : 1 };
}

export function proposeSubgoalDone(brain: Brain, session: string, subgoal: string, evidence?: string): string {
  return eventId(append(brain, session, "subgoal_done", { subgoal, ...(evidence ? { evidence } : {}) }));
}

export function proposeDecision(brain: Brain, session: string, opts: { text: string; goal?: string; check?: string; target?: "goal" | "goal_check" | "map.md" | "ontology.md" | "decision" }): string {
  if (opts.check !== undefined && !parseCheck(opts.check)) throw new Error("a goal check is `run: <cmd>` or `human: <judgment>`");
  return eventId(append(brain, session, "decision_proposal", {
    text: opts.text,
    ...(opts.goal !== undefined ? { goal: opts.goal } : {}),
    ...(opts.check !== undefined ? { check: opts.check } : {}),
    ...(opts.target !== undefined ? { target: opts.target } : {}),
  }));
}

const matches = (e: LiveEvent, id: string) => eventId(e) === id || `${String(e.actor ?? "")}/${eventId(e)}` === id;

export function ratify(brain: Brain, session: string, proposalId: string, vote: "approve" | "reject", reason?: string): string {
  const target = read(brain).find((e) => KINDS.includes(e.type) && matches(e, proposalId));
  if (!target) throw new Error(`no proposal ${proposalId} to ratify`);
  return eventId(append(brain, session, "ratify", { proposal: eventId(target), vote, ...(reason ? { reason } : {}) }));
}

export function governanceStatus(brain: Brain, opts?: { includeResolved?: boolean }): { config: GovernanceConfig; items: GovernanceItem[] } {
  const config = governanceConfig(brain.dir);
  const all = read(brain);
  const resolved = new Set(all.filter((e) => e.type === "resolved").map((e) => String(e.proposal ?? "")));
  const votes = new Map<string, Map<string, string>>(); // proposal -> voter -> latest vote
  for (const e of all) {
    if (e.type !== "ratify") continue;
    const p = String(e.proposal ?? "");
    if (!votes.has(p)) votes.set(p, new Map());
    votes.get(p)!.set(String(e.actor ?? e.writer), String(e.vote));
  }
  const items: GovernanceItem[] = [];
  for (const e of all) {
    if (!KINDS.includes(e.type)) continue;
    const id = eventId(e);
    if (resolved.has(id) && opts?.includeResolved !== true) continue;
    const eligible = [...(votes.get(id) ?? [])].filter(([v]) => config.owners.length === 0 || config.owners.includes(v));
    const approvals = eligible.filter(([, v]) => v === "approve").map(([v]) => v);
    const rejections = eligible.filter(([, v]) => v === "reject").map(([v]) => v);
    const dp = e.type === "decision_proposal";
    const isProtected = dp && (e.goal !== undefined || e.check !== undefined || PROTECTED_TARGETS.includes(String(e.target ?? "")));
    const quorum = isProtected ? config.quorum : 1;
    const str = (v: unknown) => (v === undefined ? undefined : String(v));
    items.push({
      id, kind: e.type as GovernanceItem["kind"], actor: String(e.actor ?? e.writer), ts: e.ts,
      text: String((dp ? e.text : e.type === "subgoal_done" ? e.subgoal : e.text) ?? ""),
      target: str(e.target), goal: str(e.goal), check: str(e.check), proposalKind: str(e.kind), evidence: str(e.evidence),
      protected: isProtected, approvals, rejections, quorum,
      status: rejections.length > 0 ? "rejected" : approvals.length >= quorum ? "approved" : "pending",
    });
  }
  return { config, items };
}

export function materialize(brain: Brain, session: string, opts?: { apply?: boolean }): { applied: string[]; skipped: string[]; prRequired: string[]; plan: string[] } {
  const out = { applied: [] as string[], skipped: [] as string[], prRequired: [] as string[], plan: [] as string[] };
  const card = join(brain.dir, "card.md");
  const apply = opts?.apply === true;
  const done = (id: string) => { out.applied.push(id); append(brain, session, "resolved", { proposal: id, outcome: "applied" }); };
  for (const item of governanceStatus(brain).items) {
    if (item.status !== "approved") { out.skipped.push(item.id); continue; }
    if (item.kind === "proposal" && item.proposalKind === "subgoal") {
      out.plan.push(`${item.id}: add subgoal "${item.text}"`);
      if (!apply) continue;
      appendSubgoal(card, item.text);
      done(item.id);
    } else if (item.kind === "proposal") {
      out.plan.push(`${item.id}: note "${item.text}"`);
      if (apply) done(item.id);
    } else if (item.kind === "subgoal_done") {
      const hit = matchSubgoal(readCard(card).subgoals, item.text);
      if (typeof hit === "string") { out.skipped.push(item.id); continue; }
      out.plan.push(`${item.id}: ${hit.done ? "already ticked" : "tick"} "${item.text}"`);
      if (!apply) continue;
      tickSubgoal(card, item.text);
      done(item.id);
    } else if (item.target === "map.md" || item.target === "ontology.md") {
      out.prRequired.push(`${item.id}:${item.target}`);
      out.skipped.push(item.id);
    } else if (item.goal !== undefined || item.check !== undefined) {
      out.plan.push(`${item.id}: set goal/check — ${item.text}`);
      if (!apply) continue;
      setGoal(brain, session, { goal: item.goal, check: item.check }, item.text);
      done(item.id);
    } else {
      out.plan.push(`${item.id}: decision "${item.text}"`);
      if (!apply) continue;
      append(brain, session, "decision", { text: item.text });
      done(item.id);
    }
  }
  return out;
}

export function checkProtectedQuorum(brain: Brain, base: string): { changes: string[]; approved: string[]; unapproved: string[] } {
  const changes = protectedChanges(brain, base);
  const ok = governanceStatus(brain, { includeResolved: true }).items.filter((i) => i.kind === "decision_proposal" && i.status === "approved");
  const covered = (c: string) =>
    c.endsWith("card.md goal") ? ok.some((i) => i.goal !== undefined || i.target === "goal")
    : c.endsWith("card.md goal_check") ? ok.some((i) => i.check !== undefined || i.target === "goal_check")
    : c.endsWith("map.md") ? ok.some((i) => i.target === "map.md")
    : c.endsWith("ontology.md") ? ok.some((i) => i.target === "ontology.md")
    : false;
  return { changes, approved: changes.filter(covered), unapproved: changes.filter((c) => !covered(c)) };
}
