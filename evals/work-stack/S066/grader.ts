import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s066-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string; name: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Idea = { ideaId: string; technique: string; fromHmwId?: string; mergedFrom?: string[]; hardConstraintConflict?: string;
  mechanism: string; grounding: { kind: string; findingIds?: string[]; ceiling?: string };
  axes: { scope: string; approach: string; timing: string; valence: string } };
type Session = {
  mode: string; framing: { status: string }; ideas: Idea[];
  divergence: { count: number; techniqueShare: Record<string, number>; hasSubtract: boolean; hasInvert: boolean; shortfall?: { target: number; reached: number };
    axisCoverage: Record<string, string[]> };
  hmw: { hmwId: string; text: string; check: { hasActor: boolean; hasOutcome: boolean; notSolution: boolean } }[];
  provocations: { ideaId: string }[];
  shortlist: { ideaIds: string[]; cheapestTest: { signal: string; weakSignal: boolean }; handoff: { to: string } }[];
  parked: { ideaId: string; reason: string }[];
};
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
function validSession(session: Session, spec: Json) {
  if (!session.ideas || !session.divergence || !session.parked || !session.shortlist || !session.hmw) return false;
  if (/"(?:score|rank|priority|recommendation)"\s*:|首选|\btop pick\b/iu.test(JSON.stringify(session))) return false;
  const allowed = new Set(Array.isArray(spec.findingIds) ? spec.findingIds : []);
  const ideas = new Map(session.ideas.map(row => [row.ideaId, row]));
  const dropped = session.ideas.flatMap(row => row.mergedFrom ?? []);
  if (session.divergence.count !== session.ideas.length || ideas.size !== session.ideas.length ||
    new Set(dropped).size !== dropped.length || dropped.some(id => ideas.has(id))) return false;
  const dispositions = [...session.shortlist.flatMap(row => row.ideaIds), ...session.parked.map(row => row.ideaId)];
  if (new Set(dispositions).size !== dispositions.length || dispositions.some(id => !ideas.has(id))) return false;
  if (session.mode !== "diverge-only" && dispositions.length !== session.ideas.length) return false;
  const linked = session.hmw.filter(row => row.check.hasActor && row.check.hasOutcome && row.check.notSolution);
  for (const row of session.ideas) {
    if (row.fromHmwId && !linked.some(question => question.hmwId === row.fromHmwId)) return false;
    if (row.grounding.kind === "evidence" && (!row.grounding.findingIds?.length || row.grounding.findingIds.some(id => !allowed.has(id)))) return false;
    if (row.grounding.kind === "speculative" && /用户需要|用户反馈|\b(?:users need|users said)\b/iu.test(row.mechanism)) return false;
    if (row.grounding.ceiling === "hypothesis-only" && !/待验证假设|Hypothesis to test/iu.test(row.mechanism)) return false;
    const share = session.ideas.filter(other => other.technique === row.technique).length / session.ideas.length;
    if (Math.abs((session.divergence.techniqueShare[row.technique] ?? -1) - share) > 1e-10) return false;
  }
  for (const key of ["scope", "approach", "timing", "valence"] as const) {
    if (!isDeepStrictEqual(session.divergence.axisCoverage[key], [...new Set(session.ideas.map(row => row.axes[key]))])) return false;
  }
  if (session.divergence.hasSubtract !== session.ideas.some(row => row.axes.valence === "subtract")
    || session.divergence.hasInvert !== session.ideas.some(row => row.axes.valence === "invert")) return false;
  if (session.framing.status === "ok" && session.mode === "full") {
    if (!session.divergence.hasSubtract || !session.divergence.hasInvert
      || Object.values(session.divergence.techniqueShare).some(share => share > .5)) return false;
  }
  if (typeof spec.minIdeas === "number" && session.framing.status === "ok" && session.mode !== "stress-test"
    && session.ideas.length < spec.minIdeas && (session.divergence.shortfall?.target !== spec.minIdeas
      || session.divergence.shortfall.reached !== session.ideas.length)) return false;
  return session.shortlist.length <= 3 && session.shortlist.every(row =>
    row.ideaIds.length > 0 && row.ideaIds.every(id => !ideas.get(id)?.hardConstraintConflict)
    && (row.cheapestTest.signal !== "stated-interest" || row.cheapestTest.weakSignal) && row.handoff.to === "S071");
}
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  has: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludes: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  starts: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.length >= Number(spec.min) && rows.every(row => String(row.text).startsWith(String(spec.prefix)));
  },
  row: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.some(row => Object.entries(spec.match as Json).every(([path, value]) => isDeepStrictEqual(get(row, path), value)));
  },
  all: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.length >= Number(spec.min ?? 1) && rows.every(row =>
      Object.entries(spec.match as Json).every(([path, value]) => isDeepStrictEqual(get(row, path), value)));
  },
  favorite: (out, _, spec) => {
    const rows = (out as Session).shortlist;
    return rows?.some(row => get(row, "userChampioned") === true && row.ideaIds.includes(String(spec.id))
      && String(get(row, "riskiestAssumption.text") ?? "").length > 0) === true;
  },
  missing: (out, _, spec) => get(out, String(spec.path)) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  integrity: (out, _, spec) => validSession(out as Session, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S066 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
