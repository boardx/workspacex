/**
 * PB13（issue #8958，M2 · P0）—— 本人授权项目集合的四交集纯函数与新增再授权规划。
 *
 * 四交集：当前组织 ∩ 本人项目内容可读（上游已由项目成员表 + authorizeProjectViewer 过滤）
 *        ∩ 本人显式勾选（`selected === true`）∩ 项目 `chat` AI 来源开关开启且项目处于 `active`。
 */
import type { knowledgeGraph as KG, project as P } from "@repo/contracts";
import type { z } from "zod";

export interface ReadableProjectScopeCandidate {
  readonly projectId: string;
  readonly name: string;
  readonly kind: z.infer<typeof P.ProjectKind>;
  readonly status: z.infer<typeof P.ProjectStatus>;
  readonly chatAiSourceEnabled: boolean;
}

export interface StoredProjectSelection {
  readonly selected: boolean;
  readonly updatedAt: string;
}

export interface PlannedProjectSelectionEntry {
  readonly projectId: string;
  readonly selected: boolean;
}

/**
 * 将用户的勾选请求裁剪到「当前组织内本人真实可读的项目集合」：
 *   - `select_all_current_readable`：仅对当前可读且处于 `active` 的项目记 `selected: true`（归档项目记 `false`）；
 *     此后新建的项目不在本次快照中，后续读取无记录即 `needsAuthorizationConfirm: true`（新增项目需再授权）。
 *   - `explicit`：仅在 `readableProjects` 范围内落 `selected: true/false`；任何异组织、不存在或无内容读权的 ID 均被丢弃，
 *     不落库也不回显（防存在性探测，I-PB-1 / I-PB-9）。
 */
export function planPersonalProjectScopeWrite(
  input: KG.SetPersonalProjectScopeInput,
  readableProjects: readonly ReadableProjectScopeCandidate[],
): readonly PlannedProjectSelectionEntry[] {
  if (input.mode === "select_all_current_readable") {
    return readableProjects.map((p) => ({
      projectId: p.projectId,
      selected: p.status === "active",
    }));
  }
  const wanted = new Set(input.selectedProjectIds ?? []);
  return readableProjects.map((p) => ({
    projectId: p.projectId,
    selected: p.status === "active" && wanted.has(p.projectId),
  }));
}

export function computePersonalProjectScope(
  readableProjects: readonly ReadableProjectScopeCandidate[],
  storedSelections: ReadonlyMap<string, StoredProjectSelection>,
): KG.KgPersonalProjectScope {
  let latestUpdatedAt: string | null = null;

  const projects: KG.KgPersonalProjectScopeItem[] = readableProjects.map((p) => {
    const saved = storedSelections.get(p.projectId);
    if (saved !== undefined && (latestUpdatedAt === null || saved.updatedAt > latestUpdatedAt)) {
      latestUpdatedAt = saved.updatedAt;
    }
    const selected = saved?.selected ?? false;
    const needsAuthorizationConfirm = saved === undefined;
    const eligibleForRetrieval =
      selected && p.chatAiSourceEnabled && p.status === "active";

    return {
      projectId: p.projectId,
      name: p.name,
      kind: p.kind,
      status: p.status,
      selected,
      needsAuthorizationConfirm,
      chatAiSourceEnabled: p.chatAiSourceEnabled,
      eligibleForRetrieval,
    };
  });

  const selectedProjectIds = projects
    .filter((p) => p.selected)
    .map((p) => p.projectId);
  const eligibleProjectIds = projects
    .filter((p) => p.eligibleForRetrieval)
    .map((p) => p.projectId);
  const excludedByAiSourceProjectIds = projects
    .filter((p) => p.selected && p.status === "active" && !p.chatAiSourceEnabled)
    .map((p) => p.projectId);

  return {
    projects,
    selectedProjectIds,
    eligibleProjectIds,
    excludedByAiSourceProjectIds,
    updatedAt: latestUpdatedAt,
  };
}
