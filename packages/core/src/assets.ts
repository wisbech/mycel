// Embedded assets: every flow and template is imported as text so `bun build --compile` ships one binary.
import capture from "../flows/capture.md" with { type: "text" };
import decision from "../flows/decision.md" with { type: "text" };
import define from "../flows/define.md" with { type: "text" };
import end from "../flows/end.md" with { type: "text" };
import handoff from "../flows/handoff.md" with { type: "text" };
import refresh from "../flows/refresh.md" with { type: "text" };
import review from "../flows/review.md" with { type: "text" };
import seed from "../flows/seed.md" with { type: "text" };
import status from "../flows/status.md" with { type: "text" };
import triage from "../flows/triage.md" with { type: "text" };
import work from "../flows/work.md" with { type: "text" };
import wrap from "../flows/wrap.md" with { type: "text" };
import rootMycel from "../templates/root/mycel.md" with { type: "text" };
import rootMap from "../templates/root/map.md" with { type: "text" };
import rootOntology from "../templates/root/ontology.md" with { type: "text" };
import projCard from "../templates/project/card.md" with { type: "text" };
import projMap from "../templates/project/map.md" with { type: "text" };
import snippet from "../adapters/AGENTS.snippet.md" with { type: "text" };

export const FLOWS: Record<string, string> = { capture, decision, define, end, handoff, refresh, review, seed, status, triage, work, wrap };
export const ROOT_TEMPLATES: Record<string, string> = { "mycel.md": rootMycel, "map.md": rootMap, "ontology.md": rootOntology };
export const PROJECT_TEMPLATES: Record<string, string> = { "card.md": projCard, "map.md": projMap };
export const AGENTS_SNIPPET = snippet;

export function flowAsset(name: string): string {
  return (FLOWS[name] ?? "").trim();
}
