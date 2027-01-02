/**
 * PB16（issue #8976，M2 · P0）—— `buildPersonalProjectBrief` 应用层用例。
 *
 * 安全与隔离纪律：
 *   1. 仅人类会话可调用（`KG_ACTOR_NOT_HUMAN`）；
 *   2. `purpose === "project_preview"` 时强制单一 `targetProjectId`（`selectedProjectIds` 仅允许空或 `[targetProjectId]`，
 *      否则抛 `KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT`），并在数据库取证层**物理跳过** `readPersonalGoals` 与一切非目标项目；
 *   3. 送入 `briefSynthesizer.synthesize` 的 JSON 载荷只包含本次已通过 `permission-filter`（`discloseDecided`）解包的证据切片，
 *      `project_preview` 在全新空白模型上下文执行，绝不把 `personal_brief` 草稿交给模型脱敏改写（I-PB-2）；
 *   4. 严格离线本地模型不可达时**零云端回退**（I-PB-8），捕获异常后返回程序已算出的确定性冲突、待核实项、已完成任务与原文引用；
 *   5. 全程零 `tasks` 写操作（I-PB-4）、零 `kg_extraction_queue` 入队（I-PB-10）。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { ProjectRole } from "../../domain/identity/roles";
import {
  buildDeterministicBriefPlan,
  finalizePersonalProjectBrief,
  type BriefPersonalGoalRecord,
  type BriefProjectSlice,
  type ModelBriefSynthesisOutput,
} from "../../domain/knowledge-graph/personal-project-brief";
import type { OrgId } from "../../domain/org-id";
import type { ProjectListRepository } from "../project/ports";
import type { ProjectAiSettingsRepository } from "../project/project-ai-settings-ports";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { KgHumanActionError } from "./ports";
import { requireOwnPersonalSpace } from "./profile";
import { decidePersonalSpace } from "./read-personal-knowledge";
import {
  authorizeProjectViewer,
  KgReadError,
  type KnowledgeReadDeps,
} from "./read-thread-knowledge";

export type {
  BriefPersonalGoalRecord,
  BriefProjectClaimRecord,
  BriefProjectSlice,
  BriefProjectTaskRecord,
  ModelBriefSynthesisOutput,
} from "../../domain/knowledge-graph/personal-project-brief";

export interface BriefBoardAccess {
  readonly role: Exclude<ProjectRole, "observer"> | "org-wide-admin";
  readonly groupId: string | null;
}

export interface PersonalProjectBriefStorePort {
  isPersonalMemoryPaused(orgId: OrgId, userId: string): Promise<boolean>;
  readPersonalGoals(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<readonly BriefPersonalGoalRecord[]>>;
  readProjectBriefSlice(
    orgId: OrgId,
    userId: string,
    projectId: string,
    boardAccess: BriefBoardAccess | null,
  ): Promise<Guarded<BriefProjectSlice>>;
}

export interface PersonalProjectBriefSynthesizerPort {
  synthesize(call: {
    readonly purpose: KG.PersonalBriefPurpose;
    readonly promptPayloadJson: string;
  }): Promise<ModelBriefSynthesisOutput>;
}

export const KG_PERSONAL_PROJECT_BRIEF_STORE_PORT = Symbol("KgPersonalProjectBriefStorePort");
export const KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT = Symbol(
  "KgPersonalProjectBriefSynthesizerPort",
);

export interface PersonalProjectBriefDeps extends KnowledgeReadDeps {
  readonly projectList: ProjectListRepository;
  readonly projectAiSettings: ProjectAiSettingsRepository;
  readonly briefStore: PersonalProjectBriefStorePort;
  readonly briefSynthesizer: PersonalProjectBriefSynthesizerPort;
}

export async function buildPersonalProjectBrief(
  deps: PersonalProjectBriefDeps,
  actor: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly actorKind: "human" | "agent";
    readonly input: KG.BuildPersonalProjectBriefIn;
  },
): Promise<KG.BuildPersonalProjectBriefOut> {
  if (actor.actorKind !== "human") {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  await requireOwnPersonalSpace(deps, actor);

  const { input } = actor;
  let effectiveRequestedIds: string[];

  if (input.purpose === "project_preview") {
    const target = input.targetProjectId?.trim() ?? "";
    if (!target) {
      throw new KgHumanActionError("KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT");
    }
    const distinctSelected = [
      ...new Set(input.selectedProjectIds.map((s) => s.trim()).filter(Boolean)),
    ];
    if (
      distinctSelected.length > 1 ||
      (distinctSelected.length === 1 && distinctSelected[0] !== target)
    ) {
      throw new KgHumanActionError("KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT");
    }
    effectiveRequestedIds = [target];
  } else {
    const seen = new Set<string>();
    effectiveRequestedIds = [];
    for (const raw of input.selectedProjectIds) {
      const pid = raw.trim();
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      effectiveRequestedIds.push(pid);
    }
  }

  const listed = await deps.projectList.listForActor({
    orgId: actor.orgId,
    actorId: actor.userId,
  });
  const listedById = new Map(listed.map((r) => [r.id, r] as const));

  const eligibleProjects: Array<{
    readonly projectId: string;
    readonly projectName: string;
    readonly decision: PermissionDecision;
    readonly boardAccess: BriefBoardAccess | null;
  }> = [];
  const excludedScopes: Array<{
    readonly scopeLabel: string;
    readonly reason: "AI_SOURCE_DISABLED" | "MEMORY_PAUSED" | "PROJECT_ARCHIVED";
  }> = [];

  for (const pid of effectiveRequestedIds) {
    const row = listedById.get(pid);
    if (!row) continue;

    let decision: PermissionDecision;
    try {
      decision = await authorizeProjectViewer(deps, {
        orgId: actor.orgId,
        userId: actor.userId,
        projectId: pid,
      });
    } catch (e) {
      if (e instanceof KgReadError) continue;
      throw e;
    }

    if (row.status !== "active") {
      excludedScopes.push({
        scopeLabel: row.name,
        reason: "PROJECT_ARCHIVED",
      });
      continue;
    }

    const guardedAi = await deps.projectAiSettings.find(actor.orgId, pid);
    const disclosedAi = discloseDecided(guardedAi, decision);
    if (!isDisclosed(disclosedAi)) continue;
    const aiRow = disclosedAi.payload;
    const chatEnabled =
      aiRow === null ? true : aiRow.allowedSources.includes("chat");
    if (!chatEnabled) {
      excludedScopes.push({
        scopeLabel: row.name,
        reason: "AI_SOURCE_DISABLED",
      });
      continue;
    }

    const projRole = decision.projectLayer?.role ?? null;
    let boardAccess: BriefBoardAccess | null = null;
    if (projRole !== null && projRole !== "observer") {
      const orgMem = await deps.repo.findOrgMembership(actor.userId, actor.orgId);
      const orgRole = orgMem?.orgRole ?? null;
      const isPrivileged =
        projRole === "facilitator" || orgRole === "admin" || orgRole === "lead";
      let groupId: string | null = null;
      if (row.kind === "workshop") {
        const wsMem = await deps.repo.findProjectMembership(
          actor.userId,
          pid,
          actor.orgId,
        );
        groupId = wsMem?.groupId ?? null;
      }
      boardAccess = {
        role: isPrivileged ? "org-wide-admin" : projRole,
        groupId,
      };
    }

    eligibleProjects.push({
      projectId: pid,
      projectName: row.name,
      decision,
      boardAccess,
    });
  }

  const budget =
    input.purpose === "project_preview" ? 1 : Math.max(1, input.maxProjectsPerCall ?? 10);
  const coveredEntries = eligibleProjects.slice(0, budget);
  const unprocessedProjectIds = eligibleProjects.slice(budget).map((p) => p.projectId);

  // 读取个人目标（仅 personal_brief 且未暂停记忆时；project_preview 物理跳过以保证零私密输入 I-PB-2）
  let personalGoals: readonly BriefPersonalGoalRecord[] = [];
  if (input.purpose === "personal_brief") {
    const paused = await deps.briefStore.isPersonalMemoryPaused(actor.orgId, actor.userId);
    if (paused) {
      excludedScopes.push({
        scopeLabel: "我的长期记忆",
        reason: "MEMORY_PAUSED",
      });
    } else {
      const guardedGoals = await deps.briefStore.readPersonalGoals(
        actor.orgId,
        actor.userId,
      );
      const disclosedGoals = discloseDecided(
        guardedGoals,
        await decidePersonalSpace(deps, actor, guardedGoals),
      );
      if (!isDisclosed(disclosedGoals)) {
        throw new KgReadError("KG_NOT_VISIBLE");
      }
      personalGoals = disclosedGoals.payload;
    }
  }

  const slicesByProjectId = new Map<string, BriefProjectSlice>();
  for (const entry of coveredEntries) {
    const guardedSlice = await deps.briefStore.readProjectBriefSlice(
      actor.orgId,
      actor.userId,
      entry.projectId,
      entry.boardAccess,
    );
    const disclosedSlice = discloseDecided(guardedSlice, entry.decision);
    if (!isDisclosed(disclosedSlice)) continue;
    slicesByProjectId.set(entry.projectId, disclosedSlice.payload);
  }

  const coveredProjects = coveredEntries.map((e) => ({
    projectId: e.projectId,
    projectName: e.projectName,
  }));

  const plan = buildDeterministicBriefPlan({
    purpose: input.purpose,
    targetProjectId: input.targetProjectId,
    viewerUserId: actor.userId,
    windowStartAt: input.windowStartAt,
    windowEndAt: input.windowEndAt,
    timezone: input.timezone,
    coveredProjects,
    unprocessedProjectIds,
    excludedScopes,
    personalGoals,
    slicesByProjectId,
  });

  // 组装送给本地模型的最小结构化证据包（project_preview 下绝不含任何 personal 或其他项目字段）
  const modelEvidencePack =
    input.purpose === "project_preview"
      ? {
          purpose: "project_preview",
          targetProjectName: coveredProjects[0]?.projectName ?? input.targetProjectId,
          query: input.query ?? null,
          sharedProjectItems: plan.indexedClaims.map((c) => ({
            refCode: c.refCode,
            kind: c.claim.kind,
            statement: c.claim.statement,
            eventStartAt: c.claim.eventStartAt,
            eventEndAt: c.claim.eventEndAt,
            dueAt: c.claim.dueAt,
          })),
          completedProjectTasks: plan.completedTasks.map((t) => ({
            refCode: t.refCode,
            title: t.title,
          })),
        }
      : {
          purpose: "personal_brief",
          query: input.query ?? null,
          confirmedPersonalGoals: plan.goalRefs.map((g) => ({
            refCode: g.refCode,
            statement: g.record.statement,
          })),
          verifiedOverlaps: plan.rawOverlaps.map((o) => ({
            overlapMinutes: o.overlapMinutes,
            left: {
              refCode: o.left.refCode,
              projectName: o.left.projectName,
              statement: o.left.claim.statement,
            },
            right: {
              refCode: o.right.refCode,
              projectName: o.right.projectName,
              statement: o.right.claim.statement,
            },
          })),
          unverifiedItems: plan.unverifiedItems,
          completedTasks: plan.completedTasks,
        };

  let synthesis: ModelBriefSynthesisOutput;
  if (coveredProjects.length === 0) {
    synthesis = { modelId: null, degradedReason: null };
  } else {
    try {
      synthesis = await deps.briefSynthesizer.synthesize({
        purpose: input.purpose,
        promptPayloadJson: JSON.stringify(modelEvidencePack),
      });
    } catch {
      // I-PB-8：严格离线本地模型不可用时严禁云端回退，降级为确定性结构化结果与原文引用
      synthesis = {
        modelId: null,
        degradedReason: "LOCAL_MODEL_UNAVAILABLE",
      };
    }
  }

  return finalizePersonalProjectBrief({
    input,
    viewerUserId: actor.userId,
    coveredProjects,
    unprocessedProjectIds,
    excludedScopes,
    plan,
    synthesis,
  });
}
