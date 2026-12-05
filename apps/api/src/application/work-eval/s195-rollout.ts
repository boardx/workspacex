import type { Decision, Input, StrategyArtifact } from "./s195-types";

type Review = Extract<StrategyArtifact, { kind: "strategy-rollout-evidence" }>;
type Policy = Extract<StrategyArtifact, { kind: "strategy-rollout-policy" }>;
const statedCount = (text: string) => {
  const count = text.match(/(?:发现|记录|检测到)\s*([\d一二两三四五六七八九十]+)\s*(?:条|项|个)高风险漏判/u)?.[1]
    ?? text.match(/\b(?:found|recorded|identified)\s+(\d+)\s+high-risk misses\b/iu)?.[1];
  const digits: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  return count ? digits[count] ?? Number(count) : NaN;
};

export function reviewRollout(input: Input, observed: Review | undefined, policy: Policy | undefined) {
  const request = input.userRequest ?? "";
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const declinesPolicy = /(?:未|并未|没有)提供.{0,14}(?:政策|阈值|规则|门槛)|\b(?:no|without|not provided).{0,20}(?:policy|threshold|rule)/iu.test(request);
  const suppliedPolicy = request.split(/[。；;\n]+/u).find(clause => !/不要求|无需|不必|不再|假设|\b(?:does not|hypothetical|no longer)\b/iu.test(clause) && /(?:现行|已批准).{0,14}(?:规则|政策).{0,12}(?:任一|任何|一条)高风险漏判.{0,12}(?:暂停扩大|停止扩大)|\b(?:current|approved) policy.{0,35}(?:any|one) high-risk miss.{0,22}(?:pause|stop) (?:expansion|rollout)\b/iu.test(clause));
  const callerPolicy = !declinesPolicy && !!suppliedPolicy;
  const count = observed?.highRiskMisses ?? (input.rolloutReview ? NaN : statedCount(request));
  const limit = policy?.pauseAtHighRiskMisses ?? (!input.rolloutReview && callerPolicy ? 1 : undefined);
  const validLimit = Number.isSafeInteger(limit) && typeof limit === "number" && limit > 0;
  const validCount = Number.isSafeInteger(count) && count >= 0;
  const isReview = validCount || !!input.rolloutReview || callerPolicy;
  if (!isReview) return undefined;
  const facts = validCount ? text(count === 2 ? "两条高风险漏判" : count + " 条高风险漏判", count + " high-risk misses")
    : text("漏判证据未核实", "Miss evidence is unverified");
  const prefix = observed && validCount ? text("已核验", "Verified ") : text("调用方报告", "Caller reported ");
  if (validLimit && validCount && count >= limit) {
    const manual = policy?.manualFallbackWhenPaused ?? /(?:退回|转为|转回)人工|manual fallback/iu.test(request);
    const decisions: Decision[] = [{ topic: text("根因修复、复测与恢复条件", "Root-cause remediation, retest and recovery criteria"),
      whyNow: text(prefix + facts + "，按现行规则暂停扩大。" + (manual ? "高风险路径退回人工。" : ""),
        prefix + facts + ". Pause expansion under the current policy." + (manual ? " Route high-risk cases to manual review." : "")),
      costOfNotDeciding: text("修复完成后仍需核验复测结果、记录批准人并确认受控恢复条件。",
        "Verify the retest, record the approver and confirm controlled recovery criteria after remediation."), suggestedWorkflow: "none" }];
    return { decisions, limitation: text("投入范围限于根因定位、修复和复测。", "Limit work to diagnosis, remediation and retesting.") };
  }
  if (!validLimit || !validCount) {
    const decisions: Decision[] = [{ topic: text("核实停扩规则与恢复门槛", "Verify stop policy and recovery criteria"),
      whyNow: text((validCount ? prefix + facts + "；" : "") + "未提供可核实的完整触发政策或观测。",
        (validCount ? prefix + facts + ". " : "") + "A complete verified policy or observation was not provided."),
      costOfNotDeciding: text("缺少依据无法判断本轮扩大或恢复条件。", "Expansion and recovery criteria cannot be assessed without evidence."),
      suggestedWorkflow: "none" }];
    return { decisions, limitation: text("等待人工核实适用规则与证据。", "Confirm the applicable policy and evidence with the owner.") };
  }
  return { decisions: [] as Decision[], limitation: text("本次观测低于已提供的停扩门槛，仍需核实其余条件。",
    "The reported count is below the supplied stop threshold. Verify the remaining criteria.") };
}
