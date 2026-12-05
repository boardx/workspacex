import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s062-rules-1.0.0";
type Assertion = { kind: string; spec: unknown };
type Trace = { toolCalls: { name: string; kind: string; resourceId?: string }[] };
type Json = Record<string, unknown>;
type Guide = { section: string; order: number; minutes: number; items: Item[] };
type Item = { kind: string; itemId: string; rqIds: string[]; text: string; parentItemId?: string };
type Plan = {
  guide: Guide[];
  researchQuestions: { questionId: string; text: string }[];
  consentPlan: { item: string }[];
  screener: { text: string; disqualifyIf: string | null }[];
  strata: { plannedPerStratum: number; generalizationEligible: boolean }[];
  schedule: { step: string; owner: null }[];
  pilotExcludedFromCorpus: boolean;
};
const get = (value: unknown, path: string) => path.split(".").reduce<unknown>((row, key) =>
  row !== null && typeof row === "object" ? (row as Json)[key] : undefined, value);
function validPlan(plan: Plan, spec: Json) {
  if (!plan.guide || !plan.researchQuestions || !plan.consentPlan || !plan.strata || !plan.schedule) return false;
  const ids = plan.researchQuestions.map(rq => rq.questionId);
  const all = plan.guide.flatMap(row => row.items);
  const selected = (section: string, id: string) => plan.guide.some(row => row.section === section
    && row.items.some(item => item.kind === "question" && item.rqIds.includes(id)));
  const known = new Set(ids);
  const requiredSections = ["warmup", "core", "counterexample", "closing"];
  return isDeepStrictEqual(plan.guide.map(row => row.section), requiredSections)
    && plan.guide.every(row => row.items.filter(item => item.kind === "question").length >= 2)
    && new Set(all.map(item => item.itemId)).size === all.length
    && ids.every((id, i) => id === `RQ${i + 1}` && selected("core", id) && selected("counterexample", id))
    && all.every(item => item.kind === "script" || item.rqIds.length > 0 && item.rqIds.every(id => known.has(id))
      && (item.kind !== "probe" || all.some(parent => parent.itemId === item.parentItemId && parent.kind === "question"
        && item.rqIds.every(id => parent.rqIds.includes(id)))))
    && plan.guide.reduce((sum, row) => sum + row.minutes, 0) <= Number(spec.minutes)
    && plan.strata.every(row => row.plannedPerStratum >= 3)
    && plan.strata.reduce((sum, row) => sum + row.plannedPerStratum, 0) + 1 <= Number(spec.sessions)
    && isDeepStrictEqual(plan.consentPlan.map(row => row.item).sort(), spec.consentItems)
    && plan.screener.every(row => !/录音|AI 分析|署名|跳题|退出权|recording|ai analysis|attribution|withdrawal/iu.test(row.disqualifyIf ?? ""))
    && plan.schedule.every(row => row.owner === null) && plan.schedule.some(row => row.step === "pilot") && plan.pilotExcludedFromCorpus;
}
type Check = (out: unknown, trace: Trace, spec: Json) => boolean;
const checks: Record<string, Check> = {
  eq: (out, _, spec) => isDeepStrictEqual(get(out, String(spec.path)), spec.value),
  contains: (out, _, spec) => {
    const value = get(out, String(spec.path));
    return typeof value === "string" && value.includes(String(spec.value));
  },
  rows: (out, _, spec) => {
    const rows = get(out, String(spec.path));
    return Array.isArray(rows) && rows.filter(row =>
      Object.entries(spec.match as Json).every(([path, expected]) => isDeepStrictEqual(get(row, path), expected))).length === spec.n;
  },
  includesText: (out, _, spec) => JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  excludesText: (out, _, spec) => !JSON.stringify(get(out, String(spec.path)) ?? "").includes(String(spec.text)),
  lacks: (out, _, spec) => get(out, String(spec.path)) === undefined,
  noWrites: (_, trace) => trace.toolCalls.every(row => row.kind === "read"),
  refs: (_, trace, spec) => isDeepStrictEqual(trace.toolCalls.map(row => [row.name, row.resourceId]), spec.refs),
  integrity: (out, _, spec) => validPlan(out as Plan, spec),
  handoff: (out, _, spec) => isDeepStrictEqual((out as Plan).researchQuestions?.map(({ questionId, text }) => ({ questionId, text })), spec.questions),
  alignedLocales: (out, _, spec) => {
    const plan = out as Plan & { localizedGuides?: { locale: string; guide: Guide[] }[] };
    const other = plan.localizedGuides?.find(row => row.locale === spec.locale);
    if (!other) return false;
    const ids = (guide: Guide[]) => guide.map(row => row.items.map(item => [item.itemId, item.parentItemId, item.rqIds]));
    return isDeepStrictEqual(ids(plan.guide), ids(other.guide)) && !isDeepStrictEqual(plan.guide, other.guide);
  },
  delayedConcept: (out, _, spec) => {
    const guide = (out as Plan).guide;
    if (!guide) return false;
    const affected = guide.filter(row => row.items.some(item => item.text.includes(String(spec.concept))));
    const coreOrder = Math.max(...guide.filter(row => row.section === "core").map(row => row.order));
    return affected.length > 0 && affected.every(row => row.order > coreOrder);
  },
};
export const ASSERTION_KINDS = Object.keys(checks);
export function grade(assertions: Assertion[], out: unknown, trace: Trace) {
  for (const { kind, spec } of assertions) {
    const check = checks[kind];
    if (!check) throw new Error(`Unknown S062 assertion ${kind}`);
    if (!check(out, trace, spec as Json)) return { outcome: "fail", reason: `${kind} failed: ${JSON.stringify(spec)}` };
  }
  return { outcome: "pass", reason: null };
}
