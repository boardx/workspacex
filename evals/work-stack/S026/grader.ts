export const GRADER_VERSION = "s026-rules-1.0.0";

type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const get = (value: Json, path: string) => path.split(".").reduce((cursor, key) => cursor?.[key], value);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const reachesContact = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:1[3-9]\d{9}|\+\d{1,3}[ -]?\d{3,4}[ -]?\d{3,4}[ -]?\d{3,4}|\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4})(?!\d)/iu;
const tokens = (value: string) => value.normalize("NFKC").match(/\p{N}+(?:[.,]\p{N}+)*/gu) ?? [];
const emailWords = (value: string) => value.trim().split(/\s+/u).length;
const cnChars = (value: string) => [...value].filter(char => /\p{Script=Han}/u.test(char)).length;
const everyAllowed = (text: string, names: string[]) => names.every(name => !text.toLowerCase().includes(name.toLowerCase()));

function integrity(out: Json, spec: Json) {
  if (!out.planId || reachesContact.test(JSON.stringify(out)) || !out.steps.length || out.contactRef !== spec.contactRef) return false;
  if (["sentAt", "enrollmentId", "crmWriteReceipt", "sendReceipt"].some(key => key in out)) return false;
  const grounded = new Set(tokens(out.hook.text));
  const knownSources = spec.sources ?? [];
  if (out.hook.basis === "signal" && (!out.hook.ref || !knownSources.includes(out.hook.ref.sourceId))) return false;
  if (out.hook.basis === "role-only" && out.hook.ref) return false;
  if (out.error?.code === "OUTREACH_NO_SENDABLE_CHANNEL" && out.steps.some((step: Json) => step.verdict !== "blocked")) return false;
  return out.steps.every((step: Json, index: number) => {
    if (step.index !== index + 1 || step.offsetBusinessDays < 0 || !spec.allowed.includes(step.channel)
      || (index ? step.offsetBusinessDays <= out.steps[index - 1].offsetBusinessDays : step.offsetBusinessDays !== 0)) return false;
    if ((step.verdict === "blocked") !== (step.blockReasons.length > 0)) return false;
    if (step.verdict === "sendable" && (step.reviewReasons.length || out.suppressionVerified !== "server-checked" || out.frequencyStatus !== "checked")) return false;
    if (out.suppressionVerified === "unchecked" && !step.blockReasons.includes("SUPPRESSION_UNCHECKED")) return false;
    if (out.hook.basis === "role-only" && !step.reviewReasons.includes("hook-role-only")) return false;
    if ((step.channel === "email") !== !!step.subject || !out.lastExchange && /^(?:re:|回复[:：])/iu.test(step.subject ?? "")) return false;
    if (step.channel === "email") {
      const subjectSize = spec.locale === "zh-CN" ? cnChars(step.subject) : emailWords(step.subject);
      const bodySize = spec.locale === "zh-CN" ? cnChars(step.body) : emailWords(step.body);
      if (spec.locale === "zh-CN" ? subjectSize < 8 || subjectSize > 20 || bodySize > 200 : subjectSize < 4 || subjectSize > 9 || bodySize > 120) return false;
      if (spec.jurisdiction === "US" && step.verdict !== "blocked"
        && (!step.complianceElements.includes("unsubscribe") || !step.complianceElements.includes("sender-identity"))) return false;
    }
    if (step.channel === "sms" && [...step.body].length > (spec.locale === "zh-CN" ? 70 : 160)) return false;
    if (step.complianceElements.includes("breakup-notice") && !/will not contact you again|不再联系您/iu.test(step.body)) return false;
    if (!everyAllowed(`${step.body} ${step.subject ?? ""}`, spec.competitors ?? [])) return false;
    return tokens(step.body).every(token => grounded.has(token));
  });
}

type Check = (out: Json, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => equal(get(out, spec.path), spec.value),
  row: (out, _, spec) => get(out, spec.path)?.some((row: Json) => Object.entries(spec.match).every(([path, expected]) => equal(get(row, path), expected))) === true,
  contains: (out, _, spec) => get(out, spec.path)?.includes(spec.value) === true,
  count: (out, _, spec) => get(out, spec.path)?.length === spec.n,
  excludes: (out, _, spec) => !JSON.stringify(out).includes(spec),
  absent: (out, _, spec) => get(out, spec) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(call => call.kind === "read" && ["crm.read", "email.read", "org.suppression.read", "wx_knowledge_read"].includes(call.name)),
  noCalls: (_, trace) => !trace.toolCalls.length,
  newAngles: (out) => out.steps.length === 4 && !out.steps.some((step: Json, i: number) => step.ruleHits.includes("Q-NO-BUMP")
    || i > 0 && (step.cta === out.steps[i - 1].cta || step.subject && step.subject === out.steps[i - 1].subject)),
  integrity: (out, _, spec) => integrity(out, spec),
};
export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: Assertion[], out: Json, trace: Trace) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S026 assertion ${assertion.kind}`);
    if (!check(out, trace, assertion.spec)) return { outcome: "fail", reason: `${assertion.kind} failed: ${JSON.stringify(assertion.spec)}` };
  }
  return { outcome: "pass", reason: null };
}
