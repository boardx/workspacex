/**
 * PB13（issue #8958，M2 · P0）—— 选择本人授权的项目集合（应用层用例）。
 *
 * 安全与权限纪律：
 *   1. 仅人类会话可调用（拒绝 Agent 代调，防模型绕过本人勾选扩大检索范围，`KG_ACTOR_NOT_HUMAN`）；
 *   2. 先过 `requireOwnPersonalSpace` 核验当前组织有效成员资格；
 *   3. 候选项目仅取 `projectList.listForActor`（当前组织内有工作坊或通用项目成员行），并逐个执行
 *      `authorizeProjectViewer`（`read.published`）：管理员仅管理列表可见但无项目成员内容读权（D-18）的项目
 *      在此被静默过滤，不抛错、不暴露项目名或计数；
 *   4. 项目 AI 来源开关（`project_ai_settings`）与本人勾选记录（`kg_personal_project_scopes`）全部经
 *      `permission-filter` 正门（`discloseDecided`）解包，零白名单豁免。
 */
import type { knowledgeGraph as KG } from "@repo/contracts";
import {
  computePersonalProjectScope,
  planPersonalProjectScopeWrite,
  type PlannedProjectSelectionEntry,
  type ReadableProjectScopeCandidate,
  type StoredProjectSelection,
} from "../../domain/knowledge-graph/personal-project-scope";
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

export interface PersonalProjectScopePort {
  readSelections(
    orgId: OrgId,
    userId: string,
  ): Promise<Guarded<ReadonlyMap<string, StoredProjectSelection>>>;
  writeSelections(
    orgId: OrgId,
    userId: string,
    entries: readonly PlannedProjectSelectionEntry[],
  ): Promise<void>;
}

export const KG_PERSONAL_PROJECT_SCOPE_PORT = Symbol("KgPersonalProjectScopePort");

export interface PersonalProjectScopeDeps extends KnowledgeReadDeps {
  readonly projectList: ProjectListRepository;
  readonly projectAiSettings: ProjectAiSettingsRepository;
  readonly projectScope: PersonalProjectScopePort;
}

interface ScopedHumanActor {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly actorKind: "human" | "agent";
}

async function loadReadableProjectCandidates(
  deps: PersonalProjectScopeDeps,
  actor: { readonly orgId: OrgId; readonly userId: string },
): Promise<readonly ReadableProjectScopeCandidate[]> {
  const listed = await deps.projectList.listForActor({
    orgId: actor.orgId,
    actorId: actor.userId,
  });

  const readable: ReadableProjectScopeCandidate[] = [];
  for (const row of listed) {
    let decision;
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
    const chatAiSourceEnabled =
      aiRow === null ? true : aiRow.allowedSources.includes("chat");

    readable.push({
      projectId: row.id,
      name: row.name,
      kind: row.kind,
      status: row.status,
      chatAiSourceEnabled,
    });
  }

  return readable;
}

async function readDisclosedSelections(
  deps: PersonalProjectScopeDeps,
  actor: { readonly orgId: OrgId; readonly userId: string },
): Promise<ReadonlyMap<string, StoredProjectSelection>> {
  const guarded = await deps.projectScope.readSelections(actor.orgId, actor.userId);
  const disclosed = discloseDecided(
    guarded,
    await decidePersonalSpace(deps, actor, guarded),
  );
  if (!isDisclosed(disclosed)) throw new KgReadError("KG_NOT_VISIBLE");
  return disclosed.payload;
}

export async function getPersonalProjectScope(
  deps: PersonalProjectScopeDeps,
  actor: ScopedHumanActor,
): Promise<KG.KgPersonalProjectScope> {
  if (actor.actorKind !== "human") throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  await requireOwnPersonalSpace(deps, actor);
  const readable = await loadReadableProjectCandidates(deps, actor);
  const selections = await readDisclosedSelections(deps, actor);
  return computePersonalProjectScope(readable, selections);
}

export async function setPersonalProjectScope(
  deps: PersonalProjectScopeDeps,
  actor: ScopedHumanActor & { readonly input: KG.SetPersonalProjectScopeInput },
): Promise<KG.KgPersonalProjectScope> {
  if (actor.actorKind !== "human") throw new KgHumanActionError("KG_ACTOR_NOT_HUMAN");
  await requireOwnPersonalSpace(deps, actor);
  const readable = await loadReadableProjectCandidates(deps, actor);
  const planned = planPersonalProjectScopeWrite(actor.input, readable);
  await deps.projectScope.writeSelections(actor.orgId, actor.userId, planned);
  const selections = await readDisclosedSelections(deps, actor);
  return computePersonalProjectScope(readable, selections);
}
