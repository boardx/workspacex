import { isDeepStrictEqual } from "node:util";
export const GRADER_VERSION = "s034-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((row, key) => row?.[key], value);
const pii = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|"sentAt"|"winProbability"/iu;
function integrity(out: Json, spec: Json) {
  if (!out.coverage || pii.test(JSON.stringify(out))) return false;
  const { critical, attention, clean } = out.summary;
  if (critical + attention + clean !== out.coverage.recordsAudited || out.recordVerdicts.length !== out.coverage.recordsAudited) return false;
  const ids = new Set(out.recordVerdicts.map((row: Json) => row.sourceRecordRef));
  if (ids.size !== out.recordVerdicts.length) return false;
  if (out.findings.some((row: Json) => !ids.has(row.sourceRecordRef))) return false;
  if (out.recordVerdicts.some((row: Json) => {
    const findings = out.findings.filter((item: Json) => item.sourceRecordRef === row.sourceRecordRef);
    const expected = findings.some((item: Json) => item.severity === "critical") ? "quarantine"
      : findings.some((item: Json) => item.severity === "attention") ? "usable-with-caveats" : "usable";
    return row.verdict !== expected || !isDeepStrictEqual([...new Set(findings.map((item: Json) => item.rule))].sort(), row.ruleIds);
  })) return false;
  for (const proposal of out.fixProposals) {
    const row = spec.records?.find((item: Json) => item.sourceRecordRef === proposal.sourceRecordRef);
    if (!ids.has(proposal.sourceRecordRef) || row && !isDeepStrictEqual(row.fields[proposal.field], proposal.from)) return false;
  }
  return out.mergeProposals.every((prop: Json) => out.duplicateClusters.some((cluster: Json) =>
    prop.clusterId === cluster.clusterId && cluster.confidence !== "weak" && cluster.members.includes(prop.survivorRef)));
}
type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  matchCount: (out, _, spec) => get(out, spec.path)?.filter((row: Json) => Object.entries(spec.match).every(([path, expected]) =>
    isDeepStrictEqual(get(row, path), expected))).length === spec.n,
  excludes: (out, _, spec) => !JSON.stringify(spec.path ? get(out, spec.path) ?? out : out).includes(spec.text),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S034 assertion ${kind}`);
    if (!check(out, trace, spec)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
