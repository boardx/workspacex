/** Whiteboard, canvas, files, artifact, storage, and provenance providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { listTemplates } from "../application/canvas/list-templates";
import { PgWhiteboardOperationUndoStore } from "../infrastructure/whiteboard/pg-operation-undo-store";
import { WHITEBOARD_ORGANIZE_SERVICE, WhiteboardOrganizeService } from "../application/whiteboard/organize-service";
import { PgBoardOrganizeActorDirectory } from "../infrastructure/whiteboard/pg-organize-actor-directory";
import { WHITEBOARD_IMAGE_ASSETS, WhiteboardImageAssets } from "../application/whiteboard/image-assets";
import { WHITEBOARD_FILE_ASSETS, WhiteboardFileAssets } from "../application/whiteboard/file-assets";
import { PgBoardFileAssets } from "../infrastructure/whiteboard/pg-file-assets";
import { boardAssetDownloadGrantSignerFromEnv } from "../application/whiteboard/asset-download-grant";
import { SecureWhiteboardObjectStore, WHITEBOARD_SECURE_OBJECT_STORE, whiteboardObjectEncryptionPolicy } from "../infrastructure/whiteboard/secure-object-store";
import { PgBoardImageAssets } from "../infrastructure/whiteboard/pg-image-assets";
import { DecodedBoardImageVerifier } from "../infrastructure/whiteboard/image-verifier";
import { WHITEBOARD_COLLABORATION_STORE, WHITEBOARD_COMMENT_STORE, WHITEBOARD_RECOVERY_SERVICE, WHITEBOARD_UPDATE_VALIDATOR, type WhiteboardCollaborationStore, type WhiteboardUpdateValidator } from "../application/whiteboard/collaboration-ports";
import { PgWhiteboardCollaborationStore } from "../infrastructure/whiteboard/pg-collaboration-store";
import { PgWhiteboardCommentStore } from "../infrastructure/whiteboard/pg-whiteboard-comment-store";
import { PgWhiteboardRecoveryAdapter } from "../infrastructure/whiteboard/pg-whiteboard-recovery";
import { WorkerWhiteboardUpdateValidator } from "../infrastructure/whiteboard/update-validator";
import { BOARD_THUMBNAIL_JOBS, BOARD_THUMBNAIL_RENDERER, BOARD_THUMBNAIL_SERVICE, BoardThumbnailService, type BoardThumbnailJobs } from "../application/whiteboard/board-thumbnail";
import { BoardThumbnailWorker } from "../application/whiteboard/board-thumbnail-worker";
import { PgBoardThumbnailJobs } from "../infrastructure/whiteboard/pg-board-thumbnail-jobs";
import { ChromiumBoardThumbnailRenderer } from "../infrastructure/whiteboard/chromium-board-thumbnail-renderer";
import { WHITEBOARD_REPOSITORY, WHITEBOARD_TAG_REPOSITORY } from "../application/whiteboard/ports";
import { PgWhiteboardRepository } from "../infrastructure/whiteboard/pg-whiteboard-repository";
import { PortableBoardService, WHITEBOARD_PORTABLE_SERVICE } from "../application/whiteboard/portable-board";
import { PgPortableBoard } from "../infrastructure/whiteboard/pg-portable-board";
import { WHITEBOARD_IMPORT_SERVICE, WhiteboardImportService } from "../application/whiteboard/import-service";
import { BaselineWhiteboardImportScanner } from "../application/whiteboard/import-upload-security";
import { WHITEBOARD_OBJECT_INVENTORY, type WhiteboardObjectInventory } from "../application/whiteboard/object-retention";
import { PgWhiteboardImportRepository } from "../infrastructure/whiteboard/pg-import-repository";
import { WhiteboardRecoveryService } from "../application/whiteboard/recovery-service";
import { WHITEBOARD_OPERATION_SERVICE, WhiteboardOperationService } from "../application/whiteboard/operation-service";
import { WHITEBOARD_ACTOR_SERVICE, WhiteboardActorService } from "../application/whiteboard/actor-service";
import { AcceptanceWhiteboardActorRepository, boardAgentApiAcceptanceEnabled } from "../infrastructure/whiteboard/acceptance-whiteboard-actor-repository";
import { PgWhiteboardOperationRepository } from "../infrastructure/whiteboard/pg-operation-repository";
import { WHITEBOARD_PROPOSAL_SERVICE, WhiteboardProposalService } from "../application/whiteboard/proposal-service";
import { PgWhiteboardProposalRepository } from "../infrastructure/whiteboard/pg-proposal-repository";
import { WHITEBOARD_PRESENTATION_SERVICE, WhiteboardPresentationService } from "../application/whiteboard/presentation-service";
import { PgWhiteboardPresentationRepository } from "../infrastructure/whiteboard/pg-presentation-repository";
import { PgWhiteboardExportRepository } from "../infrastructure/whiteboard/pg-export-repository";
import { WHITEBOARD_GC_RUNTIME, WhiteboardGcRuntime } from "../infrastructure/whiteboard/object-gc-runtime";
import { PgWhiteboardProjectAccess } from "../infrastructure/whiteboard/pg-whiteboard-project-access";
import { PgWhiteboardTagRepository } from "../infrastructure/whiteboard/pg-whiteboard-tag-repository";
import { PHYSICAL_PURGE_PORT, type PhysicalPurgePort } from "../application/files/physical-delete-ports";
import type { ArtifactReadDeps } from "../application/artifacts-steering/read-artifact";
import { AGENT_ARTIFACT_DELIVERY_SOURCE } from "../application/files/agent-artifact-delivery-source";
import { PgAgentArtifactDeliverySource } from "../infrastructure/files/pg-agent-artifact-delivery-source";
import { randomUUID } from "node:crypto";
import { DATABASE_PORT } from "../application/ports/database.port";
import { LOGGER_PORT, structuredErrorLog, type LoggerPort } from "../application/ports/logger.port";
import { DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository } from "../application/identity/ports";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import { storageProviders } from "../infrastructure/storage/storage.providers";
import { ARTIFACT_REPOSITORY, ID_FACTORY } from "../application/artifact/ports";
import { BINDING_REPOSITORY, DELIVERY_PIN_WRITER } from "../application/artifact/binding-ports";
import { DOWNSTREAM_REFERENCE_REPOSITORY } from "../application/artifact/reference-ports";
import { PgArtifactRepository } from "../infrastructure/artifact/pg-artifact-repository";
import { PgBindingRepository } from "../infrastructure/artifact/pg-binding-repository";
import { PgDownstreamReferenceRepository } from "../infrastructure/artifact/pg-downstream-reference-repository";
import { UuidIdFactory } from "../infrastructure/artifact/uuid-id-factory";
import { PROVENANCE_READER, PROVENANCE_WRITER, REVIEW_NOTIFIER } from "../application/provenance/ports";
import { PgProvenanceRepository } from "../infrastructure/provenance/pg-provenance-repository";
import type { DatabasePort } from "../application/ports/database.port";
import { PLAN_RUN_STATUS_READER, type PlanLedgerRepository, type PlanRunStatusReader } from "../application/plan-control/ports";
import { reportFileProviders } from "../infrastructure/report-files/report-file.providers";
import { CHAT_REPOSITORY, type ChatRepository } from "../application/chat/ports";
import { CHAT_MESSAGE_COMMAND_REPOSITORY, ENABLED_SKILL_VERSION_READER, PUBLISHED_AGENT_READER, THREAD_MOUNTED_SKILL_READER, type ChatMessageCommandRepository, type EnabledSkillVersionReader, type PublishedAgentReader, type ThreadMountedSkillReader } from "../application/chat/message-command-ports";
import { AGENT_RUN_EXECUTOR, AGENT_RUN_STORE, MODEL_CALL_PORT, type AgentRunExecutorPort, type AgentRunStore, type ModelCallPort } from "../application/agent-run/ports";
import { ARTIFACT_CONTINUATION_READER } from "../application/artifacts-steering/artifact-execution";
import { ARTIFACT_STORE, ARTIFACT_RUN_LAUNCHER } from "../application/artifacts-steering/ports";
import { PgArtifactStore } from "../infrastructure/artifacts-steering/pg-artifact-store";
import { PgArtifactContinuationReader } from "../infrastructure/artifacts-steering/pg-artifact-continuation-reader";
import { AcceptMessageArtifactRunLauncher } from "../infrastructure/artifacts-steering/accept-message-artifact-run-launcher";
import { TASK_REPOSITORY, TASK_STATUS_AUDIT_WRITER } from "../application/board/ports";
import { PgTaskRepository, PgTaskStatusAuditWriter } from "../infrastructure/board/pg-task-repository";
import { THREAD_TITLE_MODEL_CONFIG, type ThreadTitleModelConfig } from "../application/chat/generate-thread-title";
import { ARTIFACT_BROWSER_REPOSITORY, OBJECT_STORE_PROBE } from "../application/files/ports";
import { PgArtifactBrowserRepository } from "../infrastructure/files/pg-artifact-browser-repository";
import { ObjectStoreHeadProbe } from "../infrastructure/files/object-store-head-probe";
import { deletionProviders } from "../infrastructure/files/deletion.providers";
import { DOWNLOAD_GRANT_REPOSITORY, DOWNLOAD_URL_BUILDER } from "../application/files/download-ports";
import { PgDownloadGrantRepository } from "../infrastructure/files/pg-download-grant-repository";
import { IsolatedDownloadUrlBuilder } from "../infrastructure/files/isolated-download-url-builder";
import { DELIVERY_REVIEWS } from "../application/files/project-delivery-reviews";
import { PgProjectDeliveryReviewRepository } from "../infrastructure/artifact/pg-project-delivery-review-repository";
import { EXPORT_CONTENT_REPOSITORY, EXPORT_JOB_REPOSITORY, ZIP_BUILDER } from "../application/files/export-ports";
import { PgExportContentRepository, PgExportJobRepository } from "../infrastructure/files/pg-export-repository";
import { NodeZipBuilder } from "../infrastructure/files/zip-codec";
import { OBJECT_INTEGRITY_CHECKER } from "../application/files/ports";
import { ObjectStoreIntegrityChecker } from "../infrastructure/files/object-store-integrity-checker";
import { ARTIFACT_RENAME_REPOSITORY } from "../application/files/rename-ports";
import { PgArtifactRenameRepository } from "../infrastructure/files/pg-artifact-rename-repository";
import { ASSET_FILE_REPOSITORY, ASSET_GATE_STATUS_PORT, ASSET_GOVERNANCE_REPOSITORY, ASSET_OWNER_STATUS_PORT, ASSET_RUNTIME_LOADER_PORT, REVIEW_CLOCK_REPOSITORY, type AssetFileRepository } from "../application/asset/ports";
import { FixtureAssetFileRepository } from "../infrastructure/asset/fixture-asset-file-repository";
import { PgAssetFileRepository } from "../infrastructure/asset/pg-asset-file-repository";
import { DirectoryBackedAssetRuntimeLoader } from "../infrastructure/asset/directory-backed-asset-runtime-loader";
import { InMemoryAssetGovernanceRepository } from "../infrastructure/asset/in-memory-asset-governance-repository";
import { InMemoryReviewClockRepository } from "../infrastructure/asset/in-memory-review-clock-repository";
import { AlwaysPassingAssetGateStatus } from "../infrastructure/asset/always-passing-asset-gate-status";
import { AlwaysActiveAssetOwnerStatus } from "../infrastructure/asset/always-active-asset-owner-status";
import { CANVAS_TEMPLATE_REPOSITORY, type CanvasTemplateRepository } from "../application/canvas/template-ports";
import { CANVAS_SEGMENT_SKILL_REPOSITORY, type CanvasSegmentSkillRepository } from "../application/canvas/segment-skill-ports";
import { PgCanvasTemplateRepository } from "../infrastructure/canvas/pg-canvas-template-repository";
import { PgCanvasSegmentSkillRepository } from "../infrastructure/canvas/pg-canvas-segment-skill-repository";
import { CANVAS_INSTANCE_REPOSITORY, type CanvasInstanceRepository } from "../application/canvas/instance-ports";
import { PgCanvasInstanceRepository } from "../infrastructure/canvas/pg-canvas-instance-repository";
import { RETENTION_POLICY_REPOSITORY, type RetentionPolicyRepository } from "../application/files/retention-policy-ports";
import { PgRetentionPolicyRepository } from "../infrastructure/files/pg-retention-policy-repository";
import { BOARD_RUN_CARDS_DEPS, type ListBoardRunCardsDeps } from "../application/board/list-board-run-cards";
import { PgBoardRunSource } from "../infrastructure/board/pg-board-run-source";
import { PgWorkflowAccess } from "../infrastructure/workflow/pg-workflow-access";
export const BOARD_AGENT_API_ACCEPTANCE = boardAgentApiAcceptanceEnabled();
const WHITEBOARD_OPERATION_AUDIT_REPOSITORY = Symbol('WhiteboardOperationAuditRepository');

export const kernelAssetCanvasProviders: Provider[] = [
  ...reportFileProviders,
  // CT10：Board 运行卡读模型（候选运行 PG 读 + WF03 角色解析；权限过滤在应用层）。
    {
      provide: BOARD_RUN_CARDS_DEPS, inject: [DATABASE_PORT],
      useFactory: (db: DatabasePort): ListBoardRunCardsDeps => ({ runs: new PgBoardRunSource(db), access: new PgWorkflowAccess(db) }),
    },
  // One instance behind both tokens, on purpose: the writer and the reader are two
    // views of ONE table with ONE query surface (X-2). Two providers would be the first
    // step toward two implementations, and then toward two tables.
    {
      provide: PROVENANCE_WRITER,
      useFactory: (db: DatabasePort) => new PgProvenanceRepository(db),
      inject: [DATABASE_PORT],
    },
  // F02/F06 (board 契约束) -- F01 shipped these ports with no infra binding
    // ("纯 API/状态机断言，不锚 UI"); this is the first controller wiring them up.
    { provide: TASK_REPOSITORY, useClass: PgTaskRepository },
  { provide: TASK_STATUS_AUDIT_WRITER, useClass: PgTaskStatusAuditWriter },
  {
      provide: ARTIFACT_RUN_LAUNCHER,
      useFactory: (
        repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository,
        commands: ChatMessageCommandRepository, publishedAgents: PublishedAgentReader,
        threadMounts: ThreadMountedSkillReader, enabledSkills: EnabledSkillVersionReader,
        executor: AgentRunExecutorPort,
        runs: PlanLedgerRepository & PlanRunStatusReader, agentRunStore: AgentRunStore,
        model: ModelCallPort, titleModel: ThreadTitleModelConfig, logger: LoggerPort, db: DatabasePort,
      ) => new AcceptMessageArtifactRunLauncher({
        db,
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
        MODEL_CALL_PORT, THREAD_TITLE_MODEL_CONFIG, LOGGER_PORT, DATABASE_PORT,
      ],
    },
  {
      provide: ARTIFACT_STORE,
      useFactory: (db: DatabasePort) => new PgArtifactStore(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: ARTIFACT_CONTINUATION_READER,
      useFactory: (db: DatabasePort, objects: ObjectStore) => new PgArtifactContinuationReader(db, objects),
      inject: [DATABASE_PORT, OBJECT_STORE],
    },
  {
      provide: PROVENANCE_READER,
      useExisting: PROVENANCE_WRITER,
    },
  // Third view of the same instance (F08). A notice is a pointer into the trail and its
    // FK says so; a separate provider would be the first step toward a notification store
    // that can name events which do not exist.
    {
      provide: REVIEW_NOTIFIER,
      useExisting: PROVENANCE_WRITER,
    },
  // File byte and compliance dependencies share the configured storage backend.
    ...storageProviders,
  ...deletionProviders,
  {provide:WHITEBOARD_GC_RUNTIME,useFactory:(db:DatabasePort,objects:WhiteboardObjectInventory,purge:PhysicalPurgePort)=>new WhiteboardGcRuntime(db,objects,purge as PhysicalPurgePort&Required<Pick<PhysicalPurgePort,'purgeExact'>>),inject:[DATABASE_PORT,WHITEBOARD_OBJECT_INVENTORY,PHYSICAL_PURGE_PORT]},
  {
      provide: ARTIFACT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: BINDING_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgBindingRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: DELIVERY_REVIEWS, useFactory: (db: DatabasePort) => new PgProjectDeliveryReviewRepository(db), inject: [DATABASE_PORT] },
  { provide: DELIVERY_PIN_WRITER, useExisting: BINDING_REPOSITORY },
  // F07. The single door every downstream citation passes through -- see 0010's header
    // and coverage gap ③: the five consumers live in other bundles, so the gate is a table
    // with a trigger rather than a check inside one use case.
    {
      provide: DOWNSTREAM_REFERENCE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDownstreamReferenceRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: ID_FACTORY, useClass: UuidIdFactory },
  // F31. One repository behind the browser's list, tree and search, on purpose: three
    // providers would be the first step toward three visibility predicates, and "可见集合 ≡
    // 检索可见集合" is exactly the property that cannot survive that.
    {
      provide: ARTIFACT_BROWSER_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactBrowserRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: OBJECT_STORE_PROBE,
      useFactory: (store: ObjectStore) => new ObjectStoreHeadProbe(store),
      inject: [OBJECT_STORE],
    },
  // F32. One repository behind both the version lookup and the grant, for the same reason
    // F31 has one behind list/tree/search: two providers would be the first step toward two
    // visibility predicates.
    {
      provide: DOWNLOAD_GRANT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgDownloadGrantRepository(db),
      inject: [DATABASE_PORT],
    },
  // F34 (V8·22-1). Same `ObjectStore` instance as everything else that reads bytes -- not a
    // second store, just a second thing done with it.
    {
      provide: OBJECT_INTEGRITY_CHECKER,
      useFactory: (store: ObjectStore) => new ObjectStoreIntegrityChecker(store),
      inject: [OBJECT_STORE],
    },
  // F34 (N-23 / V11·22-1).
    {
      provide: ARTIFACT_RENAME_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgArtifactRenameRepository(db),
      inject: [DATABASE_PORT],
    },
  // ⚠ The isolated origin is a security boundary, not cosmetics -- an uploaded .html or a
    // scripted .svg served from the main origin runs there. See the builder's header.
    { provide: DOWNLOAD_URL_BUILDER, useClass: IsolatedDownloadUrlBuilder },
  {
      provide: AGENT_ARTIFACT_DELIVERY_SOURCE,
      useFactory: (db: DatabasePort, repo: IdentityRepository, ids: DecisionIdFactory, chat: ChatRepository, artifacts: ArtifactReadDeps["artifacts"], objects: ObjectStore) =>
        new PgAgentArtifactDeliverySource(db, {repo,ids,chat,artifacts}, objects),
      inject: [DATABASE_PORT, IDENTITY_REPOSITORY, DECISION_ID_FACTORY, CHAT_REPOSITORY, ARTIFACT_STORE, OBJECT_STORE],
    },
  // F33.
    {
      provide: EXPORT_CONTENT_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgExportContentRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: EXPORT_JOB_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgExportJobRepository(db),
      inject: [DATABASE_PORT],
    },
  { provide: ZIP_BUILDER, useClass: NodeZipBuilder },
  // F141 → #785: `skill` now reads/writes real Postgres (`skills`/`skill_versions`/
    // `skill_version_files`, model A) via `PgAssetFileRepository`; every other kind (incl.
    // `agent`, AG4) still delegates to the fixture -- see `pg-asset-file-repository.ts`'s
    // class header for why `agent` stays fixture-backed for now (#787).
    {
      provide: ASSET_FILE_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgAssetFileRepository(db, new FixtureAssetFileRepository()),
      inject: [DATABASE_PORT],
    },
  // F134: in-memory (no persisted store across all six AssetKinds yet, AG1) -- see the
    // repository's class header for why.
    { provide: ASSET_GOVERNANCE_REPOSITORY, useFactory: () => new InMemoryAssetGovernanceRepository() },
  // F137: always-"no blocking gate" (the six gates themselves stay in phase-2, Q-0) -- see
    // the class header for why.
    { provide: ASSET_GATE_STATUS_PORT, useFactory: () => new AlwaysPassingAssetGateStatus() },
  // F138: in-memory (no persisted store for review clocks yet) -- see the repository's class
    // header. Shared by PublishAsset (writes the initial clock), ReviewAsset, GetReviewClock,
    // and ScanReviewClocks.
    { provide: REVIEW_CLOCK_REPOSITORY, useFactory: () => new InMemoryReviewClockRepository() },
  // F143: delegates to the SAME `AssetFileRepository` instance -- see the class header for
    // why this is I-6's actual fix, not a shortcut.
    {
      provide: ASSET_RUNTIME_LOADER_PORT,
      useFactory: (assets: AssetFileRepository) => new DirectoryBackedAssetRuntimeLoader(assets),
      inject: [ASSET_FILE_REPOSITORY],
    },
  // F140: no "deactivated account" signal exists in this org model yet -- see the class
    // header for why this always answers "still active".
    { provide: ASSET_OWNER_STATUS_PORT, useFactory: () => new AlwaysActiveAssetOwnerStatus() },
  // #463：canvas 模板注册表。独立 provider，读写的是 `canvas_templates` 与
    // `canvas_template_bindings` 两张新表，与任何既有仓储没有共享的读写路径。
    {
      provide: CANVAS_TEMPLATE_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasTemplateRepository =>
        new PgCanvasTemplateRepository(db),
      inject: [DATABASE_PORT],
    },
  // #1468：议程环节 ↔ skill 绑定。独立 provider（独立的表 `canvas_segment_skill_bindings`
    // 与独立的端口），与模板注册表那条没有共享的读写路径——理由见
    // `application/canvas/segment-skill-ports.ts` 的文件头。
    {
      provide: CANVAS_SEGMENT_SKILL_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasSegmentSkillRepository =>
        new PgCanvasSegmentSkillRepository(db),
      inject: [DATABASE_PORT],
    },
  // #1493：画布实例 + immutable 版本链。读写 `canvas_instances` 与
    // `canvas_instance_versions` 两张新表，与任何既有仓储没有共享的读写路径。
    {
      provide: CANVAS_INSTANCE_REPOSITORY,
      useFactory: (db: DatabasePort): CanvasInstanceRepository =>
        new PgCanvasInstanceRepository(db),
      inject: [DATABASE_PORT],
    },
  // #465: recording session lifecycle.
    {
      provide: RETENTION_POLICY_REPOSITORY,
      useFactory: (db: DatabasePort): RetentionPolicyRepository =>
        new PgRetentionPolicyRepository(db),
      inject: [DATABASE_PORT],
    },
  // UC-17.8 B4.3：设计项目仓储按组织构造（`forOrg`），同 `FEEDBACK_DRAFT_REPOSITORY` 的理由。
    {
      provide: WHITEBOARD_UPDATE_VALIDATOR,
      useFactory: () => new WorkerWhiteboardUpdateValidator(),
    },
  {
      provide: WHITEBOARD_COMMENT_STORE,
      useFactory: (db:DatabasePort,validator:WhiteboardUpdateValidator,collaboration:WhiteboardCollaborationStore,objects:ObjectStore)=>new PgWhiteboardCommentStore(db,validator,undefined,collaboration,objects,new PgWhiteboardProjectAccess()),
      inject:[DATABASE_PORT,WHITEBOARD_UPDATE_VALIDATOR,WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_RECOVERY_SERVICE,
      useFactory:(db:DatabasePort,collaboration:WhiteboardCollaborationStore,objects:ObjectStore)=>{const adapter=new PgWhiteboardRecoveryAdapter(db,collaboration,objects,new PgWhiteboardProjectAccess());return new WhiteboardRecoveryService(adapter,adapter,objects);},
      inject:[DATABASE_PORT,WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWhiteboardRepository(db, undefined, new PgWhiteboardProjectAccess()),
      inject: [DATABASE_PORT],
    },
  BoardThumbnailWorker,
  { provide: BOARD_THUMBNAIL_JOBS, useFactory: (db: DatabasePort) => new PgBoardThumbnailJobs(db), inject: [DATABASE_PORT] },
  { provide: BOARD_THUMBNAIL_RENDERER, useFactory: () => new ChromiumBoardThumbnailRenderer() },
  {
      provide: BOARD_THUMBNAIL_SERVICE,
      useFactory: (boards: PgWhiteboardRepository, jobs: BoardThumbnailJobs) => new BoardThumbnailService(boards, jobs),
      inject: [WHITEBOARD_REPOSITORY, BOARD_THUMBNAIL_JOBS],
    },
  {
      provide: WHITEBOARD_SECURE_OBJECT_STORE,
      useFactory: (objects: ObjectStore) => new SecureWhiteboardObjectStore(objects, whiteboardObjectEncryptionPolicy()),
      inject: [OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_IMAGE_ASSETS,
      useFactory: (boards: PgWhiteboardRepository, db: DatabasePort, objects: SecureWhiteboardObjectStore) => new WhiteboardImageAssets(boards, new PgBoardImageAssets(db), objects, new DecodedBoardImageVerifier(), boardAssetDownloadGrantSignerFromEnv()),
      inject: [WHITEBOARD_REPOSITORY, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_FILE_ASSETS,
      useFactory: (boards: PgWhiteboardRepository, db: DatabasePort, objects: SecureWhiteboardObjectStore) => new WhiteboardFileAssets(boards, new PgBoardFileAssets(db, boards), objects),
      inject: [WHITEBOARD_REPOSITORY, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_PORTABLE_SERVICE,
      useFactory:(boards:PgWhiteboardRepository,collaboration:PgWhiteboardCollaborationStore,validator:WhiteboardUpdateValidator,db:DatabasePort,objects:ObjectStore,images:WhiteboardImageAssets)=>new PortableBoardService(boards,collaboration,validator,images,new DecodedBoardImageVerifier(),new PgPortableBoard(db,collaboration,objects,new PgBoardImageAssets(db))),
      inject:[WHITEBOARD_REPOSITORY,WHITEBOARD_COLLABORATION_STORE,WHITEBOARD_UPDATE_VALIDATOR,DATABASE_PORT,OBJECT_STORE,WHITEBOARD_IMAGE_ASSETS],
    },
  {
      provide: WHITEBOARD_IMPORT_SERVICE,
      useFactory: (boards: PgWhiteboardRepository, collaboration: PgWhiteboardCollaborationStore, db: DatabasePort, objects: SecureWhiteboardObjectStore, images: WhiteboardImageAssets) => new WhiteboardImportService(boards,new PgWhiteboardImportRepository(db),collaboration,objects,new PgWhiteboardExportRepository(db),undefined,images,new BaselineWhiteboardImportScanner()),
      inject: [WHITEBOARD_REPOSITORY, WHITEBOARD_COLLABORATION_STORE, DATABASE_PORT, WHITEBOARD_SECURE_OBJECT_STORE, WHITEBOARD_IMAGE_ASSETS],
    },
  {
      provide: WHITEBOARD_TAG_REPOSITORY,
      useFactory: (db: DatabasePort) => new PgWhiteboardTagRepository(db),
      inject: [DATABASE_PORT],
    },
  {
      provide: WHITEBOARD_OPERATION_AUDIT_REPOSITORY,
      useFactory: () => BOARD_AGENT_API_ACCEPTANCE ? new AcceptanceWhiteboardActorRepository() : new PgWhiteboardOperationRepository(),
    },
  {
      provide: WHITEBOARD_OPERATION_SERVICE,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore,objects:ObjectStore,validator:WorkerWhiteboardUpdateValidator,audit:PgWhiteboardOperationRepository,templates:CanvasTemplateRepository,identity:IdentityRepository,ids:DecisionIdFactory) => new WhiteboardOperationService(db, collaboration, audit,undefined,objects,validator,new PgWhiteboardOperationUndoStore(collaboration,objects),async principal=>(await listTemplates({templates,identity,ids},{orgId:principal.orgId,userId:principal.userId})).templates),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE,OBJECT_STORE,WHITEBOARD_UPDATE_VALIDATOR,WHITEBOARD_OPERATION_AUDIT_REPOSITORY,CANVAS_TEMPLATE_REPOSITORY,IDENTITY_REPOSITORY,DECISION_ID_FACTORY],
    },
  ...(BOARD_AGENT_API_ACCEPTANCE ? [{
      provide: WHITEBOARD_ACTOR_SERVICE,
      useFactory: (db: DatabasePort, audit: AcceptanceWhiteboardActorRepository, operations: WhiteboardOperationService) => new WhiteboardActorService(db, audit, audit, operations),
      inject: [DATABASE_PORT, WHITEBOARD_OPERATION_AUDIT_REPOSITORY, WHITEBOARD_OPERATION_SERVICE],
    }] : []),
  {
      provide: WHITEBOARD_PROPOSAL_SERVICE,
      useFactory: (db: DatabasePort, collaboration: PgWhiteboardCollaborationStore, operations: WhiteboardOperationService, agents:PublishedAgentReader, objects:ObjectStore) => new WhiteboardProposalService(db,collaboration,new PgWhiteboardOperationRepository(),new PgWhiteboardProposalRepository(objects),operations,undefined,agents),
      inject: [DATABASE_PORT, WHITEBOARD_COLLABORATION_STORE, WHITEBOARD_OPERATION_SERVICE,PUBLISHED_AGENT_READER,OBJECT_STORE],
    },
  {
      provide: WHITEBOARD_ORGANIZE_SERVICE,
      useFactory: (db:DatabasePort,collaboration:PgWhiteboardCollaborationStore,proposals:WhiteboardProposalService,agents:PublishedAgentReader,skills:AgentRunStore,model:ModelCallPort)=>new WhiteboardOrganizeService(db,new PgWhiteboardOperationRepository(),collaboration,proposals,agents,skills,model,new PgBoardOrganizeActorDirectory(db)),
      inject:[DATABASE_PORT,WHITEBOARD_COLLABORATION_STORE,WHITEBOARD_PROPOSAL_SERVICE,PUBLISHED_AGENT_READER,AGENT_RUN_STORE,MODEL_CALL_PORT],
    },
  {
      provide: WHITEBOARD_PRESENTATION_SERVICE,
      useFactory: (db: DatabasePort) => new WhiteboardPresentationService(db,new PgWhiteboardOperationRepository(),new PgWhiteboardPresentationRepository()),
      inject: [DATABASE_PORT],
    },
];
