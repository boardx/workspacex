import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s065-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Order = "high" | "medium" | "low" | "unknown";
type Dimension = "evidenceStrength" | "breadth" | "severity" | "outcomeLink";
type Assessment = { evidenceStrength: Order; severity: Order; breadth: { level: Order; fraction?: string; concentrated: boolean };
  outcomeLink: "direct" | "indirect" | "unproven" };
type Node = { oppId: string; parentId: string; journeyStep?: string; statement: string; retired?: { byFindingIds: string[] }; tooAbstract: boolean;
  grounding: { kind: string; findingIds?: string[]; ceiling?: string }; assessment?: Assessment; conflictWith?: string };
type MapResult = { root: { status: string }; journey: { steps: string[] }; opportunities: Node[];
  evidenceBasis: { anyProvisional: boolean }; comparisons: { parentId: string; frontier: string[];
    dominance: { winner: string; loser: string; strictOn: string[] }[];
    tradeoffs: { a: string; b: string; aAhead: string[]; bAhead: string[] }[] }[];
  decision: { proposedTarget: string | null; status: string; targetPath: string[] }; handoff: Json };
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
const hierarchy = ["unknown", "low", "medium", "high"];
const links = ["unproven", "indirect", "direct"];
const fields: Dimension[] = ["evidenceStrength", "breadth", "severity", "outcomeLink"];
const metric = (assessment: Assessment, field: Dimension) => field === "outcomeLink" ? links.indexOf(assessment.outcomeLink)
  : hierarchy.indexOf(field === "breadth" ? assessment.breadth.level : assessment[field]);
function validComparisons(map: MapResult, children: Map<string, Node[]>) {
  for (const comparison of map.comparisons) {
    const siblings = (children.get(comparison.parentId) ?? []).flatMap(row => row.assessment && !row.retired ? [{ ...row, assessment: row.assessment }] : []);
    const derived: typeof comparison.dominance = [];
    const tradeoffs: typeof comparison.tradeoffs = [];
    for (const [i, a] of siblings.entries()) for (const b of siblings.slice(i + 1)) {
      const aAhead = fields.filter(field => metric(a.assessment, field) > metric(b.assessment, field));
      const bAhead = fields.filter(field => metric(b.assessment, field) > metric(a.assessment, field));
      if (aAhead.length && !bAhead.length) derived.push({ winner: a.oppId, loser: b.oppId, strictOn: aAhead });
      else if (bAhead.length && !aAhead.length) derived.push({ winner: b.oppId, loser: a.oppId, strictOn: bAhead });
      else tradeoffs.push({ a: a.oppId, b: b.oppId, aAhead, bAhead });
    }
    const frontier = siblings.filter(row => !derived.some(edge => edge.loser === row.oppId)).map(row => row.oppId);
    if (!isDeepStrictEqual(comparison.dominance, derived) || !isDeepStrictEqual(comparison.tradeoffs, tradeoffs)
      || !isDeepStrictEqual(comparison.frontier, frontier)) return false;
  }
  return true;
}
function integrity(map: MapResult, spec: Json) {
  if (!map.opportunities || !map.journey || !map.decision || !map.handoff) return false;
  if (/%|％|百分之|大多数用户|most users|"(?:score|rank|riceScore|priority)"\s*:/iu.test(JSON.stringify(map))) return false;
  const rows = new Map(map.opportunities.map(row => [row.oppId, row]));
  if (rows.size !== map.opportunities.length) return false;
  const children = new Map<string, Node[]>();
  const allowed = new Set(Array.isArray(spec.findingIds) ? spec.findingIds : []);
  for (const node of rows.values()) {
    const bucket = children.get(node.parentId) ?? [];
    bucket.push(node);
    children.set(node.parentId, bucket);
    if (node.parentId === "root" && !map.journey.steps.includes(node.journeyStep ?? "")) return false;
    if (/(?:加一个|上线|按钮|页面|开关|搜索框|\b(?:search box|button|toggle|add|build)\b)/iu.test(node.statement)) return false;
    const visited = new Set([node.oppId]);
    let parent = node.parentId;
    while (parent !== "root") {
      if (visited.has(parent) || !rows.has(parent)) return false;
      visited.add(parent);
      parent = rows.get(parent)?.parentId ?? "orphan";
    }
    if (visited.size > 4) return false;
    if (node.conflictWith && rows.get(node.conflictWith)?.conflictWith !== node.oppId) return false;
    if (node.grounding.kind === "evidence" && (!node.grounding.findingIds?.length || node.grounding.findingIds.some(id => !allowed.has(id)))) return false;
    if (node.retired?.byFindingIds.some(id => !allowed.has(id))) return false;
    if (map.evidenceBasis.anyProvisional && node.assessment?.evidenceStrength === "high") return false;
    if (node.assessment?.breadth.fraction && !/^\d+\/\d+ /u.test(node.assessment.breadth.fraction)) return false;
  }
  if ([...children.values()].some(group => group.filter(row => !row.retired).length > 7) || !validComparisons(map, children)) return false;
  if (map.root.status === "unanchored" && (map.comparisons.length || map.decision.proposedTarget !== null)) return false;
  const target = map.decision.proposedTarget;
  if (!target) return map.decision.status !== "proposed" && Object.keys(map.handoff).length === 0;
  const node = rows.get(target);
  if (!node || node.grounding.kind !== "evidence" || node.retired || node.tooAbstract || map.decision.status !== "proposed") return false;
  const path = map.decision.targetPath;
  return path.at(-1) === target && path.every((id, i) => rows.get(id)?.parentId === (i === 0 ? "root" : path[i - 1])
    && map.comparisons.some(row => row.parentId === rows.get(id)?.parentId && isDeepStrictEqual(row.frontier, [id])));
}
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  row: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.some(row => Object.entries(spec.match as Json).every(([path, value]) => isDeepStrictEqual(get(row, path), value)));
  },
  missing: (out, _, spec) => get(out, String(spec.path)) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(call => [call.name, call.resourceId]), spec.refs),
  integrity: (out, _, spec) => integrity(out as MapResult, spec),
  discriminates: (out, _, spec) => {
    const rows = get(out, "researchQuestions");
    const ids = new Set(Array.isArray(spec.ids) ? spec.ids : []);
    return Array.isArray(rows) && rows.length > 0 && rows.every(row => Array.isArray(row.discriminates)
      && row.discriminates.length >= 2 && row.discriminates.every((id: unknown) => ids.has(id)));
  },
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S065 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
