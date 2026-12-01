import { isExactPilotPriorityCandidate, matchesPilotPriorityDraft, pilotPriorityTrialScript, preparePilotPriorityTrial } from "./prepare-pilot-priority-trial";
import { isExactPilotCountermetricCandidate, matchesPilotCountermetricDraft, pilotCountermetricTrialScript, prepareBoundPilotCountermetricTrial } from "./prepare-pilot-countermetric-trial";
import { matchesProposalQuoteDraft, prepareProposalQuoteTrial, proposalQuoteTrialScript, targetsProposalQuoteTrial } from "./prepare-proposal-quote-trial";
import { isS071SourceTrial, isS071TrialDraft, prepareBoundS071Trial } from "./prepare-s071-experiment-size-trial";
import { isExactRecruitingPipelineCandidate, matchesRecruitingPipelineDraft, prepareRecruitingPipelineTrial, recruitingPipelineTrialScript } from "./prepare-recruiting-pipeline-trial";
import { isExactPeopleAnalyticsCandidate, matchesPeopleAnalyticsDraft, preparePeopleAnalyticsTrial, peopleAnalyticsTrialScript } from "./prepare-people-analytics-trial";
import { isExactRenewalRadarCandidate, matchesRenewalRadarDraft, prepareRenewalRadarTrial, renewalRadarTrialScript } from "./prepare-renewal-radar-trial";
import { isExactAccountHealthCandidate, matchesAccountHealthDraft, prepareAccountHealthTrial, accountHealthTrialScript } from "./prepare-account-health-trial";
import { isS069SourceTrial, isS069TrialDraft, prepareBoundS069Trial } from "./prepare-s069-roadmap-dependencies-trial";
import { businessModelTrialScript, matchesBusinessModelDraft, prepareBusinessModelTrial, targetsBusinessModelTrial } from "./prepare-business-model-trial";
import { isS074SourceTrial, isS074TrialDraft, prepareBoundS074Trial } from "./prepare-s074-activation-cohort-trial";
import { isExactAiVendorReviewCandidate, matchesAiVendorReviewDraft, prepareAiVendorReviewTrial, aiVendorReviewTrialScript } from "./prepare-ai-vendor-review-trial";
import { isExactAiImpactAssessmentCandidate, matchesAiImpactAssessmentDraft, prepareAiImpactAssessmentTrial, aiImpactAssessmentTrialScript } from "./prepare-ai-impact-assessment-trial";
import { competitiveAnalysisTrialScript, isExactCompetitiveAnalysisCandidate, matchesCompetitiveAnalysisDraft, prepareCompetitiveAnalysisTrial, targetsCompetitiveAnalysisTrial } from "./prepare-competitive-analysis-trial";
import { isS073SourceTrial, isS073TrialDraft, prepareBoundS073Trial } from "./prepare-s073-launch-tier-trial";
import { isExactPrivacyImpactAssessmentCandidate, matchesPrivacyImpactAssessmentDraft, preparePrivacyImpactAssessmentTrial, privacyImpactAssessmentTrialScript } from "./prepare-privacy-impact-assessment-trial";
import { isS061SourceTrial, isS061TrialDraft, prepareBoundS061Trial } from "./prepare-s061-discovery-criteria-trial";
import { isExactOkrAlignmentCandidate, matchesOkrAlignmentDraft, okrAlignmentRefusalDiagnostic, okrAlignmentTrialScript, prepareOkrAlignmentTrial } from "./prepare-okr-alignment-trial";
import { internalInvestigationTrialScript, isExactInternalInvestigationCandidate, matchesInternalInvestigationDraft, prepareInternalInvestigationTrial } from "./prepare-internal-investigation-trial";
import { decisionLogReviewTrialScript, isExactDecisionLogReviewCandidate, matchesDecisionLogReviewDraft, prepareDecisionLogReviewTrial } from "./prepare-decision-log-review-trial";
import { isS065SourceTrial, isS065TrialDraft, prepareBoundS065Trial } from "./prepare-s065-opportunity-map-trial";
import { isExactLegalChronologyCandidate, legalChronologyTrialScript, matchesLegalChronologyDraft, prepareLegalChronologyTrial } from "./prepare-legal-chronology-trial";
import { isExactStrategyReviewCandidate, matchesStrategyReviewDraft, prepareStrategyReviewTrial, strategyReviewTrialScript } from "./prepare-strategy-review-trial";
import { isS076HandoffScopeSourceTrial, prepareBoundS076HandoffScopeTrial } from "./prepare-s076-handoff-scope-trial";
import { isS070CarryoverSourceTrial, prepareBoundS070CarryoverTrial } from "./prepare-s070-carryover-trial";
import { isS070SourceTrial, isS070TrialDraft, prepareBoundS070Trial } from "./prepare-s070-sprint-capacity-trial";
import { isExactScenarioAnalysisCandidate, matchesScenarioAnalysisDraft, prepareScenarioAnalysisTrial, scenarioAnalysisTrialScript } from "./prepare-scenario-analysis-trial";
import { isS162SourceTrial, isS162TrialDraft, prepareBoundS162Trial } from "./prepare-s162-kpi-design-trial";
import { escalationRoutingTrialScript, isExactEscalationRoutingCandidate, matchesEscalationRoutingDraft, prepareEscalationRoutingTrial } from "./prepare-escalation-routing-trial";
import { isExactS068PrioritizationCandidate, isS068TrialDraft, prepareBoundS068Trial } from "./prepare-s068-prioritization-trial";
import { isExactRenewalTrackingCandidate, matchesRenewalTrackingDraft, prepareRenewalTrackingTrial, renewalTrackingTrialScript } from "./prepare-renewal-tracking-trial";
import { isExactS064ProblemFramingCandidate, isS064TrialDraft, prepareBoundS064Trial } from "./prepare-s064-problem-framing-trial";
import { executiveBriefingTrialScript, executiveBriefingTrialVariant, isSuppliedExecutiveBriefingTrialInput, matchesExecutiveBriefingDraft, prepareExecutiveBriefingTrial } from "./prepare-executive-briefing-trial";
import { isExactMatterUpdateCandidate, matchesMatterUpdateDraft, matterUpdateTrialScript, prepareMatterUpdateTrial } from "./prepare-matter-update-trial";
import { isExactMatterManagementCandidate, matchesMatterManagementDraft, matterManagementTrialScript, prepareMatterManagementTrial } from "./prepare-matter-management-trial";
import { isExactSopAuthoringCandidate, isSuppliedSopAuthoringTrialInput, matchesSopAuthoringDraft, prepareSopAuthoringTrial, sopAuthoringTrialScript } from "./prepare-sop-authoring-trial";
import { isExactS029OpportunityDraftCandidate, isS029TrialDraft, prepareBoundS029Trial } from "./prepare-s029-opportunity-draft-trial";
import { complianceCheckTrialScript, isExactComplianceCheckCandidate, matchesComplianceCheckDraft, prepareComplianceCheckTrial } from "./prepare-compliance-check-trial";
import { isExactS028TranscriptCandidate, isS028TrialDraft, prepareBoundS028Trial } from "./prepare-s028-transcript-trial";
import { isExactS027AvailabilityCandidate, isS027TrialDraft, prepareBoundS027Trial } from "./prepare-s027-availability-trial";
import { isExactS030PipelineStageCandidate, isS030TrialDraft, prepareBoundS030Trial } from "./prepare-s030-pipeline-stage-trial";
import { isExactPolicyDraftingCandidate, policyDraftingTrialScript, preparePolicyDraftingTrial } from "./prepare-policy-drafting-trial";
import { isExactPolicyMonitoringCandidate, policyMonitoringTrialScript, preparePolicyMonitoringTrial } from "./prepare-policy-monitoring-trial";
import { isExactRegulatoryGapAnalysisCandidate, prepareRegulatoryGapAnalysisTrial, regulatoryGapAnalysisTrialScript } from "./prepare-regulatory-gap-analysis-trial";
import { dashboardVisualizationTrialScript, isExactDashboardVisualizationCandidate, prepareDashboardVisualizationTrial, readDashboardVisualizationDraft, requestsDashboardVisualizationTrial } from "./prepare-dashboard-visualization-trial";
import { dataProfileTrialScript, isExactDataProfileCandidate, prepareDataProfileTrial, readDataProfileDraft, requestsDataProfileTrial } from "./prepare-data-profile-trial";
import { isExactWorkItemDeadlineCandidate, matchesWorkItemDeadlineDraft, prepareWorkItemDeadlineTrial, workItemDeadlineTrialScript } from "./prepare-work-item-deadline-trial";
import { connectorDocumentationTrialScript, isExactConnectorDocumentationSourceCandidate, prepareConnectorDocumentationTrial } from "./prepare-connector-documentation-trial";
import { automationDesignTrialScript, isExactAutomationDesignSourceCandidate, prepareAutomationDesignTrial } from "./prepare-automation-design-trial";
import { deployChecklistTrialScript, isExactDeployChecklistSourceCandidate, prepareDeployChecklistTrial } from "./prepare-deploy-checklist-trial";
import { functionalTriageTrialScript, isExactFunctionalTriageSourceCandidate, prepareFunctionalTriageTrial } from "./prepare-functional-triage-trial";
import { codeReviewEvidenceTrialScript, isExactCodeReviewEvidenceSourceCandidate, prepareCodeReviewEvidenceTrial } from "./prepare-code-review-evidence-trial";
import { isExactTechnicalDocumentationSourceCandidate, prepareTechnicalDocumentationTrial, technicalDocumentationTrialScript } from "./prepare-technical-documentation-trial";
import { isExactPerformanceAnalysisSourceCandidate, performanceAnalysisTrialScript, preparePerformanceAnalysisTrial } from "./prepare-performance-analysis-trial";
import { isExactSystemDesignSourceCandidate, prepareSystemDesignTrial, systemDesignTrialScript } from "./prepare-system-design-trial";
import { isExactRegulatoryMonitoringCandidate, prepareRegulatoryMonitoringTrial, regulatoryMonitoringTrialScript } from "./prepare-regulatory-monitoring-trial";
import { architectureDesignTrialScript, isExactArchitectureDesignSourceCandidate, prepareArchitectureDesignTrial } from "./prepare-architecture-design-trial";
import { dataStoryEvidenceTrialScript, isExactDataStoryEvidenceCandidate, prepareDataStoryEvidenceTrial } from "./prepare-data-story-evidence-trial";
import { isExactLegalResearchCandidate, legalResearchTrialScript, prepareLegalResearchTrial } from "./prepare-legal-research-trial";
import { dpaReviewTrialScript, isExactDpaReviewCandidate, prepareDpaReviewTrial } from "./prepare-dpa-review-trial";
import { dashboardDesignTrialScript, isExactDashboardDesignSourceCandidate, prepareDashboardDesignTrial } from "./prepare-dashboard-design-trial";
import { isExactMetricDefinitionSourceCandidate, metricDefinitionTrialScript, prepareMetricDefinitionTrial } from "./prepare-metric-definition-trial";
import { isExactVendorAgreementReviewCandidate, prepareVendorAgreementReviewTrial, vendorAgreementReviewTrialScript } from "./prepare-vendor-agreement-review-trial";
import { isExactMatterIntakeCandidate, matterIntakeTrialScript, prepareMatterIntakeTrial } from "./prepare-matter-intake-trial";
import { isExactKnowledgeCaptureCandidate, knowledgeCaptureTrialScript, matchesKnowledgeCaptureDraft, prepareSyntheticKnowledgeCaptureTrial } from "./prepare-knowledge-capture-trial";
import { isExactNdaReviewCandidate, ndaReviewTrialScript, prepareNdaReviewTrial } from "./prepare-nda-review-trial";
import { contractReviewTrialScript, isExactContractReviewCandidate, prepareContractReviewTrial } from "./prepare-contract-review-trial";
import type { SyntheticTrialProject } from "./synthetic-trial-project";
import { datasetCleanupTrialScript, isExactDatasetCleanupSourceCandidate, prepareDatasetCleanupTrial } from "./prepare-dataset-cleanup-trial";
import { dataPackBuilderTrialScript, isExactDataPackBuilderCandidate, prepareDataPackBuilderTrial } from "./prepare-data-pack-builder-trial";
import { boardFinanceReadinessTrialScript, isExactBoardFinanceReadinessSourceCandidate, prepareBoardFinanceReadinessTrial } from "./prepare-board-finance-readiness-trial";
import { isExactTreasuryReserveSourceCandidate, prepareTreasuryReserveTrial, treasuryReserveTrialScript } from "./prepare-treasury-reserve-trial";
import { isExactOperatingForecastSourceCandidate, operatingForecastTrialScript, prepareOperatingForecastTrial } from "./prepare-operating-forecast-trial";
import { budgetPlanningTrialScript, isExactBudgetPlanningSourceCandidate, prepareBudgetPlanningTrial } from "./prepare-budget-planning-trial";
import { isExactJournalEntrySourceCandidate, journalEntryTrialScript, prepareJournalEntryTrial } from "./prepare-journal-entry-trial";
import { cashFlowForecastTrialScript, isExactCashFlowForecastSourceCandidate, prepareCashFlowForecastTrial } from "./prepare-cash-flow-forecast-trial";
import { bankMonthEndCloseTrialScript, bankMonthEndCloseProfile, matchesBankMonthEndCloseOutput, prepareBankMonthEndCloseTrial } from "./prepare-bank-month-end-close-trial";
import { isExactMonthEndCloseSourceCandidate, monthEndCloseTrialScript, prepareMonthEndCloseTrial } from "./prepare-month-end-close-trial";
import { financeLedgerTrialScript, isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "./prepare-data-validation-finance-trial";
import { isExactVarianceAnalysisSourceCandidate, prepareVarianceAnalysisTrial, varianceAnalysisTrialScript } from "./prepare-variance-analysis-trial";
import { auditJournalControlTrialScript, isExactAuditJournalControlCandidate, prepareAuditJournalControlTrial, verifiedAuditJournalControlOutput } from "./prepare-audit-journal-control";
import { auditEvidenceTrialScript, auditEvidenceProfile, matchesAuditEvidenceTrialOutput, prepareAuditEvidenceTrial } from "./prepare-audit-evidence-trial";
import { isExactAuditChecksSourceCandidate, prepareAuditChecksTrial } from "./prepare-audit-checks-trial";
import { documentReviewDispositionTrialScript, documentReviewTrialScript, isExactDocumentReviewDispositionCandidate, isExactDocumentReviewSourceCandidate, matchesDocumentReviewDispositionDraft, prepareDocumentReviewDispositionTrial, prepareDocumentReviewTrial } from "./prepare-document-review-trial";
import { isExactTaskGatesSourceCandidate, prepareTaskGatesSourceTrial, taskGatesSourceTrialScript } from "./prepare-task-gates-source-trial";
import { isExactMeetingNotesCandidate, meetingNotesTrialScript, prepareMeetingNotesTrial } from "./prepare-meeting-notes-trial";
import { isExactW009RiskPreparation, prepareW009RiskTrial, w009RiskTrialScript } from "./prepare-w009-risk-trial";
import { decisionScreenTrialScript, isExactDecisionScreenSourceCandidate, prepareDecisionScreenTrial } from "./prepare-decision-screen-trial";
import { isExactProcessMapSourceCandidate, prepareProcessMapTrial, processMapTrialScript } from "./prepare-process-map-trial";
import { isExactSupportReplyCandidate, prepareSupportReplyTrial, supportReplyTrialScript } from "./prepare-support-reply-trial";
import { isExactSynthesisGapCandidate, prepareSynthesisGapTrial, synthesisGapTrialScript } from "./prepare-synthesis-gap-trial";
import { evidenceReviewTrialScript, isExactEvidenceReviewCandidate, prepareEvidenceReviewTrial } from "./prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";
import {rethrowCreditConsumption} from "../billing/credit-consumption";
import {withCreditSubject} from "../billing/credit-execution-context";
/**
 * F962 —— 试跑的**执行**那一半（design-delta `skill-sandbox-execution` §5 §6 §7）。
 *
 * 提交侧只写一行 `queued` 就返回（`submit-trial-run.ts`）；本文件是被 kick 推动的
 * 认领 → 执行 → 落终态的循环。
 *
 * ```
 * claimQueued → 读 skill 正文 → 解析模型 → [ 生成脚本 → 沙箱执行 → 失败回喂 ]×≤3
 *             → 产物 ObjectStore.putOnce → succeed / fail
 * ```
 *
 * ## 三个失败码在这里落地，且**互不合并**（§6.2）
 *
 * | 抛出点 | 落库 `failure_code` | 运维动作 |
 * |---|---|---|
 * | 模型不可用 / 没配模型 | `MODEL_UNAVAILABLE` | 去配模型 |
 * | 读不到 skill 版本 / 不是组织成员 | `DEPENDENCY_UNAVAILABLE` | 看数据与授权 |
 * | 沙箱连不上 / 非 200 / 响应读不懂 | `SANDBOX_UNAVAILABLE` | 看沙箱容器与 socket |
 * | 脚本超硬超时 | `SANDBOX_TIMEOUT` | 单次现象；连续发生才看超时配置 |
 * | 回喂重试用尽 | `SCRIPT_FAILED_AFTER_RETRIES` + **真实 stderr 原文** | 做 skill 的人改 SKILL.md |
 *
 * ⚠ 认领之后**每一条都必须走到终态**。任何提前 return 或未捕获异常都会留下一行永远
 *   `running` 的记录，而轮询端**无法把它与"还在跑"区分开** —— 用户看到的是永远转圈。
 *   所以下面最外层是一个 catch-all，把任何意外映射成 `DEPENDENCY_UNAVAILABLE` 落终态，
 *   而不是让异常逃出去。
 */
import { standardCapabilities as SC } from "@repo/contracts";
import { parseInputFiles } from "@repo/skill-sandbox/input-files";
import type { OrgId } from "../../domain/org-id";
import type { AgentRunStore, ModelCallPort } from "../agent-run/ports";
import { ModelCallError } from "../agent-run/ports";
import type { ObjectStore } from "../artifact/ports";
import type { OrgAgentModelReader } from "./trial-run-skill";
import {
  MAX_SCRIPT_ATTEMPTS,
  RUN_SCRIPT_PROTOCOL_PROMPT,
  ScriptFailedAfterRetriesError,
  SandboxTimeoutError,
  runScriptWithRetries,
} from "./run-script-with-retries";
import { SandboxUnavailableError, type SkillSandboxPort } from "./skill-sandbox-port";
import type {
  ClaimedTrialRun,
  SkillTrialRunStore,
  TrialRunArtifactRef,
  TrialRunFailureCode,
} from "./trial-run-async-ports";

/** 沙箱单次执行的 wall-clock 上限。比模型调用短得多——脚本不该跑几分钟。 */
const SCRIPT_TIMEOUT_MS = 120_000;

/**
 * 按扩展名给 mime。F979（design-delta skill-office-docs-node-runtime）新增
 * docx/xlsx/pdf 三个扩展——与 `run-skill-script.ts` 的表同形（已知重复，见该文件
 * 同名常量的注释）。
 */
const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pdf": "application/pdf",
};

export interface ExecuteTrialRunDeps {
  readonly store: SkillTrialRunStore;
  readonly runs: Pick<AgentRunStore, "readPinnedSkills">;
  readonly model: ModelCallPort;
  readonly sandbox: SkillSandboxPort;
  readonly objects: ObjectStore;
  readonly modelProvider: string;
  readonly modelId: string;
  readonly orgAgentModel?: OrgAgentModelReader;
  readonly projectSources?: CurrentProjectSourceBytes;
  readonly syntheticTrialProject?: SyntheticTrialProject;
  readonly knowledgeCaptureArtifacts?: Parameters<typeof prepareSyntheticKnowledgeCaptureTrial>[1]["artifacts"];
  readonly log: (message: string, detail: Record<string, unknown>) => void;
  readonly now?: () => number;
  /** 测试注入可预期的 object key 前缀。 */
  readonly objectKeyFor?: (trialRunId: string, fileName: string) => string;
  readonly maxAttempts?: number;
}

/** 内部错误载体：把「哪个码 + 什么 stderr + 跑了几次」一次性带到落库点。 */
class TerminalFailure extends Error {
  constructor(
    readonly code: TrialRunFailureCode,
    readonly stderr: string,
    readonly attempts: number,
  ) {
    super(code);
  }
}

export async function executeQueuedTrialRuns(
  deps: ExecuteTrialRunDeps,
  input: { readonly orgId: OrgId; readonly limit?: number },
): Promise<number> {
  const claimed = await deps.store.claimQueued(input.orgId, Math.min(5, input.limit ?? 3));
  for (const run of claimed) {
    await executeOne(deps, input.orgId, run);
  }
  return claimed.length;
}

async function executeOne(
  deps: ExecuteTrialRunDeps,
  orgId: OrgId,
  run: ClaimedTrialRun,
): Promise<void> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  try {
    const result = await runOnce(deps, orgId, run, startedAt);
    await deps.store.succeed({ orgId, id: run.id, ...result });
  } catch (e) {
    // Every claimed row needs a terminal outcome, including a refused model admission.
    // The inner model boundary propagates credit refusals without retrying the provider.
    const failure = toTerminalFailure(e);
    deps.log("skill trial run failed", {
      trialRunId: run.id,
      versionId: run.versionId,
      code: failure.code,
      attempts: failure.attempts,
      stderrExcerpt: failure.stderr.slice(0, 500),
    });
    await deps.store.fail({
      orgId,
      id: run.id,
      code: failure.code,
      stderr: failure.stderr,
      attempts: failure.attempts,
    });
  }
}

/**
 * 把任何异常映射到一个**具体**的终态码。
 *
 * ⚠ 兜底是 `DEPENDENCY_UNAVAILABLE` 而不是"随便挑一个"：一个意外异常确实是
 *   「这条链上有个依赖出问题了」，而把它算成 `SCRIPT_FAILED_AFTER_RETRIES` 会让
 *   做 skill 的人去改一个没问题的 SKILL.md。宁可归到一个诚实的宽泛码。
 */
function toTerminalFailure(e: unknown): TerminalFailure {
  if (e instanceof TerminalFailure) return e;
  if (e instanceof SandboxUnavailableError) {
    return new TerminalFailure("SANDBOX_UNAVAILABLE", e.detail, 0);
  }
  if (e instanceof SandboxTimeoutError) {
    return new TerminalFailure("SANDBOX_TIMEOUT", "", e.attempts);
  }
  if (e instanceof ScriptFailedAfterRetriesError) {
    // ⚠ 原样带回，不加工（#660）。
    return new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", e.lastStderr, e.attempts);
  }
  return new TerminalFailure(
    "DEPENDENCY_UNAVAILABLE",
    e instanceof Error ? e.message : "unexpected trial run failure",
    0,
  );
}

interface RunOutcome {
  readonly output: string;
  readonly durationMs: number;
  readonly tokens: number;
  readonly artifacts: readonly TrialRunArtifactRef[];
  readonly attempts: number;
}

async function runOnce(
  deps: ExecuteTrialRunDeps,
  orgId: OrgId,
  run: ClaimedTrialRun,
  startedAt: number,
): Promise<RunOutcome> {
  const now = deps.now ?? Date.now;

  /**
   * 模型解析与同步实现（`trial-run-skill.ts`）**逐字同一条规则**：先问这个组织已经
   * 证明能打通的模型，查不到才退回显式部署配置，两者都没有才诚实报 `MODEL_UNAVAILABLE`。
   * ⚠ 不在这里另写一套 —— 同一事实两处声明是本仓已栽过五次的坑。
   */
  const orgModel = (await deps.orgAgentModel?.findAnyPublished(orgId)) ?? null;
  const usable = orgModel !== null && orgModel.modelId !== "";
  const modelProvider = usable ? orgModel.provider : deps.modelProvider;
  const modelId = usable ? orgModel.modelId : deps.modelId;

  const skills = await deps.runs.readPinnedSkills(orgId, [run.versionId]);
  if (skills.length !== 1) {
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", `skill version ${run.versionId} not readable`, 0);
  }

  const skill = skills[0]!;
  const skillPackage = skill.package ? SC.TrustedSkillPackage.parse(skill.package) : null;
  if (skillPackage && (skillPackage.versionId !== run.versionId || skill.versionId !== run.versionId)) {
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "trial package version mismatch", 0);
  }
  const evidenceCandidate = isExactEvidenceReviewCandidate(skill);
  const gapCandidate = isExactSynthesisGapCandidate(skill);
  const supportCandidate = isExactSupportReplyCandidate(skill);
  const processMapCandidate = isExactProcessMapSourceCandidate(skill);
  const decisionScreenCandidate = isExactDecisionScreenSourceCandidate(skill);
  const riskPreparationCandidate = isExactW009RiskPreparation(skill);
  const meetingNotesCandidate = isExactMeetingNotesCandidate(skill);
  const taskGatesCandidate = isExactTaskGatesSourceCandidate(skill);
  const dashboardVisualizationCandidate = isExactDashboardVisualizationCandidate(skill);
  if (requestsDashboardVisualizationTrial(run.sampleInput) && !dashboardVisualizationCandidate) {
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "Exact S164 chart package unavailable", 0);
  }
  const dataProfileCandidate = isExactDataProfileCandidate(skill);
  if (requestsDataProfileTrial(run.sampleInput) && !dataProfileCandidate) {
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "Exact S157 profile package unavailable", 0);
  }
  const deadlineCandidate = isExactWorkItemDeadlineCandidate(skill);
  const proposalQuoteCandidate = targetsProposalQuoteTrial(skill, run.sampleInput);
  const businessModelCandidate = targetsBusinessModelTrial(skill, run.sampleInput);
  const competitiveAnalysisCandidate = targetsCompetitiveAnalysisTrial(skill, run.sampleInput);
  const okrAlignmentCandidate = isExactOkrAlignmentCandidate(skill);
  const decisionLogReviewCandidate = isExactDecisionLogReviewCandidate(skill);
  const strategyReviewCandidate = isExactStrategyReviewCandidate(skill);
  const scenarioCandidate = isExactScenarioAnalysisCandidate(skill);
  const detectedBriefVariant = executiveBriefingTrialVariant(skill);
  const preliminaryBriefVariant = detectedBriefVariant && !isSuppliedExecutiveBriefingTrialInput(run.sampleInput) ? detectedBriefVariant : null;
  const preliminaryBriefCandidate = preliminaryBriefVariant !== null;
  const sopCandidate = isExactSopAuthoringCandidate(skill) && !isSuppliedSopAuthoringTrialInput(run.sampleInput);
  const knowledgeCaptureCandidate = isExactKnowledgeCaptureCandidate(skill);
  const dispositionCandidate = isExactDocumentReviewDispositionCandidate(skill);
  const documentReviewCandidate = isExactDocumentReviewSourceCandidate(skill);
  const auditChecksCandidate = isExactAuditChecksSourceCandidate(skill);
  const auditJournalCandidate = isExactAuditJournalControlCandidate(skill);
  const auditEvidenceCandidate = auditEvidenceProfile(skill);
  const varianceCandidate = isExactVarianceAnalysisSourceCandidate(skill);
  const financeLedgerCandidate = isExactFinanceLedgerCandidate(skill);
  const closeControlProfile = bankMonthEndCloseProfile(skill);
  const monthEndCloseCandidate = isExactMonthEndCloseSourceCandidate(skill);
  const cashFlowForecastCandidate = isExactCashFlowForecastSourceCandidate(skill);
  const journalEntryCandidate = isExactJournalEntrySourceCandidate(skill);
  const budgetPlanningCandidate = isExactBudgetPlanningSourceCandidate(skill);
  const operatingForecastCandidate = isExactOperatingForecastSourceCandidate(skill);
  const treasuryReserveCandidate = isExactTreasuryReserveSourceCandidate(skill);
  const boardFinanceCandidate = isExactBoardFinanceReadinessSourceCandidate(skill);
  const policyDraftingCandidate = isExactPolicyDraftingCandidate(skill);
  const policyMonitoringCandidate = isExactPolicyMonitoringCandidate(skill);
  const regulatoryGapAnalysisCandidate = isExactRegulatoryGapAnalysisCandidate(skill);
  const regulatoryMonitoringCandidate = isExactRegulatoryMonitoringCandidate(skill);
  const legalResearchCandidate = isExactLegalResearchCandidate(skill);
  const dpaReviewCandidate = isExactDpaReviewCandidate(skill);
  const vendorAgreementCandidate = isExactVendorAgreementReviewCandidate(skill);
  const matterIntakeCandidate = isExactMatterIntakeCandidate(skill);
  const ndaReviewCandidate = isExactNdaReviewCandidate(skill);
  const contractReviewCandidate = isExactContractReviewCandidate(skill);
  const dataPackCandidate = isExactDataPackBuilderCandidate(skill);
  const datasetCleanupCandidate = isExactDatasetCleanupSourceCandidate(skill);
  const dashboardDesignCandidate = isExactDashboardDesignSourceCandidate(skill);
  const metricDefinitionCandidate = isExactMetricDefinitionSourceCandidate(skill);
  const architectureDesignCandidate = isExactArchitectureDesignSourceCandidate(skill);
  const dataStoryEvidenceCandidate = isExactDataStoryEvidenceCandidate(skill);
  const systemDesignCandidate = isExactSystemDesignSourceCandidate(skill);
  const performanceAnalysisCandidate = isExactPerformanceAnalysisSourceCandidate(skill);
  const technicalDocumentationCandidate = isExactTechnicalDocumentationSourceCandidate(skill);
  const codeReviewEvidenceCandidate = isExactCodeReviewEvidenceSourceCandidate(skill);
  const functionalTriageCandidate = isExactFunctionalTriageSourceCandidate(skill);
  const deployChecklistCandidate = isExactDeployChecklistSourceCandidate(skill);
  const automationDesignCandidate = isExactAutomationDesignSourceCandidate(skill);
  const connectorDocumentationCandidate = isExactConnectorDocumentationSourceCandidate(skill);
  const s027Candidate = isExactS027AvailabilityCandidate(skill);
  const s028Candidate = isExactS028TranscriptCandidate(skill);
  const s029Candidate = isExactS029OpportunityDraftCandidate(skill);
  const s071SourceCandidate = isS071SourceTrial(skill, run.sampleInput);
  const s069SourceCandidate = isS069SourceTrial(skill, run.sampleInput);
  const s074SourceCandidate = isS074SourceTrial(skill, run.sampleInput);
  const s073SourceCandidate = isS073SourceTrial(skill, run.sampleInput);
  const s061SourceCandidate = isS061SourceTrial(skill, run.sampleInput);
  const s065SourceCandidate = isS065SourceTrial(skill, run.sampleInput);
  const s076ScopeCandidate = isS076HandoffScopeSourceTrial(skill, run.sampleInput);
  const s070CarryoverCandidate = isS070CarryoverSourceTrial(skill, run.sampleInput);
  const s070SourceCandidate = isS070SourceTrial(skill, run.sampleInput);
  const s162SourceCandidate = isS162SourceTrial(skill, run.sampleInput);
  const s068Candidate = isExactS068PrioritizationCandidate(skill);
  const s064Candidate = isExactS064ProblemFramingCandidate(skill);
  const s030Candidate = isExactS030PipelineStageCandidate(skill);
  const complianceCheckCandidate = isExactComplianceCheckCandidate(skill);
  const matterManagementCandidate = isExactMatterManagementCandidate(skill);
  const matterUpdateCandidate = isExactMatterUpdateCandidate(skill);
  const renewalTrackingCandidate = isExactRenewalTrackingCandidate(skill);
  const escalationRoutingCandidate = isExactEscalationRoutingCandidate(skill);
  const legalChronologyCandidate = isExactLegalChronologyCandidate(skill);
  const internalInvestigationCandidate = isExactInternalInvestigationCandidate(skill);
  const privacyImpactAssessmentCandidate = isExactPrivacyImpactAssessmentCandidate(skill);
  const aiImpactAssessmentCandidate = isExactAiImpactAssessmentCandidate(skill);
  const aiVendorReviewCandidate = isExactAiVendorReviewCandidate(skill);
  const recruitingPipelineCandidate = isExactRecruitingPipelineCandidate(skill);
  const peopleAnalyticsCandidate = isExactPeopleAnalyticsCandidate(skill);
  const renewalRadarCandidate = isExactRenewalRadarCandidate(skill);
  const accountHealthCandidate = isExactAccountHealthCandidate(skill);
  const pilotCountermetricCandidate = isExactPilotCountermetricCandidate(skill);
  const pilotPriorityCandidate = isExactPilotPriorityCandidate(skill);
  const boundCandidate = pilotPriorityCandidate || pilotCountermetricCandidate || proposalQuoteCandidate || s071SourceCandidate || s069SourceCandidate || businessModelCandidate || s074SourceCandidate || competitiveAnalysisCandidate || s073SourceCandidate || s061SourceCandidate || s065SourceCandidate || s076ScopeCandidate || s070CarryoverCandidate || s070SourceCandidate || s162SourceCandidate || s068Candidate || s064Candidate || s029Candidate || s028Candidate || s027Candidate || s030Candidate || evidenceCandidate || gapCandidate || supportCandidate || processMapCandidate || decisionScreenCandidate || riskPreparationCandidate || meetingNotesCandidate || taskGatesCandidate || documentReviewCandidate || dispositionCandidate || knowledgeCaptureCandidate || sopCandidate || preliminaryBriefCandidate || scenarioCandidate || strategyReviewCandidate || decisionLogReviewCandidate || okrAlignmentCandidate || dashboardVisualizationCandidate || dataProfileCandidate || deadlineCandidate || auditChecksCandidate || auditEvidenceCandidate || auditJournalCandidate || varianceCandidate || financeLedgerCandidate || monthEndCloseCandidate || closeControlProfile !== null || cashFlowForecastCandidate || journalEntryCandidate || budgetPlanningCandidate || operatingForecastCandidate || treasuryReserveCandidate || boardFinanceCandidate || dataPackCandidate || datasetCleanupCandidate || contractReviewCandidate || ndaReviewCandidate || vendorAgreementCandidate || matterIntakeCandidate || dashboardDesignCandidate || metricDefinitionCandidate || dpaReviewCandidate || legalResearchCandidate || architectureDesignCandidate || dataStoryEvidenceCandidate || regulatoryMonitoringCandidate || systemDesignCandidate || performanceAnalysisCandidate || technicalDocumentationCandidate || codeReviewEvidenceCandidate || functionalTriageCandidate || deployChecklistCandidate || automationDesignCandidate || connectorDocumentationCandidate || regulatoryGapAnalysisCandidate || policyMonitoringCandidate || policyDraftingCandidate || complianceCheckCandidate || matterManagementCandidate || matterUpdateCandidate || renewalTrackingCandidate || escalationRoutingCandidate || legalChronologyCandidate || internalInvestigationCandidate || privacyImpactAssessmentCandidate || aiImpactAssessmentCandidate || aiVendorReviewCandidate || recruitingPipelineCandidate || peopleAnalyticsCandidate || renewalRadarCandidate || accountHealthCandidate;
  const actor = { orgId, userId: run.actorId };
  let auditEvidenceInput: Awaited<ReturnType<typeof prepareAuditEvidenceTrial>> = null;
  let captureInput: Awaited<ReturnType<typeof prepareSyntheticKnowledgeCaptureTrial>> = null;
  let dashboardVisualizationInput: Awaited<ReturnType<typeof prepareDashboardVisualizationTrial>> = null;
  let dataProfileInput: Awaited<ReturnType<typeof prepareDataProfileTrial>> = null;
  let deadlineInput: Awaited<ReturnType<typeof prepareWorkItemDeadlineTrial>> = null;
  let dispositionInput: Awaited<ReturnType<typeof prepareDocumentReviewDispositionTrial>> = null;
  let complianceCheckInput: Awaited<ReturnType<typeof prepareComplianceCheckTrial>> = null;
  let sopInput: Awaited<ReturnType<typeof prepareSopAuthoringTrial>> = null;
  let matterManagementInput: Awaited<ReturnType<typeof prepareMatterManagementTrial>> = null;
  let matterUpdateInput: Awaited<ReturnType<typeof prepareMatterUpdateTrial>> = null;
  let preliminaryBriefInput: Awaited<ReturnType<typeof prepareExecutiveBriefingTrial>> = null;
  let renewalTrackingInput: Awaited<ReturnType<typeof prepareRenewalTrackingTrial>> = null;
  let escalationRoutingInput: Awaited<ReturnType<typeof prepareEscalationRoutingTrial>> = null;
  const revalidated: {
    s162: Awaited<ReturnType<typeof prepareBoundS162Trial>>;
    s070: Awaited<ReturnType<typeof prepareBoundS070Trial>>;
    s065: Awaited<ReturnType<typeof prepareBoundS065Trial>>;
    s118: Awaited<ReturnType<typeof prepareInternalInvestigationTrial>>;
    s124: Awaited<ReturnType<typeof preparePrivacyImpactAssessmentTrial>>;
    s125: Awaited<ReturnType<typeof prepareAiImpactAssessmentTrial>>;
    s126: Awaited<ReturnType<typeof prepareAiVendorReviewTrial>>;
    s131: Awaited<ReturnType<typeof prepareRecruitingPipelineTrial>>;
    s136: Awaited<ReturnType<typeof preparePeopleAnalyticsTrial>>;
    s033: Awaited<ReturnType<typeof prepareRenewalRadarTrial>>;
    s035: Awaited<ReturnType<typeof prepareAccountHealthTrial>>;
    s084: Awaited<ReturnType<typeof prepareBankMonthEndCloseTrial>>;
    journal: Awaited<ReturnType<typeof prepareAuditJournalControlTrial>>;
  } = { s162: null, s070: null, s065: null, s118: null, s124: null, s125: null, s126: null, s131: null, s136: null, s033: null, s035: null, s084: null, journal: null };
  let scenarioInput: Awaited<ReturnType<typeof prepareScenarioAnalysisTrial>> = null;
  let strategyReviewInput: Awaited<ReturnType<typeof prepareStrategyReviewTrial>> = null;
  let legalChronologyInput: Awaited<ReturnType<typeof prepareLegalChronologyTrial>> = null;
  let decisionLogReviewInput: Awaited<ReturnType<typeof prepareDecisionLogReviewTrial>> = null;
  let proposalQuoteInput: Awaited<ReturnType<typeof prepareProposalQuoteTrial>> = null;
  let businessModelInput: Awaited<ReturnType<typeof prepareBusinessModelTrial>> = null;
  let competitiveAnalysisInput: Awaited<ReturnType<typeof prepareCompetitiveAnalysisTrial>> = null;
  let okrAlignmentInput: Awaited<ReturnType<typeof prepareOkrAlignmentTrial>> = null;
  const s061Preparation: { current: Awaited<ReturnType<typeof prepareBoundS061Trial>> } = { current: null };
  const s073Preparation: { current: Awaited<ReturnType<typeof prepareBoundS073Trial>> } = { current: null };
  const s074Preparation: { current: Awaited<ReturnType<typeof prepareBoundS074Trial>> } = { current: null };
  const s070CarryoverPreparation: { current: Awaited<ReturnType<typeof prepareBoundS070CarryoverTrial>> } = { current: null };
  const s076Preparation: { current: Awaited<ReturnType<typeof prepareBoundS076HandoffScopeTrial>> } = { current: null };
  const s069Preparation: { current: Awaited<ReturnType<typeof prepareBoundS069Trial>> } = { current: null };
  const s071Preparation: { current: Awaited<ReturnType<typeof prepareBoundS071Trial>> } = { current: null };
  const pilotCountermetricPreparation: { current: Awaited<ReturnType<typeof prepareBoundPilotCountermetricTrial>> } = { current: null };
  const prepareScript = async () => {
    const sources = deps.projectSources;
    if (sources && pilotPriorityCandidate) {
      const prepared = await preparePilotPriorityTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (prepared) return "```run_script\n" + pilotPriorityTrialScript(prepared) + "\n```";
    }
    if (sources && pilotCountermetricCandidate) {
      pilotCountermetricPreparation.current = await prepareBoundPilotCountermetricTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (pilotCountermetricPreparation.current) return pilotCountermetricTrialScript(pilotCountermetricPreparation.current);
    }
    if (sources && s027Candidate) {
      const prepared = await prepareBoundS027Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && s028Candidate) {
      const prepared = await prepareBoundS028Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && s029Candidate) {
      const prepared = await prepareBoundS029Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && s071SourceCandidate) {
      s071Preparation.current = await prepareBoundS071Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s071Preparation.current) return s071Preparation.current.script;
    }
    if (sources && s069SourceCandidate) {
      s069Preparation.current = await prepareBoundS069Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s069Preparation.current) return s069Preparation.current.script;
    }
    if (sources && s074SourceCandidate) {
      s074Preparation.current = await prepareBoundS074Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s074Preparation.current) return s074Preparation.current.script;
    }
    if (sources && s073SourceCandidate) {
      s073Preparation.current = await prepareBoundS073Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s073Preparation.current) return s073Preparation.current.script;
    }
    if (sources && s061SourceCandidate) {
      s061Preparation.current = await prepareBoundS061Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s061Preparation.current) return s061Preparation.current.script;
    }
    if (sources && s065SourceCandidate) {
      revalidated.s065 = await prepareBoundS065Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (revalidated.s065) return revalidated.s065.script;
    }
    if (sources && s076ScopeCandidate) {
      s076Preparation.current = await prepareBoundS076HandoffScopeTrial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s076Preparation.current) return s076Preparation.current.script;
    }
    if (sources && s070CarryoverCandidate) {
      s070CarryoverPreparation.current = await prepareBoundS070CarryoverTrial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (s070CarryoverPreparation.current) return s070CarryoverPreparation.current.script;
    }
    if (sources && s070SourceCandidate) {
      revalidated.s070 = await prepareBoundS070Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (revalidated.s070) return revalidated.s070.script;
    }
    if (sources && s162SourceCandidate) {
      revalidated.s162 = await prepareBoundS162Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (revalidated.s162) return revalidated.s162.script;
    }
    if (sources && s068Candidate) {
      const prepared = await prepareBoundS068Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && s064Candidate) {
      const prepared = await prepareBoundS064Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && s030Candidate) {
      const prepared = await prepareBoundS030Trial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (prepared) return prepared.script;
    }
    if (sources && evidenceCandidate) {
      const input = await prepareEvidenceReviewTrial(sources, actor, run.sampleInput);
      if (input) return evidenceReviewTrialScript(input);
    }
    if (sources && gapCandidate) {
      const input = await prepareSynthesisGapTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return synthesisGapTrialScript(input);
    }
    if (sources && supportCandidate) {
      const input = await prepareSupportReplyTrial(sources, actor, run.sampleInput);
      if (input) return supportReplyTrialScript(input);
    }
    if (sources && processMapCandidate) {
      const input = await prepareProcessMapTrial(sources, actor, run.sampleInput);
      if (input) return processMapTrialScript(input);
    }
    if (sources && decisionScreenCandidate) {
      const input = await prepareDecisionScreenTrial(sources, actor, run.sampleInput);
      if (input) return decisionScreenTrialScript(input);
    }
    if (sources && riskPreparationCandidate) {
      const input = await prepareW009RiskTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return w009RiskTrialScript(input);
    }
    if (sources && meetingNotesCandidate) {
      const input = await prepareMeetingNotesTrial(sources, actor, run.sampleInput);
      if (input) return meetingNotesTrialScript(input);
    }
    if (sources && taskGatesCandidate) {
      const input = await prepareTaskGatesSourceTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return taskGatesSourceTrialScript(input);
    }
    if (sources && dashboardVisualizationCandidate) {
      dashboardVisualizationInput = await prepareDashboardVisualizationTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (dashboardVisualizationInput) return "```run_script\n" + dashboardVisualizationTrialScript(dashboardVisualizationInput) + "\n```";
    }
    if (sources && dataProfileCandidate) {
      dataProfileInput = await prepareDataProfileTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (dataProfileInput) return "```run_script\n" + dataProfileTrialScript(dataProfileInput) + "\n```";
    }
    if (sources && deadlineCandidate) {
      deadlineInput = await prepareWorkItemDeadlineTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (deadlineInput) return workItemDeadlineTrialScript(deadlineInput);
    }
    if (sources && proposalQuoteCandidate) {
      proposalQuoteInput = await prepareProposalQuoteTrial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (proposalQuoteInput) return proposalQuoteTrialScript(proposalQuoteInput);
    }
    if (sources && businessModelCandidate) {
      businessModelInput = await prepareBusinessModelTrial(deps.syntheticTrialProject, sources, actor, skill, run.sampleInput);
      if (businessModelInput) return businessModelTrialScript(businessModelInput);
    }
    if (sources && competitiveAnalysisCandidate && isExactCompetitiveAnalysisCandidate(skill)) {
      competitiveAnalysisInput = await prepareCompetitiveAnalysisTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (competitiveAnalysisInput) return competitiveAnalysisTrialScript(competitiveAnalysisInput);
    }
    if (sources && okrAlignmentCandidate) {
      okrAlignmentInput = await prepareOkrAlignmentTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (okrAlignmentInput) return okrAlignmentTrialScript(okrAlignmentInput);
    }
    if (sources && decisionLogReviewCandidate) {
      decisionLogReviewInput = await prepareDecisionLogReviewTrial(
        deps.syntheticTrialProject, sources, actor, run.sampleInput, () => new Date(startedAt),
      );
      if (decisionLogReviewInput) return decisionLogReviewTrialScript(decisionLogReviewInput);
    }
    if (sources && strategyReviewCandidate) {
      strategyReviewInput = await prepareStrategyReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (strategyReviewInput) return strategyReviewTrialScript(strategyReviewInput);
    }
    if (sources && scenarioCandidate) {
      scenarioInput = await prepareScenarioAnalysisTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (scenarioInput) return scenarioAnalysisTrialScript(scenarioInput);
    }
    if (sources && preliminaryBriefCandidate) {
      preliminaryBriefInput = await prepareExecutiveBriefingTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (preliminaryBriefInput) return executiveBriefingTrialScript(preliminaryBriefInput);
    }
    if (sources && sopCandidate) {
      sopInput = await prepareSopAuthoringTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (sopInput) return sopAuthoringTrialScript(sopInput);
    }
    if (sources && knowledgeCaptureCandidate && deps.knowledgeCaptureArtifacts) {
      captureInput = await prepareSyntheticKnowledgeCaptureTrial(deps.syntheticTrialProject, {
        sources, artifacts: deps.knowledgeCaptureArtifacts, now: () => new Date(startedAt),
      }, actor, run.sampleInput);
      if (captureInput) return knowledgeCaptureTrialScript(captureInput);
    }
    if (sources && dispositionCandidate) {
      dispositionInput = await prepareDocumentReviewDispositionTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (dispositionInput) return documentReviewDispositionTrialScript(dispositionInput);
    }
    if (sources && documentReviewCandidate) {
      const input = await prepareDocumentReviewTrial(sources, actor, run.sampleInput);
      if (input) return documentReviewTrialScript(input);
    }
    if (sources && auditChecksCandidate) {
      const script = await prepareAuditChecksTrial(sources, actor, skill.stableName, run.sampleInput);
      if (script) return script;
    }
    if (sources && auditJournalCandidate) {
      revalidated.journal = await prepareAuditJournalControlTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.journal) return auditJournalControlTrialScript(revalidated.journal);
    }
    if (sources && auditEvidenceCandidate) {
      auditEvidenceInput = await prepareAuditEvidenceTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput, auditEvidenceCandidate);
      if (auditEvidenceInput) return auditEvidenceTrialScript(auditEvidenceInput, auditEvidenceCandidate);
    }
    if (sources && varianceCandidate) {
      const input = await prepareVarianceAnalysisTrial(sources, actor, run.sampleInput);
      if (input) return varianceAnalysisTrialScript(input);
    }
    if (sources && financeLedgerCandidate) {
      const input = await prepareFinanceLedgerTrial(sources, actor, run.sampleInput);
      if (input) return financeLedgerTrialScript(input);
    }
    if (sources && closeControlProfile) {
      revalidated.s084 = await prepareBankMonthEndCloseTrial(
        { sources, store: deps.store, runs: deps.runs, objects: deps.objects }, deps.syntheticTrialProject, actor, run.sampleInput, closeControlProfile,
      );
      if (revalidated.s084) return bankMonthEndCloseTrialScript(revalidated.s084);
    }
    if (sources && monthEndCloseCandidate) {
      const input = await prepareMonthEndCloseTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return monthEndCloseTrialScript(input);
    }
    if (sources && cashFlowForecastCandidate) {
      const input = await prepareCashFlowForecastTrial(sources, actor, run.sampleInput);
      if (input) return cashFlowForecastTrialScript(input);
    }
    if (sources && journalEntryCandidate) {
      const input = await prepareJournalEntryTrial(sources, actor, run.sampleInput);
      if (input) return journalEntryTrialScript(input);
    }
    if (sources && budgetPlanningCandidate) {
      const input = await prepareBudgetPlanningTrial(sources, actor, run.sampleInput);
      if (input) return budgetPlanningTrialScript(input);
    }
    if (sources && operatingForecastCandidate) {
      const input = await prepareOperatingForecastTrial(sources, actor, run.sampleInput);
      if (input) return operatingForecastTrialScript(input);
    }
    if (sources && treasuryReserveCandidate) {
      const input = await prepareTreasuryReserveTrial(sources, actor, run.sampleInput);
      if (input) return treasuryReserveTrialScript(input);
    }
    if (sources && boardFinanceCandidate) {
      const input = await prepareBoardFinanceReadinessTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return boardFinanceReadinessTrialScript(input);
    }
    if (sources && dataPackCandidate) {
      const input = await prepareDataPackBuilderTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return dataPackBuilderTrialScript(input);
    }
    if (sources && datasetCleanupCandidate) {
      const input = await prepareDatasetCleanupTrial(sources, actor, run.sampleInput);
      if (input) return datasetCleanupTrialScript(input);
    }
    if (sources && contractReviewCandidate) {
      const input = await prepareContractReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return contractReviewTrialScript(input);
    }
    if (sources && ndaReviewCandidate) {
      const input = await prepareNdaReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return ndaReviewTrialScript(input);
    }
    if (sources && vendorAgreementCandidate) {
      const input = await prepareVendorAgreementReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return vendorAgreementReviewTrialScript(input);
    }
    if (sources && matterIntakeCandidate) {
      const input = await prepareMatterIntakeTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return matterIntakeTrialScript(input);
    }
    if (sources && metricDefinitionCandidate) {
      const input = await prepareMetricDefinitionTrial(sources, actor, run.sampleInput);
      if (input) return metricDefinitionTrialScript(input);
    }
    if (sources && dashboardDesignCandidate) {
      const input = await prepareDashboardDesignTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return dashboardDesignTrialScript(input);
    }
    if (sources && dpaReviewCandidate) {
      const input = await prepareDpaReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return dpaReviewTrialScript(input);
    }
    if (sources && legalResearchCandidate) {
      const input = await prepareLegalResearchTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return legalResearchTrialScript(input);
    }
    if (sources && architectureDesignCandidate) {
      const input = await prepareArchitectureDesignTrial(sources, actor, run.sampleInput);
      if (input) return architectureDesignTrialScript(input);
    }
    if (sources && dataStoryEvidenceCandidate) {
      const input = await prepareDataStoryEvidenceTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return dataStoryEvidenceTrialScript(input);
    }
    if (sources && regulatoryMonitoringCandidate) {
      const input = await prepareRegulatoryMonitoringTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return regulatoryMonitoringTrialScript(input);
    }
    if (sources && systemDesignCandidate) {
      const input = await prepareSystemDesignTrial(sources, actor, run.sampleInput);
      if (input) return systemDesignTrialScript(input);
    }
    if (sources && performanceAnalysisCandidate) {
      const input = await preparePerformanceAnalysisTrial(sources, actor, run.sampleInput);
      if (input) return performanceAnalysisTrialScript(input);
    }
    if (sources && technicalDocumentationCandidate) {
      const input = await prepareTechnicalDocumentationTrial({ sources, store: deps.store, runs: deps.runs, objects: deps.objects }, actor, run.sampleInput);
      if (input) return technicalDocumentationTrialScript(input);
    }
    if (sources && codeReviewEvidenceCandidate) {
      const input = await prepareCodeReviewEvidenceTrial(sources, actor, run.sampleInput);
      if (input) return codeReviewEvidenceTrialScript(input);
    }
    if (sources && functionalTriageCandidate) {
      const input = await prepareFunctionalTriageTrial(sources, actor, run.sampleInput);
      if (input) return functionalTriageTrialScript(input);
    }
    if (sources && deployChecklistCandidate) {
      const input = await prepareDeployChecklistTrial(sources, actor, run.sampleInput);
      if (input) return deployChecklistTrialScript(input);
    }
    if (sources && automationDesignCandidate) {
      const input = await prepareAutomationDesignTrial(sources, actor, run.sampleInput);
      if (input) return automationDesignTrialScript(input);
    }
    if (sources && connectorDocumentationCandidate) {
      const input = await prepareConnectorDocumentationTrial(sources, actor, run.sampleInput);
      if (input) return connectorDocumentationTrialScript(input);
    }
    if (sources && regulatoryGapAnalysisCandidate) {
      const input = await prepareRegulatoryGapAnalysisTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return regulatoryGapAnalysisTrialScript(input);
    }
    if (sources && policyMonitoringCandidate) {
      const input = await preparePolicyMonitoringTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return policyMonitoringTrialScript(input);
    }
    if (sources && policyDraftingCandidate) {
      const input = await preparePolicyDraftingTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (input) return policyDraftingTrialScript(input);
    }
    if (sources && complianceCheckCandidate) {
      complianceCheckInput = await prepareComplianceCheckTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (complianceCheckInput) return complianceCheckTrialScript(complianceCheckInput);
    }
    if (sources && matterManagementCandidate) {
      matterManagementInput = await prepareMatterManagementTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (matterManagementInput) return matterManagementTrialScript(matterManagementInput);
    }
    if (sources && matterUpdateCandidate) {
      matterUpdateInput = await prepareMatterUpdateTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (matterUpdateInput) return matterUpdateTrialScript(matterUpdateInput);
    }
    if (sources && renewalTrackingCandidate) {
      renewalTrackingInput = await prepareRenewalTrackingTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (renewalTrackingInput) return renewalTrackingTrialScript(renewalTrackingInput);
    }
    if (sources && escalationRoutingCandidate) {
      escalationRoutingInput = await prepareEscalationRoutingTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (escalationRoutingInput) return escalationRoutingTrialScript(escalationRoutingInput);
    }
    if (sources && legalChronologyCandidate) {
      legalChronologyInput = await prepareLegalChronologyTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (legalChronologyInput) return legalChronologyTrialScript(legalChronologyInput);
    }
    if (sources && internalInvestigationCandidate) {
      revalidated.s118 = await prepareInternalInvestigationTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s118) return internalInvestigationTrialScript(revalidated.s118);
    }
    if (sources && aiImpactAssessmentCandidate) {
      revalidated.s125 = await prepareAiImpactAssessmentTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s125) return aiImpactAssessmentTrialScript(revalidated.s125);
    }
    if (sources && aiVendorReviewCandidate) {
      revalidated.s126 = await prepareAiVendorReviewTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s126) return aiVendorReviewTrialScript(revalidated.s126);
    }
    if (sources && recruitingPipelineCandidate) {
      revalidated.s131 = await prepareRecruitingPipelineTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s131) return recruitingPipelineTrialScript(revalidated.s131);
    }
    if (sources && peopleAnalyticsCandidate) {
      revalidated.s136 = await preparePeopleAnalyticsTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s136) return peopleAnalyticsTrialScript(revalidated.s136);
    }
    if (sources && renewalRadarCandidate) {
      revalidated.s033 = await prepareRenewalRadarTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s033) return renewalRadarTrialScript(revalidated.s033);
    }
    if (sources && accountHealthCandidate) {
      revalidated.s035 = await prepareAccountHealthTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s035) return accountHealthTrialScript(revalidated.s035);
    }
    if (sources && privacyImpactAssessmentCandidate) {
      revalidated.s124 = await preparePrivacyImpactAssessmentTrial(deps.syntheticTrialProject, sources, actor, run.sampleInput);
      if (revalidated.s124) return privacyImpactAssessmentTrialScript(revalidated.s124);
    }
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "Project evidence unavailable or stale", 0);
  };
  const boundScript = boundCandidate ? await prepareScript() : null;
  if (!boundScript && modelId === "") throw new TerminalFailure("MODEL_UNAVAILABLE", "no model configured", 0);

  // The package is loaded from immutable, hash-verified storage, never supplied by the model.
  const inputFiles = skillPackage ? parseInputFiles(skillPackage.files.map(file => ({ name: file.path, contentBase64: file.contentBase64 }))) : undefined;
  const packagePrompt = inputFiles ? "\n\nThe immutable Skill package is mounted read-only at process.env.SKILL_SANDBOX_INPUT_DIR. Resolve all Skill-relative references, scripts and assets against that directory; preserve subdirectories. Write new outputs only to process.env.SKILL_SANDBOX_OUT_DIR." : "";

  // skill 正文 + 执行协议。⚠ 协议段拼在**后面**：skill 自己的指令优先，
  // 我们只追加"你可以这样执行代码"这一层能力说明。
  const system = `${skill.content}${packagePrompt}\n\n---\n\n${RUN_SCRIPT_PROTOCOL_PROMPT}`;

  let tokens = 0;
  let lastReply = "";

  const loop = await runScriptWithRetries({
    owner: {orgId, userId:run.actorId},
    sandbox: deps.sandbox,
    inputFiles,
    timeoutMs: SCRIPT_TIMEOUT_MS,
    maxAttempts: deps.maxAttempts ?? MAX_SCRIPT_ATTEMPTS,
    log: deps.log,
    generateScript: async (feedback) => {
      if (boundScript) return boundScript;
      let completion: { readonly text: string; readonly tokens?: number };
      try {
        completion = await withCreditSubject({orgId,userId:run.actorId},()=>deps.model.complete({
          modelProvider,
          modelId,
          system,
          // 首轮是用户的样例需求；后续轮是上一次失败的真实 exitCode + stderr 回喂。
          user: feedback ?? run.sampleInput,
          // 试跑没有线程（同 `trial-run-skill.ts`：「试跑 ≠ 私聊」）。回喂靠 `user`，
          // 不靠伪造一段 history —— 那会让"这次到底喂了什么"变得不可审计。
          history: [],
        }));
      } catch (e) { rethrowCreditConsumption(e);
        const detail = e instanceof ModelCallError ? e.detail : "unexpected model call failure";
        deps.log("skill trial run model call failed", {
          trialRunId: run.id,
          modelProvider,
          modelId,
          detail,
        });
        throw new TerminalFailure("MODEL_UNAVAILABLE", detail, 0);
      }
      tokens += Math.max(0, Math.floor(completion.tokens ?? 0));
      lastReply = completion.text;
      return completion.text;
    },
  });

  if (boundScript && await prepareScript() !== boundScript) {
    throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "Project evidence changed during execution", loop.attempts);
  }
  if (auditEvidenceCandidate && (!auditEvidenceInput ||
      !matchesAuditEvidenceTrialOutput(auditEvidenceCandidate, auditEvidenceInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Audit draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (knowledgeCaptureCandidate && (!captureInput || !matchesKnowledgeCaptureDraft(captureInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Capture draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (dashboardVisualizationCandidate && (!dashboardVisualizationInput || !readDashboardVisualizationDraft(dashboardVisualizationInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Chart draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (dataProfileCandidate && (!dataProfileInput || !readDataProfileDraft(dataProfileInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Profile draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (deadlineCandidate && (!deadlineInput || !matchesWorkItemDeadlineDraft(deadlineInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Deadline draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (s027Candidate && !isS027TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid meeting availability draft", loop.attempts);
  }
  if (s028Candidate && !isS028TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid sales next-step draft", loop.attempts);
  }
  if (s029Candidate && !isS029TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid opportunity-change draft", loop.attempts);
  }
  if (s071SourceCandidate && (!s071Preparation.current || !isS071TrialDraft(loop.files, s071Preparation.current.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Experiment sizing draft did not preserve authorized input", loop.attempts);
  }
  if (s069SourceCandidate && (!s069Preparation.current || !isS069TrialDraft(loop.files, s069Preparation.current.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Roadmap dependency draft did not preserve authorized input", loop.attempts);
  }
  if (s074SourceCandidate && (!s074Preparation.current || !isS074TrialDraft(loop.files, s074Preparation.current.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Activation cohort draft did not preserve authorized input", loop.attempts);
  }
  if (s073SourceCandidate && (!s073Preparation.current || !isS073TrialDraft(loop.files, s073Preparation.current.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Launch classification draft did not preserve authorized input", loop.attempts);
  }
  if (s061SourceCandidate && (!s061Preparation.current || !isS061TrialDraft(loop.files, s061Preparation.current.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Discovery criteria draft did not preserve authorized input", loop.attempts);
  }
  if (s065SourceCandidate && (!revalidated.s065 || !isS065TrialDraft(loop.files, revalidated.s065.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Opportunity map draft did not preserve authorized input", loop.attempts);
  }
  if (s076ScopeCandidate && !s076Preparation.current?.matchesOutput(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Design handoff scope draft did not preserve authorized trial inputs", loop.attempts);
  }
  if (s070CarryoverCandidate && !s070CarryoverPreparation.current?.matchesOutput(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Sprint carryover draft did not preserve authorized trial inputs", loop.attempts);
  }
  if (s070SourceCandidate && (!revalidated.s070 || !isS070TrialDraft(loop.files, revalidated.s070.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Sprint capacity draft did not preserve authorized input", loop.attempts);
  }
  if (s162SourceCandidate && (!revalidated.s162 || !isS162TrialDraft(loop.files, revalidated.s162.input))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "KPI design draft did not preserve authorized input", loop.attempts);
  }
  if (s068Candidate && !isS068TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid prioritization draft", loop.attempts);
  }
  if (s064Candidate && !isS064TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid problem framing draft", loop.attempts);
  }
  if (s030Candidate && !isS030TrialDraft(loop.files)) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Invalid pipeline-stage evidence draft", loop.attempts);
  }
  if (dispositionCandidate && (!dispositionInput || !matchesDocumentReviewDispositionDraft(dispositionInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Disposition draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (complianceCheckCandidate && (!complianceCheckInput ||
      !matchesComplianceCheckDraft(complianceCheckInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Checklist draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (sopCandidate && (!sopInput || !matchesSopAuthoringDraft(sopInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "SOP draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (matterManagementCandidate && (!matterManagementInput ||
      !matchesMatterManagementDraft(matterManagementInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Matter timeline did not preserve the authorized trial inputs", loop.attempts);
  }
  if (matterUpdateCandidate && (!matterUpdateInput ||
      !matchesMatterUpdateDraft(matterUpdateInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Matter status draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (preliminaryBriefVariant && (!preliminaryBriefInput || !matchesExecutiveBriefingDraft(preliminaryBriefInput, loop.files, preliminaryBriefVariant))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Preliminary brief did not preserve the authorized trial inputs", loop.attempts);
  }
  if (renewalTrackingCandidate && (!renewalTrackingInput ||
      !matchesRenewalTrackingDraft(renewalTrackingInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Renewal draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (escalationRoutingCandidate && (!escalationRoutingInput ||
      !matchesEscalationRoutingDraft(escalationRoutingInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Routing draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (scenarioCandidate && (!scenarioInput || !matchesScenarioAnalysisDraft(scenarioInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Scenario draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (strategyReviewCandidate && (!strategyReviewInput || !matchesStrategyReviewDraft(strategyReviewInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Strategy review draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (legalChronologyCandidate && (!legalChronologyInput ||
      !matchesLegalChronologyDraft(legalChronologyInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Chronology draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (decisionLogReviewCandidate && (!decisionLogReviewInput || !matchesDecisionLogReviewDraft(decisionLogReviewInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Decision review draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (internalInvestigationCandidate && (!revalidated.s118 ||
      !matchesInternalInvestigationDraft(revalidated.s118, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Investigation draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (proposalQuoteCandidate && (!proposalQuoteInput || !matchesProposalQuoteDraft(proposalQuoteInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Proposal quote did not preserve the authorized trial inputs", loop.attempts);
  }
  if (businessModelCandidate && (!businessModelInput || !matchesBusinessModelDraft(businessModelInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Business model canvas did not preserve the authorized trial inputs", loop.attempts);
  }
  if (competitiveAnalysisCandidate && (!competitiveAnalysisInput || !matchesCompetitiveAnalysisDraft(competitiveAnalysisInput, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Competitive analysis matrix did not preserve the authorized trial inputs", loop.attempts);
  }
  if (okrAlignmentCandidate && (!okrAlignmentInput || !matchesOkrAlignmentDraft(okrAlignmentInput, loop.files))) {
    const diagnostic = okrAlignmentInput && okrAlignmentRefusalDiagnostic(okrAlignmentInput, loop.files);
    throw new TerminalFailure(
      "SCRIPT_FAILED_AFTER_RETRIES", diagnostic ?? "OKR alignment draft did not preserve the authorized trial inputs", loop.attempts,
    );
  }
  if (privacyImpactAssessmentCandidate && (!revalidated.s124 ||
      !matchesPrivacyImpactAssessmentDraft(revalidated.s124, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Privacy assessment draft did not preserve the authorized trial inputs", loop.attempts);
  }
  if (aiImpactAssessmentCandidate && (!revalidated.s125 ||
      !matchesAiImpactAssessmentDraft(revalidated.s125, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "AI impact assessment did not preserve the authorized trial inputs", loop.attempts);
  }
  if (aiVendorReviewCandidate && (!revalidated.s126 ||
      !matchesAiVendorReviewDraft(revalidated.s126, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "AI vendor review did not preserve the authorized trial inputs", loop.attempts);
  }
  if (recruitingPipelineCandidate && (!revalidated.s131 ||
      !matchesRecruitingPipelineDraft(revalidated.s131, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Recruiting pipeline did not preserve the authorized trial inputs", loop.attempts);
  }
  if (peopleAnalyticsCandidate && (!revalidated.s136 ||
      !matchesPeopleAnalyticsDraft(revalidated.s136, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "People analytics did not preserve the authorized trial inputs", loop.attempts);
  }
  if (renewalRadarCandidate && (!revalidated.s033 ||
      !matchesRenewalRadarDraft(revalidated.s033, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Renewal radar did not preserve the authorized trial inputs", loop.attempts);
  }
  if (accountHealthCandidate && (!revalidated.s035 ||
      !matchesAccountHealthDraft(revalidated.s035, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Account health did not preserve the authorized trial inputs", loop.attempts);
  }
  if (closeControlProfile && (!revalidated.s084 || !matchesBankMonthEndCloseOutput(revalidated.s084, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Monthly close draft did not preserve authorized controls", loop.attempts);
  }
  if (pilotCountermetricCandidate && (!pilotCountermetricPreparation.current ||
      !matchesPilotCountermetricDraft(pilotCountermetricPreparation.current, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Pilot review draft did not preserve the authorized inputs", loop.attempts);
  }
  if (pilotPriorityCandidate) {
    const current = deps.projectSources
      ? await preparePilotPriorityTrial(deps.syntheticTrialProject, deps.projectSources, actor, run.sampleInput)
      : null;
    if (!current) throw new TerminalFailure("DEPENDENCY_UNAVAILABLE", "Pilot planning source changed during execution", loop.attempts);
    if (!matchesPilotPriorityDraft(current, loop.files)) {
      throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Pilot priority draft did not preserve the authorized inputs", loop.attempts);
    }
  }
  if (auditJournalCandidate && (!revalidated.journal || !verifiedAuditJournalControlOutput(revalidated.journal, loop.files))) {
    throw new TerminalFailure("SCRIPT_FAILED_AFTER_RETRIES", "Journal draft did not preserve authorized source observations", loop.attempts);
  }
  const artifacts = await storeArtifacts(deps, run.id, loop.files);

  return {
    // Show the executed result when available, not just the model-authored script.
    output: loop.stdout.trim().length > 0 ? loop.stdout : lastReply,
    durationMs: Math.max(0, Math.round(now() - startedAt)),
    tokens,
    artifacts,
    attempts: loop.attempts,
  };
}

/**
 * 产物落 `ObjectStore.putOnce`（§5）。
 *
 * ⚠ **不自动落成项目产物（artifact）**：这里只 `putOnce` 到一个以 trialRunId 命名的键，
 *   并把引用挂在试跑记录上。试跑是"预演"，把文件自动塞进项目是另一件事（有自己的
 *   绑定/版本/权限语义）。用户要留下它，走既有的落地产物路径显式操作。
 *   这条边界是签核逐字确认过的。
 *
 * ⚠ 键里带 trialRunId ⇒ 天然不会撞键，`putOnce` 的 "never overwrites" 语义不会被
 *   一次重试悄悄绕过。
 */
async function storeArtifacts(
  deps: ExecuteTrialRunDeps,
  trialRunId: string,
  files: readonly { readonly name: string; readonly contentBase64: string; readonly sizeBytes: number }[],
): Promise<readonly TrialRunArtifactRef[]> {
  const refs: TrialRunArtifactRef[] = [];
  for (const file of files) {
    const bytes = Buffer.from(file.contentBase64, "base64");
    const key = deps.objectKeyFor
      ? deps.objectKeyFor(trialRunId, file.name)
      : `skill-trial-runs/${trialRunId}/${file.name}`;
    const dot = file.name.lastIndexOf(".");
    const mime =
      (dot === -1 ? undefined : MIME_BY_EXTENSION[file.name.slice(dot).toLowerCase()]) ??
      "application/octet-stream";
    await deps.objects.putOnce(key, bytes, mime);
    refs.push({ name: file.name, mime, sizeBytes: bytes.length, objectKey: key });
  }
  return refs;
}
