/** Research, interview, survey, recording, template, and design-workbench providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { creditUsageMeter } from "../infrastructure/billing/credit-usage-meter";
import { creditModelGateway } from "../infrastructure/billing/credit-model-gateway";
import { INTERVIEW_CUSTOM_EXPERT_LIBRARY } from "../application/interview/custom-expert-library";
import { PgCustomExpertLibrary } from "../infrastructure/interview/pg-custom-expert-library";
import { NATIVE_AI_QUOTA_RUNTIME_WIRING } from "../infrastructure/agent-run/ai-runtime-wiring";
import { type NativeQuotaWiring } from "../infrastructure/agent-run/native-quota-wiring";
import { SurveyUploadCapabilityGuard } from "../interface/controllers/survey-attachment.controller";
import { PgSurveyAttachmentRepository } from "../infrastructure/survey/pg-survey-attachment-repository";
import { SURVEY_ATTACHMENT_SERVICE, SurveyAttachmentService } from "../application/survey/survey-attachment-service";
import { PHYSICAL_PURGE_PORT, type PhysicalPurgePort } from "../application/files/physical-delete-ports";
import { SURVEY_TEMPLATE_REPOSITORY } from "../application/survey/survey-template-service";
import { SURVEY_MARKDOWN_GENERATOR, generateSurveyMarkdownProposal } from "../application/survey/generate-markdown-proposal";
import { SURVEY_REPOSITORY } from "../application/survey/survey-service";
import { PgSurveyRepository } from "../infrastructure/survey/pg-survey-repository";
import { ModelGuidedResearchCheckpointGenerator } from "../application/research/model-guided-checkpoint-generator";
import { GUIDED_RUNTIME_STORE, GUIDED_SEARCH_PORT, GUIDED_RUNTIME_SERVICE, type GuidedRuntimeStore, type GuidedSearchPort } from "../application/research/guided-runtime-ports";
import { GuidedRuntimeService } from "../application/research/guided-runtime-service";
import { PgGuidedRuntimeStore } from "../infrastructure/research/pg-guided-runtime-store";
import { PgGuidedInternalSourceAccess } from "../infrastructure/research/pg-guided-internal-source-access";
import { createGuidedResearchSearch } from "../infrastructure/research/firecrawl-local-reader";
import { DATABASE_PORT } from "../application/ports/database.port";
import { appConfig } from "../infrastructure/db/pg-config";
import { DEBUG_TRACE_PORT, type DebugTracePort } from "../application/ports/debug-trace.port";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../application/identity/ports";
import { PgIdentityRepository } from "../infrastructure/identity/pg-identity-repository";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import { SKILL_STARTER_PACK_SOURCE } from "../application/skill-import/ports";
import { ID_FACTORY, type IdFactory } from "../application/artifact/ports";
import { UuidIdFactory } from "../infrastructure/artifact/uuid-id-factory";
import { PROVENANCE_WRITER, type ProvenanceReader, type ProvenanceWriter } from "../application/provenance/ports";
import type { DatabasePort } from "../application/ports/database.port";
import { INTERVIEW_SCOPE_REPOSITORY } from "../application/interview/ports";
import { INTERVIEW_ATTACHMENT_REPOSITORY } from "../application/interview/attachment-ports";
import { PgInterviewScopeRepository } from "../infrastructure/interview/pg-interview-scope-repository";
import { PgInterviewAttachmentRepository } from "../infrastructure/interview/pg-interview-attachment-repository";
import { INTERVIEW_MARKDOWN_ATTACHMENTS } from "../application/interview/interview-markdown-attachment.port";
import { PgInterviewMarkdownAttachmentRepository } from "../infrastructure/interview/pg-interview-markdown-attachment-repository";
import { INTERVIEW_MARKDOWN_REPORT_REVIEW_REPOSITORY } from "../application/interview/interview-markdown-report-review.port";
import { PgInterviewMarkdownReportReviewRepository } from "../infrastructure/interview/pg-interview-markdown-report-review-repository";
import { EXPERT_AVATAR_PREFERENCE_REPOSITORY } from "../application/interview/expert-avatar-preference.port";
import { PgExpertAvatarPreferenceRepository } from "../infrastructure/interview/pg-expert-avatar-preference-repository";
import { CANDIDATE_INSIGHT_GENERATOR, CONSENT_DECLINE_READER, INSIGHT_CANDIDATE_STORE, INSIGHT_CONTEXT_API, INSIGHT_REPOSITORY, QUOTE_REPOSITORY, SEGMENT_READER } from "../application/interview/insight-ports";
import { PgInterviewQuoteRepository } from "../infrastructure/interview/pg-interview-quote-repository";
import { PgInterviewInsightRepository } from "../infrastructure/interview/pg-interview-insight-repository";
import { PgSegmentReader } from "../infrastructure/interview/pg-segment-reader";
import { PgConsentDeclineReader } from "../infrastructure/interview/pg-consent-decline-reader";
import { ContextApiInsightMaterialReader } from "../infrastructure/interview/context-api-insight-material-reader";
import { InMemoryInsightCandidateStore } from "../infrastructure/interview/in-memory-insight-candidate-store";
import { HeuristicCandidateInsightGenerator } from "../infrastructure/interview/heuristic-candidate-insight-generator";
import { GUIDED_RESEARCH_SESSION_REPOSITORY } from "../application/research/guided-session-ports";
import { GUIDED_RESEARCH_WORKFLOW_SERVICE, GuidedResearchWorkflowService } from "../application/research/guided-workflow-service";
import { GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY, type GuidedResearchNodeReceiptRepository } from "../application/research/guided-workflow-receipt-ports";
import { PgGuidedResearchWorkflowReceipts } from "../infrastructure/research/pg-guided-research-workflow-receipts";
import { createWorkflowCheckpointerFactory } from "../infrastructure/workflow/workflow-checkpointer-factory";
import { GUIDED_RESEARCH_GRAPH_REF } from "../application/research/guided-research-workflow-graph";
import { GUIDED_RESEARCH_DIRECTION_GENERATOR, ModelGuidedResearchDirectionGenerator, type GuidedResearchDirectionGenerator } from "../application/research/guided-direction-generator";
import { GUIDED_RESEARCH_OUTLINE_GENERATOR, ModelGuidedResearchOutlineGenerator, type GuidedResearchOutlineGenerator } from "../application/research/guided-outline-generator";
import { GUIDED_RESEARCH_SKILL, ModelGuidedResearchSkill } from "../application/research/guided-research-skill";
import { PgGuidedResearchSessionRepository } from "../infrastructure/research/pg-guided-research-session-repository";
import { GUIDED_RESEARCH_CHECKPOINT_GENERATOR } from "../domain/research/guided-research-checkpoint-generator";
import { DIGITAL_EXPERT_CONTEXT_API, DIGITAL_INTERVIEW_REPOSITORY } from "../application/interview/digital-interview-ports";
import { DIGITAL_INTERVIEW_EFFECTS, type DigitalInterviewEffects } from "../application/interview/workflow/digital-interview-effects.port";
import { DIGITAL_INTERVIEW_RUNTIME } from "../application/interview/workflow/digital-interview-runtime.port";
import { PgDigitalInterviewRepository } from "../infrastructure/interview/pg-digital-interview-repository";
import { STUDIO_REPORT_GENERATOR, StudioReportGenerator } from "../application/interview/generate-studio-report";
import { STUDIO_SIMULATOR, StudioSimulator } from "../application/interview/generate-studio-answer";
import { INTERVIEW_NAME_SUGGESTER, InterviewNameSuggester } from "../application/interview/suggest-interview-names";
import { DIGITAL_INTERVIEW_STUDIO } from "../application/interview/digital-interview-studio";
import { PgDigitalInterviewStudio } from "../infrastructure/interview/pg-digital-interview-studio";
import { PgInterviewMarkdownReader } from "../infrastructure/interview/pg-interview-markdown-reader";
import { INTERVIEW_MARKDOWN_READER } from "../application/interview/read-interview-markdown";
import { generateProfessionalInterviewReport } from "../application/interview/generate-professional-interview-report";
import { loadInterviewReportSkill } from "../infrastructure/skill/interview-report-skill";
import { INTERVIEW_MARKDOWN_GENERATOR, generateInterviewMarkdown, previewVirtualExpertMarkdown } from "../application/interview/generate-interview-markdown";
import { INTERVIEW_MARKDOWN_EXECUTION, type MarkdownExecutionInput } from "../application/interview/interview-markdown-execution.port";
import { executeInterviewMarkdown } from "../application/interview/execute-interview-markdown";
import { PgInterviewMarkdownExecutionStore } from "../infrastructure/interview/pg-interview-markdown-execution-store";
import { PgDigitalInterviewEffects } from "../infrastructure/interview/workflow/pg-digital-interview-effects";
import { readDigitalInterviewModelConfig } from "../infrastructure/interview/workflow/digital-interview-model-config";
import { createDigitalInterviewCheckpointer, LangGraphDigitalInterviewRuntime } from "../infrastructure/interview/workflow/langgraph-digital-interview-runtime";
import { ContextApiDigitalExpertMaterialReader } from "../infrastructure/interview/context-api-digital-expert-material-reader";
import { CONSENT_SNAPSHOT_REPOSITORY, PORTAL_TOKEN_REPOSITORY, SIGNING_TOKEN_REPOSITORY } from "../application/interview/consent-token-ports";
import { PgConsentSnapshotRepository, PgPortalTokenRepository, PgSigningTokenRepository } from "../infrastructure/interview/pg-consent-token-repository";
import { MODEL_CALL_PORT, type ModelCallPort } from "../application/agent-run/ports";
import { ConfiguredModelProvider, readModelProviderConfig } from "../infrastructure/agent-run/configured-model-provider";
import { WORKFLOW_CAPABILITY_GRANT_SERVICE } from "../interface/controllers/workflow-capability-grant.controller";
import { WorkflowCapabilityGrantService } from "../application/workflow/workflow-capability-grants";
import { PgWorkflowCapabilityGrantStore } from "../infrastructure/workflow/pg-effect-capability-authority";
import { SKILL_TRIALRUN_MODEL_ID } from "../interface/controllers/skill-trial-run.controller";
import { readSkillTrialRunModelConfig } from "../infrastructure/skill/trial-run-model-config";
import { DESIGN_PROJECT_REPOSITORY } from "../application/design-workbench/project-ports";
import { PgDesignProjectRepository } from "../infrastructure/design-workbench/pg-design-project-repository";
import { DESIGN_REF_IMAGE_REPOSITORY } from "../application/design-workbench/ref-image-ports";
import { DESIGN_COMMENT_REPOSITORY } from "../application/design-workbench/design-comments";
import { PROJECT_REPOSITORY, type ProjectRepository } from "../application/project/ports";
import { AidtRawUploadGuard } from "../interface/controllers/aidt-raw-files.controller";
import { BLUEPRINT_PERSISTENCE_PORT, type BlueprintPersistencePort } from "../application/templates/blueprint-persistence-ports";
import { PgBlueprintRepository } from "../infrastructure/templates/pg-blueprint-repository";
import { APPLY_BLUEPRINT_REPOSITORY, type ApplyBlueprintRepository } from "../application/templates/apply-blueprint-ports";
import { APPLY_BLUEPRINT_RESOLVER_PORT, type ApplyBlueprintResolverPort } from "../application/templates/apply-blueprint-resolver-ports";
import { COMPUTE_DEVIATIONS_REPOSITORY, type ComputeDeviationsRepository } from "../application/templates/compute-deviations-ports";
import { SUBMIT_CHANGE_REQUEST_REPOSITORY, type SubmitChangeRequestRepository } from "../application/templates/submit-change-request-ports";
import { LIST_PENDING_CHANGES_REPOSITORY, type ListPendingChangesRepository } from "../application/templates/list-pending-changes-ports";
import { PgApplyBlueprintRepository } from "../infrastructure/templates/pg-apply-blueprint-repository";
import { PgApplyBlueprintResolver } from "../infrastructure/templates/pg-apply-blueprint-resolver";
import { PgComputeDeviationsRepository } from "../infrastructure/templates/pg-compute-deviations-repository";
import { PgSubmitChangeRequestRepository } from "../infrastructure/templates/pg-submit-change-request-repository";
import { PgListPendingChangesRepository } from "../infrastructure/templates/pg-list-pending-changes-repository";
import { PROJECT_PREP_REPOSITORY, type ProjectPrepRepository } from "../application/templates/project-prep-ports";
import { PgProjectPrepRepository } from "../infrastructure/templates/pg-project-prep-repository";
import { PROJECT_TOPIC_REPOSITORY, type ProjectTopicRepository } from "../application/templates/save-and-sync-topic-ports";
import { PgProjectTopicRepository } from "../infrastructure/templates/pg-project-topic-repository";
import { GROUPING_REPOSITORY, type GroupingRepository } from "../application/templates/grouping-ports";
import { PgGroupingRepository } from "../infrastructure/templates/pg-grouping-repository";
import { INTERVIEW_SUBJECTS_REPOSITORY, type InterviewSubjectsRepository } from "../application/templates/interview-subjects-ports";
import { PgInterviewSubjectsRepository } from "../infrastructure/templates/pg-interview-subjects-repository";
import { ORCHESTRATION_REPOSITORY_FACTORY, ORG_TEMPLATE_CREATE_PORT, WORKFLOW_TEMPLATE_CATALOG_FACTORY, type OrchestrationRepositoryFactory, type OrgTemplateCreatePort, type WorkflowTemplateCatalogFactory } from "../application/templates/workflow-orchestration-ports";
import { PgOrchestrationRepository, PgOrgTemplateCreateRepository, PgWorkflowTemplateCatalogRepository } from "../infrastructure/templates/pg-workflow-orchestration-repository";
import { RECORDING_ID_GENERATOR, RECORDING_UNIT_OF_WORK, TRANSCRIPTION_POLICY_PROVIDER } from "../application/recording/session-lifecycle-ports";
import { RETENTION_POLICY_REPOSITORY, type RetentionPolicyRepository } from "../application/files/retention-policy-ports";
import { PgRecordingUnitOfWork, UuidRecordingIdGenerator } from "../infrastructure/recording/pg-recording-repository";
import { EnvTranscriptionPolicyProvider } from "../infrastructure/recording/env-transcription-policy";
import { ASR_PROVIDER } from "../application/recording/asr-ports";
import { PgAsrRequestAccounting } from "../infrastructure/auth/pg-asr-request-accounting";
import { ConfiguredRealtimeAsrProvider } from "../infrastructure/recording/configured-realtime-asr-provider";
import pgModule from "pg";
import type { IdGenerator as RecordingIdGenerator } from "../application/recording/ports";
import { PERSONAL_TRANSCRIPTION_REPOSITORY } from "../application/recording/personal-transcription-ports";
import { PgPersonalTranscriptionRepository } from "../infrastructure/recording/pg-personal-transcription-repository";
import { ASR_USAGE_METER, REALTIME_ASR_TICKET_STORE } from "../application/recording/personal-realtime-asr";
import { configuredAsrUsageMeter, PgRealtimeAsrTicketStore } from "../infrastructure/recording/pg-realtime-asr-repository";
import { TRANSCRIPT_SYNTHESIS_MODEL_PORT } from "../application/recording/personal-transcription-synthesis";
import { ConfiguredTranscriptSynthesisModel } from "../infrastructure/recording/configured-transcript-synthesis-model";

export const kernelResearchInterviewProviders: Provider[] = [
  {provide: INTERVIEW_CUSTOM_EXPERT_LIBRARY, useFactory:(db:DatabasePort)=>new PgCustomExpertLibrary(db),inject:[DATABASE_PORT]},
  { provide: EXPERT_AVATAR_PREFERENCE_REPOSITORY, useFactory: (db: DatabasePort) => new PgExpertAvatarPreferenceRepository(db), inject: [DATABASE_PORT] },
  { provide: INTERVIEW_MARKDOWN_REPORT_REVIEW_REPOSITORY, useFactory: (db: DatabasePort) => new PgInterviewMarkdownReportReviewRepository(db), inject: [DATABASE_PORT] },
  { provide: INTERVIEW_MARKDOWN_ATTACHMENTS, useFactory:(db:DatabasePort)=>new PgInterviewMarkdownAttachmentRepository(db),inject:[DATABASE_PORT] },
  { provide: SURVEY_TEMPLATE_REPOSITORY, useExisting: SURVEY_REPOSITORY },
  SurveyUploadCapabilityGuard,
  { provide: SURVEY_ATTACHMENT_SERVICE, inject: [DATABASE_PORT, OBJECT_STORE, PHYSICAL_PURGE_PORT], useFactory: (db: DatabasePort, store: ObjectStore, purge: PhysicalPurgePort) => new SurveyAttachmentService(new PgSurveyAttachmentRepository(db), store, purge) },
  { provide: SURVEY_REPOSITORY, inject: [DATABASE_PORT], useFactory: (db: DatabasePort) => new PgSurveyRepository(db) },
  // Workflow 能力授权管理面：admin 判定 + 同事务审计在 service；store 与执行前重查读同一张表。
    {
      provide: WORKFLOW_CAPABILITY_GRANT_SERVICE,
      useFactory: (db: DatabasePort, identity: IdentityRepository, provenance: ProvenanceWriter & ProvenanceReader) =>
        new WorkflowCapabilityGrantService({
          identity,
          store: new PgWorkflowCapabilityGrantStore(db),
          provenanceWriter: provenance,
          provenanceReader: provenance,
        }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, PROVENANCE_WRITER],
    },
  AidtRawUploadGuard,
  {
      /**
       * 模型 A skill 试跑（`SkillTrialRunController`）要一个 modelId——skill 本身没有
       * `model_provider`/`model_id` 列（那是 agent 才有的字段），trial-run-skill.ts
       * 头注解释了为什么。provider 复用**同一个**已配置的 chat provider（不新开
       * 第二条模型接入面）。modelId 优先读专用的可选部署配置，再复用同一 provider
       * 已显式配置的通用 `KERNEL_MODEL_ID`；两处都为空才表示部署没打开这条能力，
       * `trial-run-skill.ts` 在调用时诚实报 `MODEL_UNAVAILABLE`，
       * 不在这里让整个进程启动失败（那会把「一个能力没配」变成「全组织 API 起不来」）。
       */
      provide: SKILL_TRIALRUN_MODEL_ID,
      useFactory: () => readSkillTrialRunModelConfig(),
    },
  // F80. ⚠ 没有 `INTERVIEW_WRITE_*` 之类的 provider：F80 只建范围与可见性两条读路径，
    // 新建向导是 F84。给一个还不存在的能力留个绑定，
    // 会让下一个接界面的人以为它已经在跑了。
    {
      provide: INTERVIEW_SCOPE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewScopeRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: DIGITAL_INTERVIEW_STUDIO,
      useFactory: (db: DatabasePort) => new PgDigitalInterviewStudio(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: DIGITAL_INTERVIEW_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDigitalInterviewRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: INTERVIEW_MARKDOWN_READER,
      useFactory: (db: DatabasePort) => new PgInterviewMarkdownReader(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SURVEY_MARKDOWN_GENERATOR,
      useFactory:(model:ModelCallPort)=>{
        const provider=readModelProviderConfig().provider;
        const modelId=(process.env.KERNEL_SURVEY_MODEL_ID??process.env.KERNEL_DEFAULT_AGENT_MODEL_ID??process.env.KERNEL_MODEL_ID??'').trim();
        return {generate:(input:Parameters<typeof generateSurveyMarkdownProposal>[1])=>generateSurveyMarkdownProposal({model,provider,modelId},input)};
      },
      inject:[MODEL_CALL_PORT],
    },
  {
      provide: STUDIO_REPORT_GENERATOR,
      useFactory: (
        store: import("../application/interview/digital-interview-studio").DigitalInterviewStudioStore,
        decisions: import("../application/identity/ports").DecisionIdFactory,
        model: ModelCallPort,
      ) => new StudioReportGenerator(store, decisions, model, readDigitalInterviewModelConfig()),
      inject: [DIGITAL_INTERVIEW_STUDIO, DECISION_ID_FACTORY, MODEL_CALL_PORT],
    },
  {
      provide: INTERVIEW_NAME_SUGGESTER,
      useFactory: (
        scope: import("../application/interview/ports").InterviewScopeRepository,
        model: ModelCallPort,
      ) => new InterviewNameSuggester(scope, model, readDigitalInterviewModelConfig()),
      inject: [INTERVIEW_SCOPE_REPOSITORY, MODEL_CALL_PORT],
    },
  {
      provide: STUDIO_SIMULATOR,
      useFactory: (
        store: import("../application/interview/digital-interview-studio").DigitalInterviewStudioStore,
        decisions: import("../application/identity/ports").DecisionIdFactory,
        model: ModelCallPort,
      ) => new StudioSimulator(store, decisions, model, readDigitalInterviewModelConfig()),
      inject: [DIGITAL_INTERVIEW_STUDIO, DECISION_ID_FACTORY, MODEL_CALL_PORT],
    },
  {
      provide: INTERVIEW_MARKDOWN_GENERATOR,
      useFactory: (
        repo: import("../application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("../application/interview/ports").InterviewScopeRepository,
        decisions: import("../application/identity/ports").DecisionIdFactory,
        reader: import("../application/interview/read-interview-markdown").InterviewMarkdownReader,
        model: ModelCallPort,
        debugTrace: import("../application/ports/debug-trace.port").DebugTracePort,
        packs: import("../application/skill-import/ports").SkillStarterPackSource,
      ) => {
        const config = readDigitalInterviewModelConfig();
        const deps = { repo, scope, decisions, reader, model, debugTrace, modelProvider: config.provider, modelId: config.modelId, reportSkill: () => loadInterviewReportSkill(packs) };
        return { generate: (input: import("../application/interview/generate-interview-markdown").GenerateMarkdownInput) =>
          input.step === "report" ? generateProfessionalInterviewReport(deps, input) : generateInterviewMarkdown(deps, input),
          previewVirtualExpert: (input: Parameters<typeof previewVirtualExpertMarkdown>[1]) => previewVirtualExpertMarkdown(deps, input) };
      },
      inject: [DIGITAL_INTERVIEW_REPOSITORY, INTERVIEW_SCOPE_REPOSITORY, DECISION_ID_FACTORY, INTERVIEW_MARKDOWN_READER, MODEL_CALL_PORT, DEBUG_TRACE_PORT, SKILL_STARTER_PACK_SOURCE],
    },
  {
      provide: INTERVIEW_MARKDOWN_EXECUTION,
      useFactory: (
        db: DatabasePort,
        repo: import("../application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("../application/interview/ports").InterviewScopeRepository,
        decisions: import("../application/identity/ports").DecisionIdFactory,
        reader: import("../application/interview/read-interview-markdown").InterviewMarkdownReader,
        model: ModelCallPort,
      ) => {
        const config=readDigitalInterviewModelConfig();
        const store=new PgInterviewMarkdownExecutionStore(db);
        return {execute:(input:MarkdownExecutionInput)=>executeInterviewMarkdown({repo,scope,decisions,reader,store,model,modelProvider:config.provider,modelId:config.modelId},input)};
      },
      inject: [DATABASE_PORT,DIGITAL_INTERVIEW_REPOSITORY,INTERVIEW_SCOPE_REPOSITORY,DECISION_ID_FACTORY,INTERVIEW_MARKDOWN_READER,MODEL_CALL_PORT],
    },
  {
      provide: DIGITAL_INTERVIEW_EFFECTS,
      useFactory: (
        db: DatabasePort,
        ids: import("../application/artifact/ports").IdFactory,
        repo: import("../application/interview/digital-interview-ports").DigitalInterviewRepository,
        model: ModelCallPort,
      ) => {
        const config = readDigitalInterviewModelConfig();
        return new PgDigitalInterviewEffects(db, ids, repo, model, config.provider, config.modelId);
      },
      inject: [DATABASE_PORT, ID_FACTORY, DIGITAL_INTERVIEW_REPOSITORY, MODEL_CALL_PORT],
    },
  {
      provide: DIGITAL_INTERVIEW_RUNTIME,
      useFactory: (
        effects: DigitalInterviewEffects,
        repo: import("../application/interview/digital-interview-ports").DigitalInterviewRepository,
        scope: import("../application/interview/ports").InterviewScopeRepository,
        decisions: import("../application/identity/ports").DecisionIdFactory,
        ids: import("../application/artifact/ports").IdFactory,
        model: ModelCallPort,
      ) => new LangGraphDigitalInterviewRuntime({
        effects,
        checkpointer: createDigitalInterviewCheckpointer(appConfig()),
        repo,
        scope,
        decisions,
        ids,
        model,
        skillModelProvider: readDigitalInterviewModelConfig().provider,
        skillModelId: readDigitalInterviewModelConfig().modelId,
      }),
      inject: [
        DIGITAL_INTERVIEW_EFFECTS,
        DIGITAL_INTERVIEW_REPOSITORY,
        INTERVIEW_SCOPE_REPOSITORY,
        DECISION_ID_FACTORY,
        ID_FACTORY,
        MODEL_CALL_PORT,
      ],
    },
  {
      provide: DIGITAL_EXPERT_CONTEXT_API,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        new ContextApiDigitalExpertMaterialReader(db, identities),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
  // F01 (phase-06): 洞察写路径。QUOTE_REPOSITORY / INSIGHT_REPOSITORY 是真实持久化；
    // INSIGHT_CONTEXT_API 复用 Context Pack 既有授权 API（同 DIGITAL_EXPERT_CONTEXT_API
    // 一样的适配形状）；INSIGHT_CANDIDATE_STORE 进程内周转（契约「候选不直接入库」）；
    // CANDIDATE_INSIGHT_GENERATOR 是确定性启发式，非真实模型调用（见该文件文件头）。
    {
      provide: QUOTE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewQuoteRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: INSIGHT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewInsightRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SEGMENT_READER,
      useFactory: (db: DatabasePort) => new PgSegmentReader(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: CONSENT_DECLINE_READER,
      useFactory: (db: DatabasePort) => new PgConsentDeclineReader(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: INSIGHT_CONTEXT_API,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        new ContextApiInsightMaterialReader(db, identities),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
  {
      provide: INSIGHT_CANDIDATE_STORE,
      useFactory: () => new InMemoryInsightCandidateStore(),
      inject: [],
    },
  {
      provide: CANDIDATE_INSIGHT_GENERATOR,
      useFactory: () => new HeuristicCandidateInsightGenerator(),
      inject: [],
    },
  { provide: GUIDED_RUNTIME_STORE, useFactory: (db: DatabasePort) => new PgGuidedRuntimeStore(db), inject: [DATABASE_PORT] },
  { provide: GUIDED_SEARCH_PORT, useFactory: () => createGuidedResearchSearch() },
  { provide: GUIDED_RUNTIME_SERVICE,
      useFactory: (store: GuidedRuntimeStore, model: ModelCallPort, search: GuidedSearchPort, db: DatabasePort, identities: IdentityRepository, decisions: DecisionIdFactory, debugTrace: DebugTracePort) => {
        const config = readModelProviderConfig();
        // Report streaming is a research capability, independent of chat's rollout flag.
        const configured = creditModelGateway(new ConfiguredModelProvider({ ...config, streamEnabled: true }),db,creditUsageMeter(db));
        const reportModel: ModelCallPort = {
          complete: (input) => model.complete(input),
          completeStream: (input, onDelta) => input.modelProvider === config.provider
            ? configured.completeStream!(input, onDelta)
            : model.completeStream ? model.completeStream(input, onDelta) : model.complete(input),
        };
        return new GuidedRuntimeService(store, model, search, undefined, reportModel, new PgGuidedInternalSourceAccess(db, identities, decisions), debugTrace);
      },
      inject: [GUIDED_RUNTIME_STORE, MODEL_CALL_PORT, GUIDED_SEARCH_PORT, DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, DEBUG_TRACE_PORT] },
  {
      provide: GUIDED_RESEARCH_SESSION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgGuidedResearchSessionRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: GUIDED_RESEARCH_WORKFLOW_SERVICE,
      useFactory: (
        receipts: GuidedResearchNodeReceiptRepository,
        directions: GuidedResearchDirectionGenerator,
        outlines: GuidedResearchOutlineGenerator,
      ) => {
        // WF07：引导式研究 = `guided-research:1`，checkpoint 经通用运行时唯一 checkpointer 工厂（langgraph_workflow）。
        const pool = new pgModule.Pool({ ...appConfig(), max: 5 });
        const saver = createWorkflowCheckpointerFactory(pool).saverFor(GUIDED_RESEARCH_GRAPH_REF);
        return new GuidedResearchWorkflowService(receipts, saver, directions, outlines, () => pool.end());
      },
      inject: [
        GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY,
        GUIDED_RESEARCH_DIRECTION_GENERATOR,
        GUIDED_RESEARCH_OUTLINE_GENERATOR,
      ],
    },
  {
      provide: GUIDED_RESEARCH_NODE_RECEIPT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgGuidedResearchWorkflowReceipts(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: GUIDED_RESEARCH_DIRECTION_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchDirectionGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
  {
      provide: GUIDED_RESEARCH_OUTLINE_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchOutlineGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
  {
      provide: GUIDED_RESEARCH_SKILL,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchSkill(model),
      inject: [MODEL_CALL_PORT],
    },
  {
      provide: GUIDED_RESEARCH_CHECKPOINT_GENERATOR,
      useFactory: (model: ModelCallPort) => new ModelGuidedResearchCheckpointGenerator(model),
      inject: [MODEL_CALL_PORT],
    },
  // F86 (#356)：consent-token 真实持久化，替换 in-memory 版本。
    {
      provide: SIGNING_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSigningTokenRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: PORTAL_TOKEN_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPortalTokenRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: CONSENT_SNAPSHOT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgConsentSnapshotRepository(db),
      inject: [DATABASE_PORT],
    },
  // F81：挂到项目环节（固定快照绑定）。
    {
      provide: INTERVIEW_ATTACHMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgInterviewAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
  // F173（BP-01）：蓝本落库。读写 `blueprints` 与 `blueprint_design_facets` 两张新表，
    // 与既有仓储没有共享读写路径。
    {
      provide: BLUEPRINT_PERSISTENCE_PORT,
      useFactory: (db: DatabasePort): BlueprintPersistencePort =>
        new PgBlueprintRepository(db),
      inject: [DATABASE_PORT],
    },
  // F23 补实现（#1667）：只读解析（存在性/可见性/目标版本/档位/flow-agenda 内容）。
    {
      provide: APPLY_BLUEPRINT_RESOLVER_PORT,
      useFactory: (db: DatabasePort): ApplyBlueprintResolverPort => new PgApplyBlueprintResolver(db),
      inject: [DATABASE_PORT],
    },
  // F23 补实现（#1667）：写路径。注入既有 `PROJECT_REPOSITORY`——不新开第二处
    // `INSERT INTO projects`，见 `pg-apply-blueprint-repository.ts` 文件头。
    {
      provide: APPLY_BLUEPRINT_REPOSITORY,
      useFactory: (db: DatabasePort, projects: ProjectRepository, ids: UuidIdFactory): ApplyBlueprintRepository =>
        new PgApplyBlueprintRepository(db, projects, ids),
      inject: [DATABASE_PORT, PROJECT_REPOSITORY, ID_FACTORY],
    },
  // F29 补实现（#1667）：diff 基准读取，见 `pg-compute-deviations-repository.ts` 文件头。
    {
      provide: COMPUTE_DEVIATIONS_REPOSITORY,
      useFactory: (db: DatabasePort): ComputeDeviationsRepository => new PgComputeDeviationsRepository(db),
      inject: [DATABASE_PORT],
    },
  // F29 补实现（#1667）：待审改动写入，见 `pg-submit-change-request-repository.ts` 文件头。
    {
      provide: SUBMIT_CHANGE_REQUEST_REPOSITORY,
      useFactory: (db: DatabasePort): SubmitChangeRequestRepository => new PgSubmitChangeRequestRepository(db),
      inject: [DATABASE_PORT],
    },
  // F29 补实现（#1667）：只读，见 `pg-list-pending-changes-repository.ts` 文件头。
    {
      provide: LIST_PENDING_CHANGES_REPOSITORY,
      useFactory: (db: DatabasePort): ListPendingChangesRepository => new PgListPendingChangesRepository(db),
      inject: [DATABASE_PORT],
    },
  // F950（2026-08-16 delta）：三个独立 provider，各自的 `lint-permission-paths` 豁免
    // 各自成立，见各自 `pg-*.ts` 文件头。
    {
      provide: PROJECT_PREP_REPOSITORY,
      useFactory: (db: DatabasePort): ProjectPrepRepository => new PgProjectPrepRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: PROJECT_TOPIC_REPOSITORY,
      useFactory: (db: DatabasePort): ProjectTopicRepository => new PgProjectTopicRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: GROUPING_REPOSITORY,
      useFactory: (db: DatabasePort): GroupingRepository => new PgGroupingRepository(db),
      inject: [DATABASE_PORT],
    },
  // F960（2026-08-17 delta）：观察/访谈对象表读写。同 F950 一批新仓储的先例，
    // 与既有仓储没有共享读写路径。
    {
      provide: INTERVIEW_SUBJECTS_REPOSITORY,
      useFactory: (db: DatabasePort): InterviewSubjectsRepository => new PgInterviewSubjectsRepository(db),
      inject: [DATABASE_PORT],
    },
  // #1680 gap-fill：读写 `project_workflow_orchestration` / `workflow_template_catalog`
    // 两张新表，与既有仓储没有共享读写路径。`OrchestrationRepository`/`WorkflowTemplateCatalogPort`
    // 的方法签名不带 `orgId`，所以这两个 provider 的令牌是「工厂」而不是端口本身
    // （见 `workflow-orchestration-ports.ts` 里两个 factory 接口的文件头注）；
    // `OrgTemplateCreatePort` 的入参本就带 `orgId`，直接注册端口本身。
    {
      provide: ORCHESTRATION_REPOSITORY_FACTORY,
      useFactory: (db: DatabasePort): OrchestrationRepositoryFactory => new PgOrchestrationRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: WORKFLOW_TEMPLATE_CATALOG_FACTORY,
      useFactory: (db: DatabasePort): WorkflowTemplateCatalogFactory =>
        new PgWorkflowTemplateCatalogRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ORG_TEMPLATE_CREATE_PORT,
      useFactory: (
        db: DatabasePort,
        ids: import("../application/artifact/ports").IdFactory,
      ): OrgTemplateCreatePort => new PgOrgTemplateCreateRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
  { provide: RECORDING_ID_GENERATOR, useFactory: () => new UuidRecordingIdGenerator() },
  {
      provide: RECORDING_UNIT_OF_WORK,
      useFactory: (
        db: DatabasePort,
        policies: RetentionPolicyRepository,
        ids: RecordingIdGenerator,
      ) => new PgRecordingUnitOfWork(db, policies, ids),
      inject: [DATABASE_PORT, RETENTION_POLICY_REPOSITORY, RECORDING_ID_GENERATOR],
    },
  // ⚠ Constructing the provider does NOT read the environment; `policy()` does, per call.
    //   Reading it here would freeze whatever the process started with, and the one thing
    //   this provider exists to guarantee is that an unconfigured deployment refuses to
    //   ingest rather than silently flagging nothing (see `env-transcription-policy.ts`).
    { provide: TRANSCRIPTION_POLICY_PROVIDER, useFactory: () => new EnvTranscriptionPolicyProvider() },
  {
      provide: PERSONAL_TRANSCRIPTION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPersonalTranscriptionRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: REALTIME_ASR_TICKET_STORE, useFactory: (db: DatabasePort) => new PgRealtimeAsrTicketStore(db), inject: [DATABASE_PORT] },
  { provide: TRANSCRIPT_SYNTHESIS_MODEL_PORT, useFactory: () => new ConfiguredTranscriptSynthesisModel(process.env) },
  { provide: ASR_USAGE_METER, useFactory: (db: DatabasePort) => configuredAsrUsageMeter(db,process.env), inject: [DATABASE_PORT] },
  // #466: the realtime ASR upstream. ONE adapter, selected explicitly by
    // `KERNEL_ASR_PROVIDER`; unconfigured means `ASR_NOT_CONFIGURED` reaches the browser,
    // never a silent fallback to some other provider. See the adapter's header for why
    // that is a structural property here and not a promise.
    { provide: ASR_PROVIDER, useFactory: (db:DatabasePort,policies:RetentionPolicyRepository,ids:RecordingIdGenerator,nativeWiring:NativeQuotaWiring|null) => new ConfiguredRealtimeAsrProvider(undefined,new PgAsrRequestAccounting(db,scoped=>({identities:new PgIdentityRepository(scoped),recording:new PgRecordingUnitOfWork(scoped,policies,ids)})),process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",nativeWiring?.asr),inject:[DATABASE_PORT,RETENTION_POLICY_REPOSITORY,RECORDING_ID_GENERATOR,NATIVE_AI_QUOTA_RUNTIME_WIRING] },
  {
      provide: DESIGN_PROJECT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
  // 迭代 13：参考图元信息仓储——**同一个实现类**（参考图属于设计项目这个聚合，
    // 可见性完全跟随项目）。端口在应用层仍是两个窄接口，用例只依赖它需要的那一个。
    {
      provide: DESIGN_REF_IMAGE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
  // 深度 S2（#3988）：批注——同一个类（见 pg-design-project-repository.ts 头注），第三个窄端口。
    {
      provide: DESIGN_COMMENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDesignProjectRepository(db),
      inject: [DATABASE_PORT],
    },
];
