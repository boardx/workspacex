import { projectRoadmapDependencyReview } from "../../application/work-content/prepare-w032-roadmap-review";
import { readCurrentW032TrialDraft } from "../../application/work-content/read-w032-roadmap-dependencies-draft";
import { isExactPilotPriorityCandidate, PILOT_PRIORITY_DRAFT, preparePilotPriorityTrial, readSavedPilotPriorityDraft } from "../../application/skill/prepare-pilot-priority-trial";
import { isExactPilotCountermetricCandidate, prepareBoundPilotCountermetricTrial } from "../../application/skill/prepare-pilot-countermetric-trial";
import { prepareProposalQuoteTrial, targetsProposalQuoteTrial } from "../../application/skill/prepare-proposal-quote-trial";
import { isS071SourceTrial, prepareBoundS071Trial } from "../../application/skill/prepare-s071-experiment-size-trial";
import { isExactRecruitingPipelineCandidate, prepareRecruitingPipelineTrial } from "../../application/skill/prepare-recruiting-pipeline-trial";
import { isExactPeopleAnalyticsCandidate, preparePeopleAnalyticsTrial } from "../../application/skill/prepare-people-analytics-trial";
import { isExactRenewalRadarCandidate, prepareRenewalRadarTrial } from "../../application/skill/prepare-renewal-radar-trial";
import { isExactAccountHealthCandidate, prepareAccountHealthTrial } from "../../application/skill/prepare-account-health-trial";
import { isS069SourceTrial, prepareBoundS069Trial, requestsS069SourceTrial } from "../../application/skill/prepare-s069-roadmap-dependencies-trial";
import { prepareBusinessModelTrial, targetsBusinessModelTrial } from "../../application/skill/prepare-business-model-trial";
import { isS074SourceTrial, prepareBoundS074Trial } from "../../application/skill/prepare-s074-activation-cohort-trial";
import { isExactAiVendorReviewCandidate, prepareAiVendorReviewTrial } from "../../application/skill/prepare-ai-vendor-review-trial";
import { isExactAiImpactAssessmentCandidate, prepareAiImpactAssessmentTrial } from "../../application/skill/prepare-ai-impact-assessment-trial";
import { isExactCompetitiveAnalysisCandidate, prepareCompetitiveAnalysisTrial, targetsCompetitiveAnalysisTrial } from "../../application/skill/prepare-competitive-analysis-trial";
import { isS073SourceTrial, prepareBoundS073Trial } from "../../application/skill/prepare-s073-launch-tier-trial";
import { isExactPrivacyImpactAssessmentCandidate, preparePrivacyImpactAssessmentTrial } from "../../application/skill/prepare-privacy-impact-assessment-trial";
import { isS061SourceTrial, prepareBoundS061Trial } from "../../application/skill/prepare-s061-discovery-criteria-trial";
import { isExactOkrAlignmentCandidate, prepareOkrAlignmentTrial } from "../../application/skill/prepare-okr-alignment-trial";
import { isExactInternalInvestigationCandidate, prepareInternalInvestigationTrial } from "../../application/skill/prepare-internal-investigation-trial";
import { isExactDecisionLogReviewCandidate, prepareDecisionLogReviewTrial } from "../../application/skill/prepare-decision-log-review-trial";
import { isS065SourceTrial, prepareBoundS065Trial } from "../../application/skill/prepare-s065-opportunity-map-trial";
import { isExactLegalChronologyCandidate, prepareLegalChronologyTrial } from "../../application/skill/prepare-legal-chronology-trial";
import { isExactStrategyReviewCandidate, prepareStrategyReviewTrial } from "../../application/skill/prepare-strategy-review-trial";
import { isS076HandoffScopeSourceTrial, prepareBoundS076HandoffScopeTrial } from "../../application/skill/prepare-s076-handoff-scope-trial";
import { isS070CarryoverSourceTrial, prepareBoundS070CarryoverTrial } from "../../application/skill/prepare-s070-carryover-trial";
import { isS070SourceTrial, prepareBoundS070Trial } from "../../application/skill/prepare-s070-sprint-capacity-trial";
import { isExactScenarioAnalysisCandidate, prepareScenarioAnalysisTrial } from "../../application/skill/prepare-scenario-analysis-trial";
import { isS162SourceTrial, prepareBoundS162Trial } from "../../application/skill/prepare-s162-kpi-design-trial";
import { isExactEscalationRoutingCandidate, prepareEscalationRoutingTrial } from "../../application/skill/prepare-escalation-routing-trial";
import { isExactS068PrioritizationCandidate, prepareBoundS068Trial } from "../../application/skill/prepare-s068-prioritization-trial";
import { isExactRenewalTrackingCandidate, prepareRenewalTrackingTrial } from "../../application/skill/prepare-renewal-tracking-trial";
import { isExactS064ProblemFramingCandidate, prepareBoundS064Trial } from "../../application/skill/prepare-s064-problem-framing-trial";
import { isExactExecutiveBriefingCandidate, isSuppliedExecutiveBriefingTrialInput, prepareExecutiveBriefingTrial } from "../../application/skill/prepare-executive-briefing-trial";
import { isExactMatterUpdateCandidate, prepareMatterUpdateTrial } from "../../application/skill/prepare-matter-update-trial";
import { isExactMatterManagementCandidate, prepareMatterManagementTrial } from "../../application/skill/prepare-matter-management-trial";
import { isExactSopAuthoringCandidate, isSuppliedSopAuthoringTrialInput, prepareSopAuthoringTrial } from "../../application/skill/prepare-sop-authoring-trial";
import { isExactS029OpportunityDraftCandidate, prepareBoundS029Trial } from "../../application/skill/prepare-s029-opportunity-draft-trial";
import { isExactComplianceCheckCandidate, prepareComplianceCheckTrial } from "../../application/skill/prepare-compliance-check-trial";
import { isExactS028TranscriptCandidate, prepareBoundS028Trial } from "../../application/skill/prepare-s028-transcript-trial";
import { isExactS027AvailabilityCandidate, prepareBoundS027Trial } from "../../application/skill/prepare-s027-availability-trial";
import { isExactS030PipelineStageCandidate, prepareBoundS030Trial } from "../../application/skill/prepare-s030-pipeline-stage-trial";
import { isExactPolicyDraftingCandidate, preparePolicyDraftingTrial } from "../../application/skill/prepare-policy-drafting-trial";
import { isExactPolicyMonitoringCandidate, preparePolicyMonitoringTrial } from "../../application/skill/prepare-policy-monitoring-trial";
import { isExactRegulatoryGapAnalysisCandidate, prepareRegulatoryGapAnalysisTrial } from "../../application/skill/prepare-regulatory-gap-analysis-trial";
import { isExactDashboardVisualizationCandidate, prepareDashboardVisualizationTrial, readSavedDashboardVisualizationDraft, requestsDashboardVisualizationTrial } from "../../application/skill/prepare-dashboard-visualization-trial";
import { isExactDataProfileCandidate, prepareDataProfileTrial, readSavedDataProfileDraft, requestsDataProfileTrial } from "../../application/skill/prepare-data-profile-trial";
import { isExactWorkItemDeadlineCandidate, prepareWorkItemDeadlineTrial, readSavedWorkItemDeadlineDraft, requestsWorkItemDeadlineTrial } from "../../application/skill/prepare-work-item-deadline-trial";
import { isExactConnectorDocumentationSourceCandidate, prepareConnectorDocumentationTrial } from "../../application/skill/prepare-connector-documentation-trial";
import { isExactAutomationDesignSourceCandidate, prepareAutomationDesignTrial } from "../../application/skill/prepare-automation-design-trial";
import { isExactDeployChecklistSourceCandidate, prepareDeployChecklistTrial } from "../../application/skill/prepare-deploy-checklist-trial";
import { isExactFunctionalTriageSourceCandidate, prepareFunctionalTriageTrial } from "../../application/skill/prepare-functional-triage-trial";
import { isExactCodeReviewEvidenceSourceCandidate, prepareCodeReviewEvidenceTrial } from "../../application/skill/prepare-code-review-evidence-trial";
import { isExactTechnicalDocumentationSourceCandidate, prepareTechnicalDocumentationTrial } from "../../application/skill/prepare-technical-documentation-trial";
import { isExactPerformanceAnalysisSourceCandidate, preparePerformanceAnalysisTrial } from "../../application/skill/prepare-performance-analysis-trial";
import { isExactSystemDesignSourceCandidate, prepareSystemDesignTrial } from "../../application/skill/prepare-system-design-trial";
import { isExactRegulatoryMonitoringCandidate, prepareRegulatoryMonitoringTrial } from "../../application/skill/prepare-regulatory-monitoring-trial";
import { isExactArchitectureDesignSourceCandidate, prepareArchitectureDesignTrial } from "../../application/skill/prepare-architecture-design-trial";
import { isExactDataStoryEvidenceCandidate, prepareDataStoryEvidenceTrial } from "../../application/skill/prepare-data-story-evidence-trial";
import { isExactLegalResearchCandidate, prepareLegalResearchTrial } from "../../application/skill/prepare-legal-research-trial";
import { isExactDpaReviewCandidate, prepareDpaReviewTrial } from "../../application/skill/prepare-dpa-review-trial";
import { isExactDashboardDesignSourceCandidate, prepareDashboardDesignTrial } from "../../application/skill/prepare-dashboard-design-trial";
import { isExactMetricDefinitionSourceCandidate, prepareMetricDefinitionTrial } from "../../application/skill/prepare-metric-definition-trial";
import { isExactVendorAgreementReviewCandidate, prepareVendorAgreementReviewTrial } from "../../application/skill/prepare-vendor-agreement-review-trial";
import { isExactMatterIntakeCandidate, prepareMatterIntakeTrial } from "../../application/skill/prepare-matter-intake-trial";
import { isExactKnowledgeCaptureCandidate, mayReadKnowledgeCaptureTrial, prepareSyntheticKnowledgeCaptureTrial } from "../../application/skill/prepare-knowledge-capture-trial";
import { isExactNdaReviewCandidate, prepareNdaReviewTrial } from "../../application/skill/prepare-nda-review-trial";
import { isExactContractReviewCandidate, prepareContractReviewTrial } from "../../application/skill/prepare-contract-review-trial";
import { SYNTHETIC_TRIAL_PROJECT, type SyntheticTrialProject } from "../../application/skill/synthetic-trial-project";
import { isExactDatasetCleanupSourceCandidate, prepareDatasetCleanupTrial } from "../../application/skill/prepare-dataset-cleanup-trial";
import { isExactDataPackBuilderCandidate, prepareDataPackBuilderTrial } from "../../application/skill/prepare-data-pack-builder-trial";
import { isExactBoardFinanceReadinessSourceCandidate, prepareBoardFinanceReadinessTrial } from "../../application/skill/prepare-board-finance-readiness-trial";
import { isExactTreasuryReserveSourceCandidate, prepareTreasuryReserveTrial } from "../../application/skill/prepare-treasury-reserve-trial";
import { isExactOperatingForecastSourceCandidate, prepareOperatingForecastTrial } from "../../application/skill/prepare-operating-forecast-trial";
import { isExactBudgetPlanningSourceCandidate, prepareBudgetPlanningTrial } from "../../application/skill/prepare-budget-planning-trial";
import { isExactJournalEntrySourceCandidate, prepareJournalEntryTrial } from "../../application/skill/prepare-journal-entry-trial";
import { isExactCashFlowForecastSourceCandidate, prepareCashFlowForecastTrial } from "../../application/skill/prepare-cash-flow-forecast-trial";
import { readCurrentAuditEvidenceDraft, requestsCurrentFourEvidenceDraft } from "../../application/skill/read-current-audit-evidence-draft";
import { readSavedMonthEndCloseDraft, requestsFourControlMonthEndDraft } from "../../application/skill/read-current-month-end-close-draft";
import { bankMonthEndCloseProfile, prepareBankMonthEndCloseTrial } from "../../application/skill/prepare-bank-month-end-close-trial";
import { isExactMonthEndCloseSourceCandidate, prepareMonthEndCloseTrial } from "../../application/skill/prepare-month-end-close-trial";
import { isExactFinanceLedgerCandidate, prepareFinanceLedgerTrial } from "../../application/skill/prepare-data-validation-finance-trial";
import { isExactVarianceAnalysisSourceCandidate, prepareVarianceAnalysisTrial } from "../../application/skill/prepare-variance-analysis-trial";
import { isExactAuditJournalControlCandidate, prepareAuditJournalControlTrial, readSavedAuditJournalControlDraft, requestsAuditJournalControlDraft } from "../../application/skill/prepare-audit-journal-control";
import { auditEvidenceProfile, prepareAuditEvidenceTrial } from "../../application/skill/prepare-audit-evidence-trial";
import { isExactAuditChecksSourceCandidate, prepareAuditChecksTrial } from "../../application/skill/prepare-audit-checks-trial";
import { isExactDocumentReviewDispositionCandidate, isExactDocumentReviewSourceCandidate, prepareDocumentReviewDispositionTrial, prepareDocumentReviewTrial } from "../../application/skill/prepare-document-review-trial";
import { isExactTaskGatesSourceCandidate, prepareTaskGatesSourceTrial } from "../../application/skill/prepare-task-gates-source-trial";
import { isExactMeetingNotesCandidate, prepareMeetingNotesTrial } from "../../application/skill/prepare-meeting-notes-trial";
import { isExactW009RiskPreparation, prepareW009RiskTrial } from "../../application/skill/prepare-w009-risk-trial";
import { isExactDecisionScreenSourceCandidate, prepareDecisionScreenTrial } from "../../application/skill/prepare-decision-screen-trial";
import { isExactProcessMapSourceCandidate, prepareProcessMapTrial } from "../../application/skill/prepare-process-map-trial";
import { isExactSupportReplyCandidate, prepareSupportReplyTrial } from "../../application/skill/prepare-support-reply-trial";
import { isExactSynthesisGapCandidate, prepareSynthesisGapTrial } from "../../application/skill/prepare-synthesis-gap-trial";
import { ARTIFACT_REPOSITORY, OBJECT_STORE, type ArtifactRepository, type ObjectStore } from "../../application/artifact/ports";
import { PROJECT_SOURCE_BYTES, isExactEvidenceReviewCandidate, prepareEvidenceReviewTrial } from "../../application/skill/prepare-evidence-review-trial";
import type { CurrentProjectSourceBytes } from "../../application/work-content/project-source-reader";
import {AGENT_RUN_STORE,type AgentRunStore} from '../../application/agent-run/ports';
import {isRiskCallerEnvelope,prepareRiskCallerInput,RiskCallerInputError} from '../../application/skill/prepare-risk-caller-input';
/**
 * `POST /skill-versions/:versionId/trial-run` —— 契约 `skills.operations.runTrialRun`
 * `GET  /skill-trial-runs/:trialRunId`       —— 契约 `skills.operations.getTrialRun`
 *
 * 独立文件，理由与 `agent-trial-run.controller.ts` 头注一致：不改 `skill.controller.ts`。
 * 判断全部在 application 层（`submit-trial-run.ts` / `execute-trial-run.ts`）——
 * 本文件只做 HTTP 边界：鉴权异常翻译、契约 `.parse()`。
 *
 * ## ⚠ F962：POST 从「同步返回结果」改成「返回 asyncTaskId」
 *
 * 这是本 delta 最大的契约面改动，签核逐字批准过（`confirmed_via`：「接受试跑转异步
 * （会改试跑 API 形状）」）。`out.asyncTaskId` 这个槽位从契约第一版就在，只是此前恒为
 * `null`；现在反过来：**`trialRun` 恒为 `null`，`asyncTaskId` 恒非 null**。
 *
 * 理由是 R9 的硬线，不是偏好：实测单次真实模型调用 33.5s～300s，叠加 §7 最多 3 次
 * 回喂重试与沙箱执行 ⇒ 必然远超「超 10 秒转后台任务」。
 *
 * ⚠ 没有保留「小任务仍走同步」的分支。那种折中要求提交端点先猜这次会不会慢，
 *   而它猜不到（同一个 skill 第一次失败、第二次才收敛是常态），猜错就是超时。
 *
 * ## 洋葱约束
 *
 * 本文件**不 import 任何 `infrastructure/`**（`lint-arch-deps` 机械门控 + F962 的 V5
 * 专属断言）。沙箱、存储、执行器全部按应用层端口注入。
 */
import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Optional,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import { skills as C } from "@repo/contracts";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { toOrgId } from "../../domain/org-id";
import { CurrentPrincipal } from "../current-principal.decorator";
import { ZodBodyPipe } from "../pipes/zod-body.pipe";
import { IDENTITY_REPOSITORY, type IdentityRepository } from "../../application/identity/ports";
import { LOGGER_PORT, type LoggerPort, structuredErrorLog } from "../../application/ports/logger.port";
import { TrialRunSkillError } from "../../application/skill/trial-run-skill";
import { readTrialRun, submitTrialRun } from "../../application/skill/submit-trial-run";
import {
  SKILL_TRIAL_RUN_EXECUTOR,
  SKILL_TRIAL_RUN_STORE,
  type SkillTrialRunExecutorPort,
  type SkillTrialRunStore,
  type TrialRunRow,
} from "../../application/skill/trial-run-async-ports";

type TrialRunSkillBody = { readonly versionId: string; readonly sampleInput: string };

/** 静态兜底模型配置的 DI 令牌（沿用既有名字，`kernel.module.ts` 已在提供）。 */
export const SKILL_TRIALRUN_MODEL_ID = Symbol("SkillTrialRunModelId");

@Controller()
export class SkillTrialRunController {
  constructor(
    @Inject(AGENT_RUN_STORE) private readonly runs:AgentRunStore,
    @Inject(IDENTITY_REPOSITORY) private readonly identities: IdentityRepository,
    @Inject(SKILL_TRIAL_RUN_STORE) private readonly store: SkillTrialRunStore,
    @Inject(SKILL_TRIAL_RUN_EXECUTOR) private readonly executor: SkillTrialRunExecutorPort,
    @Inject(LOGGER_PORT) private readonly logger: LoggerPort,
    @Inject(PROJECT_SOURCE_BYTES) private readonly projectSources: CurrentProjectSourceBytes,
    @Inject(OBJECT_STORE) private readonly objects: ObjectStore,
    @Optional() @Inject(SYNTHETIC_TRIAL_PROJECT) private readonly syntheticTrialProject?: SyntheticTrialProject,
    @Optional() @Inject(ARTIFACT_REPOSITORY) private readonly knowledgeCaptureArtifacts?: Pick<ArtifactRepository, "findVersion">,
  ) {}

  private readonly log = (message: string, detail: Record<string, unknown>): void => {
    structuredErrorLog(this.logger, randomUUID)(message, detail);
  };

  @Post(C.operations.runTrialRun.path)
  async trialRun(
    @CurrentPrincipal() principal: Principal,
    @Param("versionId") versionId: string,
    @Body(new ZodBodyPipe(C.operations.runTrialRun.in)) body: TrialRunSkillBody,
  ) {
    assertPrincipal(principal);
    // Path is authoritative, same discipline as `agent-trial-run.controller.ts`.
    void body.versionId;
    try {
      let sampleInput=body.sampleInput;
      if(isRiskCallerEnvelope(sampleInput)){
        if(!await this.identities.findOrgMembership(principal.userId,toOrgId(principal.orgId)))throw new NotFoundException();
        const skill=(await this.runs.readPinnedSkills(toOrgId(principal.orgId),[versionId]))[0];
        if(!skill||skill.versionId!==versionId)throw new NotFoundException();
        try{sampleInput=prepareRiskCallerInput(sampleInput,skill).sampleInput;}catch(e){if(e instanceof RiskCallerInputError)throw new BadRequestException({reasonCode:e.code});throw e;}
      }
      const orgId = toOrgId(principal.orgId);
      if (await this.identities.findOrgMembership(principal.userId, orgId)) {
        const [skill] = await this.runs.readPinnedSkills(orgId, [versionId]);
        if (skill && isExactS027AvailabilityCandidate(skill) &&
            !await prepareBoundS027Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactS028TranscriptCandidate(skill) &&
            !await prepareBoundS028Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactS029OpportunityDraftCandidate(skill) &&
            !await prepareBoundS029Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS071SourceTrial(skill, sampleInput) &&
            !await prepareBoundS071Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS069SourceTrial(skill, sampleInput) &&
            !await prepareBoundS069Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS074SourceTrial(skill, sampleInput) &&
            !await prepareBoundS074Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS073SourceTrial(skill, sampleInput) &&
            !await prepareBoundS073Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS061SourceTrial(skill, sampleInput) &&
            !await prepareBoundS061Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS065SourceTrial(skill, sampleInput) &&
            !await prepareBoundS065Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS076HandoffScopeSourceTrial(skill, sampleInput) &&
            !await prepareBoundS076HandoffScopeTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS070CarryoverSourceTrial(skill, sampleInput) &&
            !await prepareBoundS070CarryoverTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS070SourceTrial(skill, sampleInput) &&
            !await prepareBoundS070Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isS162SourceTrial(skill, sampleInput) &&
            !await prepareBoundS162Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactS068PrioritizationCandidate(skill) &&
            !await prepareBoundS068Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactS064ProblemFramingCandidate(skill) &&
            !await prepareBoundS064Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactS030PipelineStageCandidate(skill) &&
            !await prepareBoundS030Trial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactMatterManagementCandidate(skill) &&
            !await prepareMatterManagementTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAiImpactAssessmentCandidate(skill) &&
            !await prepareAiImpactAssessmentTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAiVendorReviewCandidate(skill) &&
            !await prepareAiVendorReviewTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactRecruitingPipelineCandidate(skill) &&
            !await prepareRecruitingPipelineTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPeopleAnalyticsCandidate(skill) &&
            !await preparePeopleAnalyticsTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactRenewalRadarCandidate(skill) &&
            !await prepareRenewalRadarTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAccountHealthCandidate(skill) &&
            !await prepareAccountHealthTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPrivacyImpactAssessmentCandidate(skill) &&
            !await preparePrivacyImpactAssessmentTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactInternalInvestigationCandidate(skill) &&
            !await prepareInternalInvestigationTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactLegalChronologyCandidate(skill) &&
            !await prepareLegalChronologyTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactEscalationRoutingCandidate(skill) &&
            !await prepareEscalationRoutingTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactRenewalTrackingCandidate(skill) &&
            !await prepareRenewalTrackingTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactMatterUpdateCandidate(skill) &&
            !await prepareMatterUpdateTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactComplianceCheckCandidate(skill) &&
            !await prepareComplianceCheckTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPolicyDraftingCandidate(skill) &&
            !await preparePolicyDraftingTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPolicyMonitoringCandidate(skill) &&
            !await preparePolicyMonitoringTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactRegulatoryGapAnalysisCandidate(skill) &&
            !await prepareRegulatoryGapAnalysisTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactRegulatoryMonitoringCandidate(skill) &&
            !await prepareRegulatoryMonitoringTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactLegalResearchCandidate(skill) &&
            !await prepareLegalResearchTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDpaReviewCandidate(skill) &&
            !await prepareDpaReviewTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactVendorAgreementReviewCandidate(skill) &&
            !await prepareVendorAgreementReviewTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactMatterIntakeCandidate(skill) &&
            !await prepareMatterIntakeTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactNdaReviewCandidate(skill) &&
            !await prepareNdaReviewTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactContractReviewCandidate(skill) &&
            !await prepareContractReviewTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDataPackBuilderCandidate(skill) &&
            !await prepareDataPackBuilderTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactEvidenceReviewCandidate(skill) &&
            !await prepareEvidenceReviewTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactProcessMapSourceCandidate(skill) &&
            !await prepareProcessMapTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactFinanceLedgerCandidate(skill) &&
            !await prepareFinanceLedgerTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        const closeControlProfile = skill ? bankMonthEndCloseProfile(skill) : null;
        if (closeControlProfile && !await prepareBankMonthEndCloseTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          this.syntheticTrialProject, { orgId, userId: principal.userId }, sampleInput, closeControlProfile,
        )) throw new NotFoundException();
        if (skill && isExactMonthEndCloseSourceCandidate(skill) && !await prepareMonthEndCloseTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactCashFlowForecastSourceCandidate(skill) &&
            !await prepareCashFlowForecastTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactJournalEntrySourceCandidate(skill) &&
            !await prepareJournalEntryTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactBudgetPlanningSourceCandidate(skill) &&
            !await prepareBudgetPlanningTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactOperatingForecastSourceCandidate(skill) &&
            !await prepareOperatingForecastTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactTreasuryReserveSourceCandidate(skill) &&
            !await prepareTreasuryReserveTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactBoardFinanceReadinessSourceCandidate(skill) && !await prepareBoardFinanceReadinessTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactDatasetCleanupSourceCandidate(skill) &&
            !await prepareDatasetCleanupTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactMetricDefinitionSourceCandidate(skill) &&
            !await prepareMetricDefinitionTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDashboardDesignSourceCandidate(skill) && !await prepareDashboardDesignTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactArchitectureDesignSourceCandidate(skill) &&
            !await prepareArchitectureDesignTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDataStoryEvidenceCandidate(skill) && !await prepareDataStoryEvidenceTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactSystemDesignSourceCandidate(skill) &&
            !await prepareSystemDesignTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPerformanceAnalysisSourceCandidate(skill) &&
            !await preparePerformanceAnalysisTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactTechnicalDocumentationSourceCandidate(skill) && !await prepareTechnicalDocumentationTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactCodeReviewEvidenceSourceCandidate(skill) &&
            !await prepareCodeReviewEvidenceTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactFunctionalTriageSourceCandidate(skill) &&
            !await prepareFunctionalTriageTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDeployChecklistSourceCandidate(skill) &&
            !await prepareDeployChecklistTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactConnectorDocumentationSourceCandidate(skill) &&
            !await prepareConnectorDocumentationTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAutomationDesignSourceCandidate(skill) &&
            !await prepareAutomationDesignTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactVarianceAnalysisSourceCandidate(skill) &&
            !await prepareVarianceAnalysisTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDecisionScreenSourceCandidate(skill) &&
            !await prepareDecisionScreenTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactW009RiskPreparation(skill) && !await prepareW009RiskTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        if (skill && isExactMeetingNotesCandidate(skill) &&
            !await prepareMeetingNotesTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactTaskGatesSourceCandidate(skill) && !await prepareTaskGatesSourceTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
        const dashboardVisualizationCandidate = skill && isExactDashboardVisualizationCandidate(skill);
        if (dashboardVisualizationCandidate || requestsDashboardVisualizationTrial(sampleInput)) {
          if (!dashboardVisualizationCandidate ||
              !await prepareDashboardVisualizationTrial(this.syntheticTrialProject, this.projectSources, {
                orgId, userId: principal.userId,
              }, sampleInput)) throw new NotFoundException();
        }
        const dataProfileCandidate = skill && isExactDataProfileCandidate(skill);
        if (dataProfileCandidate || requestsDataProfileTrial(sampleInput)) {
          if (!dataProfileCandidate ||
              !await prepareDataProfileTrial(this.syntheticTrialProject, this.projectSources, {
                orgId, userId: principal.userId,
              }, sampleInput)) throw new NotFoundException();
        }
        if (skill && isExactWorkItemDeadlineCandidate(skill) &&
            !await prepareWorkItemDeadlineTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && targetsProposalQuoteTrial(skill, sampleInput) &&
            !await prepareProposalQuoteTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && targetsBusinessModelTrial(skill, sampleInput) &&
            !await prepareBusinessModelTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, skill, sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && targetsCompetitiveAnalysisTrial(skill, sampleInput) &&
            (!isExactCompetitiveAnalysisCandidate(skill) ||
              !await prepareCompetitiveAnalysisTrial(this.syntheticTrialProject, this.projectSources, {
                orgId, userId: principal.userId,
              }, sampleInput))) {
          throw new NotFoundException();
        }
        if (skill && isExactOkrAlignmentCandidate(skill) &&
            !await prepareOkrAlignmentTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDecisionLogReviewCandidate(skill) &&
            !await prepareDecisionLogReviewTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput, () => new Date())) {
          throw new NotFoundException();
        }
        if (skill && isExactStrategyReviewCandidate(skill) &&
            !await prepareStrategyReviewTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPilotPriorityCandidate(skill) &&
            !await preparePilotPriorityTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactPilotCountermetricCandidate(skill) &&
            !await prepareBoundPilotCountermetricTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactScenarioAnalysisCandidate(skill) &&
            !await prepareScenarioAnalysisTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactExecutiveBriefingCandidate(skill) && !isSuppliedExecutiveBriefingTrialInput(body.sampleInput) &&
            !await prepareExecutiveBriefingTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactSopAuthoringCandidate(skill) && !isSuppliedSopAuthoringTrialInput(body.sampleInput) &&
            !await prepareSopAuthoringTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactKnowledgeCaptureCandidate(skill) && (!this.knowledgeCaptureArtifacts ||
            !await prepareSyntheticKnowledgeCaptureTrial(this.syntheticTrialProject, {
              sources: this.projectSources, artifacts: this.knowledgeCaptureArtifacts, now: () => new Date(),
            }, { orgId, userId: principal.userId }, body.sampleInput))) {
          throw new NotFoundException();
        }
        if (skill && isExactDocumentReviewDispositionCandidate(skill) &&
            !await prepareDocumentReviewDispositionTrial(this.syntheticTrialProject, this.projectSources, {
              orgId, userId: principal.userId,
            }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactDocumentReviewSourceCandidate(skill) &&
            !await prepareDocumentReviewTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAuditChecksSourceCandidate(skill) &&
            !await prepareAuditChecksTrial(this.projectSources, { orgId, userId: principal.userId }, skill.stableName, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactAuditJournalControlCandidate(skill) &&
            !await prepareAuditJournalControlTrial(this.syntheticTrialProject, this.projectSources, { orgId, userId: principal.userId }, sampleInput)) {
          throw new NotFoundException();
        }
        const auditEvidence = skill && auditEvidenceProfile(skill);
        if (auditEvidence && !await prepareAuditEvidenceTrial(
          { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput, auditEvidence,
        )) throw new NotFoundException();
        if (skill && isExactSupportReplyCandidate(skill) &&
            !await prepareSupportReplyTrial(this.projectSources, { orgId, userId: principal.userId }, body.sampleInput)) {
          throw new NotFoundException();
        }
        if (skill && isExactSynthesisGapCandidate(skill) && !await prepareSynthesisGapTrial(
          { sources: this.projectSources, runs: this.runs, store: this.store, objects: this.objects },
          { orgId, userId: principal.userId }, body.sampleInput,
        )) throw new NotFoundException();
      }
      const { asyncTaskId } = await submitTrialRun(
        { identities: this.identities, store: this.store, executor: this.executor },
        {
          orgId: toOrgId(principal.orgId),
          actorId: principal.userId,
          versionId,
          sampleInput,
        },
      );
      // ⚠ `trialRun` 恒为 null —— 结果只从 `getTrialRun` 轮询取，见文件头。
      return C.operations.runTrialRun.out.parse({ trialRun: null, asyncTaskId });
    } catch (e) {
      if (e instanceof TrialRunSkillError) {
        this.log("skill trial run submit failed", { versionId, detail: e.code });
        throw new ServiceUnavailableException({ reasonCode: e.code });
      }
      throw e;
    }
  }

  /**
   * 轮询读。
   *
   * ⚠ 读不到 → **裸 404，没有 body**。不存在 / 别人的 / 别的组织的三者在这里
   *   刻意不可区分：区分它们就是一个存在性预言机（同 `agent-run.controller.ts`）。
   */
  @Get(C.operations.getTrialRun.path)
  async getTrialRun(
    @CurrentPrincipal() principal: Principal,
    @Param("trialRunId") trialRunId: string,
  ) {
    assertPrincipal(principal);
    const actor = { orgId: toOrgId(principal.orgId), userId: principal.userId };
    const row = await readTrialRun(
      { store: this.store },
      { orgId: actor.orgId, actorId: actor.userId, trialRunId },
    );
    if (row === null || !await mayReadKnowledgeCaptureTrial({
      sources: this.projectSources,
      artifacts: this.knowledgeCaptureArtifacts,
      policy: this.syntheticTrialProject,
      now: () => new Date(),
      readPinnedSkills: (org, ids) => this.runs.readPinnedSkills(org, ids),
    }, actor, row)) throw new NotFoundException();
    if (row.status === "succeeded" && requestsS069SourceTrial(row.sampleInput)) {
      const [pinned, ...extra] = await this.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      const draft = pinned && !extra.length && await readCurrentW032TrialDraft({
        policy: this.syntheticTrialProject, sources: this.projectSources, objects: this.objects,
      }, actor, row, pinned);
      if (!draft) throw new NotFoundException();
      return C.operations.getTrialRun.out.parse(toResponse({ ...row, output: JSON.stringify(projectRoadmapDependencyReview(draft), null, 2) }));
    }
    if (requestsAuditJournalControlDraft(row)) {
      const [pin, ...extra] = await this.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      const draft = pin && !extra.length && await readSavedAuditJournalControlDraft(
        this.syntheticTrialProject, this.projectSources, this.objects, actor, row, pin,
      );
      if (!draft) throw new NotFoundException();
      return C.operations.getTrialRun.out.parse(toResponse({ ...row, output: JSON.stringify(draft, null, 2) }));
    }
    if (requestsCurrentFourEvidenceDraft(row)) {
      const [pinned, ...extra] = await this.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      const draft = pinned && !extra.length && await readCurrentAuditEvidenceDraft(
        { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
        actor, row, pinned,
      );
      if (!draft) throw new NotFoundException();
      return C.operations.getTrialRun.out.parse(toResponse({ ...row, output: JSON.stringify(draft, null, 2) }));
    }
    if (requestsFourControlMonthEndDraft(row)) {
      const [pinned, ...extra] = await this.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      const draft = pinned && !extra.length && await readSavedMonthEndCloseDraft(
        { sources: this.projectSources, store: this.store, runs: this.runs, objects: this.objects },
        this.syntheticTrialProject, actor, row, pinned,
      );
      if (!draft) throw new NotFoundException();
      return C.operations.getTrialRun.out.parse(toResponse({ ...row, output: JSON.stringify(draft, null, 2) }));
    }
    const readSourceBoundDraft = row.artifacts.some(artifact => artifact.name === PILOT_PRIORITY_DRAFT) ? readSavedPilotPriorityDraft
      : requestsDashboardVisualizationTrial(row.sampleInput) ? readSavedDashboardVisualizationDraft
      : requestsDataProfileTrial(row.sampleInput) ? readSavedDataProfileDraft
      : requestsWorkItemDeadlineTrial(row.sampleInput) ? readSavedWorkItemDeadlineDraft : null;
    if (row.status === "succeeded" && readSourceBoundDraft) {
      const [pinned, ...extra] = await this.runs.readPinnedSkills(actor.orgId, [row.versionId]);
      const result = pinned && !extra.length && await readSourceBoundDraft({
        policy: this.syntheticTrialProject, reader: this.projectSources, objects: this.objects,
      }, actor, row, pinned);
      if (!result) throw new NotFoundException();
      return C.operations.getTrialRun.out.parse(toResponse({ ...row, output: JSON.stringify(result, null, 2) }));
    }
    return C.operations.getTrialRun.out.parse(toResponse(row));
  }
}

/**
 * 行 → 契约响应。
 *
 * ⚠ `trialRun` 与 `failure` **互斥**：成功才有前者，失败才有后者，非终态两者皆 null。
 *   不做「失败时也回一个字段全空的 trialRun」——那会让调用方无法用"有没有 trialRun"
 *   判断成败，只能去猜字段。
 */
function toResponse(row: TrialRunRow) {
  if (row.status === "succeeded") {
    return {
      trialRunId: row.id,
      status: row.status,
      trialRun: {
        trialRunId: row.id,
        versionId: row.versionId,
        input: row.sampleInput,
        output: row.output ?? "",
        durationMs: row.durationMs ?? 0,
        tokens: row.tokens ?? 0,
        hitDataScope: [],
        artifacts: row.artifacts,
        attempts: row.attempts,
      },
      failure: null,
    };
  }
  if (row.status === "failed") {
    return {
      trialRunId: row.id,
      status: row.status,
      trialRun: null,
      failure: {
        code: row.failureCode ?? "DEPENDENCY_UNAVAILABLE",
        // ⚠ 原文，不加工（#660）。前端要友好文案自己按 code 渲染，
        //   但**必须**同时能看到这段真实 stderr。
        stderr: row.failureStderr ?? "",
        attempts: row.attempts,
      },
    };
  }
  return { trialRunId: row.id, status: row.status, trialRun: null, failure: null };
}
