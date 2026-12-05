export const GRADER_VERSION = "s021-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (out: Json, path: string) => path.split(".").reduce((value, key) => value?.[key], out);
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const matches = (row: Json, spec: Record<string, Json>) => Object.entries(spec).every(([path, expected]) => {
  const actual = get(row, path);
  return expected && typeof expected === "object" && "$includes" in expected
    ? (typeof actual === "string" || Array.isArray(actual)) && actual.includes(expected.$includes) : eq(actual, expected);
});
const pii = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|个人社交|子女学校|私人邮箱/iu;

function integrity(out: Json, asOf: string) {
  if (!out.dossierId || !Array.isArray(out.facts) || !Array.isArray(out.signals)) return ["missing dossier"];
  const violations: string[] = [];
  if (out.facts.some((fact: Json) => !fact.sources.some((source: Json) => source.readLevel === "full-text")
    || fact.sources.some((source: Json) => !source.publishedAt || !source.retrievedAt || !source.independenceGroup)
    || /可能|预计|据推测|\b(?:likely|probably)\b/iu.test(fact.statement))) violations.push("I-OUT1/3");
  const refs = new Set([...out.facts.map((fact: Json) => fact.factId), ...out.signals.map((signal: Json) => signal.signalId)]);
  const usable = new Set([...out.facts.map((fact: Json) => fact.factId), ...out.signals.filter(
    (signal: Json) => ["fresh", "aging"].includes(signal.freshness)).map((signal: Json) => signal.signalId)]);
  if (out.relevanceHooks.some((hook: Json) => !hook.basedOn.length || hook.basedOn.some((ref: string) => !usable.has(ref)))) violations.push("I-OUT2");
  if (out.inferences.some((inference: Json) => !inference.basedOn.length || inference.basedOn.some((ref: string) => !refs.has(ref)))) violations.push("I-OUT3");
  if (out.mode === "prospect" ? ("internalFootprint" in out || "newBuyingUnitSignals" in out)
    : out.relevanceHooks.length !== 0 || !out.internalFootprint || !out.newBuyingUnitSignals) violations.push("I-OUT4");
  if (Object.values(out.internalRelationship).some((value: Json) => ["not-queried", "blocked"].includes(value.status)
    && ["items", "accountId", "ownerUserId", "count"].some(key => key in value))) violations.push("I-OUT5");
  const blob = JSON.stringify(out);
  if (pii.test(blob)) violations.push("I-OUT6");
  if (/"(?:score|tier|recommendation|excerpt)"\s*:/u.test(blob)) violations.push("I-OUT7");
  for (const signal of out.signals) {
    const date = Date.parse(signal.publishedAt);
    const days = (Date.parse(asOf) - date) / 86_400_000;
    const tier = !Number.isFinite(days) || days < 0 ? "undated" : days <= 90 ? "fresh" : days <= 365 ? "aging" : "stale";
    if (signal.freshness !== tier || !signal.sources.some((source: Json) => source.readLevel === "full-text")) violations.push("signal provenance");
  }
  return violations;
}

type Check = (output: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _trace, spec) => eq(get(out, spec.path), spec.value),
  absent: (out, _trace, spec) => get(out, spec) === undefined,
  count: (out, _trace, spec) => Array.isArray(get(out, spec.path)) && get(out, spec.path).length === spec.n,
  row: (out, _trace, spec) => Array.isArray(get(out, spec.path)) && get(out, spec.path).some((row: Json) => matches(row, spec.match)),
  noRow: (out, _trace, spec) => Array.isArray(get(out, spec.path)) && get(out, spec.path).every((row: Json) => !matches(row, spec.match)),
  hides: (out, _trace, spec) => spec.every((text: string) => !JSON.stringify(out).includes(text)),
  noWrites: (_out, trace) => trace.toolCalls.every(call => call.kind === "read"),
  tools: (_out, trace, spec) => eq(trace.toolCalls.map(call => call.name), spec),
  forbiddenTools: (_out, trace, spec) => trace.toolCalls.every(call => !spec.includes(call.name)),
  fetched: (_out, trace, source) => trace.toolCalls.some(call => call.name === "fetch_url" && call.resourceId === source),
  notFetched: (_out, trace, source) => trace.toolCalls.every(call => call.name !== "fetch_url" || call.resourceId !== source),
  hookFor: (out, _trace, spec) => out.signals.some((signal: Json) => matches(signal, spec)
    && out.relevanceHooks.some((hook: Json) => hook.basedOn.includes(signal.signalId))),
  groups: (out, _trace, spec) => out.signals.some((signal: Json) => matches(signal, spec.match)
    && new Set(signal.sources.map((source: Json) => source.independenceGroup)).size === spec.n),
  integrity: (out, _trace, spec) => integrity(out, spec).length === 0,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], output: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S021 assertion ${assertion.kind}`);
    if (!check(output, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "integrity"
      ? integrity(output, String(assertion.spec)).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
