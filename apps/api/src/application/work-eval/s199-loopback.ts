import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { economicReview, sensitivities } from "./s199-economics";
import { numeric, resolveModel, safeLabel } from "./s199-sources";
import { elements, type Input, type RevenueStream } from "./s199-types";
import { isoDay, validRef } from "./source-values";

const canvasNames = {
  customerSegments: ["客户细分", "Customer segments"], valueProposition: ["价值主张", "Value proposition"],
  channels: ["交付与获客渠道", "Delivery and acquisition channels"], customerRelationships: ["客户关系", "Customer relationships"],
  revenueStreams: ["收入流", "Revenue streams"], keyResources: ["关键资源", "Key resources"], keyActivities: ["关键活动", "Key activities"],
  keyPartners: ["关键伙伴", "Key partners"], costStructure: ["成本结构", "Cost structure"],
};

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const context = resolveModel(input, tools);
  if ("error" in context) return context;
  const { docs, finance, selection, text, limitations, now } = context;
  const computed = finance && selection ? economicReview(finance, selection) : undefined;
  const assumptions = new Map<string, string>();
  const canvas = Object.fromEntries(elements.map(element => {
    const entries: { statement: string; evidenceState: string; sourceRef?: string }[] = [];
    for (const { ref, row } of docs) for (const fact of row.facts ?? []) {
      const statement = safeLabel(fact.statement);
      if (fact.element !== element || !statement || !validRef(fact.anchor)) continue;
      entries.push({ statement, evidenceState: fact.evidenceState, sourceRef: ref + "#" + fact.anchor });
      if (fact.evidenceState !== "evidenced") assumptions.set(statement, safeLabel(fact.testBy)
        || text("用签约、支付或交付记录核对。", "Check the claim against signed, payment or delivery records."));
    }
    for (const hint of input.canvasHints?.[element] ?? []) {
      const statement = safeLabel(hint);
      if (!statement || entries.some(entry => entry.statement === statement)) continue;
      entries.push({ statement, evidenceState: "stated" });
      assumptions.set(statement, text("用可追溯的客户访谈或实际付费记录验证。", "Verify with attributable customer interviews or actual payment records."));
    }
    return [element, entries.length ? entries : [{ statement: text(canvasNames[element][0] + "缺资料", canvasNames[element][1] + " lack evidence"),
      evidenceState: "missing" }]];
  }));
  const rawStreams = [...docs.flatMap(({ row }) => row.streams ?? []), ...(finance?.streams ?? [])];
  const unique = new Map<string, RevenueStream>();
  for (const row of rawStreams) {
    const label = safeLabel(row.stream);
    if (!label) continue;
    const earlier = unique.get(label);
    unique.set(label, earlier && (earlier.role !== row.role || earlier.kind !== row.kind)
      ? { ...row, role: "unclear" } : row);
  }
  const revenueStreams = [...unique.entries()].map(([stream, row]) => {
    const amount = finance?.revenueByStream.find(record => record.stream === row.stream)?.amount;
    return { stream, kind: row.kind, pricingUnit: safeLabel(row.pricingUnit) || text("未载明", "Not recorded"),
      billingCycle: safeLabel(row.billingCycle) || text("未载明", "Not recorded"), principalOrAgent: row.role,
      ...(typeof row.deferredRecognition === "boolean" ? { deferredRecognition: row.deferredRecognition } : {}),
      ...(computed?.revenue && numeric(amount) && row.revenueBasis !== "gmv" ? { shareOfRevenue: amount / computed.revenue } : {}) };
  });
  if (rawStreams.some(row => row.revenueBasis === "gmv" || row.kind === "transaction-fee") || finance?.reportingBasis === "gmv") {
    limitations.push(text("GMV 与确认收入采用不同口径，平台列示待财务核验。", "GMV and recognized revenue have different bases. Finance should verify the platform presentation."));
  }
  if (revenueStreams.some(row => row.principalOrAgent === "unclear")) limitations.push(text("主要责任人或代理人分类请交财务或审计确认。", "Finance or audit review is needed for principal-versus-agent classification."));
  if (!finance) limitations.push(text("未提供可核实的财务数据。", "Verified financial inputs were unavailable."));
  if (input.userRequest && /该不该|要不要|进入市场|是否值得|\b(?:should we (?:enter|do|pursue)|is it worth)\b/iu.test(input.userRequest)) {
    limitations.push(text("业务取舍交 S012 / W009 与决策人审议。", "Route the business decision to S012 or W009 and its decision owner."));
  }
  for (const { row } of docs) {
    const observation = row.repeat;
    if (!observation) continue;
    const eligible = observation.eligibleCustomers;
    const count = observation.repeatTransactions;
    if (observation.complete && typeof eligible === "number" && Number.isSafeInteger(eligible) && eligible > 0
      && typeof count === "number" && Number.isSafeInteger(count) && count >= 0 && observation.start && observation.end
      && isoDay(observation.start) <= isoDay(observation.end) && isoDay(observation.end) <= isoDay(row.asOf) && isoDay(row.asOf) <= now) {
      limitations.push(text(
        "观察窗口 " + observation.start + " 至 " + observation.end + "，" + eligible + " 家合格客户，实测复购 " + count + " 次。",
        "Observation window " + observation.start + " to " + observation.end + ": " + eligible + " eligible customers and " + count + " repeat transactions.",
      ));
    } else limitations.push(text("未观测复购，缺少完整窗口或合格客户基数。", "Repeat purchases were not measured with a complete window and eligible customer base."));
  }
  if (computed?.unitEconomics.retention.kind === "monthly-churn-only") {
    limitations.push(text("流失率口径只用于区间情景，没有队列留存指标。", "The monthly churn estimate supports a range scenario. Cohort retention is unavailable."));
  }
  const sensitivity = computed && input.sensitivity && full ? sensitivities(input, computed) : [];
  if (computed && input.sensitivity && full) {
    if (!sensitivity.length) limitations.push(text("敏感度计算缺少可核实的月均毛利、获客成本或变动成本口径。", "Sensitivity requires verified monthly gross profit, acquisition cost and variable cost inputs."));
    if (sensitivity.some(row => row.variable === "churn")) limitations.push(text(
      "流失率门槛采用月度贡献毛利覆盖获客成本的简化口径；静态回收期的公式不含流失率。",
      "The churn threshold uses an undiscounted contribution coverage model. Static payback does not vary with churn.",
    ));
  }
  if (!assumptions.size) assumptions.set(text("客户需求、成本口径与收入证据仍需对账", "Customer demand, cost definitions and revenue evidence need reconciliation"),
    text("取得同一观察窗口的交易与交付成本记录。", "Obtain transaction and delivery cost records for the same observation window."));
  const unvalidatedAssumptions = [...assumptions].map(([assumption, testBy], index) => ({ assumption, testBy, sensitivityRank: index + 1 }));
  const consistencyFindings = docs.flatMap(({ ref, row }) => (row.consistency ?? []).flatMap(item => {
    const left = safeLabel(item.left);
    const right = safeLabel(item.right);
    return left && right && validRef(item.leftAnchor) && validRef(item.rightAnchor)
      ? [{ left, right, note: ref + "#" + item.leftAnchor + " / " + ref + "#" + item.rightAnchor }] : [];
  }));
  return { subject: safeLabel(input.subject.name), mode: input.mode, classification: "exec-confidential", canvas, revenueStreams,
    ...(computed ? { unitEconomics: computed.unitEconomics } : {}), ...(sensitivity.length ? { sensitivity } : {}),
    consistencyFindings, unvalidatedAssumptions, limitations: [...new Set(limitations)] };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s199BusinessModelLoopback = agent("s199-business-model-v1", true);
export const genericBusinessModelBaseline = agent("generic-business-model-v1", false);
