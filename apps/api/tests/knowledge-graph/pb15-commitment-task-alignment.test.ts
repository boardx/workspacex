import { describe, expect, it } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import { guard } from "../../src/application/security/permission-filter";
import { KgHumanActionError } from "../../src/application/knowledge-graph/ports";
import {
  alignPersonalCommitmentsWithTasks,
  setClaimEventInterval,
  setPersonalCommitmentTaskLink,
  type CommitmentTaskAlignmentDeps,
  type CommitmentClaimRecord,
} from "../../src/application/knowledge-graph/align-personal-commitments";
import type { RawTaskRow } from "../../src/domain/board/card-render";
import { toOrgId } from "../../src/domain/org-id";

const ORG_A = toOrgId("org-alpha");

function buildAlignmentFakeDeps(options: {
  userId: string;
  orgRole?: "admin" | "lead" | "consultant";
  projects: Array<{
    id: string;
    name: string;
    kind: "workshop" | "general";
    status: "active" | "archived";
    memberRole: "facilitator" | "participant" | "observer" | "owner" | null;
    allowedSources: Array<"chat" | "whiteboard" | "transcript" | "survey" | "interview" | "research"> | null;
  }>;
  personalCommitments: CommitmentClaimRecord[];
  projectCommitments: Record<string, CommitmentClaimRecord[]>;
  tasksByProject: Record<string, RawTaskRow[]>;
}) {
  const byId = new Map(options.projects.map((p) => [p.id, p]));
  const links = new Map<string, { taskId: string; projectId: string }>();
  const intervals = new Map<
    string,
    { eventStartAt: string | null; eventEndAt: string | null; dueAt: string | null }
  >();
  let taskCreateCalls = 0;
  let taskMutateCalls = 0;

  const findClaim = (claimId: string): CommitmentClaimRecord | undefined => {
    const personal = options.personalCommitments.find((c) => c.id === claimId);
    if (personal) return personal;
    for (const list of Object.values(options.projectCommitments)) {
      const hit = list.find((c) => c.id === claimId);
      if (hit) return hit;
    }
    return undefined;
  };

  const applyInterval = (c: CommitmentClaimRecord): CommitmentClaimRecord => {
    const ov = intervals.get(c.id);
    if (!ov) return c;
    return {
      ...c,
      eventStartAt: ov.eventStartAt,
      eventEndAt: ov.eventEndAt,
      dueAt: ov.dueAt ?? c.dueAt,
    };
  };

  const deps: CommitmentTaskAlignmentDeps = {
    ids: { next: () => "dec-pb15" },
    newActionId: () => "act-pb15",
    repo: {
      findOrgMembership: async (uid: string, oid: unknown) =>
        uid === options.userId && oid === ORG_A
          ? { orgRole: options.orgRole ?? "consultant", teamId: null }
          : null,
      findProjectMembership: async (uid: string, pid: string, oid: unknown) => {
        if (uid !== options.userId || oid !== ORG_A) return null;
        const p = byId.get(pid);
        if (!p || p.memberRole === null || p.kind !== "workshop") return null;
        return {
          projectRole: p.memberRole === "owner" ? "facilitator" : p.memberRole,
          isHost: p.memberRole === "facilitator" || p.memberRole === "owner",
          groupId: null,
        };
      },
      findNonWorkshopStanding: async (uid: string, pid: string, oid: unknown) => {
        if (uid !== options.userId || oid !== ORG_A) return null;
        const p = byId.get(pid);
        if (!p || p.kind !== "general") return null;
        return {
          containerKind: "general",
          memberRole:
            p.memberRole === "owner"
              ? "owner"
              : p.memberRole === "observer"
                ? "observer"
                : p.memberRole === null
                  ? null
                  : "collaborator",
        };
      },
      findBindings: async () => new Map(),
    } as unknown as CommitmentTaskAlignmentDeps["repo"],
    chat: {} as CommitmentTaskAlignmentDeps["chat"],
    knowledge: {} as CommitmentTaskAlignmentDeps["knowledge"],
    projectList: {
      listForActor: async ({ orgId, actorId }) => {
        if (orgId !== ORG_A || actorId !== options.userId) return [];
        return options.projects.map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          status: p.status,
          orgStatus: "active" as const,
          updatedAt: null,
          tags: [],
        }));
      },
    },
    projectAiSettings: {
      find: async (_oid, pid) => {
        const p = byId.get(pid);
        return guard(
          { kind: "project", id: pid },
          p && p.allowedSources !== null
            ? {
                projectId: pid,
                allowedSources: p.allowedSources,
                allowOrgBrainWrite: false,
                updatedBy: options.userId,
                updatedAt: "2026-12-30T00:00:00.000Z",
              }
            : null,
        );
      },
      upsert: async () => {
        throw new Error("unexpected write");
      },
    },
    commitmentAlignment: {
      readPersonalCommitments: async (_oid, uid) =>
        guard(
          { kind: "project", id: `personal:${uid}` },
          options.personalCommitments.map(applyInterval),
        ),
      readProjectCommitments: async (_oid, _uid, pid) =>
        guard(
          { kind: "project", id: pid },
          (options.projectCommitments[pid] ?? []).map(applyInterval),
        ),
      readVisibleProjectTasks: async (_oid, uid, pid, boardAccess) => {
        const all = options.tasksByProject[pid] ?? [];
        const visible =
          boardAccess.role === "facilitator" || boardAccess.role === "org-wide-admin"
            ? all
            : all.filter((t) => t.ownerUserId === uid || t.executor === uid);
        return guard({ kind: "project", id: pid }, visible);
      },
      readTaskLinks: async (_oid, uid) =>
        guard({ kind: "project", id: `personal:${uid}` }, new Map(links)),
      upsertTaskLink: async (_oid, _uid, entry) => {
        links.set(entry.claimId, { taskId: entry.taskId, projectId: entry.projectId });
      },
      deleteTaskLink: async (_oid, _uid, claimId) => {
        links.delete(claimId);
      },
      updateClaimEventInterval: async (_oid, _uid, input) => {
        const found = findClaim(input.claimId);
        if (!found) throw new KgHumanActionError("KG_CLAIM_NOT_FOUND");
        const next = {
          eventStartAt: input.eventStartAt,
          eventEndAt: input.eventEndAt,
          dueAt: input.dueAt !== undefined ? input.dueAt : found.dueAt,
        };
        intervals.set(input.claimId, next);
        return { claimId: input.claimId, ...next };
      },
    },
  };

  return {
    deps,
    getTaskCreateCalls: () => taskCreateCalls,
    getTaskMutateCalls: () => taskMutateCalls,
  };
}

describe("PB15 alignPersonalCommitmentsWithTasks (task alignment, done suppression & reschedule zero-task-mutation)", () => {
  it("validates D-PB-03 interval input contract (start < end or both null)", () => {
    expect(
      KG.SetClaimEventIntervalInput.safeParse({
        claimId: "clm-1",
        eventStartAt: "2027-01-07T15:00:00+08:00",
        eventEndAt: "2027-01-07T16:00:00+08:00",
      }).success,
    ).toBe(true);
    expect(
      KG.SetClaimEventIntervalInput.safeParse({
        claimId: "clm-1",
        eventStartAt: "2027-01-07T16:00:00+08:00",
        eventEndAt: "2027-01-07T15:00:00+08:00",
      }).success,
    ).toBe(false);
    expect(
      KG.SetClaimEventIntervalInput.safeParse({
        claimId: "clm-1",
        eventStartAt: "2027-01-07T15:00:00+08:00",
        eventEndAt: null,
      }).success,
    ).toBe(false);
  });

  it("links commitments to live My Today tasks, suppresses done tasks from reminders, keeps unlinked commitments as reminders only, and reschedules without creating tasks", async () => {
    const { deps, getTaskCreateCalls, getTaskMutateCalls } = buildAlignmentFakeDeps({
      userId: "u-lead",
      projects: [
        {
          id: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
        },
        {
          id: "proj-shanmu",
          name: "杉木项目",
          kind: "workshop",
          status: "active",
          memberRole: "facilitator",
          allowedSources: ["chat"],
        },
        {
          id: "proj-obs",
          name: "只读观察项目",
          kind: "workshop",
          status: "active",
          memberRole: "observer",
          allowedSources: ["chat"],
        },
      ],
      personalCommitments: [
        {
          id: "clm-p-unlinked",
          projectId: null,
          kind: "todo",
          statement: "周五前整理本季度客户访谈方法论摘要。",
          status: "accepted",
          dueAt: "2027-01-08T10:00:00.000Z",
          eventStartAt: null,
          eventEndAt: null,
        },
      ],
      projectCommitments: {
        "proj-xinghe": [
          {
            id: "clm-xh-checklist",
            projectId: "proj-xinghe",
            kind: "todo",
            statement: "周三前向星河客户提交验收清单。",
            status: "accepted",
            dueAt: "2027-01-06T10:00:00.000Z",
            eventStartAt: null,
            eventEndAt: null,
          },
          {
            id: "clm-xh-review",
            projectId: "proj-xinghe",
            kind: "decision",
            statement: "星河客户验收定于周四 10:00-11:00，由我主持。",
            status: "accepted",
            dueAt: null,
            eventStartAt: "2027-01-07T02:00:00.000Z",
            eventEndAt: "2027-01-07T03:00:00.000Z",
          },
        ],
        "proj-shanmu": [
          {
            id: "clm-sm-interview",
            projectId: "proj-shanmu",
            kind: "todo",
            statement: "主持杉木周四下午用户访谈并回收纪要。",
            status: "proposed",
            dueAt: "2027-01-07T08:30:00.000Z",
            eventStartAt: "2027-01-07T07:30:00.000Z",
            eventEndAt: "2027-01-07T08:30:00.000Z",
          },
        ],
      },
      tasksByProject: {
        "proj-xinghe": [
          {
            id: "task-t1-done",
            title: "提交验收清单",
            status: "done",
            sourceKind: "手工创建",
            ownerUserId: "u-lead",
            executor: null,
            dueAt: "2027-01-06T10:00:00.000Z",
            riskLevel: null,
            waitingOn: null,
            syncStatus: "synced",
            projectId: "proj-xinghe",
            updatedAt: "2026-12-30T09:00:00.000Z",
          },
        ],
        "proj-shanmu": [
          {
            id: "task-sm-active",
            title: "杉木外部受访者访谈",
            status: "in_progress",
            sourceKind: "手工创建",
            ownerUserId: "u-lead",
            executor: "u-lead",
            dueAt: "2027-01-07T08:30:00.000Z",
            riskLevel: null,
            waitingOn: null,
            syncStatus: "synced",
            projectId: "proj-shanmu",
            updatedAt: "2026-12-30T09:30:00.000Z",
          },
        ],
        "proj-obs": [
          {
            id: "task-obs-hidden",
            title: "观察者无权查看看板任务",
            status: "todo",
            sourceKind: "手工创建",
            ownerUserId: "u-other",
            executor: null,
            dueAt: null,
            riskLevel: null,
            waitingOn: null,
            syncStatus: "synced",
            projectId: "proj-obs",
            updatedAt: "2026-12-30T09:30:00.000Z",
          },
        ],
      },
    });

    // 1. 关联 clm-xh-checklist -> 已完成任务 task-t1-done，关联 clm-sm-interview -> 进行中任务 task-sm-active
    await setPersonalCommitmentTaskLink(deps, {
      orgId: ORG_A,
      userId: "u-lead",
      actorKind: "human",
      claimId: "clm-xh-checklist",
      taskId: "task-t1-done",
    });
    await setPersonalCommitmentTaskLink(deps, {
      orgId: ORG_A,
      userId: "u-lead",
      actorKind: "human",
      claimId: "clm-sm-interview",
      taskId: "task-sm-active",
    });

    // 尝试关联观察者项目的看板任务必须拒绝（遵循 BoardController R5 观察者禁看看板）
    await expect(
      setPersonalCommitmentTaskLink(deps, {
        orgId: ORG_A,
        userId: "u-lead",
        actorKind: "human",
        claimId: "clm-p-unlinked",
        taskId: "task-obs-hidden",
      }),
    ).rejects.toThrowError(KgHumanActionError);

    // 2. 改期 clm-xh-review 到周四 15:00-16:00（UTC 07:00-08:00）：不得创建或修改任何看板任务
    const updatedInterval = await setClaimEventInterval(deps, {
      orgId: ORG_A,
      userId: "u-lead",
      actorKind: "human",
      input: {
        claimId: "clm-xh-review",
        eventStartAt: "2027-01-07T07:00:00.000Z",
        eventEndAt: "2027-01-07T08:00:00.000Z",
      },
    });
    expect(updatedInterval.eventStartAt).toBe("2027-01-07T07:00:00.000Z");
    expect(getTaskCreateCalls()).toBe(0);
    expect(getTaskMutateCalls()).toBe(0);

    // 3. 对齐查询
    const aligned = await alignPersonalCommitmentsWithTasks(deps, {
      orgId: ORG_A,
      userId: "u-lead",
      actorKind: "human",
      input: { selectedProjectIds: ["proj-xinghe", "proj-shanmu", "proj-obs"] },
    });

    // 已完成任务关联的 clm-xh-checklist 必须从 activeCommitments 移除，仅出现在 completedCommitments（不再催办）
    expect(aligned.activeCommitments.some((c) => c.claimId === "clm-xh-checklist")).toBe(false);
    expect(aligned.completedCommitments).toHaveLength(1);
    expect(aligned.completedCommitments[0]!.claimId).toBe("clm-xh-checklist");
    expect(aligned.completedCommitments[0]!.suppressedFromReminder).toBe(true);
    expect(aligned.completedCommitments[0]!.linkedTask?.status).toBe("done");
    expect(aligned.completedCommitments[0]!.linkedTask?.ownerUserId).toBe("u-lead");

    // 进行中任务关联的 clm-sm-interview 留在 activeCommitments，带实时负责人、截止与状态
    const smItem = aligned.activeCommitments.find((c) => c.claimId === "clm-sm-interview")!;
    expect(smItem.unlinkedReminder).toBe(false);
    expect(smItem.suppressedFromReminder).toBe(false);
    expect(smItem.linkedTask).toEqual({
      taskId: "task-sm-active",
      projectId: "proj-shanmu",
      title: "杉木外部受访者访谈",
      status: "in_progress",
      ownerUserId: "u-lead",
      dueAt: "2027-01-07T08:30:00.000Z",
    });

    // 未关联承诺（clm-p-unlinked 与改期后的 clm-xh-review）保持 unlinkedReminder = true（只作提醒）
    const unlinkedPersonal = aligned.activeCommitments.find((c) => c.claimId === "clm-p-unlinked")!;
    expect(unlinkedPersonal.linkedTask).toBeNull();
    expect(unlinkedPersonal.unlinkedReminder).toBe(true);

    const rescheduledXh = aligned.activeCommitments.find((c) => c.claimId === "clm-xh-review")!;
    expect(rescheduledXh.linkedTask).toBeNull();
    expect(rescheduledXh.unlinkedReminder).toBe(true);
    expect(rescheduledXh.eventStartAt).toBe("2027-01-07T07:00:00.000Z");
    expect(rescheduledXh.eventEndAt).toBe("2027-01-07T08:00:00.000Z");

    // 观察者项目的看板任务零泄露
    expect(JSON.stringify(aligned)).not.toContain("task-obs-hidden");
  });
});
