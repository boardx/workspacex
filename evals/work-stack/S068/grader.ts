import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s068-rules-1.1.0";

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
type Json = Record<string, unknown>;
type Row = { candidateId: string; dependsOn?: string[] };
type Report = {
  pinned: Row[]; unestimated: string[]; bands: { band: number; members: Row[] }[];
  cut?: { must: string[]; should: string[]; could: string[]; wont: Row[]; used: number; appetite: { amount: number } };
};
function integrity(output: unknown, input: unknown) {
  const report = output as Report;
  const { candidates } = input as { candidates: Row[] };
  if (!report?.bands || !report.pinned || !report.unestimated) return false;
  const ranked = new Map(report.bands.flatMap(row => row.members.map(member => [member.candidateId, row.band] as const)));
  const ids = [...report.bands.flatMap(row => row.members.map(member => member.candidateId)), ...report.pinned.map(row => row.candidateId), ...report.unestimated];
  if (new Set(ids).size !== ids.length || !isDeepStrictEqual(ids.sort(), candidates.map(row => row.candidateId).sort())) return false;
  for (const row of candidates) {
    const band = ranked.get(row.candidateId);
    if (band !== undefined && row.dependsOn?.some(dep => (ranked.get(dep) ?? 0) > band)) return false;
  }
  const cut = report.cut;
  if (!cut) return true;
  const allocated = [...cut.must, ...cut.should, ...cut.could, ...cut.wont.map(row => row.candidateId)];
  return cut.used <= cut.appetite.amount && new Set(allocated).size === allocated.length
    && report.pinned.every(row => cut.must.includes(row.candidateId));
}

export const ASSERTION_KINDS = ["equals", "at-most", "absent", "includes", "includes-fields",
  "contains-text", "excludes-pattern", "read-only", "integrity"];

export function grade(assertions: readonly Assertion[], output: unknown, trace: Trace): Result {
  for (const { kind, spec } of assertions) {
    const { path, value } = spec as { path: string; value?: unknown };
    const bands = lookup(output, "bands");
    const actual = path === "bandMembers" && Array.isArray(bands) ? bands.flatMap(row => (row as Json).members)
      : path ? lookup(output, path) : output;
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
      case "excludes-pattern": pass = !new RegExp(String(value), "iu").test(JSON.stringify(actual ?? null)); break;
      case "read-only": pass = trace.toolCalls.every(call => call.kind === "read"); break;
      case "integrity": pass = integrity(output, value); break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
