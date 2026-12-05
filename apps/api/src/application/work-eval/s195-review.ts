import type { Dimension, Paragraph } from "./s195-types";
import { dimensions, label, type Located, type resolveStrategy } from "./s195-sources";
import { isoDay, validRef } from "./source-values";

type Context = Exclude<ReturnType<typeof resolveStrategy>, { error: unknown }>;
const part = (paragraph: Located): Paragraph["part"] =>
  paragraph.part ?? (/^(?:诊断|diagnosis)\s*[:：]/iu.test(paragraph.text) ? "diagnosis"
    : /^(?:方针|guiding policy)\s*[:：]/iu.test(paragraph.text) ? "policy"
      : /^(?:行动|actions)\s*[:：]/iu.test(paragraph.text) ? "actions" : undefined);
const tradeoff = /不再|不做|放弃|停止新建|不进入|\b(?:will not|will stop|exclude|forgo)\b/iu;
const vague = /^(?:诊断|方针|行动|diagnosis|actions|guiding policy)\s*[:：]\s*(?:增长放缓|多措并举|全面赋能|synergy|grow faster)[。. ]*$/iu;

export function kernelReview(paragraphs: Located[], zh: boolean) {
  const parts = (kind: Paragraph["part"]) => paragraphs.filter(row => part(row) === kind);
  const base = (rows: Located[]) => ({ state: rows.length ? rows.every(row => vague.test(row.text.trim())) ? "weak" : "present" : "missing",
    docRefs: rows.map(row => row.ref) });
  const policy = parts("policy");
  const explicitTradeoffs = [...new Set(policy.flatMap(row => row.text.split(/[；;。\n]+/u)).filter(text => tradeoff.test(text))
    .map(label).filter(Boolean))];
  return { diagnosis: base(parts("diagnosis")),
    guidingPolicy: { state: explicitTradeoffs.length ? "present" : policy.length ? "weak" : "missing",
      docRefs: policy.map(row => row.ref), explicitTradeoffs,
      ...(policy.length && !explicitTradeoffs.length ? { note: zh ? "方针没有记录明确取舍。" : "The policy has no explicit trade-off." } : {}) },
    coherentActions: base(parts("actions")) };
}

const enterprise = /中大型|大企业|高端客户|\b(?:enterprise|premium customers|mid-market)\b/iu;
const smb = /中小客户|小微|电商平台|\b(?:small.business|mass.market)\b/iu;
function choice(row: Located) {
  if (row.choice && label(row.choice.label)) return { ...row.choice, label: label(row.choice.label) };
  const text = row.text.split(/[；;。]/u)[0] ?? "";
  const side = part(row) === "policy" ? "upper" : /^(?:定价|渠道|pricing|channel)\s*[:：]/iu.test(text) ? "lower" : undefined;
  const audience = enterprise.test(text) && !smb.test(text) ? "enterprise" : smb.test(text) && !enterprise.test(text) ? "small-business" : undefined;
  return side && audience ? { side, audience, label: audience } : undefined;
}
export function contradictions(paragraphs: Located[], zh: boolean) {
  const choices = paragraphs.flatMap(row => { const value = choice(row); return value ? [{ ...value, row }] : []; });
  return choices.filter(row => row.side === "upper").flatMap(upper => choices.filter(lower => lower.side === "lower"
    && lower.audience !== upper.audience && (upper.row.scope ?? upper.row.docRef) === (lower.row.scope ?? lower.row.docRef))
    .map(lower => ({ id: upper.row.ref + "|" + lower.row.ref, upper: upper.label, lower: lower.label,
      docRefs: [upper.row.ref, lower.row.ref], note: zh ? "目标客群与下游定价或渠道的客群口径冲突。" : "The target customer and the pricing or channel audience disagree." })));
}

export function shares(allocated: Context["allocation"]) {
  const visible = new Map<Dimension, Map<string, number>>();
  for (const [dimension, artifact] of allocated) {
    const sum = artifact.rows.reduce((total, row) => total + row.amount, 0);
    if (!Number.isFinite(sum) || sum <= 0 || artifact.rows.some(row => !validRef(row.priorityId) || !Number.isFinite(row.amount) || row.amount < 0)
      || new Set(artifact.rows.map(row => row.priorityId)).size !== artifact.rows.length
      || dimension === "budget" && (new Set(artifact.rows.map(row => row.currency)).size !== 1
        || !/^[A-Z]{3}$/u.test(artifact.rows[0]?.currency ?? ""))) continue;
    visible.set(dimension, new Map(artifact.rows.map(row => [row.priorityId, row.amount / sum])));
  }
  return visible;
}

export function comparePriority(id: string, declared: boolean, target: number | undefined, visible: ReturnType<typeof shares>) {
  const get = (dimension: Dimension) => visible.get(dimension)?.get(id) ?? (visible.has(dimension) ? 0 : "not-visible");
  const allocation = { budgetShare: get("budget"), headcountShare: get("headcount"), roadmapShare: get("roadmap"), meetingTimeShare: get("meetingTime") };
  const known = dimensions.flatMap(dimension => { const value = get(dimension); return typeof value === "number" ? [value] : []; });
  if (known.length < 2) return { allocation, gap: "cannot-assess" };
  const benchmark = declared ? target : 0;
  if (benchmark === undefined || !Number.isFinite(benchmark) || benchmark < 0 || benchmark > 1) return { allocation, gap: "cannot-assess" };
  const tolerance = 0.05;
  const above = known.filter(value => value > benchmark + tolerance).length;
  const below = known.filter(value => value < benchmark - tolerance).length;
  const gap = above >= 2 && below === 0 ? "over-resourced" : below >= 2 && above === 0 ? "under-resourced"
    : above === 0 && below === 0 ? "aligned" : "cannot-assess";
  return { allocation, gap };
}

export function assumptions(context: Context, end: string) {
  const known = new Set(context.docs.flatMap(({ source }) => [...source.bets.map(bet => bet.id), ...source.priorities.map(priority => priority.id)]));
  return [...new Map(context.docs.flatMap(({ source }) => source.assumptions.map(row => [row.id, row] as const))).values()].flatMap(row => {
    const statement = label(row.label);
    if (!validRef(row.id) || !statement) return [];
    const supports = [...new Set(row.supports)].filter(id => known.has(id) && validRef(id));
    const found = context.evidence.flatMap(({ ref, record }) =>
      record.findings.filter(item => item.assumptionId === row.id && item.certainty !== "uncertain").map(item => ({ ...item, ref })));
    const contradiction = found.filter(item => item.state === "contradicted");
    const supporting = found.filter(item => item.state === "supported");
    const evidenceState = supports.length && contradiction.length ? "contradicted" : supporting.length && !contradiction.length ? "supported" : "untested";
    return [{ assumptionId: row.id, statement, type: row.type, evidenceState, supports,
      evidenceRefs: [...new Set(found.map(item => item.ref))],
      ...(evidenceState === "untested" ? { testBy: row.testBy && Number.isFinite(isoDay(row.testBy)) ? row.testBy : end } : {}) }];
  });
}
