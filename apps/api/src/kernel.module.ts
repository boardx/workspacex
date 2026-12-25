/**
 * Root NestJS composition module for WorkspaceX API.
 * Domain provider groups are assembled in `./kernel/*.providers.ts`; providers
 * pinned by static security/permission boundary guards remain directly here.
 */
import { kernelIdentityProviders } from "./kernel/kernel-identity.providers";
import { kernelProjectChatProviders } from "./kernel/kernel-project-chat.providers";
import { kernelAgentSkillProviders } from "./kernel/kernel-agent-skill.providers";
import { kernelResearchInterviewProviders } from "./kernel/kernel-research-interview.providers";
import { BOARD_AGENT_API_ACCEPTANCE, kernelAssetCanvasProviders } from "./kernel/kernel-asset-canvas.providers";
import { kernelKnowledgeRetrievalProviders } from "./kernel/kernel-knowledge-retrieval.providers";
import * as catalogAuthorStorage from "./infrastructure/ai-catalog/author-storage";
import { PlatformSkillReviewController } from "./interface/controllers/platform-skill-review.controller";
import { AI_CATALOG_ADMIN_SERVICE, AiCatalogAdminService } from "./application/ai-catalog/admin-service";
import { AI_CATALOG_STORAGE, type AiCatalogStorage } from "./application/ai-catalog/storage-port";
import { catalogIdempotency, catalogTargetExists, catalogAudit, catalogMarkManaged, catalogMarkPublished, catalogPublications, catalogPublicationExists, catalogMissingAgentSkills, catalogLockOrganization, catalogFindEnablement, catalogClearEnablement, catalogRecordEnablement, catalogDefinition, catalogEntries, catalogWrite, catalogPublish, catalogDisable } from "./infrastructure/ai-catalog/catalog-storage";
import { readPublishedCatalogAgent } from "./infrastructure/ai-catalog/agent-adapter";
import { readPublishedCatalogSkill } from "./infrastructure/skill/ai-catalog-skill-storage";
import { AiCatalogAdminController } from "./interface/controllers/ai-catalog-admin.controller";
import { LocalizationModule } from "./localization.module";
import { AuxiliaryModelUsageController } from "./interface/controllers/auxiliary-model-usage.controller";
import { KnowledgeEmbeddingUsageController } from "./interface/controllers/knowledge-embedding-usage.controller";
import { creditUsageMeter } from "./infrastructure/billing/credit-usage-meter";
import { PgCreditImageAdmission } from "./infrastructure/billing/pg-credit-image-admission";
import { creditModelGateway } from "./infrastructure/billing/credit-model-gateway";
import { InterviewExpertLibraryController } from "./interface/controllers/interview-expert-library.controller";
import { CORE_MODEL_RUNTIME_GUARD, createCoreModelRuntimeGuard, guardCoreModelCalls, type CoreModelRuntimeGuard } from "./infrastructure/model/core-model-runtime-guard";
import { PLATFORM_MODEL_TEST_CONFIGURATION } from "./infrastructure/model/model-testbench-providers";
import type { PlatformModelTestWiringConfig } from "./infrastructure/model/platform-test-wiring";
import { PlatformModelTestController } from "./interface/controllers/platform-model-test.controller";
import { OrgCoreModelController } from "./interface/controllers/org-core-model.controller";
import { ORG_CORE_MODEL_AVAILABILITY, type OrgCoreModelAvailability } from "./application/model/org-core-model-ports";
import { VerifiedOrgCoreModelAvailability } from "./infrastructure/model/org-core-model-availability";
import { ArtifactEmbeddingUsageController } from "./interface/controllers/artifact-embedding-usage.controller";
import { AI_QUOTA_RUNTIME_CONFIGURATION, AI_QUOTA_RUNTIME_WIRING, createAiQuotaRuntimeWiring, type AiQuotaRuntimeConfiguration, type AiQuotaRuntimeWiring } from "./infrastructure/agent-run/ai-runtime-wiring";
import type { DynamicModule } from "@nestjs/common";
import type { ModelPoolRepository } from "./application/model/ports";
import { PgAiAdmissionRepository } from "./infrastructure/auth/pg-ai-admission-repository";
import { AiUsageController } from "./interface/controllers/ai-usage.controller";
import { enterpriseManagementControllers } from "./enterprise-management.wiring";
import { PlatformOrganizationController } from "./interface/controllers/platform-organization.controller";
import { OfficialRoleUpgradeController } from "./interface/controllers/official-role-upgrade.controller";
import { WhiteboardShareController } from "./interface/controllers/whiteboard-share.controller";
import { WhiteboardAssetsController } from "./interface/controllers/whiteboard-assets.controller";
import { WhiteboardFilesController } from "./interface/controllers/whiteboard-files.controller";
import { WHITEBOARD_COLLABORATION_STORE } from "./application/whiteboard/collaboration-ports";
import { PgWhiteboardCollaborationStore } from "./infrastructure/whiteboard/pg-collaboration-store";
import { WorkerWhiteboardUpdateValidator } from "./infrastructure/whiteboard/update-validator";
import { BoardThumbnailController } from "./interface/controllers/board-thumbnail.controller";
import { WhiteboardController, WhiteboardTagController } from "./interface/controllers/whiteboard.controller";
import { DUPLICATE_BOARD_SERVICE } from "./application/whiteboard/ports";
import { BOARD_CONTENT_COPY_PORT, type BoardContentCopyPort } from "./application/whiteboard/board-content-copy-port";
import { DuplicateBoard } from "./application/whiteboard/duplicate-board";
import { WhiteboardPortableController } from "./interface/controllers/whiteboard-portable.controller";
import { WhiteboardImportController } from "./interface/controllers/whiteboard-import.controller";
import { WhiteboardOperationController } from "./interface/controllers/whiteboard-operation.controller";
import { WhiteboardServiceActorController } from "./interface/controllers/whiteboard-service-actor.controller";
import { PgWhiteboardProjectAccess } from "./infrastructure/whiteboard/pg-whiteboard-project-access";
import { PgBoardContentCopyStore } from "./infrastructure/whiteboard/pg-board-content-copy-store";
import { SurveyAttachmentController } from "./interface/controllers/survey-attachment.controller";
import { SurveyController, PublicSurveyController } from "./interface/controllers/survey.controller";
import { SurveyMarkdownProposalController } from "./interface/controllers/survey-markdown-proposal.controller";
import { StandardArtifactDownloadController } from "./interface/controllers/standard-artifact-download.controller";
import { StandardRunStatusController } from "./interface/controllers/standard-run-status.controller";
import { StandardRunCancelController } from "./interface/controllers/standard-run-cancel.controller";
import { EMBEDDING_PORT, type EmbeddingPort } from "./application/retrieval/ports";
import { ArtifactIndexingController } from "./interface/controllers/artifact-indexing.controller";
import { NativeFileDelegationController } from "./interface/controllers/native-file-delegation.controller";
import { ScheduleNotificationsController } from "./interface/controllers/schedule-notifications.controller";
import { StandardAudioController } from "./interface/controllers/standard-audio.controller";
import { StandardImageController } from "./interface/controllers/standard-image.controller";
import { createGeneratedImageDownloader } from "./infrastructure/agent-run/generated-image-downloader";
import { DurableImageModelProvider } from "./infrastructure/agent-run/durable-image-model-provider";
import { StandardScheduleController } from "./interface/controllers/standard-schedule.controller";
import { SkillDraftController } from "./interface/controllers/skill-draft.controller";
import { SkillArtifactImportController } from "./interface/controllers/skill-artifact-import.controller";
import { McpExecutionSnapshotController } from "./interface/controllers/mcp-execution-snapshot.controller";
import { StandardSubtaskToolsController } from "./interface/controllers/standard-subtask-tools.controller";
import { StandardDocumentToolsController } from "./interface/controllers/standard-document-tools.controller";
import { StandardSqlSourceController } from "./interface/controllers/standard-sql-source.controller";
import { StandardCanvasToolsController } from "./interface/controllers/standard-canvas-tools.controller";
import { StandardAidtToolsController } from "./interface/controllers/standard-aidt-tools.controller";
import { StandardContextToolsController } from "./interface/controllers/standard-context-tools.controller";
import { StandardBrowserToolsController } from "./interface/controllers/standard-browser-tools.controller";
import { StandardMemoryProofController } from "./interface/controllers/standard-memory-proof.controller";
import { StandardRememberController } from "./interface/controllers/standard-remember.controller";
import { StandardWebToolsController } from "./interface/controllers/standard-web-tools.controller";
import { NATIVE_OUTPUT_STAGING, type NativeOutputStaging } from "./application/agent-run/native-output-staging";
import { NativeOutputStagingController } from "./interface/controllers/native-output-staging.controller";
import { NativeSessionController } from "./interface/controllers/native-session.controller";
import { NATIVE_SESSION_OWNER, type NativeSessionOwner } from "./application/agent-run/native-session-owner";
import { Module } from "@nestjs/common";
import { BillingModule } from "./billing.module";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { DATABASE_PORT } from "./application/ports/database.port";
import { LOGGER_PORT, type LoggerPort } from "./application/ports/logger.port";
import { SystemDebugTraceController } from "./interface/controllers/system-debug-trace.controller";
import { capabilityAvailability } from "@repo/contracts/deployment";
import { readDeploymentEdition } from "./infrastructure/deployment/edition";
import { AuthController } from "./interface/controllers/auth.controller";
import { AllExceptionsFilter } from "./interface/filters/all-exceptions.filter";
import { PrincipalGuard } from "./interface/guards/principal.guard";
import { HealthController } from "./interface/controllers/health.controller";
import { KernelProbeController } from "./interface/controllers/kernel-probe.controller";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "./application/identity/ports";
import { IdentityPersistenceModule } from "./infrastructure/identity/identity-persistence.module";
import { IdentityController } from "./interface/controllers/identity.controller";
import { LocalOrgController } from "./interface/controllers/local-org.controller";
import { LocalSyncController } from "./interface/controllers/local-sync.controller";
import { LOCAL_SYNC_REPOSITORY, PgLocalSyncRepository } from "./infrastructure/persistence/pg-local-sync-repository";
import { LocalExportController } from "./interface/controllers/local-export.controller";
import { OBJECT_STORE, type ObjectStore } from "./application/artifact/ports";
import { CapabilityController } from "./interface/controllers/capability.controller";
import { SkillStarterImportController } from "./interface/controllers/skill-starter-import.controller";
import { WorkSkillCatalogController } from "./interface/controllers/work-skill-catalog.controller";
import { WorkGateStatusController } from "./interface/controllers/work-gate-status.controller";
import { SkillUrlImportController } from "./interface/controllers/skill-url-import.controller";
import { composeImportSkillFromUrlDeps } from "./infrastructure/skill/url-import-composition";
import { IMPORT_SKILL_FROM_URL_DEPS_FACTORY } from "./application/skill-import/import-skill-from-url";
import { AgentUrlImportController } from "./interface/controllers/agent-url-import.controller";
import { McpRemoteDiscoveryController } from "./interface/controllers/mcp-remote-discovery.controller";
import { McpServersController } from "./interface/controllers/mcp-servers.controller";
import { AgentStarterImportController } from "./interface/controllers/agent-starter-import.controller";
import { AgentSkillPinsController } from "./interface/controllers/agent-skill-pins.controller";
import { SkillVersionEditController } from "./interface/controllers/skill-version-edit.controller";
import { SkillFileEditController } from "./interface/controllers/skill-file-edit.controller";
import { ProvenanceController } from "./interface/controllers/provenance.controller";
import { ArtifactBindingController } from "./interface/controllers/artifact-binding.controller";
import { ArtifactReferenceController } from "./interface/controllers/artifact-reference.controller";
import { EvidenceWithdrawalController } from "./interface/controllers/evidence-withdrawal.controller";
import type { DatabasePort } from "./application/ports/database.port";
import { PgPlanLedgerRepository } from "./infrastructure/plan-control/pg-plan-ledger-repository";
import { AuthRegistrationController } from "./interface/controllers/auth-registration.controller";
import { EmailVerificationController } from "./interface/controllers/email-verification.controller";
import { AuthOrgController } from "./interface/controllers/auth-org.controller";
import { OrgAdminScopeController } from "./interface/controllers/org-admin-scope.controller";
import { WorkspaceFriendsController } from "./interface/controllers/workspace-friends.controller";
import { WorkspaceMessagingController } from "./interface/controllers/workspace-messaging.controller";
import { WorkspaceMessagingAiController } from "./interface/controllers/workspace-messaging-ai.controller";
import { WorkspaceSpatial3dController } from "./interface/controllers/workspace-spatial-3d.controller";
import { NotificationPreferencesController } from "./interface/controllers/notification-preferences.controller";
import { InterviewScopeController } from "./interface/controllers/interview-scope.controller";
import { DigitalInterviewController } from "./interface/controllers/digital-interview.controller";
import { DigitalInterviewStudioController } from "./interface/controllers/digital-interview-studio.controller";
import { ExpertAvatarPreferenceController } from "./interface/controllers/expert-avatar-preference.controller";
import { InterviewMarkdownReportReviewController } from "./interface/controllers/interview-markdown-report-review.controller";
import { InterviewMarkdownAttachmentController } from "./interface/controllers/interview-markdown-attachment.controller";
import { InterviewInsightController } from "./interface/controllers/interview-insight.controller";
import { ReportFilesController } from "./interface/controllers/report-files.controller";
import { GuidedResearchController } from "./interface/controllers/guided-research.controller";
import { PgChatRepository } from "./infrastructure/chat/pg-chat-repository";
import { ChatAttachmentController } from "./interface/controllers/chat-attachment.controller";
import { ChatShareController } from "./interface/controllers/chat-share.controller";
import { ChatController } from "./interface/controllers/chat.controller";
import { AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT, RUN_EVENT_BUS, TOKEN_USAGE_METER, type AgentRunStore, type ModelCallPort, type TokenUsageMeterPort } from "./application/agent-run/ports";
import type { RunEventBusPort } from "./application/agent-run/run-event-bus";
import { INTERJECTION_STORE, type InterjectionStore } from "./application/agent-run/interjection-store";
import { PgFileRetrieval } from "./infrastructure/agent-run/pg-file-retrieval";
import { PgAgentRunContextSnapshot } from "./infrastructure/agent-run/pg-agent-run-context-snapshot";
import { PgRunImageInput } from "./infrastructure/agent-run/pg-run-image-input";
import { PgToolTraceContext } from "./infrastructure/agent-run/pg-tool-trace-context";
import { createCanvasTemplateGuidancePort } from "./application/agent-run/canvas-template-guidance";
import { TOOL_PERMISSION_GRANT_STORE, type ToolPermissionGrantStore } from "./application/agent-run/tool-permission-grants";
import { ConfiguredModelProvider, readModelProviderConfig } from "./infrastructure/agent-run/configured-model-provider";
import { DEEP_RESEARCH_PROVIDER_NAME, DeepResearchModelProvider, readDeepResearchProviderConfig } from "./infrastructure/agent-run/deep-research-model-provider";
import { DEEP_AGENT_PROVIDER_NAME, DeepAgentModelProvider, readDeepAgentProviderConfig } from "./infrastructure/agent-run/deep-agent-model-provider";
import { BAILIAN_IMAGE_PROVIDER_NAME, BailianImageProvider, readBailianImageProviderConfig } from "./infrastructure/agent-run/bailian-image-provider";
import { RoutingModelCallPort } from "./infrastructure/agent-run/routing-model-call-port";
import { kernelServedProviders, readLoopbackProviderAliases, withLoopbackProviderAliases } from "./infrastructure/agent-run/loopback-provider-aliases";
import { AgentRunExecutor } from "./infrastructure/agent-run/agent-run-executor";
import { INTERJECTION_CARRY_OVER_DELIVERY, type InterjectionCarryOverDelivery } from "./application/agent-run/interjection-carry-over";
import { ARTIFACT_CONTINUATION_READER, type ArtifactContinuationReader } from "./application/artifacts-steering/artifact-execution";
import { ThreadMessageQueueController } from "./interface/controllers/thread-message-queue.controller";
import { NotificationsController } from "./interface/controllers/notifications.controller";
import { AgentArtifactController } from "./interface/controllers/agent-artifact.controller";
import { RUNTIME_MODEL_USAGE } from "./application/agent-run/runtime-model-usage";
import { PgRuntimeModelUsageRepository } from "./infrastructure/auth/pg-runtime-model-usage-repository";
import { RuntimeModelUsageController } from "./interface/controllers/runtime-model-usage.controller";
import { RunInterjectionController } from "./interface/controllers/run-interjection.controller";
import { ToolPermissionGrantController } from "./interface/controllers/tool-permission-grant.controller";
import { WorkflowCapabilityGrantController } from "./interface/controllers/workflow-capability-grant.controller";
import { DocumentGenerationAutoApproveController } from "./interface/controllers/document-generation-auto-approve.controller";
import { AgentRunController } from "./interface/controllers/agent-run.controller";
import { SubtaskRunController } from "./interface/controllers/subtask-run.controller";
import { CopilotkitAguiController } from "./interface/controllers/copilotkit-agui.controller";
import { PlanControlController } from "./interface/controllers/plan-control.controller";
import { BoardController } from "./interface/controllers/board.controller";
import { AgentTrialRunController } from "./interface/controllers/agent-trial-run.controller";
import { ChatFollowUpSuggestionsController } from "./interface/controllers/chat-followup-suggestions.controller";
import { SkillTrialRunController } from "./interface/controllers/skill-trial-run.controller";
import { SKILL_SANDBOX_PORT, type SkillSandboxPort } from "./application/skill/skill-sandbox-port";
import { configuredSkillSandboxAddress } from "./infrastructure/skill/http-skill-sandbox";
import { AgentController } from "./interface/controllers/agent.controller";
import { AgentRoleController } from "./interface/controllers/agent-role.controller";
import { EscalationDecisionController } from "./interface/controllers/escalation-decision.controller";
import { AgentHandoffController } from "./interface/controllers/agent-handoff.controller";
import { PgAgentHandoffStore } from "./infrastructure/agent/pg-agent-handoff-store";
import { AgentDirectoryController } from "./interface/controllers/agent-directory.controller";
import { AgentPublishController } from "./interface/controllers/agent-publish.controller";
import { MessageRatingController } from "./interface/controllers/message-rating.controller";
import { FeedbackController } from "./interface/controllers/feedback.controller";
import { SystemErrorLogController } from "./interface/controllers/system-error-log.controller";
import { InboxController } from "./interface/controllers/inbox.controller";
import { DesignWorkbenchController, PublicDesignShareController } from "./interface/controllers/design-workbench.controller";
import { SystemMailController } from "./interface/controllers/system-mail.controller";
import { ServiceAlertSettingsController } from "./interface/controllers/service-alert-settings.controller";
import { SystemUptimeController } from "./interface/controllers/system-uptime.controller";
import { SystemTelemetryController } from "./interface/controllers/system-telemetry.controller";
import { CrmContactController } from "./interface/controllers/crm-contact.controller";
import { FIRST_VALUE_RECORDER, FirstValueRecorder } from "./application/first-value/first-value-recorder";
import { FirstValueController } from "./interface/controllers/first-value.controller";
import { KG_EXTRACTION_QUEUE_PORT } from "./application/knowledge-graph/ports";
import { KnowledgeGraphController } from "./interface/controllers/knowledge-graph.controller";
import { KnowledgeShareController } from "./interface/controllers/knowledge-share.controller";
import { PlatformExtractionSettingController } from "./interface/controllers/platform-extraction-setting.controller";
import { PlatformMemoryOpsController } from "./interface/controllers/platform-memory-ops.controller";
import { KnowledgeConsolidationController } from "./interface/controllers/knowledge-consolidation.controller";
import { KG_EXTRACTION_SLO_COUNTS_PORT } from "./application/knowledge-graph/s8-ports";
import { PgKgExtractionSloCounts } from "./infrastructure/knowledge-graph/pg-kg-consolidation";
import { PgKgExtraction } from "./infrastructure/knowledge-graph/pg-kg-extraction";
import { newKgId } from "./application/knowledge-graph/ids";
import { PgKgConflict } from "./infrastructure/knowledge-graph/pg-kg-conflict";
import { PgKgAutoCopy } from "./infrastructure/knowledge-graph/pg-kg-auto-copy";
import { PgMemoryCard } from "./infrastructure/knowledge-graph/pg-memory-card";
import { PgOntologyStore } from "./infrastructure/knowledge-graph/pg-ontology-store";
import { PgKnowledgeRecall } from "./infrastructure/knowledge-graph/pg-knowledge-recall";
import { SkillController } from "./interface/controllers/skill.controller";
import { SkillReviewController } from "./interface/controllers/skill-review.controller";
import { SkillMountController } from "./interface/controllers/skill-mount.controller";
import { OrgInviteController } from "./interface/controllers/org-invite.controller";
import { OrgInviteLinkController } from "./interface/controllers/org-invite-link.controller";
import { CheckinBoardController } from "./interface/controllers/checkin-board.controller";
import { ProjectInviteController } from "./interface/controllers/project-invite.controller";
import { HomeConfigController } from "./interface/controllers/home-config.controller";
import { HomeProjectPreviewsController } from "./interface/controllers/home-project-previews.controller";
import { OrgAdminManagementController } from "./interface/controllers/org-admin-management.controller";
import { PlatformAccessController } from "./interface/controllers/platform-access.controller";
import { PlatformMemberController } from "./interface/controllers/platform-member.controller";
import { FilesDeletionController } from "./interface/controllers/files-deletion.controller";
import { FilesBrowserController } from "./interface/controllers/files-browser.controller";
import { FilesDeliveryController } from "./interface/controllers/files-delivery.controller";
import { ArtifactFileVersionsController } from "./interface/controllers/artifact-file-versions.controller";
import { FilesExportController } from "./interface/controllers/files-export.controller";
import { FilesRenameController } from "./interface/controllers/files-rename.controller";
import { FilesRetentionController } from "./interface/controllers/files-retention.controller";
import { DeviceSessionController } from "./interface/controllers/device-session.controller";
import { ProjectInvitationController } from "./interface/controllers/project-invitation.controller";
import { ProjectController } from "./interface/controllers/project.controller";
import { AidtGroupsController } from "./interface/controllers/aidt-groups.controller";
import { AidtCoursesController } from "./interface/controllers/aidt-courses.controller";
import { AidtStagesController } from "./interface/controllers/aidt-stages.controller";
import { ProjectMemberChatController } from "./interface/controllers/project-member-chat.controller";
import { AidtRawFilesController } from "./interface/controllers/aidt-raw-files.controller";
import { AidtRunContextController } from "./interface/controllers/aidt-run-context.controller";
import { AIDT_RUN_CONTEXT_EXECUTION, type AidtRunContextExecutionPort } from "./application/aidt-run-context/ports";
import { ProjectAiSettingsController } from "./interface/controllers/project-ai-settings.controller";
import { ProjectBrainController } from "./interface/controllers/project-brain.controller";
import { ConsultingIoBoardController } from "./interface/controllers/consulting-io-board.controller";
import { AssetDirectoryController } from "./interface/controllers/asset-directory.controller";
import { AssetGovernanceController } from "./interface/controllers/asset-governance.controller";
import { CANVAS_TEMPLATE_REPOSITORY, type CanvasTemplateRepository } from "./application/canvas/template-ports";
import { CanvasTemplateController } from "./interface/controllers/canvas-template.controller";
import { CanvasSegmentSkillController } from "./interface/controllers/canvas-segment-skill.controller";
import { CanvasInstanceController } from "./interface/controllers/canvas-instance.controller";
import { BlueprintController } from "./interface/controllers/blueprint.controller";
import { ApplyBlueprintController } from "./interface/controllers/apply-blueprint.controller";
import { BlueprintChangeRequestController } from "./interface/controllers/blueprint-change-request.controller";
import { MODEL_POOL_REPOSITORY } from "./application/model/ports";
import { ModelController } from "./interface/controllers/model.controller";
import { RecordingController } from "./interface/controllers/recording.controller";
import { WorkflowRuntimeController } from "./interface/controllers/workflow-runtime.controller";
import { BoardRunCardsController } from "./interface/controllers/board-run-cards.controller";
import { ConsultingReleaseController } from "./interface/controllers/consulting-release.controller";
import { ConsultingPilotController } from "./interface/controllers/consulting-pilot.controller";
import { WORKFLOW_RUNTIME_SERVICE, type WorkflowRuntimeService } from "./application/workflow/workflow-runtime-service";

@Module({
  imports: [BillingModule, IdentityPersistenceModule, LocalizationModule],
  controllers: [
    PlatformSkillReviewController,
    AiCatalogAdminController,
    WhiteboardFilesController,
    WorkflowRuntimeController,
    ConsultingPilotController,
    ConsultingReleaseController,
    BoardRunCardsController,
    KnowledgeGraphController,
    KnowledgeShareController,
    PlatformExtractionSettingController,
    PlatformMemoryOpsController,
    KnowledgeConsolidationController,
    SurveyMarkdownProposalController, SurveyController, PublicSurveyController, SurveyAttachmentController,
    HealthController,
    KernelProbeController,
    IdentityController,
    ProvenanceController,
    CapabilityController,
    SkillStarterImportController,
    WorkSkillCatalogController,
    WorkGateStatusController,
    SkillUrlImportController,
    AgentUrlImportController,
    McpRemoteDiscoveryController,
    McpServersController,
    AgentStarterImportController,
    OfficialRoleUpgradeController,
    AgentSkillPinsController,
    SkillVersionEditController,
    SkillFileEditController,
    LocalOrgController,
    LocalSyncController,
    LocalExportController,
    ArtifactBindingController,
    AuthRegistrationController,
    EmailVerificationController,
    AuthController,
    ArtifactReferenceController,
    EvidenceWithdrawalController,
    AuthOrgController,
    OrgAdminScopeController,
    WorkspaceFriendsController,
    WorkspaceMessagingController,
    WorkspaceMessagingAiController,
    WorkspaceSpatial3dController,
    NotificationPreferencesController,
    InterviewMarkdownAttachmentController,
    InterviewExpertLibraryController,
    DigitalInterviewStudioController,
    DigitalInterviewController,
    ExpertAvatarPreferenceController,
    InterviewMarkdownReportReviewController,
    GuidedResearchController,
    ReportFilesController,
    InterviewScopeController,
    InterviewInsightController,
    ChatController,
    ChatShareController,
    ChatFollowUpSuggestionsController,
    ChatAttachmentController,
    OrgInviteController,
    OrgInviteLinkController,
    CheckinBoardController,
    ProjectInviteController,
    ProjectInvitationController,
    OrgAdminManagementController,
    HomeConfigController,
  HomeProjectPreviewsController,
    PlatformAccessController,
    PlatformMemberController,
    PlatformOrganizationController,
    ...enterpriseManagementControllers,
    OrgCoreModelController,
    PlatformModelTestController,
    AiUsageController,
    FilesBrowserController, FilesDeletionController,
    FilesDeliveryController,
    ArtifactFileVersionsController,
    FilesExportController,
    FilesRenameController,
    FilesRetentionController,
    DeviceSessionController,
    ProjectController,
    AidtStagesController, AidtRawFilesController,
    AidtGroupsController, AidtCoursesController, AidtRunContextController,
    ProjectMemberChatController,
    ProjectAiSettingsController,
    ProjectBrainController,
    ConsultingIoBoardController,
    AssetDirectoryController,
    AssetGovernanceController,
    CanvasTemplateController,
    CanvasSegmentSkillController,
    CanvasInstanceController,
    BlueprintController,
    ApplyBlueprintController,
    BlueprintChangeRequestController,
    RecordingController,
    AgentRunController,
    RunInterjectionController,
    AuxiliaryModelUsageController, RuntimeModelUsageController, ArtifactEmbeddingUsageController, KnowledgeEmbeddingUsageController,
    ToolPermissionGrantController,
    WorkflowCapabilityGrantController,
    DocumentGenerationAutoApproveController,
    StandardArtifactDownloadController, StandardRunStatusController, StandardRunCancelController,
    ArtifactIndexingController, NativeFileDelegationController, ScheduleNotificationsController, StandardAudioController, StandardImageController, StandardScheduleController, SkillDraftController, SkillArtifactImportController, McpExecutionSnapshotController, NativeSessionController, NativeOutputStagingController, StandardWebToolsController, StandardBrowserToolsController, StandardMemoryProofController, StandardRememberController, StandardContextToolsController, StandardAidtToolsController, StandardCanvasToolsController, StandardDocumentToolsController, StandardSubtaskToolsController, StandardSqlSourceController,
    AgentArtifactController,
    ThreadMessageQueueController,
    NotificationsController,
    // issue #3676 -- 投后财务项目评级 Agent ad-hoc MVP 的唯一 HTTP 入口（纯计算，无 DI 端口）。
    // issue #2664/#2666 -- deep-agent-service 的 spawn_async_task 回调入口 + 前端轮询查询。
    SubtaskRunController,
    CopilotkitAguiController,
    // F977 (plan-control 契约束).
    PlanControlController,
    // F02/F06 (board 契约束).
    BoardController,
    AgentTrialRunController,
    SkillTrialRunController,
    // ⚠ 必须排在 AgentController 之前：Express 按注册顺序匹配，`GET /agents/:agentId`
    // 会把静态段 `GET /agents/directory` 当成 agentId="directory" 吃掉 → 404 AGENT_NOT_FOUND。
    // 回归测试：tests/agent/agent-directory-route-order.test.ts。
    AgentDirectoryController,
    AgentController,
    AgentRoleController,
    EscalationDecisionController,
    AgentHandoffController,
    AgentPublishController,
    SkillController,
    MessageRatingController,
    FeedbackController,
    SystemErrorLogController,
    SystemDebugTraceController,
    InboxController,
    DesignWorkbenchController,
    WhiteboardController,
    BoardThumbnailController,
    WhiteboardOperationController,
    ...(BOARD_AGENT_API_ACCEPTANCE ? [WhiteboardServiceActorController] : []),
    WhiteboardImportController,
    WhiteboardPortableController,
    WhiteboardAssetsController,
    WhiteboardShareController,
    WhiteboardTagController,
    PublicDesignShareController,
    SystemMailController,
    SystemUptimeController,
    ServiceAlertSettingsController,
    SystemTelemetryController,
    FirstValueController,
    CrmContactController,
    SkillReviewController,
    SkillMountController,
    ModelController,
  ],
  providers: [
    ...kernelIdentityProviders,
    ...kernelProjectChatProviders,
    ...kernelAgentSkillProviders,
    ...kernelResearchInterviewProviders,
    ...kernelAssetCanvasProviders,
    ...kernelKnowledgeRetrievalProviders,
    // Security/boundary guard-pinned providers and global NestJS hooks
{ provide: AI_CATALOG_ADMIN_SERVICE, useFactory: (storage: AiCatalogStorage, db: DatabasePort, identities: IdentityRepository) => new AiCatalogAdminService(storage, db, identities), inject: [AI_CATALOG_STORAGE, DATABASE_PORT, IDENTITY_REPOSITORY] },
{ provide: AI_CATALOG_STORAGE, useFactory: (): AiCatalogStorage => ({ ...catalogAuthorStorage, catalogIdempotency, catalogTargetExists, catalogAudit, catalogMarkManaged, catalogMarkPublished, catalogPublications, catalogPublicationExists, catalogMissingAgentSkills, catalogLockOrganization, catalogFindEnablement, catalogClearEnablement, catalogRecordEnablement, catalogDefinition, catalogEntries, catalogWrite, catalogPublish, catalogDisable, readPublishedCatalogAgent, readPublishedCatalogSkill }) },
/**
     * #595 URL 导入的 deps 工厂 —— **生产到底把什么绑给了 controller**。
     *
     * ⚠ 这里出现 `composeImportSkillFromUrlDeps` 是**刻意的且唯一的**：装配本身仍然只在
     *   `infrastructure/skill/url-import-composition.ts` 里发生，本处只是把它接上 DI。
     *   controller 不能自己 import 它——实测 `lint-arch-deps` 会红
     *   （interface 层不许 import infrastructure 层），那条洋葱约束不绕。
     *
     * ⚠ 返回**工厂**而不是现成的 deps：`localOnlyOrg` 逐请求变化，而 provider 是单例。
     *   固化它 = 让一个组织的出站策略泄漏给另一个组织，且**不会有任何东西报错**。
     *
     * ⚠ 这一层 lambda **不破坏同一性断言**：它把 `localOnlyOrg` 透传给装配函数，
     *   装配出来的 `deps.fetch` 仍然是 `fetchImportSource` 这个函数对象本身。
     *   `url-import-binding-guard.test.ts` 会**从真实 Nest 容器里解析这个 token** 并核对，
     *   ⇒ 钉住的是「生产绑了谁」，不是「代码看起来在调用谁」（反证⑮ 的教训）。
     */
    {
      provide: IMPORT_SKILL_FROM_URL_DEPS_FACTORY,
      useFactory: (db: DatabasePort, identities: IdentityRepository) =>
        (input: { readonly localOnlyOrg: boolean }) =>
          composeImportSkillFromUrlDeps({ db, identities, localOnlyOrg: input.localOnlyOrg }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY],
    },
{
      // ⚠ 配置在合成时读一次。运行中改环境变量不得换掉某次 run 的 provider——
      // 那会让「快照固定」这句话依赖于进程当时的环境，而不是 run 行本身。
      //
      // 四个 provider 并存（2026-08-07 加入 open-deep-research + bailian-image；
      // 2026-08-08 加入 deep-agent，#740）：`RoutingModelCallPort` 按 run 快照里 pin 的
      // `modelProvider` 字符串分派，不是"配一个、其它 fallback 过去"——见该类头注，这是
      // `ConfiguredModelProvider` "no fallback" 纪律在多 provider 场景下的延伸，不是放弃它。
      provide: MODEL_CALL_PORT,
      useFactory: (db:DatabasePort,configuration:AiQuotaRuntimeConfiguration|null,objects:ObjectStore) => {
        const chatConfig = readModelProviderConfig();
        const loopbackAliases = readLoopbackProviderAliases(process.env, chatConfig);
        const chatPort = new ConfiguredModelProvider(chatConfig, loopbackAliases);
        // 数字人能力（决策 B）：内核与 chat 共用同一个 KERNEL_MODEL_* 端点，所以它能跑的 provider 名 =
        // 配置的 chat provider + 回环别名。见 application/agent-run/capability-runtime-routing.ts。
        const deepAgentConfig = readDeepAgentProviderConfig();
        const kernelServed = kernelServedProviders(chatConfig.provider, loopbackAliases, deepAgentConfig.baseUrl);
        // 回环/开发/CI 专用别名（生产无效：需显式 env + 回环 baseUrl），见 loopback-provider-aliases.ts。
        const raw = new RoutingModelCallPort(new Map<string, ModelCallPort>(withLoopbackProviderAliases<ModelCallPort>([
          [chatConfig.provider, chatPort],
          [DEEP_RESEARCH_PROVIDER_NAME, new DeepResearchModelProvider(readDeepResearchProviderConfig())],
          [DEEP_AGENT_PROVIDER_NAME, new DeepAgentModelProvider(deepAgentConfig)],
          /*
           * 2026-09-22 —— 本地版**不注册**这一家。否则图片生成 agent 的 run 会路由到它，
           * 而它在本地版拿到的是 `KERNEL_MODEL_API_KEY="ollama-local"`（给本机 Ollama 的
           * 占位 key）+ 默认 baseUrl `https://dashscope.aliyuncs.com`：一个声明「数据不出
           * 本机」的构建会把提示词发到公网，然后 401。实测取证见
           * `select-image-provider.ts` 里那段注释。
           * 不注册 ⇒ 这条 run 以 `MODEL_PROVIDER_NOT_CONFIGURED` 诚实失败，且不出网。
           */
          ...(capabilityAvailability(readDeploymentEdition(), "image-generation") === "absent"
            ? []
            : [[BAILIAN_IMAGE_PROVIDER_NAME, new DurableImageModelProvider(new BailianImageProvider(readBailianImageProviderConfig(),new PgCreditImageAdmission(db),false),objects,createGeneratedImageDownloader())] as const]),
        ], loopbackAliases, chatPort)), kernelServed);
        return creditModelGateway(guardCoreModelCalls(raw,createCoreModelRuntimeGuard(db,new VerifiedOrgCoreModelAvailability(db,configuration,raw))),db,creditUsageMeter(db));
      },
      inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_CONFIGURATION,OBJECT_STORE],
    },
{
      provide: AGENT_RUN_EXECUTOR,
      // #741: `KERNEL_TOOL_CALLING_ENABLED` retired along with the TS tool loop it gated
      // (see `execute-run.ts`'s own header) -- `AgentRunExecutor` no longer takes that
      // fourth argument at all.
      // F155：L3 文件式检索在这里注入——`ExecuteAgentRunDeps.files` 是可选的，所以
      // 「生产 run 到底有没有 L3」由这一行、而不是由某个运行期开关决定（同 `usage` 的先例）。
      // F157：可审计上下文快照同一条先例——生产合成必定注入 `PgAgentRunContextSnapshot`。
      // F190：工具调用轨迹跨 run 回喂上下文同一条先例——生产合成必定注入 `PgToolTraceContext`。
      // issue #1493：canvas 模板指引同一条先例——`createCanvasTemplateGuidancePort` 用与
      // `CanvasTemplateController` 完全相同的三个依赖（identity/templates/ids）组装，不新开
      // 第二条查询路径（见 `canvas-template-guidance.ts` 文件头）。没有独立缓存 provider：
      // 每次 run 都现查一次这张表，见该文件对「为什么不加缓存」的解释。
      // P2（#1561）：推理侧图像通道同一条先例——生产合成必定注入 `PgRunImageInput`，
      // 所以「这个部署的模型能不能看到用户传的图」由这一行决定，不是运行期的偶然。
      // 它复用既有的 OBJECT_STORE（附件字节本来就存在那里），不新起一套存储绑定。
      useFactory: (
        runs: AgentRunStore, model: ModelCallPort, logger: LoggerPort, usage: TokenUsageMeterPort,
        db: DatabasePort, identity: IdentityRepository, templates: CanvasTemplateRepository,
        decisions: DecisionIdFactory, store: ObjectStore, sandbox: SkillSandboxPort,
        events: RunEventBusPort, toolPermissionGrants: ToolPermissionGrantStore,
        interjections: InterjectionStore, artifactContinuations: ArtifactContinuationReader, nativeSessions: NativeSessionOwner | null, nativeOutputs: NativeOutputStaging | null,
        carryOver: InterjectionCarryOverDelivery,
        firstValue: FirstValueRecorder,
        embeddings: EmbeddingPort | null,
        workflows: WorkflowRuntimeService,
        aiWiring: AiQuotaRuntimeWiring|null,
        aidtContexts: AidtRunContextExecutionPort,
      ) =>
        new AgentRunExecutor(
          runs, model, logger, process.env.KERNEL_AGENT_RUN_AUTOSTART !== "0", usage,
          new PgFileRetrieval(db), new PgAgentRunContextSnapshot(db), new PgToolTraceContext(db),
          createCanvasTemplateGuidancePort({ identity, templates, ids: decisions }),
          new PgRunImageInput(db, store),
          // #1624：chat 里挂了 skill 之后模型写的脚本真的在沙箱里跑。同一条既有先例——
          // 「这个部署的 chat 能不能真的产出文件」由这一行决定，不是运行期的偶然。
          // 复用**同一个** SKILL_SANDBOX_PORT（试跑那条链已经在用它），不起第二套沙箱绑定；
          // 产物字节复用既有 OBJECT_STORE（附件字节本来就存在那里）。
          //
          // ⚠ #1652：**没配沙箱地址就不注入**。`SKILL_SANDBOX_PORT` 这个 provider 永远存在
          //   （试跑那条链需要它在调用时诚实报 `SANDBOX_UNAVAILABLE`），所以这里若无条件
          //   把它传下去，`execute-run.ts` 的 `deps.sandbox && ...` 就恒真——于是没接沙箱的
          //   部署里 system prompt 照旧多出执行协议、模型照旧吐 `run_script` 块、上层照旧去
          //   执行，最后给用户一条本来好好的回复追加上 `SANDBOX_UNAVAILABLE` 失败横幅。
          //   这不是推测：`tests/chat/chat-skill-sandbox-unconfigured-no-regression.test.ts`
          //   在这一行加上之前实测就是那个样子。
          configuredSkillSandboxAddress() === null ? undefined : sandbox,
          store,
          // F975 (plan-control 契约束, UC-12)：与上面每一个同一条既有先例——生产合成必定
          // 注入，"这次 run 会不会带上计划送达" 因此是合成期的选择，不是运行期的偶然。
          new PgPlanLedgerRepository(db),
          // 2026-08-30：`reclaimStaleRunning` 阈值，同上面 `KERNEL_AGENT_RUN_AUTOSTART`
          // 一样直接在合成点读 env（不新开一条 config 读法）。未设置/非法数字/非正数
          // 时落回 `AgentRunExecutor` 自己声明的默认值（其构造签名的默认参数），不是
          // 在这里再定义第二份"20 分钟"——`??`/`||` 都拿不到"这个 undefined 是不是要
          // 触发默认参数"的正确语义，所以用一个真正的三元式挑出非法值直接传 undefined。
          (() => {
            const raw = Number(process.env.KERNEL_AGENT_RUN_STALE_RUNNING_MS);
            return Number.isFinite(raw) && raw > 0 ? raw : undefined;
          })(),
          // Phase 14 F03 -- 与 WS 网关（`main.ts` `attachStreamingSurfaces`）共享的同一个
          // `RUN_EVENT_BUS` 单例，见该 provider 自己的注册注释。
          events,
          // issue #2767 -- F06 三档授权存储此前从未注入到这里（见 `AgentRunExecutor`
          // 构造函数该参数自己的完整取证）。与 `CopilotkitAguiController` 共用
          // `TOOL_PERMISSION_GRANT_STORE` 这同一个单例，不各自新开一份。
          toolPermissionGrants, interjections, artifactContinuations,
          nativeSessions ?? undefined,
          nativeOutputs ?? undefined, process.env.KERNEL_NATIVE_RUNTIME === "1",
          // issue #3405：未采纳的插话带入下一轮的投递口。同上面每一个一样是「生产合成
          // 必定注入」——「这个部署会不会把用户补的那句话真的送出去」由这一行决定，
          // 不是运行期的偶然。
          carryOver,
          // Phase 18 F08：会话知识召回（uc-18-2），同上面每一个一样由合成期决定。
          // S9（#4366）：向量通道用部署已有的 EMBEDDING_PORT（F10 检索同一个）；没配置 ⇒ null，通道未启用。
          new PgKnowledgeRecall(db, embeddings,true),
          // Phase 18 F17：对话里「记住 / 忘掉」只开确认卡（uc-18-6 A / B），同上。
          new PgMemoryCard(db),
          // E3：回答引用写进 `chat_citations`（走既有 PgChatRepository 的租户内写口）+ 价值时刻。
          { citations: new PgChatRepository(db), firstValue },
          // #4361：「我改主意了，改成 Y」这一轮确定地走 R8 的改口取代——同抽取任务用的三个端口（执行器 / 取代 / 自动记入）。
          { store: new PgOntologyStore(db), conflicts: new PgKgConflict(db), autoCopy: new PgKgAutoCopy(db), newId: newKgId },
          // AG05：Agent 经 `start_workflow` 发起 Workflow 走的就是 WF03 的同一个运行时单例（start 准入全在 runStartCore）。
          workflows,
          // AG07：Agent 经 `request_handoff` 请求转交——登记待发起人确认的 handoff 行（与 HTTP 面同一个存储实现）。
          new PgAgentHandoffStore(db),
          aiWiring?.run, aidtContexts,
        ),
      inject: [
        AGENT_RUN_STORE, MODEL_CALL_PORT, LOGGER_PORT, TOKEN_USAGE_METER, DATABASE_PORT,
        IDENTITY_REPOSITORY, CANVAS_TEMPLATE_REPOSITORY, DECISION_ID_FACTORY, OBJECT_STORE,
        SKILL_SANDBOX_PORT, RUN_EVENT_BUS, TOOL_PERMISSION_GRANT_STORE,
        INTERJECTION_STORE, ARTIFACT_CONTINUATION_READER, NATIVE_SESSION_OWNER, NATIVE_OUTPUT_STAGING,
        INTERJECTION_CARRY_OVER_DELIVERY, FIRST_VALUE_RECORDER, EMBEDDING_PORT, WORKFLOW_RUNTIME_SERVICE, AI_QUOTA_RUNTIME_WIRING, AIDT_RUN_CONTEXT_EXECUTION,
      ],
    },
{provide:AI_QUOTA_RUNTIME_WIRING,useFactory:(configuration:AiQuotaRuntimeConfiguration|null,db:DatabasePort,identity:IdentityRepository,pool:ModelPoolRepository,model:ModelCallPort,usage:TokenUsageMeterPort,coreModels:OrgCoreModelAvailability)=>
      createAiQuotaRuntimeWiring(process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED==="1",configuration,{db,identity,pool,model,usage,coreModels}),
      inject:[AI_QUOTA_RUNTIME_CONFIGURATION,DATABASE_PORT,IDENTITY_REPOSITORY,MODEL_POOL_REPOSITORY,MODEL_CALL_PORT,TOKEN_USAGE_METER,ORG_CORE_MODEL_AVAILABILITY]},
{provide:RUNTIME_MODEL_USAGE,useFactory:(db:DatabasePort,usage:TokenUsageMeterPort,wiring:AiQuotaRuntimeWiring|null,guard:CoreModelRuntimeGuard)=>new PgRuntimeModelUsageRepository(db,usage,new PgAiAdmissionRepository(db),wiring?.runtime,guard),inject:[DATABASE_PORT,TOKEN_USAGE_METER,AI_QUOTA_RUNTIME_WIRING,CORE_MODEL_RUNTIME_GUARD]},
{
      provide: WHITEBOARD_COLLABORATION_STORE,
      useFactory: (db: DatabasePort, objects: ObjectStore) => new PgWhiteboardCollaborationStore(db, new WorkerWhiteboardUpdateValidator(), 120, objects, new PgWhiteboardProjectAccess()),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
{
      provide: BOARD_CONTENT_COPY_PORT,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore, objects: ObjectStore) => new PgBoardContentCopyStore(db, collaboration, objects),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE, OBJECT_STORE],
    },
{
      provide: DUPLICATE_BOARD_SERVICE,
      useFactory: (content: BoardContentCopyPort) => new DuplicateBoard(content),
      inject: [BOARD_CONTENT_COPY_PORT],
    },
{ provide: KG_EXTRACTION_QUEUE_PORT, useFactory: (db: DatabasePort) => new PgKgExtraction(db), inject: [DATABASE_PORT] },
{ provide: KG_EXTRACTION_SLO_COUNTS_PORT, useFactory: (db: DatabasePort) => new PgKgExtractionSloCounts(db), inject: [DATABASE_PORT] },
{ provide: LOCAL_SYNC_REPOSITORY, useFactory: (db: DatabasePort) => new PgLocalSyncRepository(db), inject: [DATABASE_PORT] },
// Guard registered GLOBALLY. Per-route mounting means one missed route is a silent
    // authorization hole, and nothing would ever report it.
    { provide: APP_GUARD, useClass: PrincipalGuard },
{ provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class KernelModule {
  static withPlatformModelTests(configuration:PlatformModelTestWiringConfig):DynamicModule{
    return {module:KernelModule,providers:[{provide:PLATFORM_MODEL_TEST_CONFIGURATION,useValue:configuration}]};
  }
  /** Optional trusted deployment composition; the environment enforcement flag remains off by default. */
  static withAiQuotaRuntime(configuration:AiQuotaRuntimeConfiguration):DynamicModule{
    return {module:KernelModule,providers:[{provide:AI_QUOTA_RUNTIME_CONFIGURATION,useValue:configuration}]};
  }
}
