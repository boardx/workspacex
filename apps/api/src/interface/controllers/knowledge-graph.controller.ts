/**
 * Phase 18 F09 —— 知识图谱的读接口（契约 packages/contracts/src/chat-knowledge-graph.ts）。
 *
 * 路径字面量与契约 op 的 `path` 逐字一致。不可见与不存在同一个出口（404 + 同一个 reasonCode）：
 * 分开了就能探测别人的会话 / 结论是否存在。
 */
import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject,
  NotFoundException, Optional, Param, Post, Put, ServiceUnavailableException,
} from "@nestjs/common";
import { knowledgeGraph as KG } from "@repo/contracts";
import { AuthzUnavailableError } from "../../application/chat/resolve-visibility";
import { CHAT_REPOSITORY, type ChatRepository } from "../../application/chat/ports";
import {
  DECISION_ID_FACTORY, IDENTITY_REPOSITORY, type DecisionIdFactory, type IdentityRepository,
} from "../../application/identity/ports";
import { actOnMemoryCard, undoMemoryCard } from "../../application/knowledge-graph/act-on-memory-card";
import { applyHumanAction, setTodoStatus } from "../../application/knowledge-graph/apply-human-action";
import {
  CITATION_CORRECTION_PORT, CLAIM_EXPIRY_PORT, type CitationCorrectionPort, type ClaimExpiryPort,
} from "../../application/knowledge-graph/citation-ports";
import {
  KG_COMMITMENT_TASK_ALIGNMENT_PORT,
  alignPersonalCommitmentsWithTasks,
  setClaimEventInterval,
  setPersonalCommitmentTaskLink,
  type CommitmentTaskAlignmentPort,
} from "../../application/knowledge-graph/align-personal-commitments";
import { correctCitation, getCitationMetrics } from "../../application/knowledge-graph/correct-citation";
import { undoAutoPersonalCopy } from "../../application/knowledge-graph/auto-copy-decisions";
import { listPromotionNominations, promoteToPersonal } from "../../application/knowledge-graph/promote-to-personal";
import { adoptProjectDecision } from "../../application/knowledge-graph/adopt-project-decision";
import { promoteToOrg } from "../../application/knowledge-graph/promote-to-org";
import { promoteToProject } from "../../application/knowledge-graph/promote-to-project";
import { getOrgKnowledge } from "../../application/knowledge-graph/read-org-knowledge";
import { getProjectKnowledge } from "../../application/knowledge-graph/read-project-knowledge";
import {
  KG_PERSONAL_PROJECT_EVIDENCE_PORT,
  comparePersonalProjectEvidence,
  type PersonalProjectEvidencePort,
} from "../../application/knowledge-graph/compare-personal-project-evidence";
import { getProjectReasoning } from "../../application/knowledge-graph/read-project-reasoning";
import { requestReindex } from "../../application/knowledge-graph/request-reindex";
import {
  HUMAN_ACTION_PORT, KG_AUTO_COPY_PORT, KG_REINDEX_PORT, KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT, KG_EXTRACTION_MODEL_CONFIG, KG_ORG_EXTRACTION_SETTINGS_PORT, KNOWLEDGE_READ_PORT, KgHumanActionError, MEMORY_CARD_PORT, PROMOTION_PORT,
  type HumanActionPort, type KgAutoCopyPort, type KgReindexPort, type KgDeploymentExtractionSettingsPort, type KgExtractionModelConfig, type KgOrgExtractionSettingsPort, type KnowledgeReadPort, type MemoryCardPort, type PromotionPort,
} from "../../application/knowledge-graph/ports";
import { newKgId } from "../../application/knowledge-graph/ids";
import { forgetPersonalClaim, getPersonalMemorySetting, setPersonalMemorySetting } from "../../application/knowledge-graph/personal-memory-lifecycle";
import { revisePersonalClaim, setGoalLink } from "../../application/knowledge-graph/profile";
import {
  KG_GOAL_LINK_PORT, KG_PERSONAL_MEMORY_LIFECYCLE_PORT, KG_SESSION_BRIEFING_PORT,
  type GoalLinkPort, type PersonalMemoryLifecyclePort, type SessionBriefingPort,
} from "../../application/knowledge-graph/profile-ports";
import {
  getSessionBriefing, recordSessionBriefingEvent, setSessionBriefingPreference,
} from "../../application/knowledge-graph/session-briefing";
import {
  KG_PERSONAL_PROJECT_SCOPE_PORT,
  getPersonalProjectScope,
  setPersonalProjectScope,
  type PersonalProjectScopePort,
} from "../../application/knowledge-graph/personal-project-scope";
import {
  KG_PERSONAL_PROJECT_BRIEF_STORE_PORT,
  KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT,
  buildPersonalProjectBrief,
  type PersonalProjectBriefStorePort,
  type PersonalProjectBriefSynthesizerPort,
} from "../../application/knowledge-graph/build-personal-project-brief";
import { PROJECT_LIST_REPOSITORY, type ProjectListRepository } from "../../application/project/ports";
import {
  PROJECT_AI_SETTINGS_REPOSITORY,
  type ProjectAiSettingsRepository,
} from "../../application/project/project-ai-settings-ports";
import { getBrainOverview, getPersonalKnowledge } from "../../application/knowledge-graph/read-personal-knowledge";
import {
  KgReadError, getClaimSources, getMessageExtraction, getThreadKnowledge, getTurnMemory, type KnowledgeReadDeps,
} from "../../application/knowledge-graph/read-thread-knowledge";
import { toOrgId } from "../../domain/org-id";
import type { Principal } from "../../domain/principal";
import { assertPrincipal } from "../../domain/principal";
import { CurrentPrincipal } from "../current-principal.decorator";

@Controller()
export class KnowledgeGraphController {
  /** PB15（#8965）承诺与真实看板任务对齐。生产合成必定注入；只测别的接口的构造点不给时回 503。 */
  @Optional() @Inject(KG_COMMITMENT_TASK_ALIGNMENT_PORT) private readonly commitmentAlignment?: CommitmentTaskAlignmentPort;

  constructor(
    @Inject(IDENTITY_REPOSITORY) private readonly repo: IdentityRepository,
    @Inject(DECISION_ID_FACTORY) private readonly ids: DecisionIdFactory,
    @Inject(CHAT_REPOSITORY) private readonly chat: ChatRepository,
    @Inject(KNOWLEDGE_READ_PORT) private readonly knowledge: KnowledgeReadPort,
    @Inject(HUMAN_ACTION_PORT) private readonly actions: HumanActionPort,
    @Inject(PROMOTION_PORT) private readonly promotion: PromotionPort,
    /** issue #4178：记忆抽取的组织开关 + 部署能力位（provider 是否配置）+ 部署开关（是否打开）。 */
    @Inject(KG_ORG_EXTRACTION_SETTINGS_PORT) private readonly extractionSettings: KgOrgExtractionSettingsPort,
    @Inject(KG_EXTRACTION_MODEL_CONFIG) private readonly extractionModelConfig: KgExtractionModelConfig,
    @Inject(KG_DEPLOYMENT_EXTRACTION_SETTINGS_PORT) private readonly deploymentExtraction: KgDeploymentExtractionSettingsPort,
    /** F17 确认卡。生产合成必定注入；只测别的接口的构造点可以不给（此时这条接口回 503，不假装成功）。 */
    @Inject(MEMORY_CARD_PORT) private readonly cards?: MemoryCardPort,
    /** issue #4283 撤销自动记进个人空间的决定。生产合成必定注入；只测别的接口的构造点可以不给（此时这条接口回 503）。 */
    @Inject(KG_AUTO_COPY_PORT) private readonly autoCopy?: KgAutoCopyPort,
    /** UC-KG-4「整理本会话」（issue #4352）。生产合成必定注入；只测别的接口的构造点可以不给（此时这条接口回 503）。 */
    @Inject(KG_REINDEX_PORT) private readonly reindex?: KgReindexPort,
    /** issue #4360「关于我」挂目标 / 改写。生产合成必定注入；只测别的接口的构造点可以不给（此时这两条接口回 503）。 */
    @Optional() @Inject(KG_GOAL_LINK_PORT) private readonly goalLinks?: GoalLinkPort,
    /** issue #4362 开场简报。同上：没注入 ⇒ 503，不假装成功。 */
    @Optional() @Inject(KG_SESSION_BRIEFING_PORT) private readonly briefing?: SessionBriefingPort,
    /** PB10（#8947）：个人记忆暂停读写开关与直接忘掉。 */
    @Optional() @Inject(KG_PERSONAL_MEMORY_LIFECYCLE_PORT) private readonly personalLifecycle?: PersonalMemoryLifecyclePort,
    /** S7（#4364）引用纠正与纠正率。生产合成必定注入；只测别的接口的构造点可以不给（此时这两条接口回 503）。 */
    @Inject(CITATION_CORRECTION_PORT) private readonly citations?: CitationCorrectionPort,
    @Inject(CLAIM_EXPIRY_PORT) private readonly expiry?: ClaimExpiryPort,
    /** PB13（#8958）本人授权的项目集合。生产合成必定注入；只测别的接口的构造点不给时回 503。 */
    @Optional() @Inject(KG_PERSONAL_PROJECT_SCOPE_PORT) private readonly projectScope?: PersonalProjectScopePort,
    /** PB16（#8976）目标驱动冲突解释与跨项目备会简报。生产合成必定注入；只测别的接口的构造点不给时回 503。 */
    @Optional() @Inject(KG_PERSONAL_PROJECT_BRIEF_STORE_PORT) private readonly briefStore?: PersonalProjectBriefStorePort,
    @Optional() @Inject(KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT) private readonly briefSynthesizer?: PersonalProjectBriefSynthesizerPort,
    @Optional() @Inject(PROJECT_LIST_REPOSITORY) private readonly projectList?: ProjectListRepository,
    @Optional() @Inject(PROJECT_AI_SETTINGS_REPOSITORY) private readonly projectAiSettings?: ProjectAiSettingsRepository,
    /** PB14（#8961）本人视图多项目证据对照。生产合成必定注入；只测别的接口的构造点不给时回 503。 */
    @Optional() @Inject(KG_PERSONAL_PROJECT_EVIDENCE_PORT) private readonly projectEvidenceComparison?: PersonalProjectEvidencePort,
  ) {}

  private get deps(): KnowledgeReadDeps {
    return { repo: this.repo, ids: this.ids, chat: this.chat, knowledge: this.knowledge };
  }

  private async run<T>(principal: Principal, fn: (viewer: { userId: string; orgId: ReturnType<typeof toOrgId> }) => Promise<T>): Promise<T> {
    assertPrincipal(principal);
    try {
      return await fn({ userId: principal.userId, orgId: toOrgId(principal.orgId) });
    } catch (e) {
      // KG_NOT_VISIBLE 只来自个人空间（不是 / 已不是组织成员，契约 getPersonalKnowledge.err）：本人的空间
      // 没有「存在性」可探测，报 403 说清是看不到；会话 / 结论的看不见仍与不存在同一个 404 出口。
      if (e instanceof KgReadError) {
        if (e.code === "KG_NOT_VISIBLE") throw new ForbiddenException({ reasonCode: e.code });
        throw new NotFoundException({ reasonCode: e.code });
      }
      if (e instanceof KgHumanActionError) {
        const body = { reasonCode: e.code };
        if (e.code === "KG_NOT_OWNER" || e.code === "KG_ACTOR_NOT_HUMAN" || e.code === "KG_SCOPE_NOT_PERSONAL" || e.code === "KG_SCOPE_NOT_PROJECT"
          || e.code === "KG_SCOPE_NOT_ENABLED" || e.code === "KG_ORG_FROZEN" || e.code === "KG_NOT_VISIBLE") throw new ForbiddenException(body);
        if (e.code === "KG_PROMOTE_BATCH_TOO_LARGE" || e.code === "KG_INVALID_REQUEST" || e.code === "KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT") throw new BadRequestException(body);
        if (
          e.code === "KG_REVISION_CHANGED" || e.code === "KG_CONTESTED_NEEDS_RESOLUTION" || e.code === "KG_CARD_STALE"
          || e.code === "KG_REINDEX_ALREADY_RUNNING"
        ) {
          throw new ConflictException(body);
        }
        throw new NotFoundException(body);
      }
      if (e instanceof AuthzUnavailableError) throw new ServiceUnavailableException("authz_unavailable");
      throw e;
    }
  }

  /** UC-KG-1 getThreadKnowledge */
  @Get("/knowledge-graph/threads/:threadId")
  threadKnowledge(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string) {
    return this.run(principal, (v) => getThreadKnowledge(this.deps, { ...v, threadId }));
  }

  /** UC-KG-2 getClaimSources */
  @Get("/knowledge-graph/claims/:claimId/sources")
  claimSources(@CurrentPrincipal() principal: Principal, @Param("claimId") claimId: string) {
    return this.run(principal, (v) => getClaimSources(this.deps, { ...v, claimId }));
  }

  /** UC-KG-11 getTurnMemory */
  @Get("/knowledge-graph/threads/:threadId/messages/:messageId/memory")
  turnMemory(
    @CurrentPrincipal() principal: Principal,
    @Param("threadId") threadId: string,
    @Param("messageId") messageId: string,
  ) {
    return this.run(principal, (v) => getTurnMemory(this.deps, { ...v, threadId, messageId }));
  }

  /** issue #4180 getMessageExtraction —— 这条消息自己是否刚被抽取出新结论 */
  @Get("/knowledge-graph/threads/:threadId/messages/:messageId/extraction")
  messageExtraction(
    @CurrentPrincipal() principal: Principal,
    @Param("threadId") threadId: string,
    @Param("messageId") messageId: string,
  ) {
    return this.run(principal, (v) => getMessageExtraction(this.deps, { ...v, threadId, messageId }));
  }

  /** UC-KG-7 getPersonalKnowledge —— 本人个人空间（长期记忆），只有本人 */
  @Get("/knowledge-graph/personal")
  personalKnowledge(@CurrentPrincipal() principal: Principal) {
    return this.run(principal, (v) => getPersonalKnowledge(this.deps, v));
  }

  /** PB13（#8958）getPersonalProjectScope —— 读取本人当前组织可读项目及授权纳入状态 */
  @Get("/knowledge-graph/personal/project-scope")
  personalProjectScope(@CurrentPrincipal() principal: Principal) {
    if (!this.projectScope || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("personal_project_scope_unavailable");
    }
    const scopeDeps = {
      ...this.deps,
      projectScope: this.projectScope,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
    };
    return this.run(principal, (v) =>
      getPersonalProjectScope(scopeDeps, { ...v, actorKind: "human" }),
    );
  }

  /** PB13（#8958）setPersonalProjectScope —— 逐项勾选或全选当前可读项目（新增项目需再授权） */
  @Put("/knowledge-graph/personal/project-scope")
  updatePersonalProjectScope(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.setPersonalProjectScope.in.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (!this.projectScope || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("personal_project_scope_unavailable");
    }
    const scopeDeps = {
      ...this.deps,
      projectScope: this.projectScope,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
    };
    return this.run(principal, (v) =>
      setPersonalProjectScope(scopeDeps, {
        ...v,
        actorKind: "human",
        input: parsed.data,
      }),
    );
  }

  /** PB16（#8976）buildPersonalProjectBrief —— 只读生成本人跨项目备会简报或单项目零私密可分享预览 */
  @Post("/knowledge-graph/personal/project-brief")
  @HttpCode(200)
  personalProjectBrief(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.buildPersonalProjectBrief.in.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (
      !this.briefStore ||
      !this.briefSynthesizer ||
      !this.projectList ||
      !this.projectAiSettings
    ) {
      throw new ServiceUnavailableException("personal_project_brief_unavailable");
    }
    const briefDeps = {
      ...this.deps,
      briefStore: this.briefStore,
      briefSynthesizer: this.briefSynthesizer,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
    };
    return this.run(principal, (v) =>
      buildPersonalProjectBrief(briefDeps, {
        ...v,
        actorKind: "human",
        input: parsed.data,
      }),
    );
  }

  /** getBrainOverview —— 大脑页：本人各会话的记忆计数 + 个人结论的来源会话 */
  @Get("/knowledge-graph/me/overview")
  brainOverview(@CurrentPrincipal() principal: Principal) {
    return this.run(principal, (v) => getBrainOverview(this.deps, v));
  }

  /** PB14（#8961）comparePersonalProjectEvidence —— 在本人视图中逐项目检索后合并对照多项目证据 */
  @Post("/knowledge-graph/personal/project-evidence/compare")
  @HttpCode(200)
  comparePersonalEvidence(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.comparePersonalProjectEvidence.in.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (!this.projectEvidenceComparison || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("personal_project_evidence_unavailable");
    }
    const compareDeps = {
      ...this.deps,
      projectEvidenceComparison: this.projectEvidenceComparison,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
    };
    return this.run(principal, (v) =>
      comparePersonalProjectEvidence(compareDeps, {
        ...v,
        actorKind: "human",
        input: parsed.data,
      }),
    );
  }

  /** UC-KG-3 applyHumanAction —— 人的动作（确认 / 改写 / 忘掉 / 标冲突 / 合并 / 拆分 / 改名） */
  @Post("/knowledge-graph/threads/:threadId/actions")
  @HttpCode(200)
  humanAction(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.applyHumanAction.in.safeParse({ ...(body as object), threadId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => applyHumanAction(
      { ...this.deps, actions: this.actions, newId: newKgId },
      { ...v, threadId, basedOnRevision: parsed.data.basedOnRevision, action: parsed.data.action },
    ));
  }

  /** PB15（#8965）setClaimEventInterval —— 确认或改期承诺/决定持续时段（零看板任务副作用） */
  @Put("/knowledge-graph/claims/:claimId/event-interval")
  claimEventInterval(
    @CurrentPrincipal() principal: Principal,
    @Param("claimId") claimId: string,
    @Body() body: unknown,
  ) {
    const parsed = KG.knowledgeGraph.setClaimEventInterval.in.safeParse({
      ...((body ?? {}) as object),
      claimId,
    });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (!this.commitmentAlignment || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("commitment_alignment_unavailable");
    }
    const alignDeps = {
      ...this.deps,
      commitmentAlignment: this.commitmentAlignment,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
      newActionId: () => newKgId("act"),
    };
    return this.run(principal, (v) =>
      setClaimEventInterval(alignDeps, {
        ...v,
        actorKind: "human",
        input: parsed.data,
      }),
    );
  }

  /** PB15（#8965）setPersonalCommitmentTaskLink —— 关联（或解除关联）承诺到可见看板任务 ID */
  @Put("/knowledge-graph/personal/claims/:claimId/task-link")
  commitmentTaskLink(
    @CurrentPrincipal() principal: Principal,
    @Param("claimId") claimId: string,
    @Body() body: unknown,
  ) {
    const parsed = KG.knowledgeGraph.setPersonalCommitmentTaskLink.in.safeParse({
      ...((body ?? {}) as object),
      claimId,
    });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (!this.commitmentAlignment || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("commitment_alignment_unavailable");
    }
    const alignDeps = {
      ...this.deps,
      commitmentAlignment: this.commitmentAlignment,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
      newActionId: () => newKgId("act"),
    };
    return this.run(principal, (v) =>
      setPersonalCommitmentTaskLink(alignDeps, {
        ...v,
        actorKind: "human",
        claimId: parsed.data.claimId,
        taskId: parsed.data.taskId,
      }),
    );
  }

  /** PB15（#8965）alignPersonalCommitmentsWithTasks —— 对齐承诺与「我的今天」实时看板任务 */
  @Post("/knowledge-graph/personal/commitments/align")
  @HttpCode(200)
  alignPersonalCommitments(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.alignPersonalCommitmentsWithTasks.in.safeParse(body ?? {});
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    if (!this.commitmentAlignment || !this.projectList || !this.projectAiSettings) {
      throw new ServiceUnavailableException("commitment_alignment_unavailable");
    }
    const alignDeps = {
      ...this.deps,
      commitmentAlignment: this.commitmentAlignment,
      projectList: this.projectList,
      projectAiSettings: this.projectAiSettings,
      newActionId: () => newKgId("act"),
    };
    return this.run(principal, (v) =>
      alignPersonalCommitmentsWithTasks(alignDeps, {
        ...v,
        actorKind: "human",
        input: parsed.data,
      }),
    );
  }

  /** UC-KG-5 promoteToPersonal —— 「记到我的长期记忆」（逐条部分成功） */
  @Post("/knowledge-graph/threads/:threadId/promote")
  @HttpCode(200)
  promote(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string, @Body() body: unknown) {
    const raw = (body ?? {}) as { claimIds?: unknown };
    if (Array.isArray(raw.claimIds) && raw.claimIds.length > KG.KG_PROMOTE_MAX_BATCH) {
      throw new BadRequestException({ reasonCode: "KG_PROMOTE_BATCH_TOO_LARGE" });
    }
    const parsed = KG.knowledgeGraph.promoteToPersonal.in.safeParse({ ...(body as object), threadId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => promoteToPersonal(
      { ...this.deps, promotion: this.promotion, newId: newKgId },
      { ...v, threadId, claimIds: parsed.data.claimIds, ...(parsed.data.choices ? { choices: parsed.data.choices } : {}) },
    ));
  }

  /** 项目中枢 R8 getProjectKnowledge —— 项目大脑只读（项目成员；非成员 KG_NOT_VISIBLE 403） */
  @Get("/knowledge-graph/projects/:projectId")
  projectKnowledge(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string) {
    const parsed = KG.knowledgeGraph.getProjectKnowledge.in.safeParse({ projectId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => getProjectKnowledge(this.deps, { ...v, projectId: parsed.data.projectId }));
  }

  /** B3-T3（#4497）getProjectReasoning —— 项目大脑的跨来源推理只读（可见性同 getProjectKnowledge；非成员 KG_NOT_VISIBLE 403） */
  @Get("/knowledge-graph/projects/:projectId/reasoning")
  projectReasoning(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string) {
    const parsed = KG.knowledgeGraph.getProjectReasoning.in.safeParse({ projectId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => getProjectReasoning(this.deps, { ...v, projectId: parsed.data.projectId }));
  }

  /** 项目中枢 R7 promoteToProject —— 「记到项目大脑」（逐条部分成功；创建者或本项目引导师） */
  @Post("/knowledge-graph/threads/:threadId/promote-to-project")
  @HttpCode(200)
  promoteProject(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string, @Body() body: unknown) {
    const raw = (body ?? {}) as { claimIds?: unknown };
    if (Array.isArray(raw.claimIds) && raw.claimIds.length > KG.KG_PROMOTE_MAX_BATCH) {
      throw new BadRequestException({ reasonCode: "KG_PROMOTE_BATCH_TOO_LARGE" });
    }
    const parsed = KG.knowledgeGraph.promoteToProject.in.safeParse({ ...(body as object), threadId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => promoteToProject(
      { ...this.deps, promotion: this.promotion, newId: newKgId },
      { ...v, threadId, claimIds: parsed.data.claimIds, ...(parsed.data.choices ? { choices: parsed.data.choices } : {}) },
    ));
  }

  /** UC-KG-4 requestReindex（issue #4352）——「整理本会话」/「失败 · 重试」：重新排队本会话的消息 */
  @Post("/knowledge-graph/threads/:threadId/reindex")
  @HttpCode(200)
  reindexThread(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.requestReindex.in.safeParse({ ...((body ?? {}) as object), threadId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const reindex = this.reindex;
    if (reindex === undefined) throw new ServiceUnavailableException("reindex_unavailable");
    return this.run(principal, (v) => requestReindex(
      { ...this.deps, reindex, extractionConfigured: this.extractionModelConfig.enabled },
      { ...v, threadId, ...(parsed.data.sourceRefs !== undefined ? { sourceRefs: parsed.data.sourceRefs } : {}) },
    ));
  }

  /** B2-S4 getOrgKnowledge —— 组织大脑只读（任何组织成员；非成员 KG_NOT_VISIBLE 403） */
  @Get("/knowledge-graph/org")
  orgKnowledge(@CurrentPrincipal() principal: Principal) {
    return this.run(principal, (v) => getOrgKnowledge(this.deps, v));
  }

  /** B2-S4 promoteToOrg —— 「记到组织记忆」（逐条部分成功；本组织 lead / admin，否则 KG_NOT_OWNER 403） */
  @Post("/knowledge-graph/projects/:projectId/promote-to-org")
  @HttpCode(200)
  promoteOrg(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string, @Body() body: unknown) {
    const raw = (body ?? {}) as { claimIds?: unknown };
    if (Array.isArray(raw.claimIds) && raw.claimIds.length > KG.KG_PROMOTE_MAX_BATCH) {
      throw new BadRequestException({ reasonCode: "KG_PROMOTE_BATCH_TOO_LARGE" });
    }
    const parsed = KG.knowledgeGraph.promoteToOrg.in.safeParse({ ...(body as object), projectId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => promoteToOrg(
      { ...this.deps, promotion: this.promotion, newId: newKgId },
      { ...v, projectId: parsed.data.projectId, claimIds: parsed.data.claimIds, ...(parsed.data.choices ? { choices: parsed.data.choices } : {}) },
    ));
  }

  /** B3-T4 adoptProjectDecision —— 「采纳为项目决策」（项目成员且非观察者；非成员 KG_NOT_VISIBLE 403、观察者 KG_NOT_OWNER 403） */
  @Post("/knowledge-graph/projects/:projectId/decisions")
  @HttpCode(200)
  adoptDecision(@CurrentPrincipal() principal: Principal, @Param("projectId") projectId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.adoptProjectDecision.in.safeParse({ ...(body as object), projectId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => adoptProjectDecision(
      { ...this.deps, promotion: this.promotion, newId: newKgId },
      { ...v, projectId: parsed.data.projectId, claimId: parsed.data.claimId, rationale: parsed.data.rationale },
    ));
  }

  /** UC-KG-6 listPromotionNominations —— AI 只提名，不执行 */
  @Get("/knowledge-graph/threads/:threadId/nominations")
  nominations(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string) {
    return this.run(principal, (v) => listPromotionNominations({ ...this.deps, promotion: this.promotion, newId: newKgId }, { ...v, threadId }));
  }

  /** UC-KG-14 undoAutoPersonalCopy（issue #4283）—— 反馈条上「已记入个人记忆 · 撤销」（人的动作） */
  @Post("/knowledge-graph/threads/:threadId/claims/:claimId/personal-copy/undo")
  @HttpCode(200)
  undoPersonalCopy(@CurrentPrincipal() principal: Principal, @Param("threadId") threadId: string, @Param("claimId") claimId: string) {
    const parsed = KG.knowledgeGraph.undoAutoPersonalCopy.in.safeParse({ threadId, claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const autoCopy = this.autoCopy;
    if (autoCopy === undefined) throw new ServiceUnavailableException("auto_copy_unavailable");
    return this.run(principal, (v) => undoAutoPersonalCopy(
      { ...this.deps, autoCopy, newId: newKgId },
      { ...v, actorKind: "human", threadId: parsed.data.threadId, claimId: parsed.data.claimId },
    ));
  }

  /** issue #4363（S6）setTodoStatus —— 改一条待办的状态（人的动作；只有所有者，数据库判定） */
  @Post("/knowledge-graph/claims/:claimId/todo-status")
  @HttpCode(200)
  todoStatus(@CurrentPrincipal() principal: Principal, @Param("claimId") claimId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.setTodoStatus.in.safeParse({ ...(body as object), claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    return this.run(principal, (v) => setTodoStatus(
      { actions: this.actions, newId: newKgId },
      { ...v, actorKind: "human", claimId: parsed.data.claimId, status: parsed.data.status },
    ));
  }

  /** S7（#4364）correctCitation —— 回答下引用 chip 上的「这条不对」/「已过时」（人的动作，只给所有者兼提问人） */
  @Post("/knowledge-graph/threads/:threadId/messages/:messageId/citations/:claimId/correction")
  @HttpCode(200)
  citationCorrection(
    @CurrentPrincipal() principal: Principal,
    @Param("threadId") threadId: string,
    @Param("messageId") messageId: string,
    @Param("claimId") claimId: string,
    @Body() body: unknown,
  ) {
    const parsed = KG.knowledgeGraph.correctCitation.in.safeParse({ ...(body as object), threadId, messageId, claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const corrections = this.citations;
    const expiry = this.expiry;
    if (corrections === undefined || expiry === undefined) throw new ServiceUnavailableException("citation_corrections_unavailable");
    const { kind, replacement } = parsed.data;
    return this.run(principal, (v) => correctCitation(
      { ...this.deps, corrections, expiry, newId: newKgId },
      { ...v, threadId, messageId, claimId, kind, ...(replacement !== undefined ? { replacement } : {}) },
    ));
  }

  /** S7（#4364）getCitationMetrics —— 本人的引用纠正率（质量信号） */
  @Get("/knowledge-graph/me/citation-metrics")
  citationMetrics(@CurrentPrincipal() principal: Principal) {
    const corrections = this.citations;
    if (corrections === undefined) throw new ServiceUnavailableException("citation_corrections_unavailable");
    return this.run(principal, (v) => getCitationMetrics({ ...this.deps, corrections }, v));
  }

  /** UC-KG-12 actOnMemoryCard —— 对「记住 / 忘掉」确认卡做决定（人的动作：接口只接受人类会话，I-15 / I-17） */
  @Post("/knowledge-graph/cards/:cardId")
  @HttpCode(200)
  memoryCard(@CurrentPrincipal() principal: Principal, @Param("cardId") cardId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.actOnMemoryCard.in.safeParse({ ...(body as object), cardId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const cards = this.cards;
    if (cards === undefined) throw new ServiceUnavailableException("memory_cards_unavailable");
    const { decision, claimIds, editedStatement } = parsed.data;
    return this.run(principal, (v) => actOnMemoryCard(
      { ...this.deps, cards, newId: newKgId },
      { ...v, actorKind: "human", cardId, decision, ...(claimIds !== undefined ? { claimIds } : {}), ...(editedStatement !== undefined ? { editedStatement } : {}) },
    ));
  }

  /** issue #4360 setGoalLink —— 「关于我」里把一条决定 / 待办挂到本人的目标下，或摘掉（人的动作） */
  @Put("/knowledge-graph/personal/claims/:claimId/goal")
  goalLink(@CurrentPrincipal() principal: Principal, @Param("claimId") claimId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.setGoalLink.in.safeParse({ ...(body as object), claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const goalLinks = this.goalLinks;
    if (goalLinks === undefined) throw new ServiceUnavailableException("goal_links_unavailable");
    return this.run(principal, (v) => setGoalLink(
      { ...this.deps, goalLinks, newId: newKgId },
      { ...v, actorKind: "human", claimId: parsed.data.claimId, goalClaimId: parsed.data.goalClaimId },
    ));
  }

  /** issue #4360 revisePersonalClaim —— 「关于我」里直接改写本人个人空间的一条（人的动作） */
  @Post("/knowledge-graph/personal/claims/:claimId/revise")
  @HttpCode(200)
  revisePersonal(@CurrentPrincipal() principal: Principal, @Param("claimId") claimId: string, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.revisePersonalClaim.in.safeParse({ ...(body as object), claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const goalLinks = this.goalLinks;
    if (goalLinks === undefined) throw new ServiceUnavailableException("goal_links_unavailable");
    return this.run(principal, (v) => revisePersonalClaim(
      { ...this.deps, goalLinks, newId: newKgId },
      { ...v, actorKind: "human", claimId: parsed.data.claimId, statement: parsed.data.statement },
    ));
  }

  /** PB10（#8947）getPersonalMemorySetting —— 读取本人个人记忆暂停开关 */
  @Get("/knowledge-graph/personal/setting")
  personalMemorySetting(@CurrentPrincipal() principal: Principal) {
    const lifecycle = this.personalLifecycle;
    if (lifecycle === undefined) throw new ServiceUnavailableException("personal_memory_lifecycle_unavailable");
    return this.run(principal, (v) => getPersonalMemorySetting({ ...this.deps, lifecycle }, v));
  }

  /** PB10（#8947）setPersonalMemorySetting —— 切换本人个人记忆暂停开关（人的动作） */
  @Put("/knowledge-graph/personal/setting")
  updatePersonalMemorySetting(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.setPersonalMemorySetting.in.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const lifecycle = this.personalLifecycle;
    if (lifecycle === undefined) throw new ServiceUnavailableException("personal_memory_lifecycle_unavailable");
    return this.run(principal, (v) => setPersonalMemorySetting(
      { ...this.deps, lifecycle },
      { ...v, actorKind: "human", paused: parsed.data.paused },
    ));
  }

  /** PB10（#8947）forgetPersonalClaim —— 直接忘掉本人个人空间一条记忆（含无来源手动条目） */
  @Post("/knowledge-graph/personal/claims/:claimId/forget")
  @HttpCode(200)
  forgetPersonal(@CurrentPrincipal() principal: Principal, @Param("claimId") claimId: string) {
    const parsed = KG.knowledgeGraph.forgetPersonalClaim.in.safeParse({ claimId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const lifecycle = this.personalLifecycle;
    if (lifecycle === undefined) throw new ServiceUnavailableException("personal_memory_lifecycle_unavailable");
    return this.run(principal, (v) => forgetPersonalClaim(
      { ...this.deps, lifecycle, newId: newKgId },
      { ...v, actorKind: "human", claimId: parsed.data.claimId },
    ));
  }

  /** issue #4362 getSessionBriefing —— 新个人对话的开场简报（只读本人个人空间） */
  @Get("/knowledge-graph/briefing")
  sessionBriefing(@CurrentPrincipal() principal: Principal) {
    const briefing = this.briefing;
    if (briefing === undefined) throw new ServiceUnavailableException("briefing_unavailable");
    return this.run(principal, (v) => getSessionBriefing(
      { ...this.deps, briefing, ...(this.personalLifecycle ? { lifecycle: this.personalLifecycle } : {}) },
      v,
    ));
  }

  /** issue #4362 setSessionBriefingPreference —— 关掉 / 重新打开开场简报 */
  @Put("/knowledge-graph/briefing/preference")
  briefingPreference(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.setSessionBriefingPreference.in.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const briefing = this.briefing;
    if (briefing === undefined) throw new ServiceUnavailableException("briefing_unavailable");
    return this.run(principal, (v) => setSessionBriefingPreference({ ...this.deps, briefing }, { ...v, dismissed: parsed.data.dismissed }));
  }

  /** issue #4362 recordSessionBriefingEvent —— 简报埋点（展示 / 采纳 / 关闭） */
  @Post("/knowledge-graph/briefing/events")
  @HttpCode(200)
  briefingEvent(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    const parsed = KG.knowledgeGraph.recordSessionBriefingEvent.in.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const briefing = this.briefing;
    if (briefing === undefined) throw new ServiceUnavailableException("briefing_unavailable");
    return this.run(principal, (v) => recordSessionBriefingEvent({ ...this.deps, briefing }, { ...v, event: parsed.data.event, itemIds: parsed.data.itemIds }));
  }

  /** UC-KG-12b undoMemoryCard（issue #4361）—— 已生效的「忘掉」卡上的「撤销」（人的动作） */
  @Post("/knowledge-graph/cards/:cardId/undo")
  @HttpCode(200)
  undoCard(@CurrentPrincipal() principal: Principal, @Param("cardId") cardId: string) {
    const parsed = KG.knowledgeGraph.undoMemoryCard.in.safeParse({ cardId });
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const cards = this.cards;
    if (cards === undefined) throw new ServiceUnavailableException("memory_cards_unavailable");
    return this.run(principal, (v) => undoMemoryCard({ ...this.deps, cards, newId: newKgId }, { ...v, actorKind: "human", cardId: parsed.data.cardId }));
  }

  /**
   * `deploymentCapable`：部署具备能力（provider 已配置）AND 部署开关打开了（用户直接交办，
   * 2026-09-25——原先只读 `extractionModelConfig.enabled` 这一半，那一半从今天起只回答
   * "有没有配 provider"，不再回答"要不要跑"，所以这里要再乘上部署开关的现值才是完整答案，
   * 见 `KgDeploymentExtractionSettingsPort` 头注）。没有 provider 时不必再查一次开关——
   * 短路，也与 `PgKnowledgeRead.threadKnowledge` 的同款短路一致。
   */
  private async deploymentCapable(): Promise<boolean> {
    if (!this.extractionModelConfig.enabled) return false;
    return this.deploymentExtraction.getEnabled();
  }

  /**
   * issue #4178 getKnowledgeExtractionSetting —— 任何组织成员可读：这是「这个组织现在
   * 抽不抽」这件事本身，不是要按内容披露的租户数据（同 #3068 `listStandingToolGrants`
   * 的读写分权理由，见 `application/knowledge-graph/ports.ts` 的 `KgOrgExtractionSettingsPort` 头注）。
   */
  @Get("/knowledge-graph/extraction-setting")
  async extractionSetting(@CurrentPrincipal() principal: Principal) {
    assertPrincipal(principal);
    const [orgEnabled, deploymentCapable] = await Promise.all([
      this.extractionSettings.getEnabled(toOrgId(principal.orgId)), this.deploymentCapable(),
    ]);
    return KG.knowledgeGraph.getKnowledgeExtractionSetting.out.parse({ deploymentCapable, orgEnabled });
  }

  /**
   * issue #4178 setKnowledgeExtractionSetting —— 仅组织 admin。判据与 `tool-permission-
   * grant.controller.ts` 的 `requireOrgAdmin` 同一实现思路（查 `org_memberships`，
   * `orgRole !== 'admin'` ⇒ 403 `KG_NOT_ORG_ADMIN`）——组织从调用者当前会话取，
   * 不接受调用方在请求体里指定别的组织。
   */
  @Put("/knowledge-graph/extraction-setting")
  async setExtractionSetting(@CurrentPrincipal() principal: Principal, @Body() body: unknown) {
    assertPrincipal(principal);
    const parsed = KG.knowledgeGraph.setKnowledgeExtractionSetting.in.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ reasonCode: "KG_INVALID_REQUEST" });
    const orgId = toOrgId(principal.orgId);
    const membership = await this.repo.findOrgMembership(principal.userId, orgId);
    if (membership === null || membership.orgRole !== "admin") {
      throw new ForbiddenException({ reasonCode: "KG_NOT_ORG_ADMIN" });
    }
    const [orgEnabled, deploymentCapable] = await Promise.all([
      this.extractionSettings.setEnabled(orgId, parsed.data.enabled, principal.userId), this.deploymentCapable(),
    ]);
    return KG.knowledgeGraph.setKnowledgeExtractionSetting.out.parse({ deploymentCapable, orgEnabled });
  }
}
