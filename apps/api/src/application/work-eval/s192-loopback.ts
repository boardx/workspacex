import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { resolveSave } from "./s192-sources";
import { roles, type Cause, type Input, type Play } from "./s192-types";
import { isoDay } from "./source-values";

const dayMs = 86_400_000;
type Risk = { cause: Cause; strength: "strong" | "moderate" | "suspected"; evidenceRefs: string[] };

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const verified = resolveSave(input, tools);
  if ("error" in verified) return verified;
  const { at, zh, renewal, health, voice, escalations, stakeholders, commitments, limitations, injectionFlags, policy, verifiedCap } = verified;
  const text = (cn: string, en: string) => zh ? cn : en;
  const risks = new Map<Cause, Risk>();
  function add(cause: Cause, strength: Risk["strength"], evidenceRef: string) {
    const existing = risks.get(cause);
    if (existing) {
      if (!existing.evidenceRefs.includes(evidenceRef)) existing.evidenceRefs.push(evidenceRef);
      if (strength === "strong") existing.strength = "strong";
    } else risks.set(cause, { cause, strength, evidenceRefs: [evidenceRef] });
  }
  if (renewal.verdictTriggers.includes("signer-changed") && renewal.sponsorVacated) {
    add("executive-sponsor-gone", "strong", input.s033Ref);
  }
  if (renewal.verdictTriggers.includes("open-escalation")) {
    for (const { ref, row } of escalations) {
      if (row.status === "open" && row.reason === "product-defect") add("unresolved-product-issue", "strong", ref);
    }
  }
  if (health && input.s035Ref) {
    for (const cause of health.causes) add(cause, "moderate", input.s035Ref);
  }
  if (full && voice && input.s193Ref && voice.speakerSide === "customer" && voice.quoteKind !== "summary") {
    for (const cause of voice.causes) add(cause, "strong", input.s193Ref);
  } else if (voice?.causes.length && (voice.speakerSide !== "customer" || voice.quoteKind === "summary")) {
    limitations.push("customer-position-not-verified");
  }
  if (!risks.size) add("unknown", "suspected", input.s033Ref);

  const decisionNetwork = roles.filter(role => role !== "budget-owner" || input.jurisdiction === "CN" || stakeholders.some(row => row.role === role))
    .map(role => {
      const matching = stakeholders.filter(item => item.role === role);
      const row = matching[0];
      return row && row.stance !== "unknown" && matching.every(item => item.stance === row.stance)
        ? { role, stance: row.stance, evidenceRef: row.evidenceRef } : { role, stance: "unknown" };
    });
  const cutoff = isoDay(renewal.actionBy);
  const daysToActionBy = (cutoff - at) / dayMs;
  const commitment = [...commitments].filter(row => isoDay(row.committedFixBy) <= cutoff)
    .sort((a, b) => isoDay(a.committedFixBy) - isoDay(b.committedFixBy) || a.issueRef.localeCompare(b.issueRef))[0];
  if (!commitment && commitments.length) limitations.push("engineering-date-after-renewal-cutoff");
  const evidence = (...causes: Cause[]) => {
    const refs = causes.flatMap(cause => risks.get(cause)?.evidenceRefs ?? []);
    return [...new Set(refs.length ? refs : [input.s033Ref])];
  };
  const options = [];
  const option = (play: Play, preconditions: string[], risks: string[], evidenceRefs: string[]) => ({
    play, preconditions, risks, evidenceRefs, approvalNeeded: policy?.approvers[play] ?? "policy-missing",
  });
  if (risks.has("unresolved-product-issue") && commitment) {
    options.push(option("issue-closeout-commitment", [
      text("与工程负责人复核已登记的修复时点 " + commitment.committedFixBy,
        "Confirm the registered fix date " + commitment.committedFixBy + " with engineering"),
      text("对外沟通需经批准", "Obtain approval for customer communications"),
    ], [text("修复时点仍可能变更", "The repair date may still change")],
    [...evidence("unresolved-product-issue"), commitment.issueRef]));
  }
  if (risks.has("executive-sponsor-gone") || risks.has("unresolved-product-issue") || risks.has("relationship-gap")) {
    options.push(option("exec-sponsor-touch", [text("核实双方负责人并确认高管会面议程", "Confirm executive owners and agree on a meeting agenda")],
      [text("决策人仍可能不明确", "The decision maker may remain unclear")],
      evidence("executive-sponsor-gone", "unresolved-product-issue", "relationship-gap")));
  }
  if (risks.has("competitor-displacement") || risks.has("consolidation-or-restructure")) {
    options.push(option("managed-exit-planning", [text("核实合同和数据交接口径", "Verify the contract and agree on data handover")],
      [text("交接需指定负责人", "Handover requires assigned owners")], evidence("competitor-displacement", "consolidation-or-restructure")));
  }
  if (risks.has("low-adoption")) {
    options.push(option("adoption-rescue", [text("与客户约定关键使用场景及衡量方法", "Agree on usage goals and measurement with the customer")],
      [text("短期使用数据可能不足", "Near-term usage data may be sparse")], evidence("low-adoption")));
  }
  options.push(option("success-plan-reset", [text("核对客户目标、责任人和验证指标", "Reconfirm customer goals, owners and measurements")],
    [text("目标调整需要双方确认", "Goal changes need agreement on both sides")], evidence("value-not-realized", "unknown")));
  const guardrail = verifiedCap === undefined ? text("请审批方确认让步类型与授权边界", "Have the approver define the type and permitted scope of any concession")
    : text("内部审批上限 " + verifiedCap + "%，实际方案另行审议", "Internal review cap " + verifiedCap + "%, with separate approval of any offer");
  options.push(option("commercial-concession-proposal", [guardrail],
    [text("让步可能无法解决主要风险", "A concession may leave the main risk unresolved")], evidence("budget-or-price")));
  if (risks.has("budget-or-price") && policy?.allowsMultiYear && policy.approvers["multi-year-incentive-proposal"]) {
    options.push(option("multi-year-incentive-proposal", [text("先核实双方是否愿意讨论多年期限", "Confirm both sides are open to a multi-year term")],
      [text("长期承诺增加调整约束", "A longer commitment reduces flexibility")], evidence("budget-or-price")));
  }
  const [primary, fallback] = options;
  if (!primary || !fallback) return { error: { code: "SAVE_PLAN_INPUT_INVALID" } };
  const agenda = [
    ...(daysToActionBy < 0 ? [{ action: "confirm-notice-terms", ownerRole: "contract-owner", earlier: 0 }] : []),
    { action: "verify-renewal-evidence", ownerRole: "csm", earlier: 7 },
    { action: primary.play, ownerRole: "csm", earlier: 3, dependsOn: "verify-renewal-evidence" },
    { action: "confirm-customer-intent", ownerRole: "economic-buyer", earlier: 0, dependsOn: primary.play },
  ];
  const timeline = agenda.map(({ earlier, ...item }) => ({
    ...item, dueBy: daysToActionBy < 0 ? input.asOf : new Date(Math.max(at, cutoff - earlier * dayMs)).toISOString().slice(0, 10),
  }));
  const proposals = injectionFlags.length ? [] : [
    { kind: "create-task", payload: { action: timeline[0]?.action, contractId: input.contractId, requiresHumanApproval: true },
      evidenceRef: input.s033Ref, contentOriginated: false },
    ...(primary.play === "exec-sponsor-touch" ? [{ kind: "schedule-exec-touch", payload: { contractId: input.contractId, requiresHumanApproval: true },
      evidenceRef: primary.evidenceRefs[0], contentOriginated: false }] : []),
  ];
  return { contractId: input.contractId, s033Verdict: renewal.verdict, actionBy: renewal.actionBy, daysToActionBy, riskCauses: [...risks.values()],
    decisionNetwork, options, recommendedOrder: { primary: primary.play, fallback: fallback.play,
      rationale: text("先处理有证据的续约阻碍，再审议备选方案。", "Address the evidenced renewal blockers first, then review the fallback.") },
    timeline, saveSignals: [text("客户书面确认续约意向", "Customer confirms renewal intent in writing"),
      ...(risks.has("unresolved-product-issue") ? [text("已核验的升级问题关闭", "Verified escalation is closed")] : [])],
    limitations, proposals, injectionFlags };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s192RenewalSaveLoopback = agent("s192-renewal-save-v1", true);
export const genericRenewalSaveBaseline = agent("generic-renewal-save-v1", false);
