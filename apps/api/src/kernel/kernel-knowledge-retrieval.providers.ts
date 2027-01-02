/** Knowledge graph and retrieval providers for KernelModule. */
import type { Provider } from "@nestjs/common";
import { KNOWLEDGE_EMBEDDING_USAGE } from "../application/retrieval/knowledge-embedding-accounting";
import { PgKnowledgeEmbeddingAccounting } from "../infrastructure/knowledge-graph/pg-knowledge-embedding-accounting";
import { ARTIFACT_EMBEDDING_USAGE } from "../application/retrieval/artifact-embedding-accounting";
import { PgArtifactEmbeddingAccounting } from "../infrastructure/retrieval/pg-artifact-embedding-accounting";
import { AI_QUOTA_RUNTIME_WIRING, type AiQuotaRuntimeWiring } from "../infrastructure/agent-run/ai-runtime-wiring";
import { langChainRerankClientFromEnv } from "../infrastructure/retrieval/langchain-rerank-client";
import { EmbeddingCosineRerank } from "../infrastructure/retrieval/embedding-cosine-rerank";
import { EMBEDDING_PORT, RERANK_PORT, type EmbeddingPort } from "../application/retrieval/ports";
import { ARTIFACT_INDEX_PRODUCER, type ArtifactIndexProducer } from "../application/retrieval/index-artifact-version";
import { ARTIFACT_INDEXING_SERVICE } from "../application/retrieval/request-artifact-index";
import { langChainEmbeddingClientFromEnv } from "../infrastructure/retrieval/langchain-embedding-client";
import { createArtifactIndexProducer } from "../infrastructure/retrieval/artifact-index-producer";
import { createArtifactIndexingService } from "../infrastructure/retrieval/artifact-indexing-service";
import { DATABASE_PORT } from "../application/ports/database.port";
import { LOGGER_PORT, type LoggerPort } from "../application/ports/logger.port";
import { TASK_REPOSITORY as BOARD_TASK_REPOSITORY, type TaskRepository as BoardTaskRepository } from "../application/board/ports";
import { KG_COMMITMENT_TASK_ALIGNMENT_PORT } from "../application/knowledge-graph/align-personal-commitments";
import { PgCommitmentTaskAlignment } from "../infrastructure/knowledge-graph/pg-commitment-task-alignment";
import { OBJECT_STORE, type ObjectStore } from "../application/artifact/ports";
import type { DatabasePort } from "../application/ports/database.port";
import { MODEL_CALL_PORT, type ModelCallPort } from "../application/agent-run/ports";
import { DEV_PROJECTION_SYNC_CONFIG, DEV_PROJECTION_SYNC_RUNNER, DevProcessProjectionSyncWorker, readDevProjectionSyncConfig, scriptProjectionSyncRunner } from "../infrastructure/retrieval/dev-process-projection-sync-worker";
import { GRAPH_PROJECTION_PORT, KG_AUTO_COPY_PORT, KG_EMBEDDING_QUEUE_PORT, KG_CONFLICT_PORT, KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT, KG_EXTRACTION_QUEUE_PORT, KG_EXTRACTION_SOURCE_PORT, KG_ORG_EXTRACTION_SETTINGS_PORT, KG_PROJECT_INGESTION_PORT, KG_REINDEX_PORT, HUMAN_ACTION_PORT, KNOWLEDGE_EXTRACTOR_PORT, KNOWLEDGE_READ_PORT, MEMORY_CARD_PORT, ONTOLOGY_STORE_PORT, PROMOTION_PORT } from "../application/knowledge-graph/ports";
import { PgPromotion } from "../infrastructure/knowledge-graph/pg-promotion";
import { PgHumanAction } from "../infrastructure/knowledge-graph/pg-human-action";
import { PgKgReindex } from "../infrastructure/knowledge-graph/pg-kg-reindex";
import { PROJECT_SHARE_PORT } from "../application/knowledge-graph/share-to-project";
import { PgProjectShare } from "../infrastructure/knowledge-graph/pg-project-share";
import { ExtractionSloRecorder, KG_EXTRACTION_SLO_RECORDER } from "../application/knowledge-graph/extraction-slo-recorder";
import { KG_CONSOLIDATION_PORT, KG_EXTRACTION_GATE_MODEL, KG_EXTRACTION_SLO_THRESHOLDS } from "../application/knowledge-graph/s8-ports";
import { readExtractionSloThresholds } from "../domain/knowledge-graph/extraction-slo";
import { PgKgConsolidation } from "../infrastructure/knowledge-graph/pg-kg-consolidation";
import { KgConsolidationWorker } from "../infrastructure/knowledge-graph/kg-consolidation-worker";
import { ModelWorthinessCheck, readKgExtractionGateModelEnabled } from "../infrastructure/knowledge-graph/model-worthiness-check";
import { PgKnowledgeRead } from "../infrastructure/knowledge-graph/pg-knowledge-read";
import { PgPersonalProjectEvidence } from "../infrastructure/knowledge-graph/pg-personal-project-evidence";
import { KG_PERSONAL_PROJECT_EVIDENCE_PORT } from "../application/knowledge-graph/compare-personal-project-evidence";
import { PgKgOrgExtractionSettings } from "../infrastructure/knowledge-graph/pg-kg-org-extraction-settings";
import { PgKgDeploymentExtractionSettings } from "../infrastructure/knowledge-graph/pg-kg-deployment-extraction-settings";
import { KgExtractionWorker } from "../infrastructure/knowledge-graph/kg-extraction-worker";
import { KG_EXTRACTION_MODEL_CONFIG, readKgExtractionModelConfig, type KgExtractionModelConfig } from "../infrastructure/knowledge-graph/kg-extraction-model-config";
import { ModelKnowledgeExtractor } from "../infrastructure/knowledge-graph/model-knowledge-extractor";
import { PgKgProjectIngestion } from "../infrastructure/knowledge-graph/pg-kg-project-ingestion";
import { PgKgConflict } from "../infrastructure/knowledge-graph/pg-kg-conflict";
import { PgKgAutoCopy } from "../infrastructure/knowledge-graph/pg-kg-auto-copy";
import { PgKgProfile } from "../infrastructure/knowledge-graph/pg-kg-profile";
import { PgPersonalMemoryLifecycle } from "../infrastructure/knowledge-graph/pg-personal-memory-lifecycle";
import { PgSessionBriefing } from "../infrastructure/knowledge-graph/pg-session-briefing";
import { PgPersonalProjectScope } from "../infrastructure/knowledge-graph/pg-personal-project-scope";
import { KG_PERSONAL_PROJECT_SCOPE_PORT } from "../application/knowledge-graph/personal-project-scope";
import { TASK_REPOSITORY, type TaskRepository } from "../application/board/ports";
import {
  KG_PERSONAL_PROJECT_BRIEF_STORE_PORT,
  KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT,
} from "../application/knowledge-graph/build-personal-project-brief";
import {
  ModelPersonalProjectBriefSynthesizer,
  PgPersonalProjectBriefStore,
} from "../infrastructure/knowledge-graph/pg-personal-project-brief";
import { ModelGoalLinker } from "../infrastructure/knowledge-graph/model-goal-linker";
import { KG_GOAL_LINK_PORT, KG_GOAL_LINK_PROPOSER_PORT, KG_PERSONAL_MEMORY_LIFECYCLE_PORT, KG_SESSION_BRIEFING_PORT } from "../application/knowledge-graph/profile-ports";
import { PgMemoryCard } from "../infrastructure/knowledge-graph/pg-memory-card";
import { PgCitationCorrection } from "../infrastructure/knowledge-graph/pg-citation-correction";
import { CITATION_CORRECTION_PORT, CLAIM_EXPIRY_PORT } from "../application/knowledge-graph/citation-ports";
import { KgProjectionWorker } from "../infrastructure/knowledge-graph/kg-projection-worker";
import { KgEmbeddingWorker } from "../infrastructure/knowledge-graph/kg-embedding-worker";
import { PgKgEmbeddingQueue } from "../infrastructure/knowledge-graph/pg-kg-embedding";
import { PgGraphProjection } from "../infrastructure/knowledge-graph/pg-graph-projection";
import { PgOntologyStore } from "../infrastructure/knowledge-graph/pg-ontology-store";

export const kernelKnowledgeRetrievalProviders: Provider[] = [
  { provide: EMBEDDING_PORT, useFactory: langChainEmbeddingClientFromEnv },
  {
      provide: RERANK_PORT,
      // #3749 B2.1：本地版用同一个嵌入模型做余弦重排（`KERNEL_RERANK_MODE=embedding`），
      // 不再为每次检索调一遍聊天模型；未设置 ⇒ 与之前逐字节相同的 listwise 重排客户端。
      useFactory: (embeddings: EmbeddingPort | null) =>
        process.env.KERNEL_RERANK_MODE === "embedding" && embeddings ? new EmbeddingCosineRerank(embeddings) : langChainRerankClientFromEnv(),
      inject: [EMBEDDING_PORT],
    },
  {provide:KNOWLEDGE_EMBEDDING_USAGE,useFactory:(db:DatabasePort,wiring:AiQuotaRuntimeWiring|null)=>new PgKnowledgeEmbeddingAccounting(db,wiring?.inputOnly),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_WIRING]},
  {provide:ARTIFACT_EMBEDDING_USAGE,useFactory:(db:DatabasePort,wiring:AiQuotaRuntimeWiring|null)=>new PgArtifactEmbeddingAccounting(db,wiring?.inputOnly),inject:[DATABASE_PORT,AI_QUOTA_RUNTIME_WIRING]},
  {
      provide: ARTIFACT_INDEX_PRODUCER,
      useFactory: (db: DatabasePort, objects: ObjectStore, embeddings: EmbeddingPort | null) =>
        createArtifactIndexProducer(db, objects, embeddings ?? undefined),
      inject: [DATABASE_PORT, OBJECT_STORE, EMBEDDING_PORT],
    },
  {
      provide: ARTIFACT_INDEXING_SERVICE,
      useFactory: (db: DatabasePort, objects: ObjectStore, producer: ArtifactIndexProducer) =>
        createArtifactIndexingService(db, objects, producer),
      inject: [DATABASE_PORT, OBJECT_STORE, ARTIFACT_INDEX_PRODUCER],
    },
  // D12：开发过程投影同步（默认关，WSX_DEV_PROJECTION_SYNC_ORG 打开；幂等，失败只记日志）。
    { provide: DEV_PROJECTION_SYNC_CONFIG, useFactory: () => readDevProjectionSyncConfig() },
  { provide: DEV_PROJECTION_SYNC_RUNNER, useValue: scriptProjectionSyncRunner },
  DevProcessProjectionSyncWorker,
  // Phase 18（ADR-114）：本体唯一写入口（F03）+ AGE 投影 worker（F04，outbox → 各 org 的图）。
    { provide: ONTOLOGY_STORE_PORT, useFactory: (db: DatabasePort) => new PgOntologyStore(db), inject: [DATABASE_PORT] },
  { provide: GRAPH_PROJECTION_PORT, useFactory: (db: DatabasePort) => new PgGraphProjection(db), inject: [DATABASE_PORT] },
  KgProjectionWorker,
  // S9（#4366）：结论 / 实体的嵌入流水线（outbox → EMBEDDING_PORT → object_embeddings）；没配置嵌入模型 ⇒ worker 不启动。
    { provide: KG_EMBEDDING_QUEUE_PORT, useFactory: (db: DatabasePort) => new PgKgEmbeddingQueue(db), inject: [DATABASE_PORT] },
  KgEmbeddingWorker,
  // F06：会话消息 → 知识抽取（模型只提出，经执行器落表）。
    { provide: KG_EXTRACTION_MODEL_CONFIG, useFactory: () => readKgExtractionModelConfig() },
  { provide: KG_EXTRACTION_SOURCE_PORT, useExisting: KG_EXTRACTION_QUEUE_PORT },
  // issue #4352：UC-KG-4「整理本会话」——只经 SECURITY DEFINER 函数重新排队。
    { provide: KG_REINDEX_PORT, useFactory: (db: DatabasePort) => new PgKgReindex(db), inject: [DATABASE_PORT] },
  { provide: KG_CONFLICT_PORT, useFactory: (db: DatabasePort) => new PgKgConflict(db), inject: [DATABASE_PORT] },
  // issue #4283：本人说的决定自动记进本人个人空间（系统写，目标空间由数据库按证据作者推出）+ 本人撤销。
    { provide: KG_AUTO_COPY_PORT, useFactory: (db: DatabasePort) => new PgKgAutoCopy(db), inject: [DATABASE_PORT] },
  {
      provide: KNOWLEDGE_EXTRACTOR_PORT,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig, logger: LoggerPort) => new ModelKnowledgeExtractor(model, config, logger),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG, LOGGER_PORT],
    },
  // B3-T2（#4496）：项目证据入图的留痕 / 项目实体 / 待处理项目读口；证据本身的仓储（PROJECT_EVIDENCE_REPOSITORY）由 T1 提供，
    // worker 对它 @Optional——没接上时项目入图这一轮静默不跑，消息抽取不受影响。
    { provide: KG_PROJECT_INGESTION_PORT, useFactory: (db: DatabasePort) => new PgKgProjectIngestion(db), inject: [DATABASE_PORT] },
  { provide: KG_PERSONAL_PROJECT_EVIDENCE_PORT, useFactory: (db: DatabasePort) => new PgPersonalProjectEvidence(db), inject: [DATABASE_PORT] },
  // issue #4360 / #4362（S5）：「关于我」挂目标 / 改写（只调数据库函数）、模型提议挂哪个目标、开场简报（只读本人个人空间）。
    { provide: KG_GOAL_LINK_PORT, useFactory: (db: DatabasePort) => new PgKgProfile(db), inject: [DATABASE_PORT] },
  {
      provide: KG_GOAL_LINK_PROPOSER_PORT,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig, logger: LoggerPort) => new ModelGoalLinker(model, config, logger),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG, LOGGER_PORT],
    },
  { provide: KG_SESSION_BRIEFING_PORT, useFactory: (db: DatabasePort) => new PgSessionBriefing(db), inject: [DATABASE_PORT] },
  { provide: KG_PERSONAL_MEMORY_LIFECYCLE_PORT, useFactory: (db: DatabasePort) => new PgPersonalMemoryLifecycle(db), inject: [DATABASE_PORT] },
  { provide: KG_PERSONAL_PROJECT_SCOPE_PORT, useFactory: (db: DatabasePort) => new PgPersonalProjectScope(db), inject: [DATABASE_PORT] },
  {
    provide: KG_PERSONAL_PROJECT_BRIEF_STORE_PORT,
    useFactory: (db: DatabasePort, tasks: TaskRepository) => new PgPersonalProjectBriefStore(db, tasks),
    inject: [DATABASE_PORT, TASK_REPOSITORY],
  },
  {
    provide: KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT,
    useFactory: (model: ModelCallPort, config: KgExtractionModelConfig) =>
      new ModelPersonalProjectBriefSynthesizer(model, config),
    inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG],
  },
  // S8（#4365）：抽取 SLO（进程内窗口 + 全库队列现数 + 阈值）、可选的便宜模型门控（默认关）、记忆整合（默认关）。
    { provide: KG_EXTRACTION_SLO_RECORDER, useValue: new ExtractionSloRecorder() },
  { provide: KG_EXTRACTION_SLO_THRESHOLDS, useFactory: () => readExtractionSloThresholds() },
  {
      provide: KG_EXTRACTION_GATE_MODEL,
      useFactory: (model: ModelCallPort, config: KgExtractionModelConfig) =>
        (config.enabled && readKgExtractionGateModelEnabled() ? new ModelWorthinessCheck(model, config) : null),
      inject: [MODEL_CALL_PORT, KG_EXTRACTION_MODEL_CONFIG],
    },
  { provide: KG_CONSOLIDATION_PORT, useFactory: (db: DatabasePort) => new PgKgConsolidation(db), inject: [DATABASE_PORT] },
  KgConsolidationWorker,
  KgExtractionWorker,
  // F09：知识面板 / 来源抽屉 / 每轮记忆行的读口。传入的仍只是 provider 是否配置（启动参数，
    // 构造时定住）；部署开关的现值 `PgKnowledgeRead` 自己每次调用时现查（见该类头注——
    // `KNOWLEDGE_READ_PORT` 是单例，构造时读一次会冻住平台管理员之后的任何切换）。
    {
      provide: KNOWLEDGE_READ_PORT,
      useFactory: (db: DatabasePort, config: KgExtractionModelConfig, embeddings: EmbeddingPort | null) =>
        new PgKnowledgeRead(db, config.enabled, config.enabled ? config.modelId : null, embeddings),
      inject: [DATABASE_PORT, KG_EXTRACTION_MODEL_CONFIG, EMBEDDING_PORT],
    },
  // issue #4178：记忆抽取的组织开关（读任何成员，写仅组织 admin，判据在 controller）。
    { provide: KG_ORG_EXTRACTION_SETTINGS_PORT, useFactory: (db: DatabasePort) => new PgKgOrgExtractionSettings(db), inject: [DATABASE_PORT] },
  // 用户直接交办（2026-09-25，ad-hoc）：记忆抽取的部署级开关（读写都要求平台运营准入，
    // 判据在 `PlatformExtractionSettingController` 的类级 `PlatformOperatorGuard`）。
    {
      provide: KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT,
      useFactory: (db: DatabasePort) => new PgKgDeploymentExtractionSettings(db),
      inject: [DATABASE_PORT],
    },
  // F10：人工编辑动作（只经 kg_apply_human_action 落表）。
    {
    provide: KG_COMMITMENT_TASK_ALIGNMENT_PORT,
    useFactory: (db: DatabasePort, tasks: BoardTaskRepository) => new PgCommitmentTaskAlignment(db, tasks),
    inject: [DATABASE_PORT, BOARD_TASK_REPOSITORY],
  },
  { provide: HUMAN_ACTION_PORT, useFactory: (db: DatabasePort) => new PgHumanAction(db), inject: [DATABASE_PORT] },
  // F11：晋升到个人空间（只经 kg_promote_claim 落表）。
    { provide: PROMOTION_PORT, useFactory: (db: DatabasePort) => new PgPromotion(db), inject: [DATABASE_PORT] },
  // S10（#4367）：「分享到项目…」（只经 kg_share_claim_to_project / kg_unshare_claim_from_project 落表）。
    { provide: PROJECT_SHARE_PORT, useFactory: (db: DatabasePort) => new PgProjectShare(db), inject: [DATABASE_PORT] },
  // F17：「记住 / 忘掉」确认卡（只经 kg_open_memory_card / kg_act_on_memory_card 落表）。
    { provide: MEMORY_CARD_PORT, useFactory: (db: DatabasePort) => new PgMemoryCard(db), inject: [DATABASE_PORT] },
  // S7（#4364）：引用 chip 上的「这条不对」/「已过时」（只经 kg_correct_citation 落表）与纠正率。
    // CLAIM_EXPIRY_PORT（expireClaim）与纠正同一个实现：整家 valid_to = now()（S6 有效期，迁移 20260928220000）。
    { provide: CITATION_CORRECTION_PORT, useFactory: (db: DatabasePort) => new PgCitationCorrection(db), inject: [DATABASE_PORT] },
  { provide: CLAIM_EXPIRY_PORT, useExisting: CITATION_CORRECTION_PORT },
];
