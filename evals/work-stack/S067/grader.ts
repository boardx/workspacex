import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s067-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string; name: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Goal = { goalId: string; outcome: string; metricPending: boolean };
type Criterion = { criterionId: string; given: string; when: string; then: string; polarity: string; verifiableBy: string; goalId?: string };
type Draft = {
  status: string; problem: { text: string; frameRef: string }; goals: Goal[];
  nonGoals: { text: string; reason: string }[];
  retired: { requirementId: string }[];
  requirements: { requirementId: string; text: string; flags: string[]; rationale: { kind: string; findingIds?: string[] }; acceptance: Criterion[] }[];
};
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
function integrity(draft: Draft, spec: Json) {
  if (!draft.problem || !draft.requirements || !draft.nonGoals || !draft.goals || !draft.retired) return false;
  if (draft.status !== "draft" || /"(?:priority|score|estimate|assignee|approved)"\s*:/u.test(JSON.stringify(draft))) return false;
  if (draft.problem.text !== spec.problem || draft.nonGoals.length < 3
    || draft.goals.length < 1 || draft.goals.some(goal => /\p{N}|[%％]|百分之/u.test(goal.outcome))) return false;
  const frameExcluded = Array.isArray(spec.excluded) ? spec.excluded : [];
  if (!frameExcluded.every(text => draft.nonGoals.some(row => row.text === text && row.reason === "frame-excluded"))) return false;
  const requirements = [...draft.requirements, ...draft.retired].map(row => row.requirementId);
  if (new Set(requirements).size !== requirements.length || requirements.some(id => !/^REQ-[1-9]\d*$/u.test(id))) return false;
  if (Array.isArray(spec.priorIds) && !spec.priorIds.every(id => requirements.includes(String(id)))) return false;
  const allowed = new Set(Array.isArray(spec.evidence) ? spec.evidence : []);
  const goalIds = new Set(draft.goals.map(row => row.goalId));
  const vague = /快速|及时|友好|直观|合理|大量|尽量|\b(?:fast|quick|user-friendly|intuitive|seamless|reasonable|many)\b/iu;
  for (const req of draft.requirements) {
    if (req.flags.length || !req.acceptance.some(row => row.polarity === "positive")) return false;
    if (req.rationale.kind === "evidence" && (!req.rationale.findingIds?.length || req.rationale.findingIds.some(id => !allowed.has(id)))) return false;
    const ids = req.acceptance.map(row => row.criterionId);
    if (new Set(ids).size !== ids.length || !req.acceptance.every(criterion => criterion.criterionId.startsWith(`${req.requirementId}.AC`)
      && criterion.given.trim() && criterion.when.trim() && criterion.then.trim()
      && !vague.test(`${criterion.given} ${criterion.when} ${criterion.then}`)
      && (criterion.verifiableBy !== "analytics" || !!criterion.goalId && goalIds.has(criterion.goalId) && !/\p{N}|[%％]/u.test(criterion.then)))) return false;
  }
  return true;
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
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  integrity: (out, _, spec) => integrity(out as Draft, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S067 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
