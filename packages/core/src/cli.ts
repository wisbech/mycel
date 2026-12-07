#!/usr/bin/env bun
// mycel CLI. Human text first; the last stdout line is JSON. Exit 0 ok, 1 failure, 2 usage.
import { execFileSync, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveActor } from "./actor";
import { AGENTS_SNIPPET, flowAsset, PROJECT_TEMPLATES, ROOT_TEMPLATES } from "./assets";
import { type Brain, BRAIN_DIRS, findBrain, hasPersonalRoot, listBrains, registerBrain, repoRelative, rootDir } from "./brain";
import { buildBrief, liveSince, openUncapturedItems, pendingProposals, unroutedCaptures } from "./brief";
import { UnknownBrain, capture, outcome, propose, resolve as resolveProposal, route } from "./capture";
import { checkColdStart } from "./coldstart";
import { diffStat, dismissUncaptured, recordNext } from "./end";
import { assertRatifiable, judge, setGoal, verifySubgoals } from "./judge";
import { classify, expand, learn, ROUTES, type Route } from "./intent";
import { fingerprint } from "./news";
import { lint, mapDrift } from "./lint";
import { addSource, cursorDir, defaultSourcesDir, listSources, runFeed } from "./feed";
import { readFront } from "./front";
import { checkProtectedQuorum, governanceStatus, materialize, proposeDecision, proposeSubgoalDone, ratify } from "./govern";
import { append, eventId, loadCursor, read } from "./live";
import { MOVES, type Move, next, nextMoveSection, status } from "./next";
import { writeScan } from "./seed";
import { adapters, isShared, protectedChanges } from "./share";
import { sync, syncStatus } from "./sync";
import { guard as _guard, need, out, parse, Usage } from "./cli-helpers";
export { need, out, parse, Usage };

const SELF_DIR = dirname(fileURLToPath(import.meta.url));
const PKG_DIR = resolve(SELF_DIR, "..");
const USAGE = `usage: mycel [words…] | mycel -           one door (continue, capture, decide)
       mycel init [--root | [name]]       set up .mycel/ and agent adapters
       mycel brief [keywords…]            orient a fresh session
       mycel distill [subcommand]         analyze intake, apply approved items, dismiss noise
       mycel feed [run | list | add <p>]  run continuous scripts into intake
       mycel sync [--pull|--push|--status|--sign] sync shared brain over refs/mycel/<actor>
       mycel check [--lint | --judge | --coldstart] verify goal check, refs, map, and quorum
       mycel help --all                   show internal/plumbing commands`;

const PLUMBING = `plumbing (aliases, all still work):
       status next end decision actor learn skip flow capture propose resolve route outcome
       ratify materialize uncaptured lint judge protected adapters link seed coldstart fingerprint hook
       mycel init --link <name> <dir> | init --adapters [--dir repo] | init --scan | init project <name> [--dir .]
       mycel distill [status | apply | dismiss <id> [reason] | ratify <id> <approve|reject> | propose … | route <id> <brain> | outcome <id> <parked|proposed|killed>]
       mycel check [--lint | --judge | --coldstart | --protected <base> [--quorum]] [--all]`;

const DEFAULT_QUESTIONS = `1. What is this for, and why?
2. What is done, and what is the next step?
3. What must you never do here?
4. Where does an idea outside the current goal go?
5. How is "done" decided?
6. Which file would you open first to start work here, and why that one?`;

const flowText = (m: string) => flowAsset(m);

function initRoot(): void {
  const dir = rootDir();
  if (!dir) throw new Error("MYCEL_ROOT is empty; unset MYCEL_ROOT or set a path to initialize a personal root");
  mkdirSync(dir, { recursive: true });
  for (const [f, content] of Object.entries(ROOT_TEMPLATES)) {
    const dst = join(dir, f);
    if (!existsSync(dst)) writeFileSync(dst, content);
  }
  for (const d of ["inbox", "notes", "projects"]) mkdirSync(join(dir, d), { recursive: true });
  if (!existsSync(join(dir, ".gitignore"))) writeFileSync(join(dir, ".gitignore"), "live/\n");
  if (!existsSync(join(dir, ".git"))) execFileSync("git", ["init", "-q", dir]);
  out(`root brain at ${dir}`, { ok: true, dir });
}

function initProject(name: string, at: string): void {
  const base = resolve(at);
  // A brain can live in .mycel (the default), .brain or mycel; an existing one is reused, never duplicated.
  const dir = BRAIN_DIRS.map((n) => join(base, n)).find((d) => existsSync(join(d, "map.md"))) ?? join(base, ".mycel");
  const fresh = dir === join(base, ".mycel");
  if (fresh) {
    mkdirSync(join(dir, "notes"), { recursive: true });
    for (const [f, content] of Object.entries(PROJECT_TEMPLATES)) {
      const dst = join(dir, f);
      if (!existsSync(dst)) writeFileSync(dst, content.replaceAll("NAME", name));
    }
  }
  const registered = hasPersonalRoot(); // standalone: .mycel/ is the whole setup
  if (registered) registerBrain(name, dir); // throws when the name is taken
  out(`${fresh ? "project" : "reuse"} brain ${name} at ${dir}`, { ok: true, dir, existing: !fresh, registered });
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString("utf8");
}

function findOnPath(cmd: string): string | undefined {
  for (const d of (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")) {
    if (!d) continue;
    const p = join(d, cmd);
    try { accessSync(p, constants.X_OK); if (existsSync(p)) return p; } catch {}
  }
  return undefined;
}

// Add-on verbs, git-style: mycel-<verb>.mjs beside a bundled build, else a sibling package's bin/ inside `packages/`, else on PATH.
const BINS = (() => {
  if (basename(dirname(PKG_DIR)) !== "packages") return [];
  try { return readdirSync(dirname(PKG_DIR)).map((p) => join(dirname(PKG_DIR), p, "bin")).filter(existsSync); } catch { return []; }
})();
const addonPath = (verb: string) => {
  if (!/^[a-z][a-z-]*$/.test(verb)) return null;
  const bundled = join(SELF_DIR, `mycel-${verb}.mjs`);
  return existsSync(bundled) ? bundled : BINS.map((d) => join(d, `mycel-${verb}.ts`)).find(existsSync) ?? findOnPath(`mycel-${verb}`) ?? null;
};
const addonVerbs = () => [...new Set(BINS.flatMap((d) => readdirSync(d)).filter((f) => /^mycel-.+\.ts$/.test(f)).map((f) => f.slice(6, -3)))].sort();

function addon(verb: string, args: string[], cwd: string): number {
  const p = addonPath(verb);
  if (!p) throw new Error(`no add-on provides ${verb} (install the package that ships mycel-${verb})`);
  const script = p.endsWith(".ts") || p.endsWith(".mjs");
  const r = spawnSync(script ? process.execPath : p, script ? [p, ...args] : args, { cwd, stdio: "inherit" });
  return r.status ?? 1;
}

// Shared by add-on CLIs: the same session resolution and error handling as core verbs.
export const sessionOf = (flags: Record<string, string[]>) => process.env.MYCEL_WRITER ?? flags.session?.[0] ?? process.env.MYCEL_SESSION ?? process.env.CLAUDE_CODE_SESSION_ID ?? `cli-${process.pid}`;

export const guard = (fn: () => Promise<number> | number) => _guard(fn, USAGE);

export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
  const { pos, flags } = parse(argv);
  const session = sessionOf(flags);
  const here = () => findBrain(cwd);
  // The brain events go to: this folder's, else the personal root (never created for a standalone repo).
  const home = (): string | Brain => here() ?? "root";
  const [verb, ...rest] = pos;
  // The context size comes from the agent's adapter; without it there is no handoff row.
  const context = () => (flags.context ? Number(flags.context[0]) : null);
  // The context window comes from the agent's adapter (`--window`); MYCEL_CONTEXT_WINDOW is the env fallback.
  const windowTokens = () => (flags.window ? Number(flags.window[0]) : undefined);
  const showNext = () => {
    const b = here();
    const ticked = b && !b.isRoot ? verifySubgoals(b, session) : [];
    if (ticked.length && !flags.json) console.log(ticked.map((t) => `verified: ${t}`).join("\n"));
    const n = next(cwd, context(), windowTokens());
    if (flags.json) out("", n);
    else out(`${n.move}: ${n.reason} (${n.command})\n\n## Flow\n${flowText(n.move) || "(no flow file)"}`, n);
  };
  const addonArgs = () => { const i = argv.indexOf(verb); return argv.filter((_, j) => j !== i); };
  return guard(async () => {
    // `next` and `status` followed by words are the owner's words, not the verbs.
    switch ((verb === "next" || verb === "status") && rest.length ? "words" : verb) {
      case undefined: throw new Usage();
      case "init": {
        if (flags.root || rest[0] === "root") initRoot();
        else if (flags.link) registerBrain(flags.link[0], resolve(need(rest, 1)[0])), out(`linked brain ${flags.link[0]} → ${resolve(rest[0])}`, { ok: true, dir: resolve(rest[0]) });
        else if (flags.scan) return main(["seed", "--scan"], cwd);
        else if (rest[0] === "project") initProject(need(rest, 2)[1], flags.dir?.[0] ?? cwd);
        else if (rest.length) initProject(rest[0], flags.dir?.[0] ?? cwd);
        else if (!flags.adapters) {
          const target = resolve(flags.dir?.[0] ?? cwd);
          const derived = basename(target).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "project";
          initProject(derived, target);
        }
        if (flags.adapters) {
          const files = adapters(resolve(flags.dir?.[0] ?? cwd), AGENTS_SNIPPET);
          out(`wrote ${files.join(", ")}`, { files });
        }
        break;
      }
      case "distill": {
        const sub = rest[0];
        // Re-enter main with the plumbing verb: `distill X …` is `X …` minus the sub-word.
        const fwd = (v: string, ...pre: string[]) => { const i = argv.indexOf(verb); const j = argv.indexOf(sub, i + 1); return main([v, ...pre, ...argv.filter((_, k) => k !== i && k !== j)], cwd); };
        if (sub === "apply") return fwd("materialize", "--apply");
        if (sub === "dismiss") { need(rest, 2); return main(["uncaptured", "--dismiss", rest[1], ...rest.slice(2)], cwd); }
        if (sub === "ratify" || sub === "propose" || sub === "route" || sub === "outcome") return fwd(sub);
        if (sub !== undefined && sub !== "status") throw new Usage();
        const h = home();
        const b = here();
        const items = openUncapturedItems(h);
        const proposals = pendingProposals(h);
        const gov = b && !b.isRoot && isShared(b.dir) ? governanceStatus(b).items : [];
        const unrouted = unroutedCaptures(h);
        const drift = b && !b.isRoot ? mapDrift(b) : [];
        const human = [
          ...items.map((u) => `uncaptured ${u.id}: ${u.text}`),
          ...proposals.map((x) => `proposal: ${JSON.stringify(x)}`),
          ...gov.map((g) => `governance: ${JSON.stringify(g)}`),
          ...unrouted.map((id) => `unrouted: ${id}`),
          ...drift.map((f) => `drift: ${f.file} ${f.problem} ${f.detail}`),
        ].join("\n");
        out(human || "nothing to distill", { uncaptured: items, proposals, governance: gov, unrouted, drift });
        break;
      }
      case "feed": {
        const sub = rest[0] ?? "run";
        const b = here();
        const sDir = flags.dir?.[0] ?? defaultSourcesDir(b);
        const cDir = cursorDir(b);
        if (sub === "list") {
          const sources = listSources(sDir, cDir);
          out(sources.map((s) => `${s.name}\t${s.path}${s.cursor ? `\tcursor=${s.cursor}` : ""}`).join("\n") || "no feed sources", { sources, dir: sDir });
        } else if (sub === "add") {
          const src = addSource(need(rest, 2)[1], sDir, rest[2]);
          out(`added feed source ${src.name} → ${src.path}`, src);
        } else if (sub === "run") {
          const r = runFeed({ brain: b, sourcesDir: sDir, cursorsDir: cDir, writer: session });
          out(`feed: ${r.added.length} added from ${r.sources} sources${r.failed.length ? ` (failed: ${r.failed.join(", ")})` : ""}`, r);
          return r.failed.length ? 1 : 0;
        } else throw new Usage();
        break;
      }
      case "check": {
        if (flags.protected) return main(["protected", flags.protected[0], ...(flags.quorum ? ["--quorum"] : [])], cwd);
        if (flags.judge) return main(["judge"], cwd);
        if (flags.coldstart) {
          const b = here();
          if (!b || b.isRoot) throw new Error("no project brain here");
          const r = checkColdStart(b);
          out([...r.checks.map((c) => `${c.pass ? "PASS" : "FAIL"} ${c.id}: ${c.detail}`), `cold-start: ${r.score}/${r.total}`].join("\n"), r);
          return r.ok ? 0 : 1;
        }
        return main(["lint", ...(here() && !flags.all ? ["--here"] : [])], cwd);
      }
      case "brief": {
        const b = buildBrief(here(), rest.join(" "), session);
        out(b, { brain: here()?.name ?? "root", chars: b.length });
        break;
      }
      case "capture": {
        const from = flags["from-uncaptured"]?.[0];
        const item = from === undefined ? undefined : openUncapturedItems(home()).find((u) => u.id === from);
        if (from !== undefined && !item) throw new Error(`no open uncaptured thought ${from}`);
        const c = capture(rest.length || !item ? need(rest, 1).join(" ") : item.text, { links: flags.link, writer: session, brain: here(), ...(from ? { meta: { from_uncaptured: from } } : {}) });
        if (from) dismissUncaptured(home(), from, session, "captured");
        out(`captured ${c.id} → suggested brain: ${c.suggested}`, c);
        break;
      }
      case "actor": {
        const info = resolveActor({ cwd, refreshGh: Boolean(flags.refresh) });
        out(`${info.actor} (${info.source})`, info);
        break;
      }
      case "uncaptured": {
        const items = openUncapturedItems(home());
        const dismiss = flags.dismiss?.[0];
        if (dismiss !== undefined) {
          dismissUncaptured(home(), dismiss, session, "killed", rest.join(" ") || "dismissed");
          out("", { ok: true });
        } else if (rest.length) {
          const item = items.find((u) => u.id === rest[0]);
          if (!item) throw new Error(`no open uncaptured thought ${rest[0]}`);
          out(item.text, { item });
        } else out(items.map((u) => `${u.id}: ${u.text}`).join("\n"), { items });
        break;
      }
      case "route": need(rest, 2); route(rest[0], rest[1], session); out("", { ok: true }); break;
      case "propose": {
        if (flags.done) {
          const b = here();
          if (!b || b.isRoot) throw new Error("not in a project brain");
          out("", { id: proposeSubgoalDone(b, session, flags.done[0], flags.evidence?.[0]) });
          break;
        }
        if (flags.decision) {
          const b = here();
          if (!b || b.isRoot) throw new Error("not in a project brain");
          out("", { id: proposeDecision(b, session, { text: flags.decision[0], goal: flags.goal?.[0], check: flags.check?.[0], target: flags.target?.[0] as "goal" | "goal_check" | "map.md" | "ontology.md" | "decision" | undefined }) });
          break;
        }
        need(rest, 4);
        if (rest[2] !== "subgoal" && rest[2] !== "note") throw new Usage();
        out("", { id: propose(rest[0], rest[1], rest[2], rest.slice(3).join(" "), session) });
        break;
      }
      case "ratify": {
        const b = here();
        if (!b || b.isRoot) throw new Error("not in a project brain");
        need(rest, 2);
        const vote = rest[1];
        if (vote !== "approve" && vote !== "reject") throw new Usage();
        const id = ratify(b, session, rest[0], vote, rest.slice(2).join(" ") || undefined);
        out("", { id });
        break;
      }
      case "materialize": {
        const b = here();
        if (!b || b.isRoot) throw new Error("not in a project brain");
        const m = materialize(b, session, { apply: Boolean(flags.apply) });
        const lines = [...m.plan.map((p) => `plan: ${p}`), ...m.applied.map((id) => `applied: ${id}`), ...m.prRequired.map((p) => `PR required: ${p}`)];
        out(lines.join("\n") || "nothing to materialize", m);
        break;
      }
      case "sync": {
        const b = here();
        if (!b || b.isRoot) throw new Error("not in a project brain");
        if (flags.status) {
          const st = syncStatus(b);
          const human = [
            `${st.actor}: local ref ${st.localRef ? st.localRef.slice(0, 8) : "none"}, ${st.remotes.length} remote actor(s)${st.remotes.length ? `: ${st.remotes.map((x) => `${x.actor} (${x.signed ? "signed" : "unsigned"})`).join(", ")}` : ""}`,
            ...(st.brokenChains.length ? [`broken chains: ${st.brokenChains.join(", ")}`] : []),
          ].join("\n");
          out(human, st);
          return st.brokenChains.length ? 1 : 0;
        }
        const r = sync(b, { remote: flags.remote?.[0] || undefined, pullOnly: Boolean(flags.pull), pushOnly: Boolean(flags.push), dryRun: Boolean(flags["dry-run"]), sign: Boolean(flags.sign) });
        const human = [
          `${r.actor}: ${r.pushed ? "pushed" : r.offline ? "offline" : "not pushed"}`,
          `fetched: ${r.fetchedActors.join(", ") || "none"}`,
          ...(r.privacyBlocks.length ? [`privacy blocks: ${r.privacyBlocks.join("; ")}`] : []),
          ...(r.brokenChains.length ? [`broken chains: ${r.brokenChains.join(", ")}`] : []),
          ...(r.unsignedRemotes?.length ? [`unsigned remotes: ${r.unsignedRemotes.join(", ")}`] : []),
        ].join("\n");
        out(human, r);
        return r.privacyBlocks.length || r.brokenChains.length || r.unsignedRemotes?.length ? 1 : 0;
      }
      case "resolve": {
        need(rest, 3);
        if (rest[2] !== "applied" && rest[2] !== "rejected") throw new Usage();
        resolveProposal(rest[0], rest[1], rest[2], session, rest.slice(3).join(" ") || undefined);
        out("", { ok: true });
        break;
      }
      case "outcome": {
        need(rest, 2);
        if (!["parked", "proposed", "killed"].includes(rest[1])) throw new Usage();
        outcome(rest[0], rest[1] as "parked", session, rest.slice(2).join(" ") || undefined);
        out("", { ok: true });
        break;
      }
      case "learn":
        need(rest, 2);
        if (!(ROUTES as readonly string[]).includes(rest[1])) throw new Usage();
        learn(rest[0], rest[1] as Route);
        out("", { ok: true });
        break;
      case "intent":
      case "decision": {
        const b = home();
        const brain = here();
        const files = need(rest, 1).map((f) => (brain ? repoRelative(brain, cwd, f) : null) ?? f);
        const check = flags["goal-check"]?.[0];
        if (check !== undefined && check !== "pass" && check !== "fail") throw new Usage();
        if (verb === "decision" && (flags.goal || flags.check)) {
          if (!brain || brain.isRoot) throw new Error("goal changes need a project brain");
          setGoal(brain, session, { goal: flags.goal?.[0], check: flags.check?.[0] }, rest.join(" "));
          out("goal trail updated", { ok: true });
          break;
        }
        if (check === "pass" && brain && !brain.isRoot) assertRatifiable(brain);
        const e = verb === "intent"
          ? append(b, session, "intent", { files })
          : append(b, session, "decision", { text: need(rest, 1).join(" "), ...(check ? { goal_check: check } : {}) });
        out("", { id: eventId(e) });
        break;
      }
      case "live": {
        const b = home();
        const since = flags.since?.[0] ?? loadCursor(session, here())?.ts ?? new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        const d = liveSince(b, session, since, [], new Date().toISOString()).text;
        out(d, { events: d ? d.split("\n").length : 0 });
        break;
      }
      case "end": {
        const b = home();
        out("", { appended: recordNext(b, session, flags.next?.[0] ?? "", diffStat(cwd), flags.next !== undefined) });
        break;
      }
      case "lint": {
        const scope = flags.here ? [here()!] : listBrains();
        const findings = scope.flatMap((b) => lint(b).map((f) => ({ brain: b.name, ...f })));
        out(findings.map((f) => `${f.brain}:${f.file} ${f.problem} ${f.detail}`).join("\n"), { findings });
        return findings.length ? 1 : 0;
      }
      case "link": {
        // A brain that already lives elsewhere — another checkout, a shared folder, a symlink into a shared repo.
        const [name, dir] = need(rest, 2);
        const d = resolve(dir);
        registerBrain(name, d);
        out(`linked brain ${name} → ${d}`, { ok: true, dir: d });
        break;
      }
      case "flow": {
        const f = flowText(need(rest, 1)[0]);
        if (!f) throw new Error(`no flow named ${rest[0]}`);
        console.log(f);
        break;
      }
      case "help": console.log(`${USAGE}${flags.all ? `\n${PLUMBING}\nadd-on verbs: ${addonVerbs().join(", ") || "none"}` : ""}`); break;
      case "next": showNext(); break;
      case "skip": {
        const m = need(rest, 1)[0];
        if (!(MOVES as readonly string[]).includes(m)) throw new Usage();
        out("", { id: eventId(append(home(), session, "skip", { move: m as Move, dir: cwd })) });
        break;
      }
      case "status": {
        // `--brain <name>` reads another registered project as if from its repo.
        const name = flags.brain?.[0];
        const b = name === undefined ? null : listBrains().find((x) => x.name === name);
        if (name !== undefined && !b) throw new UnknownBrain(name);
        out("", status(b ? (b.isRoot ? b.dir : dirname(b.dir)) : cwd, session, context(), windowTokens()));
        break;
      }
      case "seed": {
        if (flags.knowledge) return addon("seed-knowledge", addonArgs(), cwd);
        if (!flags.scan) throw new Usage();
        const { path, scan } = writeScan(cwd);
        out(`scan of ${scan.name} (${scan.kind}, ${scan.docs.length} docs, ${scan.log.length} commits) → ${path}`, { path, kind: scan.kind });
        break;
      }
      case "judge": {
        const b = here();
        if (!b || b.isRoot) throw new Error("no project brain here");
        const v = judge(b, session);
        const ls = v.levers.map((l) => `lever ${l.name}: ${l.check.kind === "human" ? `human — ask the owner: ${l.check.text}` : `${l.pass ? "PASS" : "FAIL"} (exit ${l.exit}): ${l.check.text}`}`).join("\n");
        if (v.kind === "human") { out(`human check — ask the owner: ${v.text}\nRatify with: mycel decision --goal-check pass|fail "<why>"${ls ? `\n${ls}` : ""}`, v); break; }
        out(`${v.pass ? "PASS" : "FAIL"} (exit ${v.exit}) at ${v.head?.slice(0, 8)}: ${v.text}\n${v.tail}${ls ? `\n${ls}` : ""}`, { pass: v.pass, exit: v.exit, head: v.head, levers: v.levers });
        return v.pass ? 0 : 1;
      }
      case "coldstart": {
        const b = flags.brain ? listBrains().find((x) => x.name === flags.brain[0]) ?? null : here();
        if (flags.brain && !b) throw new Error(`no brain named ${flags.brain[0]}`);
        // The commit of the brain's repo, so a score can be pinned to what was cold-started.
        const head = () => { try { return execFileSync("git", ["-C", b!.isRoot ? b!.dir : dirname(b!.dir), "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return null; } };
        if (flags.min) {
          const n = Number(flags.min[0]);
          const at = flags["at-head"] && b ? head() : undefined;
          const scores = read(b?.name ?? "root", { types: ["coldstart"] }).filter((e) => at === undefined || (at !== null && e.head === at));
          const last = scores.length ? Number(scores[scores.length - 1].score) : null;
          out(`latest cold-start score${at === undefined ? "" : ` at ${at?.slice(0, 8) ?? "no HEAD"}`}: ${last ?? "none"} (need ≥ ${n})`, { score: last, min: n });
          return last !== null && last >= n ? 0 : 1;
        }
        if (flags.record) {
          const n = Number(flags.record[0]);
          if (!Number.isInteger(n) || n < 0 || n > 6) throw new Usage();
          out("", { id: eventId(append(b?.name ?? "root", session, "coldstart", { score: n, ...(b && head() ? { head: head() } : {}) })) });
          break;
        }
        const qs = b && join(b.dir, "notes", "cold-start.md");
        const q = qs && existsSync(qs) ? readFront(readFileSync(qs, "utf8")).body.trim() : "";
        out(`## Cold-start questions\n${q || DEFAULT_QUESTIONS}\n\n${buildBrief(b, "", "coldstart", nextMoveSection(next(cwd)))}`, { brain: b?.name ?? "root" });
        break;
      }
      case "protected": {
        const b = here();
        if (!b || b.isRoot) throw new Error("not in a project brain");
        if (flags.quorum) {
          const q = checkProtectedQuorum(b, need(rest, 1)[0]);
          const human = !q.changes.length ? "no protected changes" : [
            ...q.approved.map((c) => `approved: ${c}`),
            ...q.unapproved.map((c) => `unapproved, the owners ratify: ${c}`),
          ].join("\n");
          out(human, q);
          return q.unapproved.length ? 1 : 0;
        }
        const p = protectedChanges(b, need(rest, 1)[0]);
        out(p.length ? `protected changes, the owner ratifies:\n${p.join("\n")}` : "no protected changes", { protected: p });
        return p.length ? 1 : 0;
      }
      case "adapters": {
        const files = adapters(resolve(flags.dir?.[0] ?? cwd), AGENTS_SNIPPET);
        out(`wrote ${files.join(", ")}`, { files });
        break;
      }
      case "fingerprint": {
        const b = listBrains().find((x) => x.name === need(rest, 1)[0]);
        if (!b) throw new UnknownBrain(rest[0]);
        out(fingerprint(b), { ok: true });
        break;
      }
      default: {
        // One door: anything that is not a verb is the owner's words; no words means the next move.
        if (verb !== "-" && addonPath(verb)) return addon(verb, addonArgs(), cwd);
        const text = verb === "-" ? (await readStdin()).trim() : pos.join(" ");
        if (!text) { showNext(); break; }
        const b = here();
        const reading = classify(text, b?.name ?? null);
        // A thought is fleeting: save the raw words before any question is asked.
        let saved = "";
        if (reading.route === "capture" || reading.confidence < 0.6) {
          const c = capture(text, { links: text.match(/https?:\/\/\S+/g) ?? [], writer: session });
          saved = `Saved raw as ${c.id} (suggested brain: ${c.suggested}). Use this id in the flow; do not capture it again.\n\n`;
        }
        out(saved + expand(text, reading, b, session), reading);
      }
    }
    return 0;
  });
}

export function isMain(url: string): boolean {
  if ((import.meta as { main?: boolean }).main === true) return true;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(url)); } catch { return false; }
}

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(2)));
