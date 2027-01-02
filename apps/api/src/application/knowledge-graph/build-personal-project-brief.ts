/**
 * PB16 / PB18（issues #8976, #9032，M2 · P0）—— `buildPersonalProjectBrief` 应用层用例。
 *
 * 安全与隔离纪律：
 *   1. 仅人类会话可调用（`KG_ACTOR_NOT_HUMAN`）；
 *   2. `purpose === "project_preview"` 时强制单一 `targetProjectId`（`selectedProjectIds` 仅允许空或 `[targetProjectId]`，
 *      否则抛 `KG_BRIEF_PREVIEW_REQUIRES_SINGLE_PROJECT`），并在数据库取证层**物理跳过** `readPersonalGoals` 与一切非目标项目；
 *   3. 送入 `briefSynthesizer.synthesize` 的 JSON 载荷只包含本次已通过 `permission-filter`（`discloseDecided`）解包的证据切片，
 *      `project_preview` 在全新空白模型上下文执行，绝不把 `personal_brief` 草稿交给模型脱敏改写（I-PB-2）；
 *   4. PB18（I-PB-9）：模型归纳完成后、结果返回前执行**二次权限与证据活性复核**（`PERMISSION_REVOKED_MIDWAY` /
 *      `EVIDENCE_WITHDRAWN_MIDWAY`）；一旦发现生成期间发生撤权、关闭 AI 来源、暂停个人记忆或原话/结论被撤回，
 *      **整段丢弃旧模型草稿**并仅用剩余合法证据集干净重算；无权项目与不存在项目对外不可区分；
 *   5. 严格离线本地模型不可达时**零云端回退**（I-PB-8），捕获异常后返回程序已算出的确定性冲突、待核实项、已完成任务与原文引用；
 *   6. 全程零 `tasks` 写操作（I-PB-4）、零 `kg_extraction_queue` 入队（I-PB-10）。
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

interface VerifiedBriefSnapshot {
  readonly coveredProjects: readonly { readonly projectId: string; readonly projectName: string }[];
  readonly unprocessedProjectIds: readonly string[];
  readonly excludedScopes: readonly {
    readonly scopeLabel: string;
    readonly reason: "AI_SOURCE_DISABLED" | "MEMORY_PAUSED" | "PROJECT_ARCHIVED";
  }[];
  readonly plan: ReturnType<typeof buildDeterministicBriefPlan>;
  readonly fingerprint: string;
}

async function collectVerifiedBriefSnapshot(
  deps: PersonalProjectBriefDeps,
  actor: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly input: KG.BuildPersonalProjectBriefIn;
  },
  effectiveRequestedIds: readonly string[],
): Promise<VerifiedBriefSnapshot> {
  const { input } = actor;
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
    const chatEnabled = aiRow === null ? true : aiRow.allowedSources.includes("chat");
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

  const fingerprint = JSON.stringify({
    covered: coveredProjects.map((p) => p.projectId),
    goals: plan.goalRefs.map((g) => `${g.record.id}:${g.record.status}:${g.record.statement}`),
    claims: plan.indexedClaims.map(
      (c) =>
        `${c.projectId}:${c.claim.id}:${c.claim.status}:${c.claim.statement}:${c.claim.eventStartAt ?? ""}:${c.claim.eventEndAt ?? ""}`,
    ),
    doneTasks: plan.completedTasks.map((t) => t.taskId),
  });

  return {
    coveredProjects,
    unprocessedProjectIds,
    excludedScopes,
    plan,
    fingerprint,
  };
}

function buildModelEvidencePack(
  input: KG.BuildPersonalProjectBriefIn,
  snap: VerifiedBriefSnapshot,
): Record<string, unknown> {
  if (input.purpose === "project_preview") {
    return {
      purpose: "project_preview",
      targetProjectName: snap.coveredProjects[0]?.projectName ?? input.targetProjectId,
      query: input.query ?? null,
      sharedProjectItems: snap.plan.indexedClaims.map((c) => ({
        refCode: c.refCode,
        kind: c.claim.kind,
        statement: c.claim.statement,
        eventStartAt: c.claim.eventStartAt,
        eventEndAt: c.claim.eventEndAt,
        dueAt: c.claim.dueAt,
      })),
      completedProjectTasks: snap.plan.completedTasks.map((t) => ({
        refCode: t.refCode,
        title: t.title,
      })),
    };
  }
  return {
    purpose: "personal_brief",
    query: input.query ?? null,
    confirmedPersonalGoals: snap.plan.goalRefs.map((g) => ({
      refCode: g.refCode,
      statement: g.record.statement,
    })),
    verifiedOverlaps: snap.plan.rawOverlaps.map((o) => ({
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
    unverifiedItems: snap.plan.unverifiedItems,
    completedTasks: snap.plan.completedTasks,
  };
}

async function runBriefSynthesisSafely(
  deps: PersonalProjectBriefDeps,
  purpose: KG.PersonalBriefPurpose,
  snap: VerifiedBriefSnapshot,
  input: KG.BuildPersonalProjectBriefIn,
): Promise<ModelBriefSynthesisOutput> {
  if (snap.coveredProjects.length === 0) {
    return { modelId: null, degradedReason: null };
  }
  try {
    return await deps.briefSynthesizer.synthesize({
      purpose,
      promptPayloadJson: JSON.stringify(buildModelEvidencePack(input, snap)),
    });
  } catch {
    return {
      modelId: null,
      degradedReason: "LOCAL_MODEL_UNAVAILABLE",
    };
  }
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

  // 第 1 次权限四交集与证据取样
  let activeSnapshot = await collectVerifiedBriefSnapshot(
    deps,
    actor,
    effectiveRequestedIds,
  );
  let synthesis = await runBriefSynthesisSafely(
    deps,
    input.purpose,
    activeSnapshot,
    input,
  );
  let revocationRecomputed = false;

  // PB18（I-PB-9）：返回前二次验权与证据活性复查——若生成中途发生撤权/关来源/删原话，整段废弃旧模型输出并重算
  if (activeSnapshot.coveredProjects.length > 0) {
    const postCheck = await collectVerifiedBriefSnapshot(
      deps,
      actor,
      effectiveRequestedIds,
    );
    if (postCheck.fingerprint !== activeSnapshot.fingerprint) {
      revocationRecomputed = true;
      activeSnapshot = postCheck;
      synthesis = await runBriefSynthesisSafely(
        deps,
        input.purpose,
        activeSnapshot,
        input,
      );

      // 二次重算后再做一次终态围栏：若并发期间再次发生撤权，则直接退回最新确定性结果，绝不放行任何残影
      if (activeSnapshot.coveredProjects.length > 0) {
        const finalCheck = await collectVerifiedBriefSnapshot(
          deps,
          actor,
          effectiveRequestedIds,
        );
        if (finalCheck.fingerprint !== activeSnapshot.fingerprint) {
          activeSnapshot = finalCheck;
          synthesis = { modelId: null, degradedReason: null };
        }
      }
    }
  }

  return finalizePersonalProjectBrief({
    input,
    viewerUserId: actor.userId,
    coveredProjects: activeSnapshot.coveredProjects,
    unprocessedProjectIds: activeSnapshot.unprocessedProjectIds,
    excludedScopes: activeSnapshot.excludedScopes,
    plan: activeSnapshot.plan,
    synthesis,
    revocationRecomputed,
  });
}
