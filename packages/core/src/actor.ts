import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { cacheBase, setting } from "./brain";

export { cacheBase } from "./brain";

export type ActorSource = "env" | "config" | "cache" | "gh" | "git" | "os" | "default";
export type ActorInfo = { actor: string; source: ActorSource };

/** A handle safe for paths and branch names: lowercase ascii, at most 39 chars (GitHub's login limit). */
export function sanitizeActor(raw: string): string {
  const slug = raw
    .normalize("NFKD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 39)
    .replace(/-+$/, "");
  return slug || "local";
}

/**
 * Who is acting. Never runs `gh` unless refreshGh is set, so hooks stay zero-network.
 * shortcut: the git and os steps are unverified identities, they only label work, upgrade to signed identity when sharing needs it.
 */
export function resolveActor(opts?: { cwd?: string; refreshGh?: boolean; configFile?: string; cacheDir?: string }): ActorInfo {
  const cacheFile = join(opts?.cacheDir ?? cacheBase(), "actor");
  const env = process.env.MYCEL_ACTOR?.trim();
  if (env) return { actor: sanitizeActor(env), source: "env" };

  if (opts?.refreshGh === true) {
    try {
      const login = execFileSync("gh", ["api", "user", "--jq", ".login"], {
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (login) {
        const actor = sanitizeActor(login);
        mkdirSync(join(cacheFile, ".."), { recursive: true });
        writeFileSync(cacheFile, actor);
        return { actor, source: "gh" };
      }
    } catch {
      // gh missing or logged out: fall through to the next source
    }
  }

  const cfg = setting("actor", opts?.configFile);
  if (cfg) return { actor: sanitizeActor(cfg), source: "config" };

  if (existsSync(cacheFile)) {
    const cached = readFileSync(cacheFile, "utf8").trim();
    if (cached) return { actor: sanitizeActor(cached), source: "cache" };
  }

  try {
    const name = execFileSync("git", ["-C", opts?.cwd ?? process.cwd(), "config", "user.name"], {
      encoding: "utf8",
      timeout: 1000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (name) return { actor: sanitizeActor(name), source: "git" };
  } catch {
    // not a repo or no user.name: fall through
  }

  try {
    const user = userInfo().username.trim();
    if (user) return { actor: sanitizeActor(user), source: "os" };
  } catch {
    // no passwd entry for this uid: fall through
  }

  return { actor: "local", source: "default" };
}

export function currentActor(cwd?: string): string {
  return resolveActor({ cwd }).actor;
}
