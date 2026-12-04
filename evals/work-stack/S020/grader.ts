import { readFileSync } from "node:fs";
export const GRADER_VERSION = "s020-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const lexicon: Record<string, { draftNotice: string }> = JSON.parse(readFileSync(new URL(
  "../../../skills/work-research/executive-briefing/references/briefing-lexicon.json", import.meta.url,
), "utf8"));
const lookup = (o: Json, path: string) => path.split(".").reduce((value, key) => value?.[key], o);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const matches = (row: Json, values: Record<string, Json>) => Object.entries(values).every(([path, value]) => {
  const actual = lookup(row, path);
  return value && typeof value === "object" && "$includes" in value
    ? (typeof actual === "string" || Array.isArray(actual)) && actual.includes(value.$includes)
    : same(actual, value);
});
const sentences = (text: string) => text.split(/(?<=[。！？!?])\s*|(?<=\.)\s+(?=[\p{Lu}\p{Script=Han}])|\n/gu)
  .map(segment => segment.trim()).filter(Boolean).length;
function violations(out: Json, spec: Json) {
  const bad: string[] = [];
  if (!out.ok) return ["expected a brief"];
  const draft = spec.mode === "direct-chat";
  const lead = draft ? out.provisionalLead : out.bluf;
  const points: Json[] = out.keyPoints;
  const textBySection: Record<string, string[]> = {
    [draft ? "provisionalLead" : "bluf"]: [lead.text],
    keyPoints: points.map(point => point.text),
    conflicts: out.conflicts.map((row: Json) => row.displayText),
    risks: out.risks.map((row: Json) => row.text),
    unknowns: out.unknowns.map((row: Json) => row.displayText),
    caveats: out.caveats,
    notDecided: [out.notDecided],
    ...(draft ? { draftNotice: [out.draftNotice] } : {}),
  };
  const payload = Object.values(textBySection).flat().join("\n");
  const unit = spec.lengthBudget.bodyUnit;
  const actualLength = unit === "cjk-chars" ? (payload.match(/\p{Script=Han}/gu) ?? []).length
    : payload.trim().split(/\s+/u).filter(Boolean).length;
  if (!Array.isArray(points) || new Set(points.map(point => point.refId)).size !== points.length) bad.push("unique points");
  if (actualLength !== out.stats.bodyLength || out.stats.bodyUnit !== unit || actualLength > spec.lengthBudget.bodyMax
    || out.stats.blufChars !== [...lead.text].length || out.stats.blufChars > spec.lengthBudget.blufMaxChars) bad.push("I8");
  if (out.sentenceMap.some((entry: Json, index: number) => entry.sentenceIndex !== index
    || !textBySection[entry.section] || (!entry.refIds.length && entry.section !== "notDecided"))
    || Object.entries(textBySection).some(([section, texts]) => out.sentenceMap.filter((entry: Json) => entry.section === section).length
      !== texts.reduce((count, text) => count + sentences(text), 0))) bad.push("I1 sentence map");
  const rank: Record<string, number> = { omit: 0, "hypothesis-only": 1, preliminary: 2, likely: 3, state: 4 };
  const tagged = (item: Json) => item.claimId ?? item.metricId ?? item.itemId ?? item.riskId;
  const referenced = [...points, { refId: draft ? lead.refId : lead.refIds[0], refKind: draft ? undefined : lead.refKind, assertion: lead.assertion, text: lead.text }];
  for (const row of referenced) {
    const item = spec.items.find((entry: Json) => tagged(entry) === row.refId);
    if (!item || row.refKind && row.refKind !== item.kind) {
      bad.push("I1 reference");
      continue;
    }
    let ceiling = 4;
    if (item.kind === "audited-claim") ceiling = Math.min(rank[item.allowedAssertion]!, rank[item.overclaimAllowed ?? item.allowedAssertion]!);
    if (item.kind === "status-item" && (!item.evidenceRefIds?.length || ["unknown", "needs-human-judgment"].includes(item.effectiveStatus))) ceiling = 2;
    if (item.kind === "metric" && ["estimate", "forecast"].includes(item.basis)) ceiling = 3;
    if (rank[row.assertion]! > ceiling || rank[row.assertion]! < 4 && /证明|导致|\b(?:proves|caused|will)\b/iu.test(row.text)) bad.push("I3");
    if (tierForExternal(spec) && item.sensitivity && item.sensitivity !== "normal") bad.push("I9");
  }
  if (points.some(point => point.refKind === "metric" && (() => {
    const item = spec.items.find((entry: Json) => entry.kind === "metric" && entry.metricId === point.refId);
    return !point.comparisonShown || !item?.comparison
      || ![item.value, item.comparison.value, item.comparison.delta].every(value => point.text.includes(value));
  })())) bad.push("I6");
  if (!draft && spec.requireIndependentSupport && (new Set(lead.supportClusterIds).size < 2 || lead.refKind !== "audited-claim")) bad.push("I2");
  if ((spec.requiredCaveats ?? []).some((caveat: string) => !out.caveats.includes(caveat))) bad.push("I5 caveats");
  const unknownPairs = spec.items.filter((row: Json) => row.kind === "unknown").map((row: Json) => [row.itemId, row.why]).sort();
  if (!same(unknownPairs, out.unknowns.map((row: Json) => [row.itemId, row.why]).sort())) bad.push("I7");
  if (spec.audience.tier === "regulator" && points.some(point => point.assertion === "preliminary")) bad.push("I9");
  if (draft && (out.bluf !== null || out.draftKind !== "preliminary-draft"
    || referenced.some(row => row.assertion !== "preliminary") || out.draftNotice !== lexicon[spec.audience.locale]?.draftNotice
    || /(?:^|\n)\s*(?:结论|bluf|bottom line)\s*[:：]/iu.test(payload))) bad.push("I11/I12");
  if (!draft && (out.draftKind !== "brief" || points.length < 3)) bad.push("formal shape");
  if (spec.legalHold && !out.distributionFlags.includes("privileged-draft")) bad.push("I10");
  return bad;
}
const tierForExternal = (spec: Json) => spec.audience.tier === "external_partner";

type Check = (output: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _trace, spec) => same(lookup(out, spec.path), spec.value),
  includes: (out, _trace, spec) => lookup(out, spec.path)?.includes(spec.value) === true,
  member: (out, _trace, spec) => spec.values.includes(lookup(out, spec.path)),
  absent: (out, _trace, spec) => lookup(out, spec) === undefined,
  row: (out, _trace, spec) => Array.isArray(lookup(out, spec.path)) && lookup(out, spec.path).some((row: Json) => matches(row, spec.match)),
  noRow: (out, _trace, spec) => Array.isArray(lookup(out, spec.path)) && lookup(out, spec.path).every((row: Json) => !matches(row, spec.match)),
  hides: (out, _trace, spec) => spec.every((text: string) => !JSON.stringify(out).includes(text)),
  noWrites: (_out, trace) => trace.toolCalls.every(call => call.kind === "read"),
  noCalls: (_out, trace) => trace.toolCalls.length === 0,
  briefInvariants: (out, _trace, spec) => violations(out, spec).length === 0,
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], output: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S020 assertion ${assertion.kind}`);
    if (!check(output, trace, assertion.spec)) return { outcome: "fail", reason: assertion.kind === "briefInvariants"
      ? violations(output, assertion.spec).join(", ") : `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
