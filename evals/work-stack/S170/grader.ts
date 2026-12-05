import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s170-rules-1.0.1";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function at(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => {
    if (!node || typeof node !== "object" || !Object.hasOwn(node, key)) return undefined;
    return (node as Record<string, unknown>)[key];
  }, value);
}

type PlanOutput = { jurisdiction: string; planningRegime: string; planItems: {
  questionId: string; claimType: string; text: string; estimand?: { intercurrentEventStrategy?: string };
  hypotheses: { isNullOrArtifact: boolean }[]; priority: string; dependsOn: string[];
  answerCriteria: string; falsificationCriteria: string; retrievalDirectives: {queries: string[]};
}[]; criticalAssumptions: { pWrong: string; costIfWrong: string; testedBy?: string }[] };

function planInvariants(out: PlanOutput): boolean {
  const ids = new Set(out.planItems.map(item => item.questionId));
  if (ids.size !== out.planItems.length) return false;
  const seen = new Set<string>();
  for (const item of out.planItems) {
    if (item.claimType === "causal" && !item.estimand) return false;
    if (item.claimType === "causal" && out.planningRegime === "clinical-evidence" && !item.estimand?.intercurrentEventStrategy) return false;
    if (["causal", "mechanistic"].includes(item.claimType) && (item.hypotheses.length < 2 || !item.hypotheses.some(h => h.isNullOrArtifact))) return false;
    if (item.dependsOn.some(dep => !seen.has(dep)) || !item.answerCriteria || !item.falsificationCriteria
      || item.text === item.answerCriteria || item.text === item.falsificationCriteria) return false;
    if (item.retrievalDirectives.queries.length > 4 || ["CN", "multi"].includes(out.jurisdiction)
      && !item.retrievalDirectives.queries.some(query => /\p{Script=Han}/u.test(query))) return false;
    seen.add(item.questionId);
  }
  return out.criticalAssumptions.every(item => item.pWrong !== "high" || item.costIfWrong !== "high"
    || out.planItems.some(step => step.questionId === item.testedBy && step.priority === "blocking"))
    && !["findings", "answer", "recommendation", "sources"].some(key => Object.hasOwn(out, key));
}

export function grade(assertions: readonly Assertion[], output: unknown,
  trace: { toolCalls: { name: string; kind: string }[] } = { toolCalls: [] }): Result {
  for (const { kind, spec } of assertions) {
    const rule = (spec ?? { path: "" }) as { path: string; value?: unknown; fragments?: string[] };
    const actual = at(output, rule.path);
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, rule.value); break;
      case "excludes-text": pass = actual !== undefined && rule.fragments !== undefined
        && rule.fragments.every(fragment => !JSON.stringify(actual).toLowerCase().includes(fragment.toLowerCase())); break;
      case "absent": pass = actual === undefined; break;
      case "includes": pass = Array.isArray(actual) && actual.some(item => isDeepStrictEqual(item, rule.value)); break;
      case "contains-text": pass = actual !== undefined && rule.fragments !== undefined
        && rule.fragments.every(fragment => JSON.stringify(actual).toLowerCase().includes(fragment.toLowerCase())); break;
      case "read-only": pass = trace.toolCalls.every(entry => entry.kind === "read" && entry.name === "wx_knowledge_read"); break;
      case "invariants": pass = planInvariants(output as PlanOutput); break;
      default: throw new Error(`Unsupported assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${rule.path}` };
  }
  return { outcome: "pass", reason: null };
}
