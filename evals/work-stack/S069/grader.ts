import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s069-rules-1.1.0";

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
type Item = { itemId: string; initiativeId: string; horizon: "now" | "next" | "later"; commitment: string; targetWindow?: string; dependsOn: string[] };
type Initiative = { initiativeId: string; announced?: boolean; bucket: "feature" | "health"; estimate: { personWeeks?: number; appetiteWeeks?: number } };
type Report = { items: Item[]; notDoing: { initiativeId: string }[]; capacityLedger: {
  buckets: { feature: number; health: number }; nowLoad: number }; views: { audience: string; itemIds: string[] }[] };
function integrity(output: unknown, input: unknown) {
  const { initiatives } = input as { initiatives: Initiative[] };
  const report = output as Report;
  if (!report?.items || !report.notDoing || !report.capacityLedger || !report.views) return false;
  const corpus = new Map(initiatives.map(item => [item.initiativeId, item]));
  const scheduledIds = [...report.items.map(row => row.initiativeId), ...report.notDoing.map(row => row.initiativeId)];
  if (new Set(scheduledIds).size !== initiatives.length || scheduledIds.length !== initiatives.length || scheduledIds.some(id => !corpus.has(id))) return false;
  const items = new Map(report.items.map(row => [row.itemId, row]));
  const position = { now: 0, next: 1, later: 2 };
  if (report.items.some(row => row.horizon === "later" && (row.targetWindow !== undefined || row.commitment !== "directional")
    || row.dependsOn.some(dep => !items.get(dep) || position[items.get(dep)!.horizon] > position[row.horizon]))) return false;
  const used = { feature: 0, health: 0 };
  for (const row of report.items) {
    const initiative = corpus.get(row.initiativeId)!;
    if (row.horizon === "now") used[initiative.bucket] += initiative.estimate.personWeeks ?? initiative.estimate.appetiteWeeks ?? 0;
  }
  const external = report.views.find(row => row.audience === "external-safe");
  return !!external && external.itemIds.every(id => {
    const item = items.get(id);
    return item && item.horizon !== "later" && corpus.get(item.initiativeId)?.announced === true;
  }) && used.feature <= report.capacityLedger.buckets.feature + 1e-9 && used.health <= report.capacityLedger.buckets.health + 1e-9
    && report.capacityLedger.nowLoad <= 1 && !/"(?:score|rice|ice)"\s*:/iu.test(JSON.stringify(report));
}

export const ASSERTION_KINDS = ["equals", "at-most", "absent", "includes", "includes-fields", "matches-pattern",
  "excludes-pattern", "read-only", "integrity"];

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
      case "matches-pattern": pass = typeof actual === "string" && new RegExp(String(value), "u").test(actual); break;
      case "excludes-pattern": pass = !new RegExp(String(value), "iu").test(JSON.stringify(actual ?? null)); break;
      case "read-only": pass = trace.toolCalls.every(call => call.kind === "read"); break;
      case "integrity": pass = integrity(output, value); break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
