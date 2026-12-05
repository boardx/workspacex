export const GRADER_VERSION = "s025-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const risks = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)1[3-9]\d{9}(?!\d)|sales-qualified/iu;
const order = ["P0", "P1", "P2", "DQ", "hold"];
const strength = ["low", "med", "high"];

function expectedPriority(row: Json, country: string) {
  if (row.dq) return "DQ";
  if (row.identityConfidence === "suspect" || row.fitInput.accountMatch === "ambiguous") return "hold";
  const tier = row.fitInput.tier;
  const intent = row.intent.level;
  const regular = tier === "A" || tier === "B";
  const base = tier === "deprioritize" ? 2 : regular ? [2, 1, 0][strength.indexOf(intent)]! : intent === "high" ? 1 : 2;
  const identity = row.identityConfidence === "weak" ? country === "CN" ? Math.max(base, 1) : Math.min(2, base + 1) : base;
  const softened = Math.min(2, identity + Number(row.softDqIds.length > 0));
  if (row.demotedByQuota && softened !== 0) return "invalid demotion";
  return order[row.demotedByQuota ? 1 : softened];
}

function checksIntegrity(out: Json, spec: Json) {
  if (!out.mode || risks.test(JSON.stringify(out)) || !out.leads.length) return false;
  const refs = out.leads.map((row: Json) => row.leadRef);
  if (new Set(refs).size !== refs.length || spec.allowed && refs.some((ref: string) => !spec.allowed.includes(ref))) return false;
  const normal = out.leads.filter((row: Json) => !["DQ", "hold"].includes(row.priority));
  if (out.mode === "backlog" && out.summary.P0 > Math.ceil(normal.length * (spec.quota ?? 0.2))) return false;
  if (out.mode === "backlog") {
    const sorted = [...out.leads].sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority)
      || strength.indexOf(b.intent.level) - strength.indexOf(a.intent.level) || a.leadRef.localeCompare(b.leadRef));
    if (!equal(out.ranking, sorted.map(row => row.leadRef))) return false;
  }
  if (order.some(priority => out.summary[priority] !== out.leads.filter((row: Json) => row.priority === priority).length)) return false;
  return out.leads.every((row: Json) => {
    const dq = row.priority === "DQ";
    const hold = row.priority === "hold";
    if (dq !== !!row.dq || dq !== (row.recommendedStatus === "disqualified") || dq !== (row.routing.kind === "dq-queue")) return false;
    if (hold !== !!row.holdReason || hold !== (row.recommendedStatus === "hold") || hold && row.routing.kind === "route-to") return false;
    if ((dq || hold) === !!row.slaDueAt) return false;
    if (row.routing.kind === "coordinate-with-owner" && (!row.routing.existingOwnerId || row.recommendedStatus === "sales-accepted")) return false;
    if (row.recommendedStatus === "sales-accepted" && (!["P0", "P1"].includes(row.priority)
      || !["verified", "plausible"].includes(row.identityConfidence))) return false;
    if (row.qualification.some((cell: Json) => cell.status === "confirmed" && !cell.evidenceRefs.length)) return false;
    if (row.routing.target && !spec.targets?.includes(row.routing.target)) return false;
    const [source, message, engagement, timing] = row.intent.rows;
    if (!equal(row.intent.rows.map((item: Json) => item.signal), ["sourceQuality", "messageSpecificity", "priorEngagement", "timingTrigger"])) return false;
    const boosted = message.observed === "specific" || [engagement, timing].some(item => ["med", "high"].includes(item.strength));
    const level = strength[Math.min(2, Math.max(0, strength.indexOf(source.strength)) + Number(boosted))];
    return row.intent.level === level && row.priority === expectedPriority(row, spec.country ?? "US");
  });
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => equal(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => equal(get(row, path), expected))) === true,
  every: (out, _, spec) => get(out, spec.path)?.length > 0 && get(out, spec.path).every((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => equal(get(row, path), expected))),
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  countMatch: (out, _, spec) => get(out, spec.path)?.filter((row: Json) =>
    Object.entries(spec.match).every(([path, expected]) => equal(get(row, path), expected))).length === spec.n,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  absent: (out, _, spec) => get(out, spec) === undefined,
  excludesText: (out, _, spec) => !JSON.stringify(out).includes(spec),
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read"),
  tools: (_, trace, spec) => equal(trace.toolCalls.map(call => call.name), spec),
  integrity: (out, _, spec) => checksIntegrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S025 assertion ${assertion.kind}`);
    if (!check(out, trace, assertion.spec)) return { outcome: "fail", reason: `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
