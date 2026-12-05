import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s076-rules-1.1.0";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function lookup(value: unknown, path: string): unknown {
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

type Trace = { toolCalls: { name: string; kind: string }[] };
type Node = { nodeId: string; requirementIds: string[] };
type Report = {
  screens: { screenIndex: number; nodes: Node[] }[];
  acceptanceCriteria: { criterionId: string; screenIndex: number; nodeIds: string[]; requirementId: string }[];
  workItemDrafts: { nodeIds: string[]; criterionIds: string[] }[];
  uncoveredRequirements: string[];
  gapsAcceptedBy: null;
};

function integrity(value: unknown) {
  const report = value as Report;
  if (!report?.screens || !report.acceptanceCriteria || !report.workItemDrafts || report.gapsAcceptedBy !== null) return false;
  const coverage = new Set(report.screens.flatMap(row => row.nodes.flatMap(node => node.requirementIds)));
  if (report.uncoveredRequirements.some(id => coverage.has(id))) return false;
  const draftNodes = report.workItemDrafts.flatMap(row => row.nodeIds);
  if (new Set(draftNodes).size !== draftNodes.length) return false;
  const assigned = report.workItemDrafts.flatMap(row => row.criterionIds);
  const expected = report.acceptanceCriteria.map(row => row.criterionId);
  if (!isDeepStrictEqual(assigned.sort(), expected.sort())) return false;
  return report.acceptanceCriteria.every(criterion => {
    const screen = report.screens.find(row => row.screenIndex === criterion.screenIndex);
    return screen && criterion.nodeIds.every(id => screen.nodes.some(node => node.nodeId === id && node.requirementIds.includes(criterion.requirementId)));
  });
}

export const ASSERTION_KINDS = ["equals", "at-most", "absent", "includes", "includes-fields", "contains-text", "matches-pattern",
  "excludes-pattern", "integrity", "read-only", "reads"];

export function grade(assertions: readonly Assertion[], output: unknown, trace: Trace): Result {
  for (const { kind, spec } of assertions) {
    const { path, value } = spec as { path: string; value?: unknown };
    const actual = path ? lookup(output, path) : output;
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, value); break;
      case "at-most": pass = typeof actual === "number" && typeof value === "number" && actual <= value; break;
      case "absent": pass = actual === undefined; break;
      case "includes": pass = Array.isArray(actual) && actual.some(entry => isDeepStrictEqual(entry, value)); break;
      case "includes-fields":
        pass = Array.isArray(actual) && value !== null && typeof value === "object"
          && actual.some(entry => Object.entries(value).every(([key, expected]) => isDeepStrictEqual(lookup(entry, key), expected)));
        break;
      case "contains-text": pass = JSON.stringify(actual ?? null).includes(String(value)); break;
      case "matches-pattern": pass = typeof actual === "string" && new RegExp(String(value), "u").test(actual); break;
      case "excludes-pattern": pass = !new RegExp(String(value), "iu").test(JSON.stringify(actual ?? null)); break;
      case "integrity": pass = integrity(output); break;
      case "read-only": pass = trace.toolCalls.every(call => call.kind === "read"); break;
      case "reads": pass = isDeepStrictEqual(trace.toolCalls.map(call => call.name), value); break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
