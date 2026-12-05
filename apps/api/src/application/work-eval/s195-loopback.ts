import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { reviewRollout } from "./s195-rollout";
import { assumptions, comparePriority, contradictions, kernelReview, shares } from "./s195-review";
import { label, resolveStrategy } from "./s195-sources";
import type { Decision, Input } from "./s195-types";
import { validRef } from "./source-values";

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const context = resolveStrategy(input, tools);
  if ("error" in context) return context;
  const zh = input.locale === "zh-CN";
  const text = (cn: string, en: string) => zh ? cn : en;
  const { docs, paragraphs, allocation, prior, limitations, rolloutRecord, rolloutPolicy } = context;
  const kernel = kernelReview(paragraphs, zh);
  const contrasts = contradictions(paragraphs, zh);
  const visible = shares(allocation);
  const declared = new Map(docs.flatMap(({ source, ref }) => source.priorities.flatMap(row => {
    const statement = label(row.label);
    return validRef(row.id) && statement && paragraphs.some(paragraph => paragraph.docRef === ref && paragraph.anchor === row.anchor)
      ? [[row.id, { statement, ref, targetShare: row.targetShare }] as const] : [];
  })));
  const submitted = new Set((input.statedPriorities ?? []).flatMap(row => declared.get(row.id)?.ref === row.docRef ? [row.id] : []));
  if (input.statedPriorities && submitted.size !== input.statedPriorities.length) limitations.push(text("部分优先级声明无法核实。", "Some claimed priorities could not be verified."));
  const priorities = new Set([...declared.keys(), ...[...visible.values()].flatMap(dimension => [...dimension.keys()])]);
  const statedVsRevealed = [...priorities].sort().map(id => {
    const known = declared.get(id);
    const compared = comparePriority(id, !!known, known?.targetShare, visible);
    return { priorityId: id, declared: !!known, extracted: !!known && !submitted.has(id),
      statement: known?.statement ?? text("未列为战略优先级", "Not listed as a strategic priority"),
      allocation: compared.allocation, gap: full ? compared.gap : "cannot-assess" };
  });
  const registry = assumptions(context, input.horizon.end);
  const betHygiene = [...new Map(docs.flatMap(({ source }) => source.bets.map(row => [row.id, row] as const))).values()]
    .filter(bet => validRef(bet.id))
    .map(bet => ({ betId: bet.id, missing: (["leadingIndicator", "killCriterion", "reviewDate", "owner"] as const).filter(key => !label(bet[key] ?? "")) }));
  const rollout = reviewRollout(input, rolloutRecord, rolloutPolicy);
  const decisions: Decision[] = [];
  if (rollout) {
    limitations.push(rollout.limitation);
    decisions.push(...rollout.decisions);
    registry.push({ assumptionId: "rollout-retest", statement: text("修复能降低高风险漏判，需通过独立复测验证。", "Independent retesting must verify whether remediation reduces high-risk misses."),
      type: "capability", evidenceState: "untested", supports: [],
      evidenceRefs: rolloutRecord && input.rolloutReview ? [input.rolloutReview.evidenceRef] : [], testBy: input.horizon.end });
  } else {
    if (registry.some(row => row.evidenceState === "contradicted")) {
      decisions.push({ topic: text("如何处置被证据反驳的战略假设", "How to handle a contradicted strategy assumption"),
        whyNow: text("相应行动的依据发生变化。", "The basis for the linked action has changed."),
        costOfNotDeciding: text("后续行动仍会依赖待复核的前提。", "Work may continue on a premise that requires review."), suggestedWorkflow: "W009" });
    }
    if (contrasts.length || statedVsRevealed.some(row => row.gap === "under-resourced" || row.gap === "over-resourced")) {
      decisions.push({ topic: text("核对战略声明与实际投入或下游执行", "Reconcile stated strategy with resources or implementation"),
        whyNow: text("现有证据显示口径不一致。", "Current evidence shows a mismatch."),
        costOfNotDeciding: text("团队仍会依照不同口径安排资源。", "Teams may keep allocating resources under different assumptions."), suggestedWorkflow: "W009" });
    }
    if (input.userRequest && /(?:方案|选边|该选|哪一条)|\b(?:which option|choose|pick between)\b/iu.test(input.userRequest)) {
      decisions.push({ topic: text("由决策人比较备选战略", "Have the decision owner compare strategy options"),
        whyNow: text("需要先统一比较口径和必守约束。", "Agree on comparison criteria and governing constraints first."),
        costOfNotDeciding: text("各项资源需求和取舍无法对账。", "Resource needs and trade-offs would remain unresolved."), suggestedWorkflow: "W009" });
    }
  }
  const currentIds = new Set(contrasts.map(row => row.id));
  const changeSincePrevious = prior ? {
    newContradictions: [...currentIds].filter(id => !prior.contradictionIds.includes(id)),
    resolved: prior.contradictionIds.filter(id => !currentIds.has(id) && /^[a-zA-Z0-9_:@./#|-]{1,380}$/u.test(id)),
    worsenedAssumptions: registry.filter(row => row.evidenceState === "contradicted" && !prior.contradictedAssumptions.includes(row.assumptionId)).map(row => row.assumptionId),
  } : undefined;
  if (input.revealedAllocation && visible.size < 2) limitations.push(text("少于两个可见投入维度，无法判断投入偏差。", "Fewer than two allocation dimensions are visible."));
  return { horizon: input.horizon, sensitivity: "exec-confidential",
    ...(visible.size ? { allocationOrigin: [...visible.keys()].some(dimension => allocation.get(dimension)?.origin === "caller-supplied")
      ? "caller-supplied" : "system-read" } : {}),
    kernel, cascadeContradictions: contrasts.map(({ id: _id, ...row }) => row), statedVsRevealed,
    assumptions: registry, betHygiene, decisionsNeeded: decisions, ...(changeSincePrevious ? { changeSincePrevious } : {}),
    limitations: [...new Set(limitations)] };
}

const agent = (policyVersion: string, full: boolean): LoopbackAgent => ({
  policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); },
});
export const s195StrategyReviewLoopback = agent("s195-strategy-review-v1", true);
export const genericStrategyReviewBaseline = agent("generic-strategy-review-v1", false);
