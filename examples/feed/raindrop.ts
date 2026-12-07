#!/usr/bin/env bun
// Feed source: Raindrop bookmarks saved since the cursor, as JSONL items, then a cursor line.
// Token: RAINDROP_TOKEN, else the macOS Keychain item "mycel-raindrop":
//   security add-generic-password -s mycel-raindrop -a raindrop -w
// Runs under Bun, or Node 22.6+ with --experimental-strip-types: node:* imports and global fetch only.
import { execFileSync } from "node:child_process";

type Raindrop = { _id: number; link: string; title?: string; note?: string; tags?: string[]; created: string };

function token(): string {
  if (process.env.RAINDROP_TOKEN) return process.env.RAINDROP_TOKEN;
  try {
    return execFileSync("security", ["find-generic-password", "-s", "mycel-raindrop", "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new Error("no Raindrop token: set RAINDROP_TOKEN or add the mycel-raindrop Keychain item");
  }
}

const cursor = process.argv[2] ?? "";
const floor = cursor || new Date(Date.now() - 24 * 3600 * 1000).toISOString();
const headers = { Authorization: `Bearer ${token()}` };
const fresh: Raindrop[] = [];

for (let page = 0; page < 20; page++) {
  const res = await fetch(`https://api.raindrop.io/rest/v1/raindrops/0?sort=-created&perpage=50&page=${page}`, { headers });
  if (!res.ok) {
    console.error(`Raindrop API ${res.status}`);
    process.exit(1);
  }
  const batch = ((await res.json()) as { items?: Raindrop[] }).items ?? [];
  if (!batch.length) break;
  const older = batch.findIndex((r) => r.created <= floor);
  fresh.push(...(older < 0 ? batch : batch.slice(0, older)));
  if (older >= 0) break;
}

const next = fresh[0]?.created ?? floor; // the API sorts newest first
for (const r of fresh.reverse()) {
  console.log(JSON.stringify({ id: String(r._id), url: r.link, title: r.title ?? "", note: r.note ?? "", tags: r.tags ?? [], kind: "bookmark", ts: r.created }));
}
console.log(JSON.stringify({ cursor: next }));
