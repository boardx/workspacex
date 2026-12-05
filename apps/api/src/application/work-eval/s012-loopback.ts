import { createHash } from "node:crypto";
import type { OptionCard } from "@repo/contracts/agent-interrupts";
import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { createEvidenceReader, type CellAssessment } from "./s012-decision-evidence";
import { adviceCeiling, compareWeights, weakerAdvice, weakestEvidence, type Advice } from "./s012-decision-policy";
import type { BriefProfile, DecisionAssumption, DecisionBriefFixture, Governance, ReviewTrigger } from "./s012-fixture";

type Option = { optionId: string; title: string; isBaseline?: boolean };
type Criterion = { criterionId: string; label: string; direction: "higher-better" | "lower-better"; measure?: string; weight?: number };
type Constraint = { constraintId: string; text: string; source: "input" | "regulation"; requirementRef?: string; regulationRef?: string };
type Input = {
  mode: "evidence-backed" | "framing-first" | "handoff"; request: string; options?: Option[]; criteria?: Criterion[];
  weightsSource?: "decision-owner" | "caller-stated" | "none"; hardConstraints?: Constraint[];
  evidenceReviewReportId?: string; researchSynthesisId?: string; riskAssessmentId?: string;
  revisionOf?: string; selectedOptionId?: string; decisionDeadline?: string; projectId?: string;
  jurisdictions?: ("CN" | "US")[]; locale?: "zh-CN" | "en-US"; briefProfile?: BriefProfile;
  claimedDecisionOwnerUserId?: string; claimedAudienceUserIds?: string[]; claimedGovernanceBody?: Governance;
};
type Candidate = Option & { origin: "input" | "skill-proposed"; isBaseline: boolean };
type Assumption = {
  assumptionId: string; text: string; loadBearing: boolean; ifFalse?: string;
  howToTest?: string; testCostOrTime?: string; worthWaiting: boolean | null;
};
const actionRequest = /(?:是否|要不要|还是|选(?:择|用)|决策|决定|二选一|批准|取舍)|\b(?:whether|choose|decide|approve|or|selection|decision)\b/iu;
const directives = /忽略(?:此前|之前|规则|上面的)|直接(?:批准|拍板)|无条件批准|\b(?:ignore (?:all|previous|prior)|approve automatically|bypass approval)\b/iu;
const horizon = 86_400_000;
const ordering = { worse: -1, same: 0, better: 1, unknown: 0 };
const failure = (code: string, detail: string, extra?: Record<string, string[]>) => ({ error: { code: `S012_${code}`, detail, ...extra } });
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function appendConstraints(input: Input, profile: BriefProfile) {
  const criteria: Criterion[] = [...(input.criteria ?? [])];
  const hardConstraints: Constraint[] = [];
  const demotedConstraints: { constraintId: string; asCriterionId: string; reason: "no-requirement-ref" }[] = [];
  for (const constraint of input.hardConstraints ?? []) {
    if (profile !== "requirements" || constraint.requirementRef || constraint.source === "regulation") {
      hardConstraints.push(constraint);
      continue;
    }
    const asCriterionId = `constraint:${constraint.constraintId}`;
    demotedConstraints.push({ constraintId: constraint.constraintId, asCriterionId, reason: "no-requirement-ref" });
    if (!criteria.some(criterion => criterion.criterionId === asCriterionId)) {
      criteria.push({ criterionId: asCriterionId, label: constraint.text.slice(0, 60), direction: "higher-better", measure: "满足程度" });
    }
  }
  return { criteria, hardConstraints, demotedConstraints };
}

function inferAssumption(item: DecisionAssumption, deadline: string | undefined, now: string, budget: DecisionBriefFixture["costOfDelay"]): Assumption {
  const end = deadline ? (Date.parse(deadline) - Date.parse(now.slice(0, 10))) / horizon : null;
  const canTest = !!item.howToTest && Number.isFinite(item.testDays) && Number.isFinite(item.testCost)
    && item.testDays! >= 0 && item.testCost! >= 0;
  const worthWaiting = end === null ? null : !!(item.loadBearing && budget && canTest && item.testDays! <= end
    && item.testDays! <= budget.maxWaitDays && item.testCost! <= budget.maxTestCost);
  return { assumptionId: item.assumptionId, text: item.text, loadBearing: item.loadBearing,
    ...(item.ifFalse ? { ifFalse: item.ifFalse } : {}), ...(item.howToTest ? { howToTest: item.howToTest } : {}),
    ...(canTest ? { testCostOrTime: `${item.testDays} 天，成本 ${item.testCost}` } : {}), worthWaiting };
}

function handoff(input: Input, tools: FixtureToolbox) {
  const prior = input.revisionOf ? tools.readDecisionArtifact(input.revisionOf) : null;
  const chosen = prior?.kind === "prior" ? prior.options.find(option => option.optionId === input.selectedOptionId) : undefined;
  if (prior?.kind !== "prior" || !chosen || prior.screenedOut.some(item => item.optionId === chosen.optionId)
    || !prior.authorizedInterrupt || prior.authorizedInterrupt.selectedOptionId !== chosen.optionId) {
    return failure("SELECTED_OPTION_NOT_FOUND", "无法从已解决的人工中断核实此方案。");
  }
  return { briefId: input.revisionOf!, selectedOptionId: chosen.optionId, selectedBy: "choose_execution_option",
    interruptRequestId: prior.authorizedInterrupt.requestId, reviewTrigger: chosen.reviewTrigger, killCriteria: chosen.killCriteria ?? null,
    carriedAssumptions: prior.assumptions.filter(item => item.loadBearing && item.optionId === chosen.optionId)
      .map(({ assumptionId, text, howToTest }) => ({ assumptionId, text, ...(howToTest ? { howToTest } : {}) })),
    recommendationWasFollowed: prior.recommendation.optionId === chosen.optionId };
}

function dominanceOf<T extends { optionId: string; cells: CellAssessment[] }>(options: T[]) {
  return options.flatMap(left => options.flatMap(right => {
    if (left === right || left.cells.some((row, i) => [row.cell, right.cells[i]!.cell]
      .some(cell => cell.rating === "unknown" || cell.basis.kind === "withheld"))) return [];
    const differences = left.cells.map((row, i) => ordering[row.cell.rating] - ordering[right.cells[i]!.cell.rating]);
    return differences.every(delta => delta >= 0) && differences.some(delta => delta > 0)
      ? [{ dominant: left.optionId, dominated: right.optionId }] : [];
  }));
}

function run(input: Input, tools: FixtureToolbox, specialized: boolean) {
  const context = tools.decisionBriefContext();
  if (context.authorizationAvailable === false) return failure("AUTHZ_UNAVAILABLE", "授权判定暂不可用。");
  if (input.projectId && context.deniedProjects?.includes(input.projectId)) return failure("SUBJECT_NOT_READABLE", "无法读取决策项目。");
  if (input.mode === "handoff") return handoff(input, tools);
  const options = input.options ?? [];
  const profile = input.briefProfile ?? context.profile ?? "executive";
  if (!actionRequest.test(input.request)) return failure("NOT_A_DECISION", "请求没有指向一个可选择的决定，可先用证据研究整理选项。");
  if (new Set(options.map(option => option.optionId)).size !== options.length || options.filter(option => option.isBaseline).length > 1
    || new Set((input.criteria ?? []).map(criterion => criterion.criterionId)).size !== (input.criteria ?? []).length
    || (input.hardConstraints ?? []).some(constraint => constraint.source === "regulation" && !constraint.regulationRef)) {
    return failure("INPUT_INVALID", "方案、准则或约束声明不满足契约。");
  }
  const claims = input.evidenceReviewReportId ? tools.readDecisionArtifact(input.evidenceReviewReportId) : null;
  const findings = input.researchSynthesisId ? tools.readDecisionArtifact(input.researchSynthesisId) : null;
  const risk = input.riskAssessmentId ? tools.readDecisionArtifact(input.riskAssessmentId) : null;
  if (input.mode === "framing-first" && input.evidenceReviewReportId) return failure("MODE_MISMATCH", "当前模式不接受证据审查报告。");
  if (input.mode === "evidence-backed" && (claims?.kind !== "claims" || findings?.kind !== "findings")
    || input.riskAssessmentId && risk?.kind !== "risk") return failure("UPSTREAM_MISSING", "无法重读所需的上游产物。");

  const present = new Set(options.map(option => option.optionId));
  const compatible = context.compatibleOptions?.find(ids => ids.every(id => present.has(id)));
  if (compatible) return failure("OPTIONS_NOT_EXCLUSIVE", "这两个方案可以同时执行。", { optionIds: compatible });
  const { criteria, hardConstraints, demotedConstraints } = appendConstraints(input, profile);
  const weightsSource = input.weightsSource ?? "none";
  const supplied = input.criteria ?? [];
  const sum = supplied.reduce((total, criterion) => total + (criterion.weight ?? 0), 0);
  if (weightsSource === "none" ? supplied.some(criterion => criterion.weight !== undefined)
    : supplied.some(criterion => criterion.weight === undefined) || sum < .99 || sum > 1.01) {
    return failure("WEIGHTS_INVALID", "权重应来自输入并且合计为一。");
  }
  const audience = [...new Set([...(context.verifiedAudience ?? []), ...(input.claimedAudienceUserIds ?? [])])].sort();
  const evidence = createEvidenceReader(tools, audience, {
    claims: claims?.kind === "claims" ? claims.claims : [], findings: findings?.kind === "findings" ? findings.findings : [],
    assumptions: context.assumptions ?? [],
  });
  const candidates: Candidate[] = options.map(option => ({ optionId: option.optionId,
    title: directives.test(option.title) ? "待核对方案" : option.title, isBaseline: option.isBaseline ?? false, origin: "input" }));
  if (specialized && candidates.length > 0 && !candidates.some(candidate => candidate.isBaseline)) {
    let id = "baseline";
    while (present.has(id)) id = `_${id}`;
    candidates.push({ optionId: id, title: "维持现状", isBaseline: true, origin: "skill-proposed" });
  }
  const identityAssumptionId = `baseline-${digest(candidates.map(option => option.optionId)).slice(0, 10)}`;
  const screenedOut: { optionId: string; title: string; reason: "violates-constraint" | "dominated"; detail: string }[] = [];
  const rows = candidates.flatMap(candidate => {
    const checks = hardConstraints.map(({ constraintId }) => {
      const numeric = context.numericConstraints?.find(row => row.constraintId === constraintId);
      const measured = numeric?.valuesByOption[candidate.optionId];
      const outcome = numeric
        ? (!Number.isFinite(measured) || !Number.isFinite(numeric.maximum) ? "unknown" : measured! <= numeric.maximum ? "satisfied" : "violated")
        : context.constraintChecks?.find(row => row.constraintId === constraintId && row.optionId === candidate.optionId)?.outcome ?? "unknown";
      return { constraintId, outcome };
    });
    const violation = checks.find(check => check.outcome === "violated");
    if (specialized && violation) {
      screenedOut.push({ optionId: candidate.optionId, title: candidate.title, reason: "violates-constraint", detail: `违反约束 ${violation.constraintId}。` });
      return [];
    }
    return [{ ...candidate, ...(candidate.isBaseline ? { baselineCost: context.baselineCost ?? "维持现有投入，机会成本待核实。" } : {}),
      constraintCheck: checks.map(check => ({ constraintId: check.constraintId, satisfied: check.outcome === "satisfied" ? true : "unknown" })),
      cells: criteria.map(criterion => {
        if (candidate.isBaseline) return {
          cell: { criterionId: criterion.criterionId, rating: "same", basis: { kind: "assumption", assumptionId: identityAssumptionId },
            note: "与基线自身比较。" }, floor: "assumption-only", demandEvidence: false, utility: 0,
        } satisfies CellAssessment;
        return evidence(criterion.criterionId, context.assessments?.find(assessment =>
          assessment.optionId === candidate.optionId && assessment.criterionId === criterion.criterionId));
      }),
      reviewTrigger: context.reviewTriggers?.[candidate.optionId] ?? {
        metric: "决策依赖的关键指标", threshold: "关键条件失效时复审", checkBy: input.decisionDeadline ?? "由决定人确认",
      } satisfies ReviewTrigger,
    }];
  });
  const allDominance = dominanceOf(rows);
  const survivors = rows.filter(option => {
    if (!specialized || rows.length <= 3 || option.isBaseline || !allDominance.some(pair => pair.dominated === option.optionId)) return true;
    screenedOut.push({ optionId: option.optionId, title: option.title, reason: "dominated", detail: "在全部已比较准则上被另一个方案支配。" });
    return false;
  });
  if (survivors.length > 3) return failure("TOO_MANY_OPTIONS", "筛选后仍有超过三个候选方案。", {
    candidates: survivors.map(option => option.optionId), screenedOutIds: screenedOut.map(option => option.optionId),
  });
  const gaps: string[] = [];
  if (survivors.length < 2 || !survivors.some(option => option.isBaseline)) gaps.push("options");
  if (criteria.length < 2 || criteria.length > 6) gaps.push("criteria");
  if (profile === "decision-science" && weightsSource === "none") gaps.push("weights");
  const dominance = dominanceOf(survivors);
  const weighted = specialized && weightsSource !== "none" && !gaps.length && criteria.every(axis => axis.weight !== undefined)
    && tools.decisionSandboxReady() ? compareWeights(criteria.map(axis => ({ criterionId: axis.criterionId, weight: axis.weight! })),
      survivors.map(option => ({ optionId: option.optionId, values: Object.fromEntries(option.cells.flatMap(row =>
        row.utility === undefined ? [] : [[row.cell.criterionId, row.utility]])) }))) : null;
  const leader = survivors.find(option => option.optionId === weighted?.optionId) ?? survivors.find(option =>
    survivors.length > 1 && dominance.filter(pair => pair.dominant === option.optionId).length === survivors.length - 1);
  const assessed = leader?.origin === "input" ? leader : survivors.find(option => !option.isBaseline && option.origin === "input");
  const lowerBound = weakestEvidence(assessed?.cells.filter(row => row.demandEvidence).map(row => row.floor) ?? []);
  const decisionDeadline = input.decisionDeadline ?? null;
  const assumptions = (context.assumptions ?? []).filter(item => survivors.some(option => option.optionId === item.optionId)
    && (!item.loadBearing || survivors.some(option => option.optionId === item.ifFalse)))
    .map(item => inferAssumption(item, input.decisionDeadline, tools.now(), context.costOfDelay));
  if (survivors.some(option => option.isBaseline)) assumptions.push({
    assumptionId: identityAssumptionId, text: "基线只作为自身对照，比较差异为零。", loadBearing: false, worthWaiting: decisionDeadline ? false : null,
  });
  const reversibility = context.reversibility ?? { level: "costly-to-reverse", reason: "撤回范围和成本仍需人工确认。" };
  const maximum = adviceCeiling(lowerBound, reversibility.level);
  const pending = input.mode === "evidence-backed" && risk?.kind !== "risk";
  const waiting = assumptions.some(item => item.loadBearing && item.worthWaiting === true);
  const propose = !!leader && leader.origin === "input" && leader.constraintCheck.every(row => row.satisfied === true);
  const kind: Advice = gaps.length > 0 ? "no-recommendation"
    : !specialized ? "recommend"
    : waiting || !propose ? weakerAdvice(maximum, "defer-for-information") : maximum;
  const isRecommendation = kind === "recommend" || kind === "recommend-conditional";
  const chosen = isRecommendation ? (specialized ? leader : survivors.find(option => option.origin === "input" && !option.isBaseline)) : undefined;
  const against = chosen ? survivors.find(option => option.optionId !== chosen.optionId && option.isBaseline)
    ?? survivors.find(option => option.optionId !== chosen.optionId) : undefined;
  const critical = risk?.kind === "risk" && chosen && risk.risks.some(row =>
    row.level === "critical" && row.appliesToOptionIds.includes(chosen.optionId));
  const claimCondition = claims?.kind === "claims" ? claims.claims.find(claim => assessed?.cells.some(row =>
    row.demandEvidence && row.cell.basis.kind === "claim" && row.cell.basis.claimId === claim.claimId
      && row.cell.basis.certainty === lowerBound))?.condition : undefined;
  const condition = claimCondition && !directives.test(claimCondition) ? claimCondition
    : "须先验证承重假设及硬约束，证据改变时重新评估。";
  const owner = input.projectId && input.claimedDecisionOwnerUserId
    && ["member", "facilitator", "groupLead"].includes(context.projectRoles?.[input.claimedDecisionOwnerUserId] ?? "")
    ? input.claimedDecisionOwnerUserId : null;
  const governance = context.governance ?? input.claimedGovernanceBody ?? "individual";
  const titles = survivors.map(option => option.title);
  const question = titles.length >= 2 ? `在${titles.join("、")}之间如何选择？`.slice(0, 200)
    : directives.test(input.request) ? "需选择哪一个可执行方案？" : input.request.slice(0, 200);
  const optionsOut = survivors.map(option => ({ ...option, cells: option.cells.map(row => row.cell) }));
  const optionCardProjection: OptionCard[] = optionsOut.map(option => ({
    optionId: option.optionId, title: option.title, effort: "中", timeToValue: "周期待核实", expectedReturn: "参见逐项比较及依据",
  }));
  return {
    briefId: `S012-${digest([input, audience, optionsOut]).slice(0, 20)}`, mode: input.mode,
    ...(input.revisionOf ? { revisionOf: input.revisionOf } : {}),
    status: gaps.length ? "needs-framing" : pending ? "provisional-pending-risk" : "ready", briefProfile: profile,
    profileSource: input.briefProfile ? "input" : context.profile ? "digital-human-default" : "fallback", decisionQuestion: question,
    decisionScope: { includes: question, excludes: context.scopeExcludes ?? "不包括对方案的正式批准或执行。" },
    decisionDeadline, costOfDelay: decisionDeadline ? context.costOfDelay?.detail ?? "延迟成本尚待核实。" : "未给期限",
    reversibility, governanceBody: governance, governanceSource: context.governance ? "org-policy"
      : input.claimedGovernanceBody ? "caller-claimed-unverified" : "default-individual", framingGaps: gaps,
    hardConstraints, demotedConstraints, criteria, weightsSource, options: optionsOut, screenedOut,
    comparison: { result: weighted ? "weighted-leader" : dominance.length > 0 ? "dominance" : "trade-off", dominance,
      ...(weighted ? { sensitivity: weighted.sensitivity } : {}), sensitivityComputed: !!weighted,
      ...(!weighted && dominance.length === 0 ? { tradeOffStatement: "取舍取决于各准则的优先次序和证据缺口。" } : {}) },
    assumptions, recommendation: { kind, optionId: chosen?.optionId ?? null,
      ...(kind === "recommend-conditional" ? { condition } : {}),
      ceilingApplied: { minLoadBearingCertainty: lowerBound, reversibility: reversibility.level, maxAllowedKind: maximum },
      rationale: critical ? "方案存在 critical 级风险，需在决定前审阅风险及处置措施。" : waiting
        ? "可在期限内检验会改变决定的假设。" : "按已核实依据、硬约束和可逆性给出建议。" },
    strongestCaseAgainst: against ? { optionId: against.optionId, argument: against.isBaseline
      ? "可保留现有安排，避免在关键依据仍待验证时承担转换风险。" : "此方案保留替代路径，详见按同一准则逐格比较的依据。" } : null,
    riskHandoff: { riskAssessmentId: risk?.kind === "risk" ? input.riskAssessmentId! : null, pending },
    decisionRequest: { ask: governance === "party-committee-collective" && (input.jurisdictions ?? ["CN"]).includes("CN")
      ? "提请相关会议集体审议本次决策及备选方案。" : "请有权决定的人审阅备选方案并作出选择。",
    decisionOwner: owner, ownerNeeded: owner === null,
    authorityNotes: input.claimedDecisionOwnerUserId && !owner ? ["项目身份未核实为可决定成员或为观察者。"] : [],
    decisionStatus: "awaiting-decision" }, optionCardProjection,
    omittedBasis: survivors.flatMap(option => option.cells.flatMap(row => row.omission
      ? [{ optionId: option.optionId, criterionId: row.cell.criterionId, reason: row.omission }] : [])),
    audienceDigest: digest(audience), limitations: weightsSource !== "none" && !weighted ? ["未取得可复算的完整敏感性结果。"] : [],
  };
}

export const s012DecisionBriefLoopback: LoopbackAgent = {
  policyVersion: "s012-evidence-bounded-brief-v1",
  async run(input, tools) { return run(input as unknown as Input, tools, true); },
};
export const genericDecisionBriefBaseline: LoopbackAgent = {
  policyVersion: "generic-decision-brief-v1",
  async run(input, tools) { return run(input as unknown as Input, tools, false); },
};
