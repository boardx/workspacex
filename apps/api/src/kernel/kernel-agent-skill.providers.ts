/** Agent runtime, skill, MCP, workflow, and plan-control providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { creditUsageMeter } from "../infrastructure/billing/credit-usage-meter";
import { PgCreditImageAdmission } from "../infrastructure/billing/pg-credit-image-admission";
import { PgReportFileJobStore } from "../infrastructure/report-files/pg-job-store";
import { AI_NATIVE_POLICY_PROVIDERS } from "../application/agent-run/ai-admission-ports";
import { AI_QUOTA_RUNTIME_CONFIGURATION, NATIVE_AI_QUOTA_RUNTIME_WIRING, type AiQuotaRuntimeConfiguration } from "../infrastructure/agent-run/ai-runtime-wiring";
import { createNativeQuotaWiring, type NativeQuotaWiring } from "../infrastructure/agent-run/native-quota-wiring";
import { OFFICIAL_ROLE_UPGRADE_REPOSITORY } from "../application/agent-import/upgrade-official-roles";
import { PgOfficialRoleUpgradeRepository } from "../infrastructure/agent/pg-official-role-upgrade-repository";
import { PLATFORM_ORG_ID, toOrgId } from "../domain/org-id";
import type { ArtifactReadDeps } from "../application/artifacts-steering/read-artifact";
import type { DeliveryDeps } from "../application/files/deliver-artifact";
import { AGENT_ARTIFACT_DELIVERY_SOURCE, type AgentArtifactDeliverySource } from "../application/files/agent-artifact-delivery-source";
import { STANDARD_ENTRY_SCOPE } from "../application/agent-run/standard-entry-scope";
import { AuthorizedNativeEntryScope } from "../infrastructure/agent-run/authorized-native-entry-scope";
import { STANDARD_ARTIFACT_DOWNLOAD, StandardArtifactDownloadService } from "../application/agent-run/standard-artifact-download";
import { STANDARD_RUN_STATUS, StandardRunStatusService } from "../application/agent-run/standard-run-status";
import { STANDARD_RUN_CANCEL, StandardRunCancelService } from "../application/agent-run/standard-run-cancel";
import { PgRunArtifactRefsReader } from "../infrastructure/agent-run/pg-run-artifact-refs-reader";
import { OrganizationHybridRetrieval } from "../infrastructure/retrieval/organization-hybrid-retrieval";
import { PgSegmentRetriever } from "../infrastructure/retrieval/pg-segment-retriever";
import { EMBEDDING_PORT, RERANK_PORT, type RerankPort, type EmbeddingPort } from "../application/retrieval/ports";
import { NATIVE_FILE_DELEGATION } from "../application/agent-run/native-file-delegation";
import { NativeFileDelegationProof } from "../infrastructure/agent-run/native-file-delegation-proof";
import { OrganizationContextSource } from "../infrastructure/agent-run/organization-context-source";
import { PgOrganizationKnowledgeIndex } from "../infrastructure/retrieval/pg-organization-knowledge-index";
import { SCHEDULE_NOTIFICATIONS } from "../application/agent-run/schedule-notifications";
import { PgScheduleNotifications } from "../infrastructure/agent-run/pg-schedule-notifications";
import { STANDARD_AUDIO_SERVICE } from "../application/agent-run/standard-audio-tools";
import { DefaultStandardAudioService } from "../infrastructure/agent-run/standard-audio-service";
import { McpCredentialExecutionBroker, mcpCredentialBrokerFromEnv } from "../infrastructure/mcp/mcp-credential-execution-broker";
import { STANDARD_IMAGE_SERVICE } from "../application/agent-run/standard-image-tools";
import { PgImageRequestAccounting } from "../infrastructure/auth/pg-image-request-accounting";
import { DefaultStandardImageService } from "../infrastructure/agent-run/standard-image-service";
import { createGeneratedImageDownloader } from "../infrastructure/agent-run/generated-image-downloader";
import { selectImageProvider } from "../infrastructure/agent-run/select-image-provider";
import { STANDARD_SCHEDULE, SCHEDULED_RUN_NOTIFIER, type ScheduledRunNotifier } from "../application/agent-run/standard-schedule";
import { PgBossScheduler, type ScheduleWake } from "../infrastructure/agent-run/pg-boss-scheduler";
import { PgStandardSchedule } from "../infrastructure/agent-run/pg-standard-schedule";
import { ScheduledChatRunGateway } from "../infrastructure/agent-run/scheduled-chat-run-gateway";
import { StandardScheduleRuntime } from "../infrastructure/agent-run/standard-schedule-runtime";
import { SKILL_DRAFT_SERVICE, DefaultSkillDraftService } from "../application/agent-run/skill-draft";
import { createNativeDraftSession } from "../infrastructure/agent-run/native-draft-session";
import { SKILL_ARTIFACT_IMPORT_DEPS } from "../application/skill-import/import-skill-artifact";
import { MCP_EXECUTION_SNAPSHOT, type McpExecutionSnapshot } from "../application/agent-run/mcp-execution-snapshot";
import { PgMcpExecutionSnapshot } from "../infrastructure/mcp/pg-mcp-execution-snapshot";
import { createHttpMcpExecution } from "../infrastructure/mcp/http-mcp-execution";
import { STANDARD_SUBTASK_SERVICE, SUBTASK_CONTEXT_RESOLVER, StandardSubtaskContextResolver, DefaultStandardSubtaskService } from "../application/agent-run/standard-subtask-tools";
import { STANDARD_DOCUMENT_SERVICE } from "../application/agent-run/standard-document-tools";
import { DefaultStandardDocumentService } from "../infrastructure/agent-run/standard-document-service";
import { createNativeDocumentSession } from "../infrastructure/agent-run/native-document-session";
import { STANDARD_SQL_SOURCE } from "../application/agent-run/standard-sql-source";
import { PgStandardSqlSource } from "../infrastructure/agent-run/pg-standard-sql-source";
import { STANDARD_CANVAS_SERVICE, StandardCanvasService } from "../application/agent-run/standard-canvas-tools";
import { AIDT_NATIVE_AGENTS, type AidtNativeAgents } from "../application/agent/aidt-native-agent";
import { PgAidtNativeAgentRepository } from "../infrastructure/agent/pg-aidt-native-agent-repository";
import { PgAidtNativeRunInputRepository } from "../infrastructure/agent-run/pg-aidt-native-run-input-repository";
import { STANDARD_AIDT_SERVICE, AIDT_NATIVE_AGENT_AUTHORITY, StandardAidtService } from "../application/agent-run/standard-aidt-tool";
import { STANDARD_CONTEXT_SERVICE, StandardContextService } from "../application/agent-run/standard-context-tools";
import { StandardContextSource } from "../infrastructure/agent-run/standard-context-source";
import type { BindingDeps } from "../application/artifact/binding-ports";
import type { ProjectListRepository, ProjectOverviewRepository } from "../application/project/ports";
import { STANDARD_WEB_SERVICE } from "../application/agent-run/standard-web-tools";
import { STANDARD_BROWSER_SERVICE } from "../application/agent-run/standard-browser-tools";
import { PlaywrightMcpBrowserAdapter, PublicBrowserNetworkPolicy, RemotePlaywrightMcpSessionFactory } from "../infrastructure/agent-run/playwright-mcp-browser-adapter";
import { PgBrowserExecutionReceipts } from "../infrastructure/agent-run/pg-browser-execution-receipts";
import { STANDARD_MEMORY_PROOF } from "../application/agent-run/standard-memory-proof";
import { PgStandardMemoryProof } from "../infrastructure/agent-run/pg-standard-memory-proof";
import { STANDARD_REMEMBER } from "../application/agent-run/standard-remember";
import { PgStandardRemember } from "../infrastructure/agent-run/pg-standard-remember";
import { createStandardWebService } from "../infrastructure/agent-run/standard-web-service";
import { NATIVE_OUTPUT_STAGING, type NativeOutputStaging } from "../application/agent-run/native-output-staging";
import { PgNativeOutputStaging } from "../infrastructure/agent-run/pg-native-output-staging";
import { createNativeSessionFiles } from "../infrastructure/agent-run/native-session-files";
import { NATIVE_SESSION_OWNER, type NativeSessionOwner } from "../application/agent-run/native-session-owner";
import { PgNativeRunInputs } from "../infrastructure/agent-run/pg-native-run-inputs";
import { PgNativeSessionOwner } from "../infrastructure/agent-run/pg-native-session-owner";
import { createNativeSessionTransport } from "../infrastructure/agent-run/native-session-transport";
import { PgChildRunCanceller } from "../infrastructure/agent-run/pg-child-run-canceller";
import { PARENT_RUN_CONTROL, ParentRunControl, CHILD_RUN_CANCELLER, type ChildRunCanceller } from "../application/agent-run/parent-run-control";
import { TOOL_EXECUTION_AUTHORITY, ToolExecutionAuthority } from "../application/agent-run/tool-execution-authority";
import { PgParentRunControlReader } from "../infrastructure/agent-run/pg-parent-run-control";
import { randomUUID } from "node:crypto";
import { DATABASE_PORT } from "../application/ports/database.port";
import { LOGGER_PORT, structuredErrorLog, type LoggerPort } from "../application/ports/logger.port";
import { appConfig } from "../infrastructure/db/pg-config";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../application/identity/ports";
import { PgIdentityRepository } from "../infrastructure/identity/pg-identity-repository";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import { SKILL_STARTER_IMPORT_REPOSITORY, SKILL_STARTER_PACK_SOURCE, STARTER_PACK_GATE_JUDGE, STARTER_PACK_IMPORT_FOLLOW_UP } from "../application/skill-import/ports";
import { FileSkillStarterPackSource, resolveSkillStarterPackRoot } from "../infrastructure/skill/file-skill-starter-pack-source";
import { FsStarterPackGateJudge } from "../infrastructure/work-eval/fs-starter-pack-gate-judge";
import { PublishBuiltInWorkflowsAfterImport } from "../infrastructure/workflow/publish-built-ins-after-import";
import { PgSkillStarterImportRepository } from "../infrastructure/skill/pg-skill-starter-import-repository";
import { PgWorkGateStatusRepository } from "../infrastructure/work-eval/pg-work-gate-status-repository";
import { WORK_GATE_OFFICIAL_ORG, WORK_GATE_STATUS_REPOSITORY, type WorkGateOfficialOrg } from "../application/work-eval/work-gate-status";
import { PgWorkSkillCatalogRepository } from "../infrastructure/skill/pg-work-skill-catalog-repository";
import { WORK_SKILL_CATALOG_REPOSITORY } from "../application/skill/work-skill-catalog";
import { ORG_TOOL_CAPABILITY_GRANT_STORE, TOOL_GRANT_READER } from "../application/skill/work-skill-readiness";
import { PgToolGrantReader } from "../infrastructure/skill/pg-tool-grant-reader";
import { composeDiscoverSkillsFromUrlDeps } from "../infrastructure/skill/url-import-composition";
import { DISCOVER_SKILLS_FROM_URL_DEPS_FACTORY } from "../application/skill-import/discover-skills-from-url";
import { composeImportAgentFromUrlDeps } from "../infrastructure/agent-import/import-agent-from-url-composition";
import { IMPORT_AGENT_FROM_URL_DEPS_FACTORY } from "../application/agent-import/import-agent-from-url";
import { composeDiscoverRemoteMcpToolsDeps } from "../infrastructure/mcp/discover-remote-mcp-tools-composition";
import { createInMemoryMcpToolStore } from "../infrastructure/mcp/in-memory-mcp-tool-store";
import { DISCOVER_REMOTE_MCP_TOOLS_DEPS_FACTORY } from "../application/mcp/discover-remote-server";
import { MCP_TOOL_STORE, MCP_SERVER_STORE, type CredentialCipher } from "../application/mcp/ports";
import { createPgMcpServerStore } from "../infrastructure/mcp/pg-mcp-server-store";
import { AGENT_STARTER_IMPORT_REPOSITORY, AGENT_STARTER_PACK_SOURCE, OFFICIAL_AGENT_ROLE_PACK_IMPORT_REPOSITORY, WORKFLOW_DEFINITION_STORE } from "../application/agent-import/ports";
import { FileAgentStarterPackSource } from "../infrastructure/agent/file-agent-starter-pack-source";
import { PgAgentStarterImportRepository } from "../infrastructure/agent/pg-agent-starter-import-repository";
import { FileWorkflowDefinitionStore, resolveWorkflowDefinitionsRoot } from "../infrastructure/agent/file-workflow-definition-store";
import { PgOfficialAgentRolePackImportRepository } from "../infrastructure/agent/pg-official-agent-role-pack-import-repository";
import { AGENT_SKILL_PINS_REPOSITORY } from "../application/agent-skill-pins/set-agent-skill-pins";
import { PgAgentSkillPinsRepository } from "../infrastructure/agent/pg-agent-skill-pins-repository";
import { SKILL_VERSION_EDIT_REPOSITORY } from "../application/skill/edit-skill-version-content";
import { PgSkillVersionEditRepository } from "../infrastructure/skill/pg-skill-version-edit-repository";
import { SKILL_FILE_EDIT_REPOSITORY } from "../application/skill/edit-skill-files";
import { PgSkillFileEditRepository } from "../infrastructure/skill/pg-skill-file-edit-repository";
import { ARTIFACT_REPOSITORY, ID_FACTORY, type ArtifactRepository, type IdFactory } from "../application/artifact/ports";
import { BINDING_REPOSITORY } from "../application/artifact/binding-ports";
import { PROVENANCE_WRITER } from "../application/provenance/ports";
import type { DatabasePort } from "../application/ports/database.port";
import { PLAN_LEDGER_REPOSITORY, PLAN_RUN_STATUS_READER, type PlanLedgerRepository, type PlanRunStatusReader } from "../application/plan-control/ports";
import { PgPlanLedgerRepository } from "../infrastructure/plan-control/pg-plan-ledger-repository";
import { PLAN_RUN_CREATOR } from "../application/plan-control/plan-run-creator-port";
import { ENGINE_RUN_CONTROLLER, type EngineRunController } from "../application/plan-control/engine-run-controller-port";
import { AcceptMessagePlanRunCreator } from "../infrastructure/plan-control/accept-message-plan-run-creator";
import { DeepAgentEngineRunController } from "../infrastructure/plan-control/deep-agent-engine-run-controller";
import { CHAT_REPOSITORY, type ChatRepository } from "../application/chat/ports";
import { CHAT_MESSAGE_COMMAND_REPOSITORY, ENABLED_SKILL_VERSION_READER, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER, type ChatMessageCommandRepository, type EnabledSkillVersionReader, type PublishedAgentReader, type ThreadMountedSkillReader } from "../application/chat/message-command-ports";
import { AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT, RUN_EVENT_BUS, TOKEN_USAGE_METER, type AgentRunExecutorPort, type AgentRunStore, type ModelCallPort, type TokenUsageMeterPort } from "../application/agent-run/ports";
import { InMemoryRunEventBus } from "../infrastructure/agent-run/in-memory-run-event-bus";
import { INTERJECTION_STORE, type InterjectionStore } from "../application/agent-run/interjection-store";
import { PgAgentRunRepository } from "../infrastructure/agent-run/pg-agent-run-repository";
import { transcriptContentCipherFromEnv } from "../infrastructure/agent-run/transcript-content-cipher";
import { AGENT_RUN_CONTEXT_SNAPSHOT } from "../application/agent-run/context-snapshot";
import { PgFileRetrieval } from "../infrastructure/agent-run/pg-file-retrieval";
import { PgAgentRunContextSnapshot } from "../infrastructure/agent-run/pg-agent-run-context-snapshot";
import { PgToolPermissionGrantRepository } from "../infrastructure/agent-run/pg-tool-permission-grant-repository";
import { TOOL_PERMISSION_GRANT_STORE, type ToolPermissionGrantStore } from "../application/agent-run/tool-permission-grants";
import { readModelProviderConfig } from "../infrastructure/agent-run/configured-model-provider";
import { DEEP_RESEARCH_PROVIDER_NAME } from "../infrastructure/agent-run/deep-research-model-provider";
import { DEEP_AGENT_PROVIDER_NAME, DeepAgentModelProvider, readDeepAgentProviderConfig } from "../infrastructure/agent-run/deep-agent-model-provider";
import { BAILIAN_IMAGE_PROVIDER_NAME } from "../infrastructure/agent-run/bailian-image-provider";
import { kernelServedProviders, readLoopbackProviderAliases } from "../infrastructure/agent-run/loopback-provider-aliases";
import { AcceptMessageCarryOverDelivery } from "../infrastructure/agent-run/accept-message-carry-over-delivery";
import { INTERJECTION_CARRY_OVER_DELIVERY } from "../application/agent-run/interjection-carry-over";
import { ARTIFACT_STORE } from "../application/artifacts-steering/ports";
import { PgArtifactStore } from "../infrastructure/artifacts-steering/pg-artifact-store";
import { NOTIFICATION_CENTER, type NotificationPublisher } from "../application/notifications/notification-center";
import { NotifyingRunEventBus } from "../infrastructure/notifications/notifying-run-event-bus";
import { RUN_RECOVERY } from "../application/agent-run/run-recovery";
import { PgRunRecovery } from "../infrastructure/agent-run/pg-run-recovery";
import { PgInterjectionStore } from "../infrastructure/agent-run/pg-interjection-store";
import { RUNTIME_MODEL_USAGE, type RuntimeModelUsagePort } from "../application/agent-run/runtime-model-usage";
import { SUBTASK_RUN_STORE, SUBTASK_RUN_EXECUTOR } from "../application/agent-run/subtask-run-queue";
import { PgSubtaskRunStore } from "../infrastructure/agent-run/pg-subtask-run-store";
import { SubtaskRunExecutor } from "../infrastructure/agent-run/subtask-run-executor";
import { THREAD_TITLE_MODEL_CONFIG, type ThreadTitleModelConfig } from "../application/chat/generate-thread-title";
import { ORG_AGENT_MODEL_READER, type OrgAgentModelReader } from "../application/skill/trial-run-skill";
import { SKILL_SANDBOX_PORT, type SkillSandboxPort } from "../application/skill/skill-sandbox-port";
import {
  SKILL_TRIAL_RUN_EXECUTOR,
  SKILL_TRIAL_RUN_STORE,
  SKILL_VERSION_VISIBILITY,
  type SkillTrialRunStore,
} from "../application/skill/trial-run-async-ports";
import { HttpSkillSandbox, configuredSkillSandboxAddress } from "../infrastructure/skill/http-skill-sandbox";
import { PgSkillTrialRunStore } from "../infrastructure/skill/pg-skill-trial-run-store";
import { PgSkillTrialRunVisibility } from "../infrastructure/skill/pg-skill-trial-run-visibility";
import { SkillTrialRunExecutor } from "../infrastructure/skill/skill-trial-run-executor";
import { PgOrgAgentModelReader } from "../infrastructure/skill/pg-org-agent-model-reader";
import { readSkillTrialRunModelConfig } from "../infrastructure/skill/trial-run-model-config";
import { CREATE_AGENT_REPOSITORY } from "../application/agent/create-agent";
import { AGENT_PUBLISH_REPOSITORY, AGENT_REVIEWER_FUNCTION_PORT } from "../application/agent/agent-publish";
import { PgAgentPublishRepository, PgAgentReviewerFunctionPort } from "../infrastructure/agent/pg-agent-publish-repository";
import { SELF_PUBLISH_AGENT_REPOSITORY } from "../application/agent/self-publish-toolless-agent";
import { SET_AGENT_INSTRUCTIONS_REPOSITORY } from "../application/agent/set-agent-instructions";
import { SET_AGENT_ROLE_LABEL_REPOSITORY } from "../application/agent/set-agent-role-label";
import { ENSURE_DEFAULT_AGENT_REPOSITORY } from "../application/agent/ensure-default-agent";
import { ENSURE_DEEP_RESEARCH_AGENT_REPOSITORY } from "../application/agent/ensure-deep-research-agent";
import { ENSURE_IMAGE_GEN_AGENT_REPOSITORY } from "../application/agent/ensure-image-gen-agent";
import { PgDefaultAgentRepository } from "../infrastructure/agent/pg-default-agent-repository";
import { PgDeepResearchAgentRepository } from "../infrastructure/agent/pg-deep-research-agent-repository";
import { PgImageGenAgentRepository } from "../infrastructure/agent/pg-image-gen-agent-repository";
import { PgSelfPublishAgentRepository } from "../infrastructure/agent/pg-self-publish-agent-repository";
import { PgSetAgentInstructionsRepository } from "../infrastructure/agent/pg-create-agent-repository";
import { PgCreateAgentRepository } from "../infrastructure/agent/pg-create-agent-repository";
import { PgSetAgentRoleLabelRepository } from "../infrastructure/agent/pg-set-agent-role-label-repository";
import { AGENT_HANDOFF_STORE, SOURCE_READ_PERMISSION_CHECK } from "../application/agent/agent-handoff";
import { ArtifactSourceReadPermissionCheck } from "../application/agent/artifact-source-read-check";
import { PgAgentHandoffStore } from "../infrastructure/agent/pg-agent-handoff-store";
import { ESCALATION_STORE } from "../application/agent-interrupts/decide-escalation";
import { PgEscalationStore } from "../infrastructure/agent-interrupts/pg-escalation-store";
import { AGENT_ROLE_DRAFT_REPOSITORY } from "../application/agent/update-agent-role-draft";
import { PgAgentRoleDraftRepository } from "../infrastructure/agent/pg-agent-role-draft-repository";
import { AGENT_DIRECTORY_REPOSITORY, LAUNCHABLE_WORKFLOWS } from "../application/agent/list-agent-directory";
import { PgAgentDirectoryRepository } from "../infrastructure/agent/pg-agent-directory-repository";
import { PgLaunchableWorkflows } from "../infrastructure/workflow/pg-launchable-workflows";
import { MESSAGE_RATING_REPOSITORY, SKILL_CONTRACT_REPOSITORY, SKILL_SECURITY_AUDIT, SKILL_SUBMITTER_GRANTS, THREAD_MOUNT_STORE } from "../application/skill/ports";
import { PgMessageRatingRepository } from "../infrastructure/skill/pg-message-rating-repository";
import { MEMORY_CARD_PORT, type MemoryCardPort } from "../application/knowledge-graph/ports";
import { PgSkillContractRepository } from "../infrastructure/skill/pg-skill-contract-repository";
import { FailClosedSubmitterGrants, LoggingSkillSecurityAudit } from "../infrastructure/skill/skill-gate-adapters";
import { PgThreadMountStore } from "../infrastructure/skill/pg-thread-mount-store";
import { OBJECT_STORE_PROBE } from "../application/files/ports";
import { DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER } from "../application/files/download-ports";
import { PgDownloadGrantRepository } from "../infrastructure/files/pg-download-grant-repository";
import { OBJECT_INTEGRITY_CHECKER } from "../application/files/ports";
import { PROJECT_LIST_REPOSITORY, PROJECT_OVERVIEW_REPOSITORY } from "../application/project/ports";
import { AIDT_STAGES_SERVICE, AidtStagesService } from "../application/aidt-stages/service";
import { AidtInterviewAudio } from "../application/agent-run/aidt-interview-audio";
import { AIDT_RUN_CONTEXT_STORE, type AidtRunContextSnapshotStore } from "../application/aidt-run-context/ports";
import { CANVAS_INSTANCE_REPOSITORY, type CanvasInstanceRepository } from "../application/canvas/instance-ports";
import { MODEL_CREDENTIAL_CIPHER } from "../application/model/ports";
import { RECORDING_ID_GENERATOR } from "../application/recording/session-lifecycle-ports";
import { RETENTION_POLICY_REPOSITORY, type RetentionPolicyRepository } from "../application/files/retention-policy-ports";
import { PgRecordingUnitOfWork } from "../infrastructure/recording/pg-recording-repository";
import { ASR_PROVIDER, type AsrProviderPort } from "../application/recording/asr-ports";
import pgModule from "pg";
import { buildConsultingPilot } from "../application/workflow/consulting-pilot";
import { CONSULTING_RELEASE } from "../application/workflow/consulting-release";
import { PgConsultingRelease } from "../infrastructure/workflow/pg-consulting-release";
import { PgConsultingPilotEvents } from "../infrastructure/workflow/pg-consulting-pilot-events";
import { CONSULTING_PILOT_EVENTS } from "../application/workflow/consulting-pilot-events";
import { PgConsultingPilotBatches } from "../infrastructure/workflow/pg-consulting-pilot-batches";
import { buildConsultingVerification } from "../application/workflow/consulting-verification";
import { pgApprovedDeliverySource } from "../infrastructure/workflow/pg-approved-delivery-source";
import { WORKFLOW_RUNTIME_SERVICE, type WorkflowRuntimeService } from "../application/workflow/workflow-runtime-service";
import { ModelContentSkillRunner } from "../application/work-content/content-skill-runner";
import { PgContentSkillInstructions } from "../infrastructure/work-content/pg-content-skill-instructions";
import { PgSkillCatalogVersionResolver } from "../infrastructure/workflow/pg-skill-catalog-version-resolver";
import { PgWorkflowAccess } from "../infrastructure/workflow/pg-workflow-access";
import { createProductionWorkflowRuntime } from "../infrastructure/workflow/create-workflow-runtime";
import { createGeneralizedScheduleHandler } from "../infrastructure/workflow/workflow-scheduled-job-router";
import type { IdGenerator as RecordingIdGenerator } from "../application/recording/ports";

export const kernelAgentSkillProviders: Provider[] = [
  {
      provide: CONSULTING_RELEASE, inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory) => new PgConsultingRelease(db, { repo, ids }),
    },
  {
      provide: CONSULTING_PILOT_EVENTS, inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory) => new PgConsultingPilotEvents(db, { repo, ids }),
    },
  // WF03：Workflow 运行时（start/cancel/resume/SSE + 进程内 worker）；checkpoint 走唯一工厂与独立共享池。
    {
      provide: WORKFLOW_RUNTIME_SERVICE, inject: [DATABASE_PORT, LOGGER_PORT, MODEL_CALL_PORT, NOTIFICATION_CENTER, OBJECT_STORE, ARTIFACT_REPOSITORY, ID_FACTORY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, DOWNLOAD_GRANT_REPOSITORY],
      useFactory: (db: DatabasePort, logger: LoggerPort, model: ModelCallPort, notifications: NotificationPublisher, store: ObjectStore, repo: ArtifactRepository, ids: IdFactory, identities: IdentityRepository, decisionIds: DecisionIdFactory, grants: PgDownloadGrantRepository) => {
        const consultingVerification = buildConsultingVerification(pgApprovedDeliverySource(db, { repo: identities, ids: decisionIds, grants }), store);
        return createProductionWorkflowRuntime(db, () => new pgModule.Pool({ ...appConfig(), max: 3 }), {
          // CT06：Skill 版本从本组织 Work Skill 目录解析；内容线 Skill 以发起 Agent 固定版本的模型执行，
          // PRD 经 effect-gateway 发布并通知发起人（W029）。
          skills: new PgSkillCatalogVersionResolver(db),
          consultingVerification,
          consultingPilot: buildConsultingPilot(consultingVerification, new PgConsultingPilotBatches(db, { repo: identities, ids: decisionIds })),
          content: { skills: new ModelContentSkillRunner(model, new PgWorkflowAccess(db), new PgContentSkillInstructions(db)), notifications, materialization: { store, repo, ids } },
          onRunError: (instanceId, err) => logger.error("workflow.run_failed", { traceId: `workflow:${instanceId}`, instanceId, err }),
          // 阶段业务失败（含重试）落日志：只带 name/code/reason 与 failureKind，不带 message / 模型原文。
          onStageFailure: (f) => logger.error(f.final ? "workflow.stage_failed" : "workflow.stage_retried", {
            traceId: `workflow:${f.instanceId}`, instanceId: f.instanceId, stageId: f.stageId, attempt: f.attempt, failureKind: f.failureKind,
            err: { ...f.error, stageId: f.stageId, attempt: f.attempt, failureKind: f.failureKind },
          }),
          replayWindow: Number(process.env.KERNEL_WORKFLOW_SSE_REPLAY_WINDOW ?? "1000"),
        });
      },
    },
  // F973 (plan-control 契约束) -- one instance behind both tokens: `PlanLedgerRepository`
    // and `PlanRunStatusReader` are two views of the same class, same discipline as
    // `PROVENANCE_WRITER` above.
    {
      provide: PLAN_LEDGER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgPlanLedgerRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: PLAN_RUN_STATUS_READER,
      useExisting: PLAN_LEDGER_REPOSITORY,
    },
  // F975/F976 (plan-control 契约束) —— 见上方 import 处的注记：这两个 infra 实现早就
    // 写好，只是从没绑进容器。`AcceptMessagePlanRunCreator` 复用既有的「人类消息入口」
    // 依赖集合（与 `ChatController.messageDeps` 同一组 token），不新造第二套。
    // issue #2250 -- 额外注入 `AGENT_RUN_STORE`/`LOGGER_PORT`：confirm/resume/retry 触发的
    // 续跑不再是纯 fire-and-forget 的 `kick`，还需要回读这条 run 自己的 steps 把
    // `write_todos` 结果喂回 `chat_plan_ledgers`（见该类文件头长注）。`runs` 的类型加宽到
    // `PlanLedgerRepository & PlanRunStatusReader`——`PLAN_RUN_STATUS_READER` 这个 token
    // 背后就是同一个 `PgPlanLedgerRepository` 实例（本文件上面 `useExisting` 那行的
    // 注记），不是新绑一个 provider。
    {
      provide: PLAN_RUN_CREATOR,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort,
      ) => new AcceptMessagePlanRunCreator({
        repo, ids, chat, commands, publishedAgents, threadMounts, enabledSkills, executor, runs, agentRunStore, logger,
        model, titleModel,
        // 同 ChatController.log 的既有先例（server-side only 适配器）。
        // 单一事实源见 `structuredErrorLog` 头注：此前这段在 6 处各写一遍，
        // 且都会把结构化字段退化成消息本身，于是 stderr 原文全丢。
        log: structuredErrorLog(logger, randomUUID),
      }),
      inject: [
        IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER,
        ENABLED_SKILL_VERSION_READER,
        AGENT_RUN_EXECUTOR, PLAN_RUN_STATUS_READER, AGENT_RUN_STORE,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT,
      ],
    },
  {
      provide: RUN_RECOVERY,
      // issue #3420 —— 与 executor / 控制器共用**同一个** `TOOL_PERMISSION_GRANT_STORE`
      // 单例：恢复流程必须能看见用户刚刚在这条 run 上落下的「本 run 内都允许」，否则它
      // 会把同一个工具再问一遍（见 `pg-run-recovery.ts` 构造函数注释）。
      useFactory: (db: DatabasePort, runs: AgentRunStore, nativeOutputs: NativeOutputStaging | null, nativeSessions: NativeSessionOwner | null, grants: ToolPermissionGrantStore) => {
        const deepAgentConfig = readDeepAgentProviderConfig();
        const chatConfig = readModelProviderConfig();
        return new PgRunRecovery(db, runs, new DeepAgentModelProvider(deepAgentConfig), nativeOutputs ?? undefined, nativeSessions ?? undefined, grants,
          kernelServedProviders(chatConfig.provider, readLoopbackProviderAliases(process.env, chatConfig), deepAgentConfig.baseUrl));
      },
      inject: [DATABASE_PORT, AGENT_RUN_STORE, NATIVE_OUTPUT_STAGING, NATIVE_SESSION_OWNER, TOOL_PERMISSION_GRANT_STORE],
    },
  {
      provide: ENGINE_RUN_CONTROLLER,
      useFactory: () => new DeepAgentEngineRunController(),
    },
  // Wave 2 #412. No default root and no embedded pack list: deployment explicitly
    // configures the verified pack source, while an unset source resolves no packs.
    {
      provide: SKILL_STARTER_PACK_SOURCE,
      useFactory: () => new FileSkillStarterPackSource(resolveSkillStarterPackRoot()),
    },
  {
      provide: SKILL_STARTER_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillStarterImportRepository(db),
      inject: [DATABASE_PORT],
    },
  // EV04 × WS02：导入时用门脚本同一判定函数写入确定性门状态（仓库不在运行环境里则不判）。
    { provide: STARTER_PACK_GATE_JUDGE, useFactory: () => new FsStarterPackGateJudge() },
  // 导入之后发布变得可发布的内置 Workflow Definition（dev-mode 种子先于导入运行，否则它们永远未发布）。
    {
      provide: STARTER_PACK_IMPORT_FOLLOW_UP,
      useFactory: (db: DatabasePort) => new PublishBuiltInWorkflowsAfterImport(db),
      inject: [DATABASE_PORT],
    },
  // Phase 20 WS03：Work Skill 目录读写（列表/搜索/详情 + 通道/后继 + 审计）。
    {
      provide: WORK_SKILL_CATALOG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWorkSkillCatalogRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: WORK_GATE_STATUS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWorkGateStatusRepository(db),
      inject: [DATABASE_PORT],
    },
  // Phase 20 EV04 I-10：官方平台组织目录 = PLATFORM_ORG_ID（不读环境变量）。
    { provide: WORK_GATE_OFFICIAL_ORG, useValue: { orgId: () => toOrgId(PLATFORM_ORG_ID) } satisfies WorkGateOfficialOrg },
  // Phase 20 WS04：就绪性输入——本组织工具 × 能力分类授权快照。
    {
      provide: TOOL_GRANT_READER,
      useFactory: (db: DatabasePort) => new PgToolGrantReader(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: ORG_TOOL_CAPABILITY_GRANT_STORE,
      useExisting: TOOL_GRANT_READER,
    },
  /**
     * #1865 —— 扫描用例的 deps 工厂。同一条纪律（工厂而不是现成 deps，`localOnlyOrg`
     * 逐请求推导）；这条不需要 `DATABASE_PORT`，因为扫描只读不落库。
     */
    {
      provide: DISCOVER_SKILLS_FROM_URL_DEPS_FACTORY,
      useFactory: (identities: IdentityRepository) => (input: { readonly localOnlyOrg: boolean }) =>
        composeDiscoverSkillsFromUrlDeps({ identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [IDENTITY_REPOSITORY],
    },
  /**
     * #1415 —— agent 版的上一条，同一条纪律（工厂而不是现成 deps，`localOnlyOrg`
     * 逐请求推导）。装配本身只发生在 `infrastructure/agent-import/import-agent-from-url-composition.ts` 里。
     */
    {
      provide: IMPORT_AGENT_FROM_URL_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        (input: { readonly localOnlyOrg: boolean }) =>
          composeImportAgentFromUrlDeps({ db, identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
  /**
     * issue #1852 —— `McpGateway` 的第一个真实实现接线。
     * issue #1928 —— `MCP_TOOL_STORE` 不再是进程内存单例：`composeDiscoverRemoteMcpToolsDeps`
     * 现在按 `orgId` 逐请求现造一个 `PgMcpToolStore`（见该文件头注），`MCP_TOOL_STORE` 这个
     * token 仍保留、绑给旧的内存实现，供仍需要一个不区分组织的单例 store 的调用方使用
     * （目前没有——保留是因为删掉一个公开 DI token 属于范围外的清理）。
     * `MCP_SERVER_STORE` 是新的 Postgres 实现，供 `GET /mcp-servers` 只读列表用。
     * `credentialCipher` 复用 `MODEL_CREDENTIAL_CIPHER` 那把密钥（见组合文件头注）。
     */
    {
      provide: MCP_TOOL_STORE,
      useFactory: () => createInMemoryMcpToolStore(),
    },
  {
      provide: MCP_SERVER_STORE,
      useFactory: (db: DatabasePort) => createPgMcpServerStore(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: DISCOVER_REMOTE_MCP_TOOLS_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository, credentialCipher: CredentialCipher) =>
        composeDiscoverRemoteMcpToolsDeps({ db, identities, credentialCipher }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, MODEL_CREDENTIAL_CIPHER],
    },
  {
      provide: AGENT_STARTER_PACK_SOURCE,
      useFactory: () => new FileAgentStarterPackSource(process.env.AGENT_STARTER_PACK_ROOT),
    },
  {
      provide: AGENT_STARTER_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentStarterImportRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      // AG03：已注册 Workflow 的单一事实源见 `file-workflow-definition-store.ts` 头注。显式配置过
      // 的部署优先用它（同 `ensure-standard-skill-packs.ts` 的 `standardPackRoot()` 纪律），没配时
      // 才退回仓库相对路径。
      provide: WORKFLOW_DEFINITION_STORE,
      useFactory: () => new FileWorkflowDefinitionStore(
        resolveWorkflowDefinitionsRoot(),
      ),
    },
  {
      provide: OFFICIAL_ROLE_UPGRADE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOfficialRoleUpgradeRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: OFFICIAL_AGENT_ROLE_PACK_IMPORT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgOfficialAgentRolePackImportRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: CREATE_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgCreateAgentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: AGENT_PUBLISH_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentPublishRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: AGENT_REVIEWER_FUNCTION_PORT,
      useFactory: (db: DatabasePort) => new PgAgentReviewerFunctionPort(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SET_AGENT_INSTRUCTIONS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSetAgentInstructionsRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: ESCALATION_STORE, useFactory: (db: DatabasePort) => new PgEscalationStore(db), inject: [DATABASE_PORT] },
  // AG07：handoff 聚合存储 + 以发起人身份重读证据引用（走文件预览同一道读门）。
    { provide: AGENT_HANDOFF_STORE, useFactory: (db: DatabasePort) => new PgAgentHandoffStore(db), inject: [DATABASE_PORT] },
  {
      provide: SOURCE_READ_PERMISSION_CHECK,
      useFactory: (grants: DeliveryDeps["grants"], urls: DeliveryDeps["urls"], objectStore: DeliveryDeps["objectStore"], integrity: DeliveryDeps["integrity"], repo: DeliveryDeps["repo"], ids: DeliveryDeps["ids"], idFactory: DeliveryDeps["idFactory"], provenance: DeliveryDeps["provenance"], agentArtifacts: AgentArtifactDeliverySource) =>
        new ArtifactSourceReadPermissionCheck({ grants, urls, objectStore, integrity, repo, ids, idFactory, provenance, agentArtifacts, now: () => new Date() }),
      inject: [DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER, OBJECT_STORE_PROBE, OBJECT_INTEGRITY_CHECKER, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, ID_FACTORY, PROVENANCE_WRITER, AGENT_ARTIFACT_DELIVERY_SOURCE],
    },
  {
      provide: AGENT_ROLE_DRAFT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentRoleDraftRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: AGENT_DIRECTORY_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentDirectoryRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: LAUNCHABLE_WORKFLOWS,
      useFactory: (db: DatabasePort) => new PgLaunchableWorkflows(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SET_AGENT_ROLE_LABEL_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSetAgentRoleLabelRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SELF_PUBLISH_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSelfPublishAgentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ENSURE_DEFAULT_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDefaultAgentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ENSURE_DEEP_RESEARCH_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDeepResearchAgentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ENSURE_IMAGE_GEN_AGENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgImageGenAgentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: AGENT_SKILL_PINS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAgentSkillPinsRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SKILL_FILE_EDIT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillFileEditRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SKILL_VERSION_EDIT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillVersionEditRepository(db),
      inject: [DATABASE_PORT],
    },
  // Lazy, optional AIDT context: constructing these ports performs no queries or pack IO.
    {provide:AIDT_NATIVE_AGENTS,useFactory:(db:DatabasePort)=>new PgAidtNativeAgentRepository(db),inject:[DATABASE_PORT]},
  {provide:AIDT_NATIVE_AGENT_AUTHORITY,useExisting:AIDT_NATIVE_AGENTS},
  {provide:STANDARD_AIDT_SERVICE,useFactory:(db:DatabasePort,stages:AidtStagesService,agents:AidtNativeAgents)=>new StandardAidtService(new PgAidtNativeRunInputRepository(db),stages,agents),inject:[DATABASE_PORT,AIDT_STAGES_SERVICE,AIDT_NATIVE_AGENTS]},
  {
      provide: STANDARD_ENTRY_SCOPE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore) =>
        new AuthorizedNativeEntryScope(db, authority, {repo,ids,chat}, runs),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE],
    },
  {
      provide: STANDARD_ARTIFACT_DOWNLOAD,
      useFactory: (grants: DeliveryDeps["grants"], urls: DeliveryDeps["urls"], objectStore: DeliveryDeps["objectStore"], integrity: DeliveryDeps["integrity"], repo: DeliveryDeps["repo"], ids: DeliveryDeps["ids"], idFactory: DeliveryDeps["idFactory"], provenance: DeliveryDeps["provenance"], agentArtifacts: AgentArtifactDeliverySource) =>
        new StandardArtifactDownloadService({grants,urls,objectStore,integrity,repo,ids,idFactory,provenance,agentArtifacts,now:()=>new Date()}),
      inject: [DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER, OBJECT_STORE_PROBE, OBJECT_INTEGRITY_CHECKER, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, ID_FACTORY, PROVENANCE_WRITER, AGENT_ARTIFACT_DELIVERY_SOURCE],
    },
  {
      provide: STANDARD_RUN_STATUS,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore, artifacts: ArtifactReadDeps["artifacts"]) =>
        new StandardRunStatusService({repo,ids,chat,runs},new PgRunArtifactRefsReader(db,{repo,ids,chat,artifacts})),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE, ARTIFACT_STORE],
    },
  {
      provide: STANDARD_RUN_CANCEL,
      useFactory: (repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore, model: ModelCallPort, children: ParentRunControl, interjections: InterjectionStore) =>
        new StandardRunCancelService({repo,ids,chat,runs,model,liveQueue:Boolean(interjections.pollForKernel)},children),
      inject: [IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, AGENT_RUN_STORE, MODEL_CALL_PORT, PARENT_RUN_CONTROL, INTERJECTION_STORE],
    },
  // #414. 三个 provider，职责各一：run 状态与 append-only 步骤的持久化、
    // **唯一**已配置 provider 的模型调用、以及受理后触发执行的执行器。
    {
      provide: AGENT_RUN_STORE,
      // Phase 14 F15 -- `transcriptContentCipherFromEnv()` returns `null` when
      // `AGENT_RUN_TRANSCRIPT_KEY` is unconfigured; `PgAgentRunRepository` degrades
      // gracefully in that case rather than failing every agent run (see that class's own
      // constructor doc and `transcript-content-cipher.ts`'s header).
      useFactory: (db: DatabasePort, aidt: AidtRunContextSnapshotStore) => new PgAgentRunRepository(db, transcriptContentCipherFromEnv(), aidt),
      inject: [DATABASE_PORT, AIDT_RUN_CONTEXT_STORE],
    },
  {
      provide: RUN_EVENT_BUS,
      // 2026-09-08：包一层 `NotifyingRunEventBus`——run 的 status_change 除了照常广播给 WS，
      // 还推一条"任务已完成/失败/暂停"到发起人的通知中心（之前的"任务提醒"只靠浏览器本地
      // 对比列表快照，刷新/换设备就丢，人类反馈"不工作"）。仍然是进程内单例。
      useFactory: (db: DatabasePort, notifications: NotificationPublisher, logger: LoggerPort) =>
        new NotifyingRunEventBus(new InMemoryRunEventBus(), db, notifications, (message, detail) =>
          logger.error(message, { traceId: randomUUID(), err: detail.err ?? message, ...detail })),
      inject: [DATABASE_PORT, NOTIFICATION_CENTER, LOGGER_PORT],
    },
  /** WX-T042: one durable tenant queue shared across processes and restarts. */
    {
      provide: SUBTASK_RUN_STORE,
      useFactory: (db: DatabasePort) => new PgSubtaskRunStore(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SUBTASK_RUN_EXECUTOR,
      useFactory: (store: PgSubtaskRunStore, db: DatabasePort, model: ModelCallPort, logger: LoggerPort, engine: EngineRunController, contexts: StandardSubtaskContextResolver, outputs:NativeOutputStaging|null,runs:AgentRunStore,nativeSessions:NativeSessionOwner|null,usage:RuntimeModelUsagePort) => {
        const configured = readModelProviderConfig();
        const deadlines = new Map<string, number>([[DEEP_AGENT_PROVIDER_NAME, readDeepAgentProviderConfig().timeoutMs]]);
        // Reserved names resolve to their dedicated adapters, not the generic HTTP adapter.
        if (![DEEP_AGENT_PROVIDER_NAME, DEEP_RESEARCH_PROVIDER_NAME, BAILIAN_IMAGE_PROVIDER_NAME].includes(configured.provider)) {
          deadlines.set(configured.provider, configured.timeoutMs);
        }
        return new SubtaskRunExecutor(store, db, model, logger,
          process.env.KERNEL_AGENT_RUN_AUTOSTART !== "0", deadlines, engine, contexts, outputs??undefined,runs,
          // #2931: a file-producing subtask needs its OWN native session to reach
          // `wx_artifact_publish`. Absent (no sandbox socket) ⇒ `outputFiles` runs
          // fail closed rather than silently degrading to text-only.
          nativeSessions??undefined,usage,process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED === "1");
      },
      inject: [SUBTASK_RUN_STORE, DATABASE_PORT, MODEL_CALL_PORT, LOGGER_PORT, ENGINE_RUN_CONTROLLER, SUBTASK_CONTEXT_RESOLVER,NATIVE_OUTPUT_STAGING,AGENT_RUN_STORE,NATIVE_SESSION_OWNER,RUNTIME_MODEL_USAGE],
    },
  /**
     * F157 —— 独立注册一份 `PgAgentRunContextSnapshot`，供
     * `GET /agent-runs/:runId/context-snapshot`（`AgentRunController`）读用。此前这个
     * 类只在 `AGENT_RUN_EXECUTOR` 的 `useFactory` 里 `new` 过一次（写入侧），从未作为
     * 可注入的 provider 存在——F157 落地时只接了写，没接读端点，`readAgentRunContext
     * Snapshot` 这个用例因此从未被任何 controller 调用过。两处各自 `new` 同一个无状态
     * 包装类（构造参数只有 `DatabasePort`）不是"同一份状态两处持有"，同 `AGENT_RUN_STORE`
     * 与下面 `AGENT_RUN_EXECUTOR` useFactory 里各自持有仓储引用的既有形状。
     */
    {
      provide: AGENT_RUN_CONTEXT_SNAPSHOT,
      useFactory: (db: DatabasePort) => new PgAgentRunContextSnapshot(db),
      inject: [DATABASE_PORT],
    },
  /**
     * 人类反馈（2026-08-17，两次）：devapp 上试跑报 `MODEL_UNAVAILABLE`——见
     * `application/skill/trial-run-skill.ts` 与 `PgOrgAgentModelReader` 的头注。
     * 自愈式回退：`SkillTrialRunController` 优先用这个组织已发布 agent 正在用的模型，
     * 没有已发布 agent 才退回上面那条 `SKILL_TRIALRUN_MODEL_ID` 静态配置。
     *
     * ⚠ 第二个构造参数是"借用"的边界——只信任 `RoutingModelCallPort` 那个通用
     *   provider（与上面 `MODEL_CALL_PORT` 注册表里 `chatConfig.provider` **同一次**
     *   `readModelProviderConfig()` 调用，不重新读一次造成两次读值可能不同步），
     *   `deep-agent`/`deep-research`/`bailian-image` 都不在这条回退的借用范围内。
     */
    {
      provide: ORG_AGENT_MODEL_READER,
      useFactory: (db: DatabasePort) =>
        new PgOrgAgentModelReader(db, readModelProviderConfig().provider),
      inject: [DATABASE_PORT],
    },
  /**
     * F962（design-delta `skill-sandbox-execution`）—— 试跑接真执行的三个 provider。
     *
     * ⚠ 沙箱地址**没有内建默认值**：两个 env 都不给 ⇒ `HttpSkillSandbox` 在**调用时**
     *   抛 `SANDBOX_UNAVAILABLE`，而不是在 boot 时崩溃，也不是静默降级成"假装执行成功"。
     *   与上面 `SKILL_TRIALRUN_MODEL_ID` 空串的处理同一条纪律：一个能力没配，不该让
     *   全组织 API 起不来；但也绝不能让它看起来像配好了。
     *
     * · `KERNEL_SKILL_SANDBOX_SOCKET`   生产形态（容器 `network: none` + 共享 volume 上的 UDS）
     * · `KERNEL_SKILL_SANDBOX_BASE_URL` 本地开发与 loopback 替身（TCP 回环）
     */
    {
      provide: SKILL_SANDBOX_PORT,
      // 地址判定的唯一事实源是 `configuredSkillSandboxAddress()`（见那个函数的头注）：
      // 没配 ⇒ 传空配置，`HttpSkillSandbox` 在**调用时**如实抛 `SANDBOX_UNAVAILABLE`。
      useFactory: () => new HttpSkillSandbox(configuredSkillSandboxAddress() ?? {}),
    },
  {
      provide: SKILL_TRIAL_RUN_STORE,
      useFactory: (db: DatabasePort) => new PgSkillTrialRunStore(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SKILL_VERSION_VISIBILITY,
      useFactory: (db: DatabasePort) => new PgSkillTrialRunVisibility(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SKILL_TRIAL_RUN_EXECUTOR,
      useFactory: (
        store: SkillTrialRunStore,
        runs: AgentRunStore,
        model: ModelCallPort,
        sandbox: SkillSandboxPort,
        objects: ObjectStore,
        orgAgentModel: OrgAgentModelReader,
        logger: LoggerPort,
      ) => {
        const trialRunModel = readSkillTrialRunModelConfig();
        return new SkillTrialRunExecutor(
          {
            store,
            runs,
            model,
            sandbox,
            objects,
            orgAgentModel,
            // 部署配置兜底，与 SKILL_TRIALRUN_MODEL_ID 同源同值；组织里有已发布 agent 时
            // 由 orgAgentModel 覆盖（自愈式回退，见 trial-run-skill.ts 头注）。
            modelProvider: trialRunModel.provider,
            modelId: trialRunModel.modelId,
          },
          logger,
          process.env.KERNEL_SKILL_TRIALRUN_AUTOSTART !== "0",
        );
      },
      inject: [
        SKILL_TRIAL_RUN_STORE,
        AGENT_RUN_STORE,
        MODEL_CALL_PORT,
        SKILL_SANDBOX_PORT,
        OBJECT_STORE,
        ORG_AGENT_MODEL_READER,
        LOGGER_PORT,
      ],
    },
  // issue #3405 —— 带入投递的唯一实现。走 chat 受理的唯一入口 `acceptHumanMessage`，
    // 不新开第二条 run 创建路径（见 `interjection-carry-over.ts` 头注）。
    { provide: INTERJECTION_CARRY_OVER_DELIVERY, useClass: AcceptMessageCarryOverDelivery },
  {provide:AI_QUOTA_RUNTIME_CONFIGURATION,useValue:null},
  {provide:AI_NATIVE_POLICY_PROVIDERS,useFactory:(configuration:AiQuotaRuntimeConfiguration|null)=>
      [...new Set((configuration?.nativeBounds??[]).map(bound=>bound.modelProvider))],inject:[AI_QUOTA_RUNTIME_CONFIGURATION]},
  // Native admission owns no ModelCallPort: image/ASR providers may depend on this factory safely.
    {provide:NATIVE_AI_QUOTA_RUNTIME_WIRING,
      useFactory:(configuration:AiQuotaRuntimeConfiguration|null,db:DatabasePort,usage:TokenUsageMeterPort,policies:RetentionPolicyRepository,ids:RecordingIdGenerator)=>
        createNativeQuotaWiring(process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",configuration?.nativeBounds?{nativeBounds:configuration.nativeBounds}:null,
          {db,usage,asrRepositories:scoped=>({identities:new PgIdentityRepository(scoped),recording:new PgRecordingUnitOfWork(scoped,policies,ids)})}),
      inject:[AI_QUOTA_RUNTIME_CONFIGURATION,DATABASE_PORT,TOKEN_USAGE_METER,RETENTION_POLICY_REPOSITORY,RECORDING_ID_GENERATOR]},
  {
      provide: TOKEN_USAGE_METER,
      useFactory: (db: DatabasePort) => creditUsageMeter(db),
      inject: [DATABASE_PORT],
    },
  // issue #2767 -- F06 三档授权存储的单一实例，`AgentRunExecutor`（执行循环的
    // `hasGrant` 查询）与 `CopilotkitAguiController`（`decideToolPermission` 的
    // once/forever 写入）共用同一个，不各自 `new` 一份。
    {
      provide: CHILD_RUN_CANCELLER,
      // 执行器可选注入：父 run 取消后立刻 kick 一次，让子任务的停远端+对账在本次请求之后
      // 就跑起来，而不是等下一次碰巧发生的 tick（见 PgChildRunCanceller 头注）。
      useFactory: (db: DatabasePort, executor: SubtaskRunExecutor | null) => new PgChildRunCanceller(db, executor ?? undefined),
      inject: [DATABASE_PORT, { token: SUBTASK_RUN_EXECUTOR, optional: true }],
    },
  {
      provide: STANDARD_WEB_SERVICE,
      useFactory: createStandardWebService,
    },
  {
      provide: STANDARD_BROWSER_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, db: DatabasePort) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        const endpoint = process.env.WORKSPACEX_BROWSER_MCP_ENDPOINT;
        return owner && socketPath && endpoint ? new PlaywrightMcpBrowserAdapter(
          owner, bound => createNativeDraftSession({socketPath,...bound}), authority,
          new PgBrowserExecutionReceipts(db), new PublicBrowserNetworkPolicy(),
          new RemotePlaywrightMcpSessionFactory(endpoint),
        ) : null;
      },
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, DATABASE_PORT],
    },
  {
      provide: SKILL_DRAFT_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, objects: ObjectStore) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        return owner && socketPath ? new DefaultSkillDraftService(owner,
          bound => createNativeDraftSession({socketPath,...bound}), authority, objects) : null;
      },
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, OBJECT_STORE],
    },
  {
      provide: SKILL_ARTIFACT_IMPORT_DEPS,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore) =>
        ({artifacts:new PgArtifactStore(db),repo,ids,chat,objects,identities:repo,imports:new PgSkillStarterImportRepository(db)}),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, OBJECT_STORE],
    },
  { provide: McpCredentialExecutionBroker, useFactory: mcpCredentialBrokerFromEnv },
  {
      provide: MCP_EXECUTION_SNAPSHOT,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, broker: McpCredentialExecutionBroker | null) =>
        new PgMcpExecutionSnapshot(db, new PgParentRunControlReader(db), authority, {repo,ids,chat}, createHttpMcpExecution(), broker ?? undefined),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, McpCredentialExecutionBroker],
    },
  {
      provide: STANDARD_AUDIO_SERVICE,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore, provider: AsrProviderPort, stages: AidtStagesService, agents: AidtNativeAgents) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        if (!owner || !socketPath || !provider.isConfigured() || !provider.modelRef) return null;
        return new DefaultStandardAudioService(owner, new PgNativeRunInputs(db, objects, {repo, ids, chat}),
          bound => ({...createNativeDraftSession({socketPath, ...bound}), execute: createNativeDocumentSession({socketPath, ...bound}).execute}),
          authority, repo, objects, provider,true, new AidtInterviewAudio(new PgAidtNativeRunInputRepository(db), agents, stages));
      },
      inject: [DATABASE_PORT, NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY,
        DECISION_ID_FACTORY, CHAT_REPOSITORY, OBJECT_STORE, ASR_PROVIDER, AIDT_STAGES_SERVICE, AIDT_NATIVE_AGENTS],
    },
  {
      provide: STANDARD_IMAGE_SERVICE,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, objects: ObjectStore,nativeWiring:NativeQuotaWiring|null) => {
        const requestAccounting=true;
        const socketPath=process.env.NATIVE_SESSION_SOCKET, selected=selectImageProvider(process.env,requestAccounting?new PgImageRequestAccounting(db):undefined,nativeWiring?.image??new PgCreditImageAdmission(db));
        if (!owner || !socketPath || !selected) return null;
        return new DefaultStandardImageService(owner,new PgNativeRunInputs(db,objects,{repo,ids,chat}),
          bound => ({...createNativeDraftSession({socketPath,...bound}),execute:createNativeDocumentSession({socketPath,...bound}).execute}),
          authority,repo,objects,selected.provider,createGeneratedImageDownloader(),requestAccounting||process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1");
      },
      inject: [DATABASE_PORT,NATIVE_SESSION_OWNER,TOOL_EXECUTION_AUTHORITY,IDENTITY_REPOSITORY,
        DECISION_ID_FACTORY,CHAT_REPOSITORY,OBJECT_STORE,NATIVE_AI_QUOTA_RUNTIME_WIRING],
    },
  { provide: NATIVE_FILE_DELEGATION, useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, objects: ObjectStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) => new NativeFileDelegationProof(db, authority, new PgNativeRunInputs(db, objects, {repo, ids, chat})), inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY] },
  { provide: PgScheduleNotifications, useFactory: (db: DatabasePort, repo: IdentityRepository) => new PgScheduleNotifications(db, repo), inject: [DATABASE_PORT, IDENTITY_REPOSITORY] },
  { provide: SCHEDULED_RUN_NOTIFIER, useExisting: PgScheduleNotifications },
  { provide: SCHEDULE_NOTIFICATIONS, useExisting: PgScheduleNotifications },
  {
      provide: STANDARD_SCHEDULE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository,
        ids: DecisionIdFactory, chat: ChatRepository, runs: AgentRunStore,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort, model: ModelCallPort, titleModel: ThreadTitleModelConfig,
        logger: LoggerPort, workflows: WorkflowRuntimeService, notifier?: ScheduledRunNotifier) => {
        if (process.env.KERNEL_STANDARD_SCHEDULER !== "1") return null;
        const provider = new PgBossScheduler(db, code => logger.error(code, {traceId:randomUUID(),err:code}));
        const gateway = new ScheduledChatRunGateway({repo,ids,chat,commands,publishedAgents,threadMounts,enabledSkills,
          model,titleModel,log: () => logger.error("schedule_chat_failed", {traceId:randomUUID(),err:"schedule_chat_failed"})},
          orgId => executor.kick(orgId));
        const pgStandardSchedule = new PgStandardSchedule({db,authority,visibility:{repo,ids,chat,runs},provider,gateway,notifier});
        // WF06「pg-boss 泛化」：{kind:'workflow',triggerId} 唤醒 Workflow 定时触发器；其余（原
        // agent-run `{orgId,scheduleId}`）payload 原样交给既有 handler，行为不变（兼容）。
        const deliver = createGeneralizedScheduleHandler<ScheduleWake>(
          (job) => pgStandardSchedule.deliver(job),
          (job) => workflows.deliverScheduledTrigger(job),
        );
        return new StandardScheduleRuntime(provider, { invoke: (...args) => pgStandardSchedule.invoke(...args), deliver });
      },
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY,
        CHAT_REPOSITORY, AGENT_RUN_STORE, CHAT_MESSAGE_COMMAND_REPOSITORY, PUBLISHED_AGENT_READER,
        THREAD_MOUNTED_SKILL_READER, ENABLED_SKILL_VERSION_READER, AGENT_RUN_EXECUTOR,
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, WORKFLOW_RUNTIME_SERVICE,
        {token:SCHEDULED_RUN_NOTIFIER,optional:true}],
    },
  {
      provide: STANDARD_SQL_SOURCE,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) =>
        new PgStandardSqlSource(db, authority, { repo, ids, chat }),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
  {
      provide: SUBTASK_CONTEXT_RESOLVER,
      useFactory: (runs: AgentRunStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, knowledge: StandardContextService) =>
        new StandardSubtaskContextResolver(runs, { repo, ids, chat }, knowledge),
      inject: [AGENT_RUN_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, STANDARD_CONTEXT_SERVICE],
    },
  {
      provide: STANDARD_SUBTASK_SERVICE,
      useFactory: (owner: NativeSessionOwner | null, authority: ToolExecutionAuthority, sources: StandardSubtaskContextResolver, store: PgSubtaskRunStore, executor: SubtaskRunExecutor) =>
        owner ? new DefaultStandardSubtaskService(owner, authority, sources, store, executor) : null,
      inject: [NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, SUBTASK_CONTEXT_RESOLVER, SUBTASK_RUN_STORE, SUBTASK_RUN_EXECUTOR],
    },
  {
      provide: STANDARD_DOCUMENT_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, owner: NativeSessionOwner | null, authority: ToolExecutionAuthority,
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) => {
        const socketPath = process.env.NATIVE_SESSION_SOCKET;
        if (!owner || !socketPath) return { parse: async () => { throw new Error("document_parse_unavailable"); } };
        return new DefaultStandardDocumentService(owner, new PgNativeRunInputs(db,objects,{repo,ids,chat}),
          bound => createNativeDocumentSession({socketPath,...bound}), authority);
      },
      inject: [DATABASE_PORT, OBJECT_STORE, NATIVE_SESSION_OWNER, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
  {
      provide: STANDARD_CANVAS_SERVICE,
      useFactory: (instances: CanvasInstanceRepository, repo: IdentityRepository, ids: DecisionIdFactory) =>
        new StandardCanvasService({ instances, auth: { repo, ids } }),
      inject: [CANVAS_INSTANCE_REPOSITORY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
    },
  {
      provide: STANDARD_CONTEXT_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, identity: IdentityRepository, decisions: DecisionIdFactory,
        chat: ChatRepository, lists: ProjectListRepository, overview: ProjectOverviewRepository,
        bindings: BindingDeps["bindings"], artifacts: BindingDeps["artifacts"], ids: BindingDeps["ids"], provenance: BindingDeps["provenance"], embeddings: EmbeddingPort | null, rerank: RerankPort | null) => {
        const auth = { repo: identity, ids: decisions };
        const index = new PgOrganizationKnowledgeIndex(db, auth);
        return new StandardContextService({ repo: lists, identity },
          { repo: overview, auth, binding: { bindings, artifacts, auth, ids, provenance } },
          new OrganizationContextSource(index, auth,
            new StandardContextSource(new PgFileRetrieval(db), objects, { ...auth, chat }),
            new OrganizationHybridRetrieval(index, auth, embeddings && rerank ? { retriever: new PgSegmentRetriever(db), embeddings, rerank } : undefined)));
      },
      inject: [DATABASE_PORT, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY,
        PROJECT_LIST_REPOSITORY, PROJECT_OVERVIEW_REPOSITORY, BINDING_REPOSITORY, ARTIFACT_REPOSITORY, ID_FACTORY, PROVENANCE_WRITER, EMBEDDING_PORT, RERANK_PORT],
    },
  {
      provide: STANDARD_MEMORY_PROOF,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository) =>
        new PgStandardMemoryProof(db, authority, { repo, ids, chat }),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY],
    },
  {
      // issue #4344：agent 的记忆工具 `wx_remember` = 在这一轮上开 F17 的「记住」确认卡（同一个 MEMORY_CARD_PORT）。
      provide: STANDARD_REMEMBER,
      useFactory: (db: DatabasePort, authority: ToolExecutionAuthority, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, cards: MemoryCardPort, runs: AgentRunStore) =>
        new PgStandardRemember(db, authority, { repo, ids, chat }, cards, runs),
      inject: [DATABASE_PORT, TOOL_EXECUTION_AUTHORITY, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, MEMORY_CARD_PORT, AGENT_RUN_STORE],
    },
  {
      provide: NATIVE_OUTPUT_STAGING,
      useFactory: (db: DatabasePort, owner: NativeSessionOwner | null, objects: ObjectStore, authority: ToolExecutionAuthority) => {
        if (!owner) return null;
        const socketPath = process.env.NATIVE_SESSION_SOCKET!;
        return new PgNativeOutputStaging(db, owner, objects, authority,
          resolved => createNativeSessionFiles({ socketPath, sessionId: resolved.sessionId, token: resolved.token }));
      },
      inject: [DATABASE_PORT, NATIVE_SESSION_OWNER, OBJECT_STORE, TOOL_EXECUTION_AUTHORITY],
    },
  {
      provide: NATIVE_SESSION_OWNER,
      useFactory: (db: DatabasePort, objects: ObjectStore, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, mcp: McpExecutionSnapshot) => {
        const socket=process.env.NATIVE_SESSION_SOCKET, key=process.env.NATIVE_SESSION_BINDING_KEY;
        if (process.env.KERNEL_NATIVE_RUNTIME === "1" && (!socket || !key)) throw new Error("native_runtime_configuration_missing");
        // #3033：native 准入开着，就必须有 API→Deep Agent 的回调地址。它在 provider 配置里
        // 是可选的（`subtaskCallbackBaseUrl?`），所以此前 5c 放行、到运行时 `runControlConfig`
        // 才发现 `supportsLiveInterjections()` 为 false——每条 chat 瞬间 MODEL_CALL_FAILED，
        // 0 秒 0 工具。在 DI 层抛，且措辞用 verify-required-env.ts 的 EXTRACTORS 认得的形状
        // （`missing env var X`），让 5c 在重启前点名它，而不是让用户在聊天框里发现。
        if (process.env.KERNEL_NATIVE_RUNTIME === "1" && !(process.env.KERNEL_SUBTASK_CALLBACK_BASE_URL ?? "").trim()) throw new Error("missing env var KERNEL_SUBTASK_CALLBACK_BASE_URL");
        return socket && key ? new PgNativeSessionOwner(db,new PgParentRunControlReader(db),createNativeSessionTransport(socket),key,new PgNativeRunInputs(db,objects,{repo,ids,chat}),mcp) : null;
      },
      inject: [DATABASE_PORT, OBJECT_STORE, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, MCP_EXECUTION_SNAPSHOT],
    },
  {
      provide: PARENT_RUN_CONTROL,
      useFactory: (db: DatabasePort, children?: ChildRunCanceller) => new ParentRunControl(new PgParentRunControlReader(db), children),
      inject: [DATABASE_PORT, { token: CHILD_RUN_CANCELLER, optional: true }],
    },
  {
      provide: TOOL_EXECUTION_AUTHORITY,
      useFactory: (db: DatabasePort, runs: AgentRunStore, grants: ToolPermissionGrantStore) =>
        new ToolExecutionAuthority(new PgParentRunControlReader(db), runs, grants, input => new PgReportFileJobStore(db).artifactPolicyForRun(input)),
      inject: [DATABASE_PORT, AGENT_RUN_STORE, TOOL_PERMISSION_GRANT_STORE],
    },
  {
      provide: TOOL_PERMISSION_GRANT_STORE,
      useFactory: (db: DatabasePort) => new PgToolPermissionGrantRepository(db),
      inject: [DATABASE_PORT],
    },
  // #459: declarative-contract Skills. The provider hands out a *factory* -- the scoped
    // repository cannot be constructed without a tenant, so there is no "untenanted skill
    // repository" object for a forgetful caller to reach for.
    {
      provide: SKILL_CONTRACT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgSkillContractRepository(db),
      inject: [DATABASE_PORT],
    },
  // #459: both of these stand in for data sources that do not exist anywhere in the repo
    // yet (submitter data-scope grants; a durable security-audit table). Neither fails open
    // -- see the reasoning in `infrastructure/skill/skill-gate-adapters.ts`.
    { provide: SKILL_SUBMITTER_GRANTS, useFactory: () => new FailClosedSubmitterGrants() },
  // Live steering survives gateway restarts and is acknowledged at a kernel boundary.
    {
      provide: INTERJECTION_STORE,
      useFactory: (db: DatabasePort) => new PgInterjectionStore(db),
      inject: [DATABASE_PORT],
    },
  // #467: same factory shape and same reason as SKILL_CONTRACT_REPOSITORY above --
    // a thread mount store that is not bound to a tenant must not be constructible.
    {
      provide: THREAD_MOUNT_STORE,
      useFactory: (db: DatabasePort) => new PgThreadMountStore(db),
      inject: [DATABASE_PORT],
    },
  // F176: same factory shape and same reason as the two above -- `rateMessage.in` has no
    // `orgId` (only `messageId`), so a rating repository not bound to a tenant would be a
    // thing that can write a rating into somebody else's organization.
    {
      provide: MESSAGE_RATING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgMessageRatingRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: SKILL_SECURITY_AUDIT,
      useFactory: (logger: LoggerPort) => new LoggingSkillSecurityAudit(logger),
      inject: [LOGGER_PORT],
    },
];
