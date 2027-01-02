/**
 * PB14（issue #8961，M2 · P0）—— 在本人视图中对照多项目证据（应用层用例）。
 *
 * 安全与权限纪律：
 *   1. 仅人类会话可调用（拒绝 Agent 代调，`KG_ACTOR_NOT_HUMAN`）；
 *   2. 先过 `requireOwnPersonalSpace` 核验当前组织有效成员资格；
 *   3. 对调用方传入的 `selectedProjectIds` 与当前组织 `projectList.listForActor` + `authorizeProjectViewer`
 *      求交集：无权项目（含 D-18 管理列表可见但无项目内容读权）、异组织项目（I-PB-1）与不存在项目静默剔除，
 *      零存在性泄露；
 *   4. 项目 AI 设置与逐项目知识证据切片全部经 `permission-filter` 正门（`discloseDecided`）解包，零白名单豁免；
 *   5. 关闭 `chat` AI 来源开关的可读项目连历史证据一并排除（不调 `readProjectSlice`），仅记入 `excludedScopes`。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import {
  mergePersonalProjectEvidenceSlices,
  partitionSelectedReadableProjects,
  type ProjectEvidenceSlice,
  type ReadableSelectedProjectMeta,
} from "../../domain/knowledge-graph/personal-project-evidence";
import type { PermissionDecision } from "../../domain/identity/permission-decision";
import type { OrgId } from "../../domain/org-id";
import type { ProjectListRepository } from "../project/ports";
import type { ProjectAiSettingsRepository } from "../project/project-ai-settings-ports";
import { discloseDecided, isDisclosed, type Guarded } from "../security/permission-filter";
import { KgHumanActionError } from "./ports";
import { requireOwnPersonalSpace } from "./profile";
import {
  authorizeProjectViewer,
  KgReadError,
  type KnowledgeReadDeps,
} from "./read-thread-knowledge";

export type { ProjectEvidenceSlice } from "../../domain/knowledge-graph/personal-project-evidence";

export interface PersonalProjectEvidencePort {
  readProjectSlice(
    orgId: OrgId,
    userId: string,
    projectId: string,
  ): Promise<Guarded<ProjectEvidenceSlice>>;
}

export const KG_PERSONAL_PROJECT_EVIDENCE_PORT = Symbol("KgPersonalProjectEvidencePort");

export interface PersonalProjectEvidenceDeps extends KnowledgeReadDeps {
  readonly projectList: ProjectListRepository;
  readonly projectAiSettings: ProjectAiSettingsRepository;
  readonly projectEvidenceComparison: PersonalProjectEvidencePort;
}

export interface ComparePersonalProjectEvidenceActor {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly actorKind: "human" | "agent";
  readonly input: KG.ComparePersonalProjectEvidenceInput;
}

export async function comparePersonalProjectEvidence(
  deps: PersonalProjectEvidenceDeps,
  actor: ComparePersonalProjectEvidenceActor,
): Promise<KG.KgPersonalProjectEvidenceComparison> {
  if (actor.actorKind !== "human") {
    throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  }
  await requireOwnPersonalSpace(deps, actor);

  const requestedOrder: string[] = [];
  const requestedSet = new Set<string>();
  for (const rawId of actor.input.selectedProjectIds) {
    const pid = rawId.trim();
    if (!pid || requestedSet.has(pid)) continue;
    requestedSet.add(pid);
    requestedOrder.push(pid);
  }

  if (requestedOrder.length === 0) {
    return mergePersonalProjectEvidenceSlices({
      coveredProjects: [],
      unprocessedProjects: [],
      excludedScopes: [],
      truncationNotice: null,
      slicesByProjectId: new Map(),
      ...(actor.input.query !== undefined ? { query: actor.input.query } : {}),
    });
  }

  const listed = await deps.projectList.listForActor({
    orgId: actor.orgId,
    actorId: actor.userId,
  });
  const listedById = new Map(listed.map((row) => [row.id, row] as const));

  const readableSelected: ReadableSelectedProjectMeta[] = [];
  const decisionsByProjectId = new Map<string, PermissionDecision>();

  for (const projectId of requestedOrder) {
    const listedRow = listedById.get(projectId);
    if (!listedRow) continue;

    let decision: PermissionDecision;
    try {
      decision = await authorizeProjectViewer(deps, {
        orgId: actor.orgId,
        userId: actor.userId,
        projectId,
      });
    } catch (e) {
      if (e instanceof KgReadError) continue;
      throw e;
    }

    const guardedAi = await deps.projectAiSettings.find(actor.orgId, projectId);
    const disclosedAi = discloseDecided(guardedAi, decision);
    if (!isDisclosed(disclosedAi)) continue;
    const aiRow = disclosedAi.payload;
    const chatAiSourceEnabled =
      aiRow === null ? true : aiRow.allowedSources.includes("chat");

    decisionsByProjectId.set(projectId, decision);
    readableSelected.push({
      projectId,
      projectName: listedRow.name,
      status: listedRow.status,
      chatAiSourceEnabled,
    });
  }

  const {
    coveredProjects,
    unprocessedProjects,
    excludedScopes,
    truncationNotice,
  } = partitionSelectedReadableProjects(
    readableSelected,
    actor.input.maxProjectsPerCall,
  );

  const slicesByProjectId = new Map<string, ProjectEvidenceSlice>();
  for (const proj of coveredProjects) {
    const decision = decisionsByProjectId.get(proj.projectId);
    if (!decision) continue;
    const guardedSlice = await deps.projectEvidenceComparison.readProjectSlice(
      actor.orgId,
      actor.userId,
      proj.projectId,
    );
    const disclosedSlice = discloseDecided(guardedSlice, decision);
    if (!isDisclosed(disclosedSlice)) continue;
    slicesByProjectId.set(proj.projectId, disclosedSlice.payload);
  }

  return mergePersonalProjectEvidenceSlices({
    coveredProjects,
    unprocessedProjects,
    excludedScopes,
    truncationNotice,
    slicesByProjectId,
    ...(actor.input.query !== undefined ? { query: actor.input.query } : {}),
  });
}
