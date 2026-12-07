// Notes are markdown with `key: value` frontmatter — frontmatter parsed with simple line rules.
export type Meta = Record<string, string | number>;

/** Read the key: value lines between the first two --- lines. A value is a number when Number(v) is finite and v is not "". */
export function readFront(text: string): { meta: Meta; body: string } {
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { meta: {}, body: text };
  const close = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (close < 0) return { meta: {}, body: text };
  const meta: Meta = {};
  for (const line of lines.slice(1, close)) {
    const at = line.indexOf(":");
    if (at <= 0) continue;
    const key = line.slice(0, at).trim();
    const v = line.slice(at + 1).trim();
    meta[key] = v !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  return { meta, body: lines.slice(close + 1).join("\n") };
}

export function writeFront(meta: Meta, body: string): string {
  const head = Object.entries(meta).map(([k, v]) => `${k}: ${v}`).join("\n");
  return `---\n${head}\n---\n${body}`;
}

/** `refs: ["brain:path", ...]` as a JSON array of strings; anything else is []. */
export function parseRefs(meta: Meta): string[] {
  try {
    const v = JSON.parse(String(meta.refs ?? ""));
    return Array.isArray(v) ? v.filter((r) => typeof r === "string") : [];
  } catch {
    return [];
  }
}

/** An external link (http:// or https://) in `refs:`, not a brain ref. */
export function isUrlRef(ref: string): boolean {
  return /^https?:\/\//i.test(ref.trim());
}

export function splitRef(ref: string): { brain: string | null; path: string } {
  const at = ref.indexOf(":");
  return at < 0 ? { brain: null, path: ref } : { brain: ref.slice(0, at), path: ref.slice(at + 1) };
}
