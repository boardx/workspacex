/**
 * PB15（issue #8965，M2 · P0）—— 对齐承诺与真实任务（纯函数领域层）。
 *
 * 核心不变量（I-PB-4）：
 *   1. 任务状态唯一以看板 `RenderedCard`（经 `listVisibleWithin` -> `renderCard`）为准，知识图谱不复制任务状态；
 *   2. 关联任务已处于 `done`（如 T1「提交验收清单」）时，该承诺归入 `completedCommitments` 且 `suppressedFromReminder = true`，
 *      不再出现在 `activeCommitments` 待办催办列表中；
 *   3. 未关联任何可见看板任务（或所关联任务在当前已选授权项目范围内不可见）的承诺，保持 `linkedTask = null`、
 *      `unlinkedReminder = true`（只作提醒，绝不自动生成新任务）。
 */
import { knowledgeGraph as KG, type contextPack as CP } from "@repo/contracts";
import type { z } from "zod";
import { renderCard, type RawTaskRow } from "../board/card-render";
import { claimExpired, claimNotYetEffective } from "./claim-time";

export interface CommitmentClaimRecord {
  readonly id: string;
  readonly projectId: string | null;
  readonly kind: "todo" | "decision";
  readonly statement: string;
  readonly status: z.infer<typeof CP.ClaimStatus>;
  readonly dueAt: string | null;
  readonly eventStartAt: string | null;
  readonly eventEndAt: string | null;
  readonly validFrom?: string | null;
  readonly validUntil?: string | null;
  readonly todoStatus?: KG.KgTodoStatus | null;
  readonly derivedFromClaimId?: string | null;
}

export interface StoredCommitmentTaskLink {
  readonly taskId: string;
  readonly projectId: string;
}

export function buildCommitmentTaskAlignment(params: {
  readonly coveredProjects: readonly { readonly projectId: string; readonly projectName: string }[];
  readonly personalCommitments: readonly CommitmentClaimRecord[];
  readonly projectCommitmentsByProjectId: ReadonlyMap<string, readonly CommitmentClaimRecord[]>;
  readonly visibleTasksByProjectId: ReadonlyMap<string, readonly RawTaskRow[]>;
  readonly linksByClaimId: ReadonlyMap<string, StoredCommitmentTaskLink>;
  readonly viewerUserId: string;
  readonly now?: Date;
}): KG.KgPersonalCommitmentAlignment {
  const now = params.now ?? new Date();
  const projectNameById = new Map(
    params.coveredProjects.map((p) => [p.projectId, p.projectName] as const),
  );

  // 1. 组装当前获准项目内可见的看板任务单源快照
  const taskSnapshotsById = new Map<string, KG.KgAlignedTaskSnapshot>();
  for (const proj of params.coveredProjects) {
    const rawTasks = params.visibleTasksByProjectId.get(proj.projectId) ?? [];
    for (const raw of rawTasks) {
      if (!raw.projectId) continue;
      const card = renderCard(raw);
      taskSnapshotsById.set(card.id, {
        taskId: card.id,
        projectId: card.projectId ?? proj.projectId,
        title: card.title,
        status: card.status,
        ownerUserId: card.ownerUserId,
        dueAt: card.dueAt,
      });
    }
  }

  // 2. 收集全部活承诺（先项目承诺，再本人个人空间承诺；若个人自动副本源自已在本次项目列表中的源结论则去重）
  const isLive = (c: CommitmentClaimRecord): boolean => {
    if (KG.claimTriState(c.status) === null) return false;
    if (c.todoStatus === "dropped") return false;
    if (claimNotYetEffective(c.validFrom, now)) return false;
    if (claimExpired(c.validUntil, now)) return false;
    return true;
  };

  const allProjectClaims: CommitmentClaimRecord[] = [];
  const projectClaimIdSet = new Set<string>();
  for (const proj of params.coveredProjects) {
    const list = (params.projectCommitmentsByProjectId.get(proj.projectId) ?? []).filter(isLive);
    for (const c of list) {
      projectClaimIdSet.add(c.id);
      allProjectClaims.push(c);
    }
  }

  const dedupedPersonal = params.personalCommitments
    .filter(isLive)
    .filter(
      (c) =>
        !(c.derivedFromClaimId && projectClaimIdSet.has(c.derivedFromClaimId)),
    );

  const combinedClaims = [...allProjectClaims, ...dedupedPersonal];

  const activeCommitments: KG.KgAlignedCommitmentItem[] = [];
  const completedCommitments: KG.KgAlignedCommitmentItem[] = [];
  const linkedTaskIds = new Set<string>();

  for (const c of combinedClaims) {
    const triState = KG.claimTriState(c.status);
    if (triState === null) continue;

    const link = params.linksByClaimId.get(c.id);
    const linkedTask = link ? (taskSnapshotsById.get(link.taskId) ?? null) : null;
    if (linkedTask) {
      linkedTaskIds.add(linkedTask.taskId);
    }

    const isTaskDone = linkedTask?.status === "done";
    const item: KG.KgAlignedCommitmentItem = {
      claimId: c.id,
      projectId: c.projectId,
      projectName: c.projectId ? (projectNameById.get(c.projectId) ?? null) : null,
      kind: c.kind,
      statement: c.statement,
      triState,
      dueAt: c.dueAt,
      eventStartAt: c.eventStartAt,
      eventEndAt: c.eventEndAt,
      linkedTask,
      unlinkedReminder: linkedTask === null,
      suppressedFromReminder: isTaskDone,
    };

    if (isTaskDone) {
      completedCommitments.push(item);
    } else {
      activeCommitments.push(item);
    }
  }

  const unlinkedVisibleTasks: KG.KgAlignedTaskSnapshot[] = [];
  for (const snap of taskSnapshotsById.values()) {
    if (linkedTaskIds.has(snap.taskId)) continue;
    if (snap.ownerUserId === null || snap.ownerUserId === params.viewerUserId) {
      unlinkedVisibleTasks.push(snap);
    }
  }

  return {
    dataAsOf: now.toISOString(),
    coveredProjectIds: params.coveredProjects.map((p) => p.projectId),
    activeCommitments,
    completedCommitments,
    unlinkedVisibleTasks,
  };
}
