// Pure CLI argument parsing and error handling, shared by core and add-ons without importing the core entrypoint.
export class Usage extends Error {}

// Flags that take no value, so they never swallow the word after them, wherever they sit.
const BOOL_FLAGS = new Set(["all", "root", "adapters", "lint", "judge", "here", "json", "scan", "pull", "push", "status", "dry-run", "apply", "refresh", "quorum", "at-head", "coldstart", "sign"]);

export function parse(argv: string[]): { pos: string[]; flags: Record<string, string[]> } {
  const pos: string[] = [];
  const flags: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      const k = argv[i].slice(2);
      const next = argv[i + 1];
      const val = BOOL_FLAGS.has(k) || next === undefined || next.startsWith("--") ? "" : argv[++i];
      (flags[k] ??= []).push(val);
    } else pos.push(argv[i]);
  }
  return { pos, flags };
}

export function need(pos: string[], n: number): string[] {
  if (pos.length < n) throw new Usage();
  return pos;
}

export function out(human: string, json: unknown): void {
  if (human) console.log(human);
  console.log(JSON.stringify(json));
}

export async function guard(fn: () => Promise<number> | number, usage = ""): Promise<number> {
  try { return await fn(); } catch (e) {
    if (e instanceof Usage) { if (usage) console.error(usage); return 2; }
    if (e instanceof Error) { console.error(`mycel: ${e.message}`); out("", { error: e.message }); return 1; }
    throw e;
  }
}
