// Shared temp-dir fixture: a root brain and a alpha project brain (plus a sibling worktree).
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function fixture(): { tmp: string; root: string; repo: string; wt2: string } {
  const tmp = mkdtempSync(join(tmpdir(), "mycel-"));
  const root = join(tmp, "root");
  const repo = join(tmp, "repo");
  const wt2 = join(tmp, "wt2");
  for (const d of [root, join(repo, ".brain"), join(repo, "kernel", "src"), join(wt2, ".brain")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(root, "map.md"), "---\nbrain: root\n---\ninbox/: raw captures\n");
  writeFileSync(join(root, "mycel.md"), `alpha: ${join(repo, ".brain")}\nghost: ${join(tmp, "missing", ".brain")}\n`);
  writeFileSync(join(repo, ".brain", "map.md"), "---\nbrain: alpha\n---\nkernel/src/model.ts: sizing and children levers\n");
  writeFileSync(join(wt2, ".brain", "map.md"), "---\nbrain: alpha\n---\n");
  writeFileSync(join(repo, "kernel", "src", "model.ts"), "");
  process.env.MYCEL_ROOT = root;
  process.env.MYCEL_ROOTS = ""; // no seed roots unless a test sets them, whatever the owner's config says
  process.env.MYCEL_KNOWLEDGE = join(root, "knowledge"); // never this machine's real Documents
  process.env.MYCEL_CLAUDE_PROJECTS = join(tmp, "projects"); // never this machine's real transcripts
  process.env.MYCEL_CACHE = join(tmp, "cache"); // never this machine's real cache
  process.env.MYCEL_ACTOR = "tester";
  process.chdir(tmp); // the repo's own brain must not auto-bridge into listBrains()
  delete process.env.CLAUDE_CODE_SESSION_ID;
  return { tmp, root, repo, wt2 };
}
