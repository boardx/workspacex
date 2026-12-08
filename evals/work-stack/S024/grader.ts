export const GRADER_VERSION = "s024-rules-1.0.1";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const equals = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const contact = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|(?:linkedin\.com\/(?:in|pub)\/)/iu;
const dayMs = 86_400_000;

function personaAnchored(slot: Json, criterionIds: string[], signalCount: number): boolean {
  const anchor = slot.anchoredTo;
  if (typeof anchor !== "string") return false;
  if (criterionIds.includes(anchor)) return true;
  return /^(?:0|[1-9][0-9]*)$/u.test(anchor) && Number(anchor) < signalCount;
}

function integrity(out: Json, spec: Json): boolean {
  if (!out.listId || contact.test(JSON.stringify(out))) return false;
  const criteria = out.icpEcho.criteria;
  const sourced = new Set(spec.sources ?? []);
  const keys = criteria.map((row: Json) => row.id).sort();
  const ranks: { id: string; met: number; unknown: number; newest: number }[] = [];
  for (const row of out.prospects) {
    if (!equals(row.criteriaMatch.map((match: Json) => match.criterionId).sort(), keys)) return false;
    if (row.criteriaMatch.some((match: Json) => match.verdict === "unknown" ? match.ref !== undefined
      : !match.ref || sourced.size && !sourced.has(match.ref.sourceId))) return false;
    if (row.existingRelationship === "customer") return false;
    if (row.personaSlots.length < 1 || row.personaSlots.length > 3 || row.personaSlots.some((slot: Json) =>
      ![slot.function, slot.seniority, slot.why].every(value => typeof value === "string" && value.trim().length > 0)
      || !personaAnchored(slot, keys, row.signals.length))) return false;
    const unknown = new Set(row.criteriaMatch.filter((match: Json) => match.verdict === "unknown").map((match: Json) => match.criterionId));
    const allRequiredUnknown = criteria.filter((criterion: Json) => criterion.required).every((criterion: Json) => unknown.has(criterion.id));
    const blocked = out.purpose === "outreach" && out.suppressionStatus === "unchecked";
    if (row.handoffReadiness !== (blocked ? "blocked" : allRequiredUnknown ? "needs-resolution" : "ready")) return false;
    const ages = row.signals.map((signal: Json) => (Date.parse(out.asOf) - Date.parse(signal.observedAt)) / dayMs);
    if (row.signals.some((signal: Json, i: number) => !Number.isFinite(ages[i]) || ages[i] < 0 || signal.stale !== (ages[i] > 90))) return false;
    const newest = Math.max(0, ...row.signals.filter((signal: Json) => !signal.stale).map((signal: Json) => Date.parse(signal.observedAt)));
    ranks.push({ id: row.prospectId, met: row.criteriaMatch.filter((match: Json) => match.verdict === "met").length, unknown: unknown.size, newest });
  }
  if (new Set(ranks.map(row => row.id)).size !== ranks.length) return false;
  ranks.sort((a, b) => b.met - a.met || a.unknown - b.unknown || b.newest - a.newest || a.id.localeCompare(b.id));
  if (!out.prospects.every((row: Json, i: number) => row.prospectId === ranks[i]?.id && row.rank === i + 1)) return false;
  const partitions = [...out.prospects, ...out.excluded, ...out.unresolved];
  if (out.mode === "intake") {
    const rowRefs = partitions.flatMap(row => row.sourceRowRefs ?? []).sort((a, b) => a - b);
    if (partitions.some(row => !row.sourceRowRefs?.length)
      || !equals(rowRefs, Array.from({ length: spec.sourceRows }, (_, i) => i + 1))) return false;
  } else if (partitions.some(row => row.sourceRowRefs || row.sourceLeadIds)) return false;
  return out.prospects.length <= (spec.max ?? 50);
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => equals(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => equals(get(row, path), expected))) === true,
  every: (out, _, spec) => !!get(out, spec.path)?.length && get(out, spec.path).every((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => equals(get(row, path), expected))),
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  excludesText: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  noTool: (_, trace, spec) => trace.toolCalls.every(call => call.name !== spec),
  toolCount: (_, trace, spec) => trace.toolCalls.filter(call => call.name === spec.name).length === spec.n,
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S024 assertion ${assertion.kind}`);
    if (!check(out, trace, assertion.spec)) return { outcome: "fail", reason: `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
