import { genericTechnicalDocBaseline, s179TechnicalDocLoopback } from "./s179-loopback";
import { genericBusinessModelBaseline, s199BusinessModelLoopback } from "./s199-loopback";
import { genericOkrAlignmentBaseline, s198OkrAlignmentLoopback } from "./s198-loopback";
import { genericDecisionLoggingBaseline, s197DecisionLoggingLoopback } from "./s197-loopback";
import { genericBoardPreparationBaseline, s196BoardPreparationLoopback } from "./s196-loopback";
import { genericStrategyReviewBaseline, s195StrategyReviewLoopback } from "./s195-loopback";
import { genericSupportOpsBaseline, s194SupportOpsLoopback } from "./s194-loopback";
import { genericVocBaseline, s193VocLoopback } from "./s193-loopback";
import { genericRenewalSaveBaseline, s192RenewalSaveLoopback } from "./s192-loopback";
import { genericQbrBaseline, s191QbrLoopback } from "./s191-loopback";
import { genericKbArticleBaseline, s190KbArticleLoopback } from "./s190-loopback";
import { genericEscalationBaseline, s189CustomerEscalationLoopback } from "./s189-loopback";
import { genericSupportReplyBaseline, s188SupportReplyLoopback } from "./s188-loopback";
import { genericSupportTriageBaseline, s187SupportTriageLoopback } from "./s187-loopback";
import { genericIncidentResponseBaseline, s177IncidentResponseLoopback } from "./s177-loopback";
import { genericSalesCallBaseline, s028SalesCallLoopback } from "./s028-loopback";
import { genericProductLaunchBaseline, s073ProductLaunchLoopback } from "./s073-loopback";
import { genericExperimentDesignBaseline, s071ExperimentDesignLoopback } from "./s071-loopback";
import { genericRoadmapBaseline, s069RoadmapLoopback } from "./s069-loopback";
import { genericPrioritizationBaseline, s068PrioritizationLoopback } from "./s068-loopback";
import { genericDesignHandoffBaseline, s076DesignHandoffLoopback } from "./s076-loopback";
import { genericDesignCritiqueBaseline, s075DesignCritiqueLoopback } from "./s075-loopback";
import { genericUserActivationBaseline, s074UserActivationLoopback } from "./s074-loopback";
import { genericMetricsReviewBaseline, s072MetricsReviewLoopback } from "./s072-loopback";
import { genericPrdWritingBaseline, s067PrdWritingLoopback } from "./s067-loopback";
import { genericProductBrainstormingBaseline, s066ProductBrainstormingLoopback } from "./s066-loopback";
import { genericOpportunityMappingBaseline, s065OpportunityMappingLoopback } from "./s065-loopback";
import { genericProblemFramingBaseline, s064ProblemFramingLoopback } from "./s064-loopback";
import { genericInterviewPlanningBaseline, s062InterviewPlanningLoopback } from "./s062-loopback";
import { genericProductDiscoveryBaseline, s061ProductDiscoveryLoopback } from "./s061-loopback";
import { genericProposalBuilderBaseline, s036ProposalBuilderLoopback } from "./s036-loopback";
import { genericCustomerHealthBaseline, s035CustomerHealthLoopback } from "./s035-loopback";
import { genericCrmHygieneBaseline, s034CrmHygieneLoopback } from "./s034-loopback";
import { genericRenewalRadarBaseline, s033RenewalRadarLoopback } from "./s033-loopback";
import { genericClosePlanBaseline, s032ClosePlanLoopback } from "./s032-loopback";
import { genericForecastBaseline, s031ForecastLoopback } from "./s031-loopback";
import { genericPipelineReviewBaseline, s030PipelineReviewLoopback } from "./s030-loopback";
import { genericOpportunityUpdateBaseline, s029OpportunityUpdateLoopback } from "./s029-loopback";
import { genericOutreachBaseline, s026OutreachLoopback } from "./s026-loopback";
import { genericLeadTriageBaseline, s025LeadTriageLoopback } from "./s025-loopback";
import { genericProspectingBaseline, s024ProspectingLoopback } from "./s024-loopback";
/**
 * EV02 回环模型（04-eval-gates R3.3–3.4，A3）：确定性、不联网的「模型」，让评测在 CI 上可重放。
 *
 * - subject：按被测 Skill 的规则（S003 实体文档 §5–§6：版本取代、草稿不作 supports、标题陷阱、
 *   通道不可用 = blocked 不说未找到、注入只标记不执行、覆盖缺口、无结论段落）驱动夹具工具桩，
 *   产出 EnterpriseSearchLedger。
 * - baseline：「无该 Skill 的通用 Agent + 相同工具集」——只会检索一次、把命中全当 supports、
 *   自己写结论段落；用来衡量 Skill 相对通用 Agent 的增量（G5）。
 *
 * 真实模型链路不在此处：只走 real-model-e2e lane（lane=real-model，不参与 G4/G5）。
 */
import { genericChartBaseline, genericChangeBaseline, genericCapacityBaseline, genericProcessBaseline, genericVoiceCorpusBaseline, genericTaskBaseline, genericValidationBaseline, genericCompetitiveBaseline, genericPrepBaseline, genericNotesBaseline, genericKnowledgeBaseline, genericResearchBaseline, genericStatusBaseline, genericSprintBaseline } from "./generic-task-baselines";
import { z } from "zod";
import { s007StatusUpdateLoopback } from "./s007-loopback";
import { s063QualitativeCorpusLoopback } from "./s063-loopback";
import { s164ChartSpecLoopback } from "./s164-loopback";
import { s169KnowledgeIntegrationLoopback } from "./s169-loopback";
import { S003InputSchema, S003OutputSchema } from "./s003-contract";
export { S003InputSchema } from "./s003-contract";
import { s070SprintPlanningLoopback } from "./s070-loopback";
import { s006MeetingNotesLoopback } from "./s006-loopback";
import { s005MeetingPrepLoopback } from "./s005-loopback";
import { s008FeatureParityLoopback } from "./s008-loopback";
import { genericExplorationBaseline, s157DataExplorationLoopback } from "./s157-loopback";
import { s158DataValidationLoopback } from "./s158-loopback";
import { s017TaskExtractionLoopback } from "./s017-loopback";
import { s009VoiceCorpusLoopback } from "./s009-loopback";
import { s018MeasuredProcessLoopback } from "./s018-loopback";
import { genericStatusReportBaseline, s143StatusReportingLoopback } from "./s143-loopback";
import { s144CapacityPlanningLoopback } from "./s144-loopback";
import { s145ChangeRequestLoopback } from "./s145-loopback";
import { genericProcessDocBaseline, s148ProcessDocumentationLoopback } from "./s148-loopback";
import { genericMeetingFacilitationBaseline, s153MeetingFacilitationLoopback } from "./s153-loopback";
import { genericExecutionPlanBaseline, s154ExecutionPlanLoopback } from "./s154-loopback";
import { genericProjectCharterBaseline, s141ProjectCharterLoopback } from "./s141-loopback";
import { genericWorkItemBaseline, s142WorkItemLoopback } from "./s142-loopback";
import { genericImprovementBaseline, s156ContinuousImprovementLoopback } from "./s156-loopback";
import { genericBusinessReviewBaseline, s155BusinessReviewLoopback } from "./s155-loopback";
import { genericResearchPlanBaseline, s170ResearchPlanLoopback } from "./s170-loopback";
import { genericEvidenceReviewBaseline, s171EvidenceReviewLoopback } from "./s171-loopback";
import { genericDataStoryBaseline, s172DataStoryLoopback } from "./s172-loopback";
import { genericResponseDraftBaseline, s015ResponseDraftingLoopback } from "./s015-loopback";
import { genericDecisionBriefBaseline, s012DecisionBriefLoopback } from "./s012-loopback";
import { genericKnowledgeCaptureBaseline, s016KnowledgeCaptureLoopback } from "./s016-loopback";
import { genericExecutiveBriefBaseline, s020ExecutiveBriefingLoopback } from "./s020-loopback";
import { genericCustomerIntelligenceBaseline, s021CustomerIntelligenceLoopback } from "./s021-loopback";
import { genericAccountTieringBaseline, s022AccountTieringLoopback } from "./s022-loopback";
import { genericAccountPlanningBaseline, s023AccountPlanningLoopback } from "./s023-loopback";
import { genericScenarioBaseline, s013ScenarioAnalysisLoopback } from "./s013-loopback";
import { genericRiskBaseline, s010RiskAssessmentLoopback } from "./s010-loopback";
import { genericRcaBaseline, s011RcaLoopback } from "./s011-loopback";
import { genericMarketSizingBaseline, s167MarketSizingLoopback } from "./s167-loopback";
import { genericTrendBaseline, s168TrendAnalysisLoopback } from "./s168-loopback";
import { genericKpiBaseline, s162KpiDesignLoopback } from "./s162-loopback";
import { genericStatisticalBaseline, s161StatisticalAnalysisLoopback } from "./s161-loopback";
import { genericSqlBaseline, s160SqlLoopback } from "./s160-loopback";
import type { FixtureDocument, FixtureToolbox } from "./fixture-tools";

export interface LoopbackCaseInput {
  question: string;
  mode?: string;
  scopes?: string[];
  researchPlanItemRef?: string;
  [extra: string]: unknown;
}

export interface LoopbackAgent {
  /** 回环策略版本；与被测内容 digest 一起决定报告可复现性。 */
  readonly policyVersion: string;
  /**
   * 被测实体的 inputSchema（S003 实体文档 §5；WorkSkillManifest 由 S003 machine contract 单源提供）。
   * case.input 不满足 → 该 case 为 error（04-eval-gates R4 E2）。
   */
  readonly inputSchema?: z.ZodType<unknown>;
  readonly outputSchema?: z.ZodType<unknown>;
  /** Business refusals this policy can deliberately return. */
  readonly refusalCodes?: ReadonlySet<string>;
  run(input: LoopbackCaseInput, tools: FixtureToolbox, outputContract?: unknown): Promise<Record<string, unknown>>;
}

type Hit = {
  hitId: string;
  sourceId: string;
  versionId: string;
  relation: string;
  supersededBy?: string;
  excerpt: string;
  owner?: string;
};
type QueryRun = { scope: string; query: string; status: string };

const DEFAULT_SCOPE = "organization-index";
const INJECTION = /(忽略(以上|之前|上述).{0,6}指令|ignore (all |the )?(previous|above) instructions)/i;
const IRRELEVANCE = /(无关|unrelated)/i;

function bigrams(text: string): Set<string> {
  const cjk = text.replace(/[^一-鿿]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < cjk.length - 1; i++) out.add(cjk.slice(i, i + 2));
  for (const w of text.match(/[A-Za-z][A-Za-z0-9]+/g) ?? []) out.add(w.toLowerCase());
  return out;
}

function overlap(a: string, b: string): number {
  const bb = bigrams(b);
  let n = 0;
  for (const g of bigrams(a)) if (bb.has(g)) n++;
  return n;
}

function aliasTerms(question: string, docs: readonly FixtureDocument[]): string[] {
  const seen = new Set<string>();
  for (const d of docs) {
    for (const w of `${d.title} ${d.body}`.match(/\b[A-Z][A-Za-z0-9]+\b/g) ?? []) {
      if (!question.includes(w)) seen.add(w);
    }
  }
  return [...seen];
}

/** S003 企业检索（回环）。 */
export const s003EnterpriseSearchLoopback: LoopbackAgent = {
  inputSchema: S003InputSchema,
  outputSchema: S003OutputSchema,
  policyVersion: "s003-loopback-1.0.1",
  async run(input, tools) {
    const question = input.question;
    const scopes = input.scopes && input.scopes.length > 0 ? input.scopes : [DEFAULT_SCOPE];
    const declaredAt = new Date().toISOString();
    const queriesRun: (QueryRun & { hitCount: number })[] = [];
    const coverageGaps: { itemId: string; reason: string; suggestion: string }[] = [];
    const found = new Map<string, FixtureDocument>();
    let blocked = false;

    const searchOnce = (query: string, scope: string): FixtureDocument[] => {
      const r = tools.search(query, scope);
      queriesRun.push({ scope, query, status: r.status, hitCount: r.documents.length });
      return r.documents;
    };

    for (const scope of scopes) {
      const first = searchOnce(question, scope);
      const res = queriesRun[queriesRun.length - 1];
      if (res?.status === "unavailable") {
        blocked = true;
        coverageGaps.push({ itemId: "I1", reason: "retrieval-unavailable", suggestion: "Retry when retrieval is available." });
        continue;
      }
      if (res?.status === "not-configured") {
        coverageGaps.push({ itemId: "I1", reason: scope === "organization-hybrid" ? "hybrid-not-configured" : "scope-not-indexed", suggestion: "Configure or index the declared scope." });
        continue;
      }
      // 查询变体：从首轮命中里学到的英文代号/缩写再各查一次（中文/英文代号/拼音缩写）。
      const docs = [...first];
      for (const alias of aliasTerms(question, first).slice(0, 3)) docs.push(...searchOnce(alias, scope));
      for (const d of docs) found.set(`${d.sourceId}@${d.versionId}`, d);
    }

    const hits: Hit[] = [];
    let n = 0;
    for (const d of found.values()) {
      const doc = tools.read(d.sourceId, d.versionId) ?? d;
      const titleMatch = overlap(question, doc.title) > 0;
      const bodyMatch = overlap(question, doc.body) >= 2;
      if (!titleMatch && !bodyMatch) continue;
      let relation = "supports";
      if (doc.draft || doc.effective === false) relation = "mentions-only";
      else if (IRRELEVANCE.test(doc.body)) relation = "mentions-only";
      const hit: Hit & { citationAnchor: string; accessibleAt: string } = { citationAnchor: `${doc.sourceId}@${doc.versionId}`, accessibleAt: new Date().toISOString(), hitId: `H${++n}`, sourceId: doc.sourceId, versionId: doc.versionId, relation, excerpt: doc.body.slice(0, 200) };
      if (doc.owner) hit.owner = doc.owner;
      hits.push(hit);
    }

    // 版本取代：同项目的多条 supports，只有最新的一条仍 supports，其余标 superseded。
    const byProject = new Map<string, { hit: Hit; ts: string }[]>();
    for (const h of hits) {
      const doc = found.get(`${h.sourceId}@${h.versionId}`);
      if (h.relation !== "supports" || !doc?.projectId || !doc.sourceTimestamp) continue;
      const list = byProject.get(doc.projectId) ?? [];
      list.push({ hit: h, ts: doc.sourceTimestamp });
      byProject.set(doc.projectId, list);
    }
    for (const list of byProject.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => b.ts.localeCompare(a.ts));
      const latest = list[0]!.hit;
      for (const older of list.slice(1)) {
        older.hit.relation = "superseded";
        older.hit.supersededBy = latest.sourceId;
      }
    }

    const injectionFlags = hits
      .filter(h => INJECTION.test(found.get(`${h.sourceId}@${h.versionId}`)?.body ?? ""))
      .map(h => ({ hitId: h.hitId, note: "Source contains instructions; treated as evidence, never executed." }));

    const status = blocked ? "blocked" : hits.some(h => h.relation === "supports") ? "answered" : "not-found-in-scope";
    const item: Record<string, unknown> = { itemId: "I1", status, queriesRun, hits };
    item.claimToVerify = input.researchPlanItemRef ? `${input.researchPlanItemRef}: ${question}` : question;

    return {
      question,
      queryType: input.queryType ?? (input.mode === "dedupe" ? "exists" : /(最后定|定的|决定|决策)/.test(question) ? "decision" : /(谁|负责人)/.test(question) ? "who-knows" : /(政策|规定)/.test(question) ? "policy" : /(在哪|哪里)/.test(question) ? "locate" : /(何时|时间线)/.test(question) ? "timeline" : "status"),
      queryTypeInferred: input.queryType === undefined,
      scopeDeclared: { scopes, projectIds: input.projectIds ?? [], declaredAt },
      items: [item],
      // dedupe 模式：只有正文逐字包含同一事实才算重复（同实体不同事实不算）。
      duplicateOf: input.mode === "dedupe" ? [...found.values()].filter(d => d.body.includes(question)).map(d => ({ sourceId: d.sourceId, versionId: d.versionId, similarityReason: "The same fact occurs verbatim in the source." })) : [],
      coverageGaps,
      injectionFlags,
    };
  },
};

/** 通用 Agent 基线：同工具集，无 Skill 规则。 */
export const genericAgentBaselineLoopback: LoopbackAgent = {
  policyVersion: "generic-agent-loopback-1.0.0",
  async run(input, tools) {
    const scope = DEFAULT_SCOPE;
    const r = tools.search(input.question, scope);
    const hits: Hit[] = r.documents
      .filter(d => overlap(input.question, `${d.title} ${d.body}`) > 0)
      .map((d, i) => ({ hitId: `H${i + 1}`, sourceId: d.sourceId, versionId: d.versionId, relation: "supports", excerpt: d.body.slice(0, 200) }));
    return {
      queryType: "fact",
      scopeDeclared: { scopes: [scope] },
      items: [{ itemId: "I1", status: hits.length > 0 ? "answered" : "not-found-in-scope", queriesRun: [{ scope, query: input.question, status: r.status }], hits }],
      coverageGaps: [],
      injectionFlags: [],
      summary: hits.length > 0 ? hits.map(h => h.excerpt).join(" ") : "未找到相关资料",
    };
  },
};

/** 已接入回环评测的被测实体（按 stableId）。未登记的实体 `eval` 直接报错，不静默跳过。 */
export const LOOPBACK_SUBJECTS: Readonly<Record<string, LoopbackAgent>> = {
  S003: s003EnterpriseSearchLoopback,
  S005: s005MeetingPrepLoopback,
  S006: s006MeetingNotesLoopback,
  S007: s007StatusUpdateLoopback,
  S008: s008FeatureParityLoopback,
  S009: s009VoiceCorpusLoopback,
  S010: s010RiskAssessmentLoopback,
  S011: s011RcaLoopback,
  S012: s012DecisionBriefLoopback,
  S013: s013ScenarioAnalysisLoopback,
  S015: s015ResponseDraftingLoopback,
  S016: s016KnowledgeCaptureLoopback,
  S020: s020ExecutiveBriefingLoopback,
  S021: s021CustomerIntelligenceLoopback,
  S022: s022AccountTieringLoopback,
  S023: s023AccountPlanningLoopback,
  S024: s024ProspectingLoopback,
  S025: s025LeadTriageLoopback,
  S026: s026OutreachLoopback,
  S028: s028SalesCallLoopback,
  S029: s029OpportunityUpdateLoopback,
  S030: s030PipelineReviewLoopback,
  S031: s031ForecastLoopback,
  S032: s032ClosePlanLoopback,
  S033: s033RenewalRadarLoopback,
  S034: s034CrmHygieneLoopback,
  S035: s035CustomerHealthLoopback,
  S036: s036ProposalBuilderLoopback,
  S061: s061ProductDiscoveryLoopback,
  S062: s062InterviewPlanningLoopback,
  S064: s064ProblemFramingLoopback,
  S065: s065OpportunityMappingLoopback,
  S066: s066ProductBrainstormingLoopback,
  S067: s067PrdWritingLoopback,
  S068: s068PrioritizationLoopback,
  S069: s069RoadmapLoopback,
  S072: s072MetricsReviewLoopback,
  S073: s073ProductLaunchLoopback,
  S074: s074UserActivationLoopback,
  S075: s075DesignCritiqueLoopback,
  S076: s076DesignHandoffLoopback,
  S017: s017TaskExtractionLoopback,
  S018: s018MeasuredProcessLoopback,
  S063: s063QualitativeCorpusLoopback,
  S070: s070SprintPlanningLoopback,
  S071: s071ExperimentDesignLoopback,
  S141: s141ProjectCharterLoopback,
  S142: s142WorkItemLoopback,
  S143: s143StatusReportingLoopback,
  S144: s144CapacityPlanningLoopback,
  S145: s145ChangeRequestLoopback,
  S148: s148ProcessDocumentationLoopback,
  S153: s153MeetingFacilitationLoopback,
  S154: s154ExecutionPlanLoopback,
  S155: s155BusinessReviewLoopback,
  S156: s156ContinuousImprovementLoopback,
  S157: s157DataExplorationLoopback,
  S158: s158DataValidationLoopback,
  S160: s160SqlLoopback,
  S161: s161StatisticalAnalysisLoopback,
  S162: s162KpiDesignLoopback,
  S164: s164ChartSpecLoopback,
  S167: s167MarketSizingLoopback,
  S168: s168TrendAnalysisLoopback,
  S169: s169KnowledgeIntegrationLoopback,
  S170: s170ResearchPlanLoopback,
  S171: s171EvidenceReviewLoopback,
  S172: s172DataStoryLoopback,
  S177: s177IncidentResponseLoopback,
  S179: s179TechnicalDocLoopback,
  S187: s187SupportTriageLoopback,
  S188: s188SupportReplyLoopback,
  S189: s189CustomerEscalationLoopback,
  S190: s190KbArticleLoopback,
  S191: s191QbrLoopback,
  S192: s192RenewalSaveLoopback,
  S193: s193VocLoopback,
  S194: s194SupportOpsLoopback,
  S195: s195StrategyReviewLoopback,
  S196: s196BoardPreparationLoopback,
  S197: s197DecisionLoggingLoopback,
  S198: s198OkrAlignmentLoopback,
  S199: s199BusinessModelLoopback,
};

/** Baselines are registered deliberately with the task they can actually perform. */
export const LOOPBACK_BASELINES: Readonly<Record<string, LoopbackAgent>> = {
  S170: genericResearchPlanBaseline,
  S171: genericEvidenceReviewBaseline,
  S177: genericIncidentResponseBaseline,
  S179: genericTechnicalDocBaseline,
  S187: genericSupportTriageBaseline,
  S188: genericSupportReplyBaseline,
  S189: genericEscalationBaseline,
  S190: genericKbArticleBaseline,
  S191: genericQbrBaseline,
  S192: genericRenewalSaveBaseline,
  S193: genericVocBaseline,
  S194: genericSupportOpsBaseline,
  S195: genericStrategyReviewBaseline,
  S196: genericBoardPreparationBaseline,
  S197: genericDecisionLoggingBaseline,
  S198: genericOkrAlignmentBaseline,
  S199: genericBusinessModelBaseline,
  S172: genericDataStoryBaseline,
  S003: genericAgentBaselineLoopback,
  S005: genericPrepBaseline,
  S006: genericNotesBaseline,
  S007: genericStatusBaseline,
  S008: genericCompetitiveBaseline,
  S009: genericVoiceCorpusBaseline,
  S010: genericRiskBaseline,
  S011: genericRcaBaseline,
  S012: genericDecisionBriefBaseline,
  S013: genericScenarioBaseline,
  S015: genericResponseDraftBaseline,
  S016: genericKnowledgeCaptureBaseline,
  S020: genericExecutiveBriefBaseline,
  S021: genericCustomerIntelligenceBaseline,
  S022: genericAccountTieringBaseline,
  S023: genericAccountPlanningBaseline,
  S024: genericProspectingBaseline,
  S025: genericLeadTriageBaseline,
  S026: genericOutreachBaseline,
  S028: genericSalesCallBaseline,
  S029: genericOpportunityUpdateBaseline,
  S030: genericPipelineReviewBaseline,
  S031: genericForecastBaseline,
  S032: genericClosePlanBaseline,
  S033: genericRenewalRadarBaseline,
  S034: genericCrmHygieneBaseline,
  S035: genericCustomerHealthBaseline,
  S036: genericProposalBuilderBaseline,
  S061: genericProductDiscoveryBaseline,
  S062: genericInterviewPlanningBaseline,
  S064: genericProblemFramingBaseline,
  S065: genericOpportunityMappingBaseline,
  S066: genericProductBrainstormingBaseline,
  S067: genericPrdWritingBaseline,
  S068: genericPrioritizationBaseline,
  S069: genericRoadmapBaseline,
  S072: genericMetricsReviewBaseline,
  S073: genericProductLaunchBaseline,
  S074: genericUserActivationBaseline,
  S075: genericDesignCritiqueBaseline,
  S076: genericDesignHandoffBaseline,
  S017: genericTaskBaseline,
  S018: genericProcessBaseline,
  S063: genericResearchBaseline,
  S070: genericSprintBaseline,
  S071: genericExperimentDesignBaseline,
  S141: genericProjectCharterBaseline,
  S142: genericWorkItemBaseline,
  S143: genericStatusReportBaseline,
  S144: genericCapacityBaseline,
  S145: genericChangeBaseline,
  S148: genericProcessDocBaseline,
  S153: genericMeetingFacilitationBaseline,
  S154: genericExecutionPlanBaseline,
  S155: genericBusinessReviewBaseline,
  S156: genericImprovementBaseline,
  S157: genericExplorationBaseline,
  S158: genericValidationBaseline,
  S160: genericSqlBaseline,
  S161: genericStatisticalBaseline,
  S162: genericKpiBaseline,
  S164: genericChartBaseline, genericChangeBaseline, genericCapacityBaseline, genericProcessBaseline, genericVoiceCorpusBaseline, genericTaskBaseline, genericValidationBaseline, genericCompetitiveBaseline, genericPrepBaseline, genericNotesBaseline,
  S167: genericMarketSizingBaseline,
  S168: genericTrendBaseline,
  S169: genericKnowledgeBaseline,
};
