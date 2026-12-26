/** Project, chat, queue, and AIDT workspace providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { ORG_CORE_MODEL_AVAILABILITY, type OrgCoreModelAvailability } from "../application/model/org-core-model-ports";
import { WHITEBOARD_COLLABORATION_STORE, WHITEBOARD_UPDATE_VALIDATOR, type WhiteboardUpdateValidator } from "../application/whiteboard/collaboration-ports";
import { PgWhiteboardCollaborationStore } from "../infrastructure/whiteboard/pg-collaboration-store";
import { PHYSICAL_PURGE_PORT, type PhysicalPurgePort } from "../application/files/physical-delete-ports";
import { AIDT_NATIVE_AGENTS, type AidtNativeAgents } from "../application/agent/aidt-native-agent";
import { randomUUID } from "node:crypto";
import { DATABASE_PORT } from "../application/ports/database.port";
import { LOGGER_PORT, structuredErrorLog, type LoggerPort } from "../application/ports/logger.port";
import { CREDENTIAL_REPOSITORY, type CredentialRepository } from "../application/auth/ports";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../application/identity/ports";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import { SKILL_STARTER_PACK_SOURCE } from "../application/skill-import/ports";
import { ID_FACTORY, type IdFactory } from "../application/artifact/ports";
import { UuidIdFactory } from "../infrastructure/artifact/uuid-id-factory";
import type { DatabasePort } from "../application/ports/database.port";
import { PLAN_RUN_STATUS_READER, type PlanLedgerRepository, type PlanRunStatusReader } from "../application/plan-control/ports";
import { type CloudflareEmailConfig } from "../infrastructure/auth/cloudflare-email-transport";
import { CLOUDFLARE_EMAIL_CONFIG } from "../infrastructure/auth/mail-outbox-worker";
import { CHAT_PRESET_REPOSITORY, CHAT_REPOSITORY, type ChatRepository } from "../application/chat/ports";
import { ARTIFACT_LANDING_REPOSITORY } from "../application/chat/artifact-landing-ports";
import { PgChatRepository } from "../infrastructure/chat/pg-chat-repository";
import { CHAT_MESSAGE_COMMAND_REPOSITORY, DEFAULT_AGENT_RESOLVER, ENABLED_SKILL_VERSION_READER, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER, type ChatMessageCommandRepository, type EnabledSkillVersionReader, type PublishedAgentReader, type ThreadMountedSkillReader } from "../application/chat/message-command-ports";
import { PgChatMessageCommandRepository, PgPublishedAgentReader } from "../infrastructure/chat/pg-chat-message-command-repository";
import { PgThreadMountedSkillReader } from "../infrastructure/chat/pg-thread-mounted-skill-reader";
import { PgEnabledSkillVersionReader } from "../infrastructure/skill/pg-enabled-skill-version-reader";
import { PgChatPresetRepository } from "../infrastructure/chat/pg-chat-preset-repository";
import { PgArtifactLandingRepository } from "../infrastructure/chat/pg-artifact-landing-repository";
import { CHAT_ATTACHMENT_COMMAND_REPOSITORY } from "../application/chat/upload-attachment";
import { PgChatAttachmentRepository } from "../infrastructure/chat/pg-chat-attachment-repository";
import { ATTACHMENT_TO_MARKDOWN, type AttachmentToMarkdownPort } from "../application/chat/attachment-to-markdown.port";
import { ATTACHMENT_VISION, type AttachmentVisionPort } from "../application/chat/attachment-vision.port";
import { ATTACHMENT_EXTRACTION_STORE, type AttachmentExtractionStore } from "../application/chat/attachment-extraction-store";
import { ATTACHMENT_EXTRACTION_EXECUTOR } from "../application/chat/attachment-extraction-executor.port";
import { AnydocAttachmentToMarkdown } from "../infrastructure/chat/anydoc-attachment-to-markdown";
import { BailianVisionExtractor } from "../infrastructure/chat/bailian-vision-extractor";
import { PgAttachmentExtractionRepository } from "../infrastructure/chat/pg-attachment-extraction-repository";
import { AttachmentExtractionExecutor } from "../infrastructure/chat/attachment-extraction-executor";
import { APPROVAL_MODEL_REGISTRY_READER } from "../application/chat/approval-model-registry";
import { PgApprovalModelRegistryReader } from "../infrastructure/chat/pg-approval-model-registry";
import { CHAT_SHARE_PROVIDERS } from "../infrastructure/chat/chat-share-providers";
import { AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT, TOKEN_USAGE_METER, type AgentRunExecutorPort, type AgentRunStore, type ModelCallPort, type TokenUsageMeterPort } from "../application/agent-run/ports";
import { readModelProviderConfig } from "../infrastructure/agent-run/configured-model-provider";
import { THREAD_MESSAGE_QUEUE, ThreadMessageQueue } from "../infrastructure/chat-queue/thread-message-queue";
import { NOTIFICATION_CENTER, type NotificationPublisher } from "../application/notifications/notification-center";
import type { DefaultAgentResolver } from "../application/chat/message-command-ports";
import { FOLLOWUP_MODEL_CONFIG } from "../application/chat/generate-followup-suggestions";
import { readFollowUpSuggestionsModelConfig } from "../infrastructure/chat/followup-suggestions-model-config";
import { THREAD_TITLE_MODEL_CONFIG, type ThreadTitleModelConfig } from "../application/chat/generate-thread-title";
import { readThreadTitleModelConfig } from "../infrastructure/chat/thread-title-model-config";
import { ORG_AGENT_MODEL_READER, type OrgAgentModelReader } from "../application/skill/trial-run-skill";
import { SAMPLE_PROJECT_SEEDER } from "../application/project/sample-project/ensure-sample-project";
import { createSampleProjectSeeder } from "../infrastructure/project/sample-project-seeder";
import { TRANSACTIONAL_MAIL_TRANSPORT, type TransactionalMailTransport } from "../application/notifications/transactional-mail-ports";
import { AGENDA_SEGMENT_REPOSITORY, BLUEPRINT_REFERENCE_REPOSITORY, PROJECT_ARCHIVE_REPOSITORY, PROJECT_LIST_REPOSITORY, PROJECT_OVERVIEW_REPOSITORY, PROJECT_REPOSITORY, PROJECT_TAGS_REPOSITORY, PROJECT_NAME_LOOKUP, type ProjectNameLookupPort } from "../application/project/ports";
import { MEMBER_SUBJECT_RESOLVER, PROJECT_MEMBERSHIP_REPOSITORY, PROJECT_MEMBER_ROSTER_REPOSITORY } from "../application/project/member-ports";
import { PgProjectRepository } from "../infrastructure/project/pg-project-repository";
import { PgProjectListRepository } from "../infrastructure/project/pg-project-list-repository";
import { PgAgendaSegmentRepository } from "../infrastructure/project/pg-agenda-segment-repository";
import { PgProjectOverviewRepository } from "../infrastructure/project/pg-project-overview-repository";
import { PROJECT_RESOURCE_REPOSITORY } from "../application/project/project-resource-ports";
import { PgProjectResourceRepository } from "../infrastructure/project/pg-project-resource-repository";
import { NON_WORKSHOP_MEMBER_REPOSITORY } from "../application/project/non-workshop-member-ports";
import { PgNonWorkshopMemberRepository } from "../infrastructure/project/pg-non-workshop-member-repository";
import { APP_PUBLIC_URL_PROVIDER, PROJECT_INVITATION_REPOSITORY, PROJECT_MEMBER_ADDED_NOTIFIER, type AppPublicUrlProvider } from "../application/project/project-invitation-ports";
import { PgProjectInvitationRepository } from "../infrastructure/project/pg-project-invitation-repository";
import { DefaultProjectMemberAddedNotifier } from "../infrastructure/project/project-member-added-notifier";
import { PROJECT_EVIDENCE_REPOSITORY } from "../application/project/project-evidence-ports";
import { PgProjectEvidenceRepository } from "../infrastructure/project/pg-project-evidence-repository";
import { EVIDENCE_SOURCE_REPOSITORY } from "../application/project/collect-evidence/ports";
import { PgEvidenceSources } from "../infrastructure/project/pg-evidence-sources";
import { PgProjectArchiveRepository } from "../infrastructure/project/pg-project-archive-repository";
import { PgBlueprintReferenceRepository } from "../infrastructure/project/pg-blueprint-reference-repository";
import { PgProjectTagsRepository } from "../infrastructure/project/pg-project-tags-repository";
import { AIDT_PROJECT_EDITOR } from "../application/project/update-aidt-project";
import { PgAidtProjectEditor } from "../infrastructure/project/pg-aidt-project-editor";
import { PgProjectNameLookup } from "../infrastructure/project/pg-project-name-lookup";
import { PgProjectMembershipRepository } from "../infrastructure/project/pg-project-membership-repository";
import { PgInviteTokenMemberResolver } from "../infrastructure/project/pg-invite-token-member-resolver";
import { AIDT_GROUPS_SERVICE, AidtGroupsService } from "../application/aidt-groups/service";
import { creditUsageMeter } from "../infrastructure/billing/credit-usage-meter";
import { aidtImages } from "../infrastructure/aidt-groups/aidt-images";
import { PgAidtGroupRepository } from "../infrastructure/aidt-groups/pg-aidt-group-repository";
import { AIDT_COURSES_SERVICE, AidtCoursesService } from "../application/aidt-courses/service";
import { PgAidtCourseRepository } from "../infrastructure/aidt-courses/pg-aidt-course-repository";
import { guideDialogueInterpreter } from "../application/aidt-stages/guide-dialogue";
import { AIDT_STAGES_SERVICE, AidtStagesService } from "../application/aidt-stages/service";
import { PgAidtStageRepository } from "../infrastructure/aidt-stages/pg-aidt-stage-repository";
import { isAidtModuleEnabled } from "../infrastructure/aidt/aidt-module";
import { AIDT_RAW_FILES_SERVICE } from "../application/aidt-files/ports";
import { AidtRawFilesService } from "../application/aidt-files/service";
import { PgAidtRawFilesRepository } from "../infrastructure/aidt-files/pg-aidt-raw-files-repository";
import { AIDT_MESSAGE_ACCEPTANCE, AIDT_RUN_CONTEXT_STORE, AIDT_RUN_CONTEXT_EXECUTION, AIDT_RUN_CONTEXT_RECEIPT, type AidtMessageAcceptancePort } from "../application/aidt-run-context/ports";
import { PgAidtRunContextStore } from "../infrastructure/aidt-run-context/pg-aidt-run-context-store";
import { PgAidtRunContextProvider } from "../infrastructure/aidt-run-context/pg-aidt-run-context-provider";
import { LogSecurityAlert } from "../infrastructure/files/log-security-alert";
import { PROJECT_MEMBER_CHAT_REPOSITORY } from "../application/project-member-chat/ports";
import { PgProjectMemberChatRepository } from "../infrastructure/project-member-chat/pg-project-member-chat-repository";
import { PROJECT_AI_SETTINGS_REPOSITORY } from "../application/project/project-ai-settings-ports";
import { PgProjectAiSettingsRepository } from "../infrastructure/project/pg-project-ai-settings-repository";
import {
  PROJECT_BRAIN_REPOSITORY,
  PROJECT_BRAIN_SERVICE,
  ProjectBrainService,
  type ProjectBrainRepositoryPort,
} from "../application/project/project-brain-service";
import { PgProjectBrainRepository } from "../infrastructure/project/pg-project-brain-repository";
import {
  CONSULTING_IO_BOARD_REPOSITORY,
  CONSULTING_IO_BOARD_SERVICE,
  ConsultingIoBoardService,
  type ConsultingIoBoardRepositoryPort,
} from "../application/project/consulting-io-board-service";
import { PgConsultingIoBoardRepository } from "../infrastructure/project/pg-consulting-io-board-repository";

export const kernelProjectChatProviders: Provider[] = [
  {
      provide: THREAD_MESSAGE_QUEUE,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort, db: DatabasePort, defaultAgents: DefaultAgentResolver,
      ) => new ThreadMessageQueue({
        db, defaultAgents,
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
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, DATABASE_PORT, DEFAULT_AGENT_RESOLVER,
      ],
    },
  // backlog E2：内置脱敏示例项目（组织创建时种一次，存量组织由 backfill-sample-projects.ts 补）。
    {
      provide: SAMPLE_PROJECT_SEEDER,
      useFactory: (db: DatabasePort, store: ObjectStore) => createSampleProjectSeeder(db, store),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
  { provide: AIDT_RAW_FILES_SERVICE, useFactory: (db: DatabasePort, store: ObjectStore, ids: IdFactory) => new AidtRawFilesService(new PgAidtRawFilesRepository(db), store, ids, new LogSecurityAlert(), isAidtModuleEnabled), inject: [DATABASE_PORT, OBJECT_STORE, ID_FACTORY] },
  { provide: AIDT_RUN_CONTEXT_STORE, useFactory: (db: DatabasePort) => new PgAidtRunContextStore(db), inject: [DATABASE_PORT] },
  {
      provide: PgAidtRunContextProvider,
      useFactory: (db: DatabasePort, packs: import("../application/skill-import/ports").SkillStarterPackSource, store: PgAidtRunContextStore,agents:AidtNativeAgents, objects: ObjectStore) =>
        new PgAidtRunContextProvider(db, packs, store, isAidtModuleEnabled,undefined,agents,objects),
      inject: [DATABASE_PORT, SKILL_STARTER_PACK_SOURCE, AIDT_RUN_CONTEXT_STORE,AIDT_NATIVE_AGENTS,OBJECT_STORE],
    },
  { provide: AIDT_MESSAGE_ACCEPTANCE, useExisting: PgAidtRunContextProvider },
  { provide: AIDT_RUN_CONTEXT_EXECUTION, useExisting: PgAidtRunContextProvider },
  { provide: AIDT_RUN_CONTEXT_RECEIPT, useExisting: PgAidtRunContextProvider },
  // F22. ⚠ 没有 `purge` 之类的 provider：phase-00 里没有任何东西会在留存期届满后销毁数据
    // （契约 KNOWN_CONTRACT_GAPS.C13）。给一个不存在的能力留个绑定，
    // 会让下一个接管理界面的人以为它已经在跑了。
    // F108. 仓储只负责取数，可见性判定在 domain 一处——见 pg-chat-repository 头部。
    ...CHAT_SHARE_PROVIDERS,
  {
      provide: CHAT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: CHAT_MESSAGE_COMMAND_REPOSITORY,
      useFactory: (db: DatabasePort,availability:OrgCoreModelAvailability,aidt: AidtMessageAcceptancePort,agents:AidtNativeAgents) => new PgChatMessageCommandRepository(db,availability,aidt,agents),
      inject: [DATABASE_PORT,ORG_CORE_MODEL_AVAILABILITY,AIDT_MESSAGE_ACCEPTANCE,AIDT_NATIVE_AGENTS],
    },
  {
      // #946 · V9-a F150：附件 pending 计数 + 落行。复用 OBJECT_STORE / ID_FACTORY / CLOCK
      // （见 ChatAttachmentController 的注入），不新造对象存储或 id 工厂——与 land-as-artifact
      // 同一套字节落地设施。
      provide: CHAT_ATTACHMENT_COMMAND_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatAttachmentRepository(db),
      inject: [DATABASE_PORT],
    },
  // #946 · F153/W1（V9-b）：附件内容抽取（anydoc）。三件：转换端口实现、outbox+结果仓储、
    // 执行器（kick 排空，autostart 同 agent-run 由 env 关）。复用 OBJECT_STORE / LOGGER_PORT。
    { provide: ATTACHMENT_TO_MARKDOWN, useClass: AnydocAttachmentToMarkdown },
  // #1560 P1：图片走 VLM 视觉理解（百炼 Qwen-VL，复用 KERNEL_MODEL_API_KEY）。key 缺失时它
    // 如实回 visionNotConfigured → 附件落 failed + 该原因，不静默留空、不假装抽到内容。
    { provide: ATTACHMENT_VISION, useFactory:(usage:TokenUsageMeterPort)=>new BailianVisionExtractor(undefined,usage),inject:[TOKEN_USAGE_METER] },
  {
      provide: ATTACHMENT_EXTRACTION_STORE,
      useFactory: (db: DatabasePort) => new PgAttachmentExtractionRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ATTACHMENT_EXTRACTION_EXECUTOR,
      useFactory: (
        store: ObjectStore, extraction: AttachmentExtractionStore,
        converter: AttachmentToMarkdownPort, vision: AttachmentVisionPort, logger: LoggerPort,purge:PhysicalPurgePort,
      ) => new AttachmentExtractionExecutor(
        store, extraction, converter, vision, logger,
        process.env.KERNEL_ATTACHMENT_EXTRACTION_AUTOSTART !== "0",2,purge,
      ),
      inject: [OBJECT_STORE, ATTACHMENT_EXTRACTION_STORE, ATTACHMENT_TO_MARKDOWN, ATTACHMENT_VISION, LOGGER_PORT,PHYSICAL_PURGE_PORT],
    },
  {
      // #1559：会话内临时挂载（F65）进入 run 快照的读口。没有它，挂载被记录、被展示，
      // 却从不进入任何一次 run——那是 #1559 逐字记录的形态。
      provide: THREAD_MOUNTED_SKILL_READER,
      useFactory: (db: DatabasePort) => new PgThreadMountedSkillReader(db),
      inject: [DATABASE_PORT],
    },
  {
      // #2514：agent 默认加载全部已启用 skill（2026-09-02 裁决）进入 run 快照的读口。
      provide: ENABLED_SKILL_VERSION_READER,
      useFactory: (db: DatabasePort) => new PgEnabledSkillVersionReader(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: PUBLISHED_AGENT_READER,
      useFactory: (db: DatabasePort) => new PgPublishedAgentReader(
        db,
        process.env.KERNEL_ALLOW_TEST_PRINCIPAL === "1"
          ? process.env.KERNEL_AGENT_CATALOG_SCHEMA
          : undefined,
      ),
      inject: [DATABASE_PORT],
    },
  {
      // #2038 —— 与 PUBLISHED_AGENT_READER 同一个实例（PgPublishedAgentReader 同时
      // 实现两个接口），不开第二条 SQL 旁路；见 DefaultAgentResolver 端口文档。
      provide: DEFAULT_AGENT_RESOLVER,
      useExisting: PUBLISHED_AGENT_READER,
    },
  {
      // 追问建议（`ChatFollowUpSuggestionsController`）固定走这个标准 provider，不看
      // 被选中 Agent 的 modelProvider——见 `generate-followup-suggestions.ts` 头注
      // 「用哪个 provider 调用」（deep-agent 线程追问建议仍是模板 的根因修复）。
      provide: FOLLOWUP_MODEL_CONFIG,
      useFactory: () => readFollowUpSuggestionsModelConfig(),
    },
  {
      // 线程自动命名的模型摘要（`chat.controller.ts` / `copilotkit-agui.controller.ts`
      // 都经由 `acceptHumanMessage`）固定走这个标准 provider，同上一条 FOLLOWUP_MODEL_CONFIG
      // 的理由——见 `generate-thread-title.ts` 头注「固定走 deps.titleModel」。
      provide: THREAD_TITLE_MODEL_CONFIG,
      useFactory: () => readThreadTitleModelConfig(),
    },
  // F115. 独立的仓储实现，不塞进 PgChatRepository——预设/下发/实例是三张新表，
    // 与线程/消息的读写路径没有共享逻辑，合并只会让一个文件同时长两组不相关的方法。
    {
      provide: CHAT_PRESET_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgChatPresetRepository(db),
      inject: [DATABASE_PORT],
    },
  // F114. 落地记录只记指针 + 判定结果，字节与版本血缘仍全部在 phase-00 artifact——
    // 见 `chat_artifact_landings` 迁移文件头。
    {
      provide: ARTIFACT_LANDING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactLandingRepository(db),
      inject: [DATABASE_PORT],
    },
  // F112. 批准卡的模型/单价数据窄读 F48 的 `models` 表——见该 provider 实现文件头。
    {
      provide: APPROVAL_MODEL_REGISTRY_READER,
      useFactory: (db: DatabasePort) => new PgApprovalModelRegistryReader(db),
      inject: [DATABASE_PORT],
    },
  // F117。⚠ 复用 `ID_FACTORY` 而不是新造一个 id 工厂：容器 id 会出现在
    // `acl_bindings.object_id` 与 provenance 的 target 里，两处 id 形状不同的那一天，
    // 「按对象检索审计」会静默地少返回一半。
    {
      provide: PROJECT_REPOSITORY,
      useFactory: (db: DatabasePort, ids: UuidIdFactory) => new PgProjectRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
  // BP-08：只读，独立 provider，见 `pg-blueprint-reference-repository.ts` 文件头。
    {
      provide: BLUEPRINT_REFERENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgBlueprintReferenceRepository(db),
      inject: [DATABASE_PORT],
    },
  // F122：独立 provider，见 `pg-project-list-repository.ts` 文件头。
    {
      provide: PROJECT_LIST_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectListRepository(db),
      inject: [DATABASE_PORT],
    },
  // F119：独立 provider——见 `application/project/ports.ts` 里 `AgendaSegmentRepository`
    // 那条「故意不是 ProjectRepository 的第三个方法」的注释。
    // #627：加了 create()，仓储需要 IdFactory 生成新环节的 id——同 `PROJECT_REPOSITORY`
    // 那条「复用 ID_FACTORY 不新造一个」的理由（见其上方注释）。
    {
      provide: AGENDA_SEGMENT_REPOSITORY,
      useFactory: (db: DatabasePort, ids: UuidIdFactory) => new PgAgendaSegmentRepository(db, ids),
      inject: [DATABASE_PORT, ID_FACTORY],
    },
  // F123：独立 provider，见 `pg-project-overview-repository.ts` 文件头。
    {
      provide: PROJECT_OVERVIEW_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectOverviewRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: AIDT_GROUPS_SERVICE,
      useFactory: (db: DatabasePort, model: ModelCallPort, orgModels: OrgAgentModelReader, identity: IdentityRepository) =>
        new AidtGroupsService(new PgAidtGroupRepository(db), isAidtModuleEnabled, {
          port: model, provider: readModelProviderConfig().provider, orgModels,
          configuredId: process.env.KERNEL_MODEL_ID?.trim() || process.env.KERNEL_DEFAULT_AGENT_MODEL_ID?.trim() || "",
          productQuotaEnabled: process.env.KERNEL_AI_PRODUCT_QUOTA_ENABLED === "1",
        }, aidtImages(identity, creditUsageMeter(db))),
      inject: [DATABASE_PORT, MODEL_CALL_PORT, ORG_AGENT_MODEL_READER, IDENTITY_REPOSITORY],
    },
  {
      provide: AIDT_COURSES_SERVICE,
      useFactory: (db: DatabasePort) => new AidtCoursesService(new PgAidtCourseRepository(db), isAidtModuleEnabled),
      inject: [DATABASE_PORT],
    },
  {
      provide: AIDT_STAGES_SERVICE,
      useFactory: (db: DatabasePort, model: ModelCallPort, orgModels: OrgAgentModelReader, objects: ObjectStore) =>
        new AidtStagesService(new PgAidtStageRepository(db, objects), isAidtModuleEnabled,
          guideDialogueInterpreter(model, readModelProviderConfig().provider,
            process.env.KERNEL_MODEL_ID?.trim() || process.env.KERNEL_DEFAULT_AGENT_MODEL_ID?.trim() || "", orgModels)),
      inject: [DATABASE_PORT, MODEL_CALL_PORT, ORG_AGENT_MODEL_READER, OBJECT_STORE],
    },
  {
      provide: PROJECT_MEMBER_CHAT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectMemberChatRepository(db),
      inject: [DATABASE_PORT],
    },
  // 项目中枢 B2-S1（#4425）：`ProjectResourcePort` 的生产实现（`project.controller.ts` 消费）。
    {
      provide: PROJECT_RESOURCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectResourceRepository(db),
      inject: [DATABASE_PORT],
    },
  // 项目中枢 B3-T5（#4499）：`NonWorkshopMemberRepository` 的生产实现（`project.controller.ts` 消费）。
    {
      provide: NON_WORKSHOP_MEMBER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgNonWorkshopMemberRepository(db),
      inject: [DATABASE_PORT],
    },
  // #4787：通用项目邀请仓储（`project-invitation.controller.ts` 消费）。
    {
      provide: PROJECT_INVITATION_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectInvitationRepository(db),
      inject: [DATABASE_PORT],
    },
  // #4787：站点公开地址（惰性——复用邮件配置的 lazy Proxy，配置缺项时读取才抛）。
    {
      provide: APP_PUBLIC_URL_PROVIDER,
      useFactory: (emailConfig: CloudflareEmailConfig) => ({ get: () => emailConfig.appPublicUrl }),
      inject: [CLOUDFLARE_EMAIL_CONFIG],
    },
  // #4787：按姓名加人之后通知被加的人（邮件优先、站内通知兜底；失败由调用方吞掉）。
    {
      provide: PROJECT_MEMBER_ADDED_NOTIFIER,
      useFactory: (projects: ProjectNameLookupPort, credentials: CredentialRepository, notifications: NotificationPublisher, mail: TransactionalMailTransport, publicUrl: AppPublicUrlProvider) =>
        new DefaultProjectMemberAddedNotifier(projects, credentials, notifications, mail, () => publicUrl.get()),
      inject: [PROJECT_NAME_LOOKUP, CREDENTIAL_REPOSITORY, NOTIFICATION_CENTER, TRANSACTIONAL_MAIL_TRANSPORT, APP_PUBLIC_URL_PROVIDER],
    },
  // 项目中枢 B3-T1（#4495）：证据单元仓储 + 采集器的只读来源（`project.controller.ts` 与 `KgExtractionWorker` 消费）。
    {
      provide: PROJECT_EVIDENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectEvidenceRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: EVIDENCE_SOURCE_REPOSITORY,
      // #4615：白板便签证据要解码 Yjs 快照——用白板存储同一个校验器（一次性 worker）。
      useFactory: (db: DatabasePort, validator: WhiteboardUpdateValidator, collaboration: PgWhiteboardCollaborationStore) =>
        new PgEvidenceSources(db, validator, collaboration),
      inject: [DATABASE_PORT, WHITEBOARD_UPDATE_VALIDATOR, WHITEBOARD_COLLABORATION_STORE],
    },
  // F124：独立 provider，见 `pg-project-archive-repository.ts` 文件头。
    {
      provide: PROJECT_ARCHIVE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectArchiveRepository(db),
      inject: [DATABASE_PORT],
    },
  // F185（2026-08-16 delta）：独立 provider，见 `pg-project-tags-repository.ts` 文件头。
    {
      provide: PROJECT_TAGS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectTagsRepository(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: AIDT_PROJECT_EDITOR,
      useFactory: (db: DatabasePort) => new PgAidtProjectEditor(db),
      inject: [DATABASE_PORT],
    },
  // B2-S5（#4429）：独立 provider，见 `pg-project-ai-settings-repository.ts` 文件头。
    {
      provide: PROJECT_AI_SETTINGS_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectAiSettingsRepository(db),
      inject: [DATABASE_PORT],
    },
  // #728 D4：独立 provider，见 `pg-project-name-lookup.ts` 文件头。
    {
      provide: PROJECT_NAME_LOOKUP,
      useFactory: (db: DatabasePort) => new PgProjectNameLookup(db),
      inject: [DATABASE_PORT],
    },
  // F125：独立 provider，见 `pg-project-membership-repository.ts` 文件头。
    {
      provide: PROJECT_MEMBERSHIP_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgProjectMembershipRepository(db),
      inject: [DATABASE_PORT],
    },
  // #609：`listProjectMembers` 的读端口。`useExisting` 而不是再 new 一个——
    //   同一个类同时实现读写两个接口（见 `pg-project-membership-repository.ts`），
    //   两个 provider 各造一个实例只会让「同一份仓储」在运行时变成两份。
    {
      provide: PROJECT_MEMBER_ROSTER_REPOSITORY,
      useExisting: PROJECT_MEMBERSHIP_REPOSITORY,
    },
  // F125：独立 provider，见 `pg-invite-token-member-resolver.ts` 文件头。
    {
      provide: MEMBER_SUBJECT_RESOLVER,
      useFactory: (db: DatabasePort) => new PgInviteTokenMemberResolver(db),
      inject: [DATABASE_PORT],
    },
    {
      provide: PROJECT_BRAIN_REPOSITORY,
      useFactory: (
        db: DatabasePort,
        repo: IdentityRepository,
        ids: DecisionIdFactory,
      ) => new PgProjectBrainRepository(db, { repo, ids }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
    },
    {
      provide: PROJECT_BRAIN_SERVICE,
      useFactory: (repo: ProjectBrainRepositoryPort) => new ProjectBrainService(repo),
      inject: [PROJECT_BRAIN_REPOSITORY],
    },
    {
      provide: CONSULTING_IO_BOARD_REPOSITORY,
      useFactory: (
        db: DatabasePort,
        repo: IdentityRepository,
        ids: DecisionIdFactory,
      ) => new PgConsultingIoBoardRepository(db, { repo, ids }),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY],
    },
    {
      provide: CONSULTING_IO_BOARD_SERVICE,
      useFactory: (repo: ConsultingIoBoardRepositoryPort) => new ConsultingIoBoardService(repo),
      inject: [CONSULTING_IO_BOARD_REPOSITORY],
    },
];
