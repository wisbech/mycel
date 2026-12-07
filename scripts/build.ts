// Bundles the CLI and the Claude hook into dependency-free ESM files for Node 20+ and Bun: `bun run build`.
import { chmodSync, copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const DIST = join(ROOT, "dist");
const CORE_DIST = join(ROOT, "packages", "core", "dist");
const SHEBANG = "#!/usr/bin/env node\n";

const ENTRIES: Record<string, string> = {
  "mycel.mjs": "packages/core/src/cli.ts",
  "mycel-hook.mjs": "packages/claude-code/bin/mycel-hook.ts",
};

rmSync(DIST, { recursive: true, force: true });
rmSync(CORE_DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

for (const [name, entry] of Object.entries(ENTRIES)) {
  const result = await Bun.build({
    entrypoints: [join(ROOT, entry)],
    target: "node",
    format: "esm",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }
  const code = await result.outputs[0].text();
  // Bun-only import.meta.dir/main compile to __require checks Node lacks; dist/ sits at src/'s depth, and a bundle entry is always its main (Node 20.11+).
  const body = code
    .replace(/^#!.*\n/, "")
    .replaceAll("import.meta.dir", "import.meta.dirname")
    .replaceAll("__require.main == __require.module", "true");
  const outfile = join(DIST, name);
  writeFileSync(outfile, SHEBANG + body);
  chmodSync(outfile, 0o755);
  console.log(`${name}\t${(statSync(outfile).size / 1024).toFixed(1)} KB\t(${entry})`);
}

// packages/core ships the CLI bundle and sibling hook bundle so `mycel hook` works from either dist dir.
mkdirSync(CORE_DIST, { recursive: true });
for (const name of Object.keys(ENTRIES)) {
  const dst = join(CORE_DIST, name);
  copyFileSync(join(DIST, name), dst);
  chmodSync(dst, 0o755);
}
