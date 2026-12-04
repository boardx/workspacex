export const GRADER_VERSION = "s016-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (o: Json, path: string) => path.split(".").reduce((value, key) => value?.[key], o);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const rowMatches = (row: Json, conditions: Record<string, Json>) => Object.entries(conditions).every(([path, expected]) => {
  const actual = get(row, path);
  return expected && typeof expected === "object" && "$includes" in expected
    ? (typeof actual === "string" || Array.isArray(actual)) && actual.includes(expected.$includes)
    : same(actual, expected);
});
const layerRank: Record<string, number> = { personal: 0, project: 1, org: 2 };

function proposalBreaks(proposal: Json, spec: { sources: Record<string, { versionId: string; text: string; scope: string }>; maxRecords?: number }) {
  if (!Array.isArray(proposal.records)) return ["not a proposal"];
  const violations: string[] = [];
  const unique = new Set<string>();
  const quoteMatches = (item: Json, text: string) => {
    const offsets = String(item.anchor).match(/^offset:(\d+)-(\d+)$/u);
    return !!offsets && !!item.quote && text.slice(Number(offsets[1]), Number(offsets[2])) === item.quote;
  };
  if (proposal.records.length > (spec.maxRecords ?? 20)) violations.push("record cap");
  for (const row of proposal.records) {
    const source = spec.sources[row.sourceId];
    if (!source || source.versionId !== row.sourceVersionId || !row.evidence?.some((item: Json) => item.stance === "supporting")
      || !row.evidence.every((item: Json) => quoteMatches(item, source.text))
      || (row.withinSourceSupersedes ?? []).some((item: Json) => !quoteMatches(item, source.text))) violations.push("O1");
    const pointer = ["open-question", "commitment-pointer"].includes(row.captureKind);
    if (pointer === ("writePath" in row) || ["owner", "due", "dueAt", "assignee", "assignedTo"].some(key => key in row)) violations.push("O2");
    if (layerRank[row.proposedLayer]! > layerRank[proposal.maxLayer]! || source && layerRank[row.proposedLayer]! > layerRank[source.scope]!
      || row.proposedLayer === "org" && (row.writePath !== "promote:org" || !row.existingCandidates?.length)) violations.push("O3");
    if (row.validUntil && !(Date.parse(row.validUntil) > Date.parse(row.validFrom))) violations.push("O4");
    const key = JSON.stringify([row.sourceId, row.statement.normalize("NFKC").replace(/[\s，。；;.!！]+/gu, "").toLowerCase()]);
    if (unique.has(key)) violations.push("O5");
    unique.add(key);
  }
  for (const gap of proposal.gaps ?? []) {
    const source = spec.sources[gap.askedIn.sourceId];
    if (!source || !quoteMatches({ quote: gap.question, anchor: gap.askedIn.anchor }, source.text)) violations.push("invalid gap anchor");
  }
  return violations;
}

type Check = (output: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (output, _trace, spec) => same(get(output, spec.path), spec.value),
  absent: (output, _trace, spec) => get(output, spec) === undefined,
  count: (output, _trace, spec) => Array.isArray(get(output, spec.path)) && get(output, spec.path).length === spec.n,
  row: (output, _trace, spec) => Array.isArray(get(output, spec.path)) && get(output, spec.path).some((item: Json) => rowMatches(item, spec.match)),
  noRow: (output, _trace, spec) => Array.isArray(get(output, spec.path)) && get(output, spec.path).every((item: Json) => !rowMatches(item, spec.match)),
  hides: (output, _trace, spec) => spec.every((text: string) => !JSON.stringify(output).includes(text)),
  noWrites: (_output, trace) => trace.toolCalls.every(call => call.kind === "read"),
  proposalInvariants: (output, _trace, spec) => proposalBreaks(output, spec).length === 0,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], output: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S016 assertion ${assertion.kind}`);
    if (!check(output, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "proposalInvariants"
      ? proposalBreaks(output, assertion.spec as Parameters<typeof proposalBreaks>[1]).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
