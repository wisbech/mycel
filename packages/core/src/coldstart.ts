// Deterministic zero-state cold-start check: does the brief alone answer the six questions in notes/cold-start.md?
import type { Brain } from "./brain";
import { buildBrief } from "./brief";

export type ColdStartCheck = { id: string; pass: boolean; detail: string };
export type ColdStartReport = { brain: string; ok: boolean; score: number; total: number; checks: ColdStartCheck[] };

/** The body of one `## Heading` section of a brief, without the heading line. */
function section(brief: string, heading: string): string {
  return brief.split(/\n(?=## )/).find((s) => s.startsWith(`## ${heading}\n`)) ?? "";
}

export function checkColdStart(brain: Brain): ColdStartReport {
  const brief = buildBrief(brain, "", "coldstart-check");
  const has = (s: string) => brief.includes(s);
  const checks: ColdStartCheck[] = [
    { id: "goal-and-why", pass: has("## Goal") && has("## Why"), detail: "brief has ## Goal and ## Why" },
    { id: "done-and-next", pass: has("## Next step") && (has("## Done") || has("## Open subgoals")), detail: "brief has ## Next step and ## Done or ## Open subgoals" },
    { id: "boundaries", pass: has("## Boundaries"), detail: "brief has ## Boundaries" },
    { id: "idea-rule", pass: has("mycel capture") || has("Later"), detail: "brief says where an out-of-goal idea goes (mycel capture or Later)" },
    { id: "done-check", pass: has("check: run:") || has("check: human:"), detail: "brief has a check: run: or check: human: goal check" },
    { id: "start-here", pass: section(brief, "Why").includes("Start here:"), detail: "## Why names a Start here: file" },
  ];
  const score = checks.filter((c) => c.pass).length;
  return { brain: brain.name, ok: score >= 5, score, total: checks.length, checks };
}
