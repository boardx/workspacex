/**
 * PB15（issue #8965，M2 · P0）—— 对齐承诺与真实任务（应用层用例）。
 *
 * 安全与不变量纪律：
 *   1. 仅人类会话可调用（拒绝 Agent 代调，`KG_ACTOR_NOT_HUMAN`）；
 *   2. 复用 `TaskRepository.listVisibleWithin` 同一角色模型（`BoardController` R5：项目观察者 `observer`
 *      无权读取或关联该项目看板任务）；
 *   3. 全部读取经 `permission-filter` 正门（`discloseDecided`）解包，`lint-permission-paths` 零豁免；
 *   4. `setClaimEventInterval` 仅更新 `claims` 的时间区间，绝不创建或修改任何 `tasks` 行（I-PB-4）。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import type { RawTaskRow } from "../../domain/board/card-render";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { ProjectRole } from "../../domain/identity/roles";
import {
  buildCommitmentTaskAlignment,
  type CommitmentClaimRecord,
  type StoredCommitmentTaskLink,
} from "../../domain/knowledge-graph/commitment-task-alignment";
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
  CommitmentClaimRecord,
  StoredCommitmentTaskLink,
} from "../../domain/knowledge-graph/commitment-task-alignment";

export interface ProjectBoardAccess {
  readonly role: Exclude<ProjectRole, "observer"> | "org-wide-admin";
  readonly groupId: string | null;
}

export interface CommitmentTaskAlignmentPort {
  readPersonalCommitments(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<readonly CommitmentClaimRecord[]>>;
  readProjectCommitments(
    orgId: OrgId,
    userId: string,
    projectId: string,
  ): Promise<Guarded<readonly CommitmentClaimRecord[]>>;
  readVisibleProjectTasks(
    orgId: OrgId,
    userId: string,
    projectId: string,
    boardAccess: ProjectBoardAccess,
  ): Promise<Guarded<readonly RawTaskRow[]>>;
  readTaskLinks(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<ReadonlyMap<string, StoredCommitmentTaskLink>>>;
  upsertTaskLink(
    orgId: OrgId,
    userId: string,
    entry: {
      readonly claimId: string;
      readonly projectId: string;
      readonly taskId: string;
    },
  ): Promise<void>;
  deleteTaskLink(
    orgId: OrgId,
    userId: string,
    claimId: string,
  ): Promise<void>;
  updateClaimEventInterval(
    orgId: OrgId,
    userId: string,
    input: {
      readonly actionId: string;
      readonly claimId: string;
      readonly eventStartAt: string | null;
      readonly eventEndAt: string | null;
      readonly dueAt?: string | null;
    },
  ): Promise<KG.KgClaimEventIntervalResult>;
}

export const KG_COMMITMENT_TASK_ALIGNMENT_PORT = Symbol("KgCommitmentTaskAlignmentPort");

export interface CommitmentTaskAlignmentDeps extends KnowledgeReadDeps {
  readonly projectList: ProjectListRepository;
  readonly projectAiSettings: ProjectAiSettingsRepository;
  readonly commitmentAlignment: CommitmentTaskAlignmentPort;
  readonly newActionId: () => string;
}

interface AuthorizedProjectEntry {
  readonly projectId: string;
  readonly projectName: string;
  readonly decision: PermissionDecision;
  readonly boardAccess: ProjectBoardAccess | null;
}

async function resolveBoardAccessForProject(
  deps: CommitmentTaskAlignmentDeps,
  actor: { readonly orgId: OrgId; readonly userId: string },
  projectId: string,
  projectKind: "workshop" | "general",
  decision: PermissionDecision,
): Promise<ProjectBoardAccess | null> {
  const effectiveRole = decision.projectLayer?.role ?? null;
  if (effectiveRole === null || effectiveRole === "observer") {
    return null;
  }
  const orgMem = await deps.repo.findOrgMembership(actor.userId, actor.orgId);
  const orgRole = orgMem?.orgRole ?? null;
  const isPrivileged =
    effectiveRole === "facilitator" || orgRole === "admin" || orgRole === "lead";

  let groupId: string | null = null;
  if (projectKind === "workshop") {
    const wsMem = await deps.repo.findProjectMembership(
      actor.userId,
      projectId,
      actor.orgId,
    );
    groupId = wsMem?.groupId ?? null;
  }

  return {
    role: isPrivileged ? "org-wide-admin" : effectiveRole,
    groupId,
  };
}

async function loadAuthorizedProjects(
  deps: CommitmentTaskAlignmentDeps,
  actor: { readonly orgId: OrgId; readonly userId: string },
  requestedProjectIds: readonly string[] | null,
): Promise<readonly AuthorizedProjectEntry[]> {
  const listed = await deps.projectList.listForActor({
    orgId: actor.orgId,
    actorId: actor.userId,
  });

  const requestedSet =
    requestedProjectIds === null
      ? null
      : new Set(requestedProjectIds.map((id) => id.trim()).filter(Boolean));
  const candidateRows =
    requestedSet === null
      ? listed
      : requestedProjectIds!
          .map((id) => listed.find((r) => r.id === id.trim()))
          .filter((r): r is NonNullable<typeof r> => r !== undefined);

  const seen = new Set<string>();
  const out: AuthorizedProjectEntry[] = [];

  for (const row of candidateRows) {
    if (seen.has(row.id) || row.status !== "active") continue;
    seen.add(row.id);

    let decision: PermissionDecision;
    try {
      decision = await authorizeProjectViewer(deps, {
        orgId: actor.orgId,
        userId: actor.userId,
        projectId: row.id,
      });
    } catch (e) {
      if (e instanceof KgReadError) continue;
      throw e;
    }

    const guardedAi = await deps.projectAiSettings.find(actor.orgId, row.id);
    const disclosedAi = discloseDecided(guardedAi, decision);
    if (!isDisclosed(disclosedAi)) continue;
    const aiRow = disclosedAi.payload;
    const chatEnabled =
      aiRow === null ? true : aiRow.allowedSources.includes("chat");
    if (!chatEnabled) continue;

    const boardAccess = await resolveBoardAccessForProject(
      deps,
      actor,
      row.id,
      row.kind,
      decision,
    );

    out.push({
      projectId: row.id,
      projectName: row.name,
      decision,
      boardAccess,
    });
  }

  return out;
}

export async function setClaimEventInterval(
  deps: CommitmentTaskAlignmentDeps,
  actor: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly actorKind: "human" | "agent";
    readonly input: KG.SetClaimEventIntervalInput;
  },
): Promise<KG.KgClaimEventIntervalResult> {
  if (actor.actorKind !== "human") {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  await requireOwnPersonalSpace(deps, actor);

  return deps.commitmentAlignment.updateClaimEventInterval(
    actor.orgId,
    actor.userId,
    {
      actionId: deps.newActionId(),
      claimId: actor.input.claimId,
      eventStartAt: actor.input.eventStartAt,
      eventEndAt: actor.input.eventEndAt,
      ...(actor.input.dueAt !== undefined ? { dueAt: actor.input.dueAt } : {}),
    },
  );
}

export async function setPersonalCommitmentTaskLink(
  deps: CommitmentTaskAlignmentDeps,
  actor: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly actorKind: "human" | "agent";
    readonly claimId: string;
    readonly taskId: string | null;
  },
): Promise<KG.KgCommitmentTaskLinkResult> {
  if (actor.actorKind !== "human") {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  await requireOwnPersonalSpace(deps, actor);

  const authorizedProjects = await loadAuthorizedProjects(deps, actor, null);

  // 确认该 claim 对本人可见（在个人空间，或在本人可读且开启 chat 来源的活跃项目中）
  const guardedPersonal = await deps.commitmentAlignment.readPersonalCommitments(
    actor.orgId,
    actor.userId,
  );
  const disclosedPersonal = discloseDecided(
    guardedPersonal,
    await decidePersonalSpace(deps, actor, guardedPersonal),
  );
  if (!isDisclosed(disclosedPersonal)) {
    throw new KgReadError("KG_NOT_VISIBLE");
  }

  let claimFound = disclosedPersonal.payload.some((c) => c.id === actor.claimId);
  if (!claimFound) {
    for (const proj of authorizedProjects) {
      const guardedProjClaims = await deps.commitmentAlignment.readProjectCommitments(
        actor.orgId,
        actor.userId,
        proj.projectId,
      );
      const disclosedProjClaims = discloseDecided(guardedProjClaims, proj.decision);
      if (
        isDisclosed(disclosedProjClaims) &&
        disclosedProjClaims.payload.some((c) => c.id === actor.claimId)
      ) {
        claimFound = true;
        break;
      }
    }
  }
  if (!claimFound) {
    throw new KgHumanActionError("KG_CLAIM_NOT_FOUND");
  }

  if (actor.taskId === null) {
    await deps.commitmentAlignment.deleteTaskLink(
      actor.orgId,
      actor.userId,
      actor.claimId,
    );
    return { claimId: actor.claimId, taskId: null, projectId: null };
  }

  // 确认目标 taskId 在本人拥有非观察者看板权限的项目中真实可见（复用 listVisibleWithin 单源）
  let matchedProjectId: string | null = null;
  for (const proj of authorizedProjects) {
    if (!proj.boardAccess) continue;
    const guardedTasks = await deps.commitmentAlignment.readVisibleProjectTasks(
      actor.orgId,
      actor.userId,
      proj.projectId,
      proj.boardAccess,
    );
    const disclosedTasks = discloseDecided(guardedTasks, proj.decision);
    if (!isDisclosed(disclosedTasks)) continue;
    if (disclosedTasks.payload.some((t) => t.id === actor.taskId)) {
      matchedProjectId = proj.projectId;
      break;
    }
  }

  if (!matchedProjectId) {
    throw new KgHumanActionError("KG_CLAIM_NOT_FOUND");
  }

  await deps.commitmentAlignment.upsertTaskLink(actor.orgId, actor.userId, {
    claimId: actor.claimId,
    projectId: matchedProjectId,
    taskId: actor.taskId,
  });

  return {
    claimId: actor.claimId,
    taskId: actor.taskId,
    projectId: matchedProjectId,
  };
}

export async function alignPersonalCommitmentsWithTasks(
  deps: CommitmentTaskAlignmentDeps,
  actor: {
    readonly orgId: OrgId;
    readonly userId: string;
    readonly actorKind: "human" | "agent";
    readonly input: KG.AlignPersonalCommitmentsInput;
  },
): Promise<KG.KgPersonalCommitmentAlignment> {
  if (actor.actorKind !== "human") {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  await requireOwnPersonalSpace(deps, actor);

  const authorizedProjects = await loadAuthorizedProjects(
    deps,
    actor,
    actor.input.selectedProjectIds,
  );

  const guardedPersonal = await deps.commitmentAlignment.readPersonalCommitments(
    actor.orgId,
    actor.userId,
  );
  const disclosedPersonal = discloseDecided(
    guardedPersonal,
    await decidePersonalSpace(deps, actor, guardedPersonal),
  );
  if (!isDisclosed(disclosedPersonal)) {
    throw new KgReadError("KG_NOT_VISIBLE");
  }

  const guardedLinks = await deps.commitmentAlignment.readTaskLinks(
    actor.orgId,
    actor.userId,
  );
  const disclosedLinks = discloseDecided(
    guardedLinks,
    await decidePersonalSpace(deps, actor, guardedLinks),
  );
  if (!isDisclosed(disclosedLinks)) {
    throw new KgReadError("KG_NOT_VISIBLE");
  }

  const projectCommitmentsByProjectId = new Map<
    string,
    readonly CommitmentClaimRecord[]
  >();
  const visibleTasksByProjectId = new Map<string, readonly RawTaskRow[]>();

  for (const proj of authorizedProjects) {
    const guardedClaims = await deps.commitmentAlignment.readProjectCommitments(
      actor.orgId,
      actor.userId,
      proj.projectId,
    );
    const disclosedClaims = discloseDecided(guardedClaims, proj.decision);
    if (isDisclosed(disclosedClaims)) {
      projectCommitmentsByProjectId.set(proj.projectId, disclosedClaims.payload);
    }

    if (proj.boardAccess) {
      const guardedTasks = await deps.commitmentAlignment.readVisibleProjectTasks(
        actor.orgId,
        actor.userId,
        proj.projectId,
        proj.boardAccess,
      );
      const disclosedTasks = discloseDecided(guardedTasks, proj.decision);
      if (isDisclosed(disclosedTasks)) {
        visibleTasksByProjectId.set(proj.projectId, disclosedTasks.payload);
      }
    }
  }

  return buildCommitmentTaskAlignment({
    coveredProjects: authorizedProjects.map((p) => ({
      projectId: p.projectId,
      projectName: p.projectName,
    })),
    personalCommitments: disclosedPersonal.payload,
    projectCommitmentsByProjectId,
    visibleTasksByProjectId,
    linksByClaimId: disclosedLinks.payload,
    viewerUserId: actor.userId,
  });
}
