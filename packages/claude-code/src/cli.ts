// The Claude Code add-on's one verb: the hooks.
import { guard, need, parse } from "../../core/src/cli-helpers";
import { runHook } from "./hook";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString("utf8");
}

export async function claudeMain(argv: string[], cwd = process.cwd()): Promise<number> {
  const { pos } = parse(argv);
  const [verb, ...rest] = pos;
  return guard(async () => {
    if (verb !== "hook") throw new Error("usage: mycel-hook <event>");
    const text = runHook(need(rest, 1)[0], await readStdin(), cwd);
    if (text) console.log(text);
    return 0;
  }, "usage: mycel-hook <event>");
}
