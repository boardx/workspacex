import { describe, expect, it } from "vitest";
import { guard } from "../../src/application/security/permission-filter";
import { KgHumanActionError } from "../../src/application/knowledge-graph/ports";
import {
  buildPersonalProjectBrief,
  type PersonalProjectBriefDeps,
  type BriefProjectSlice,
  type BriefPersonalGoalRecord,
} from "../../src/application/knowledge-graph/build-personal-project-brief";
import { toOrgId } from "../../src/domain/org-id";

const ORG_A = toOrgId("org-alpha");

function buildBriefFakeDeps(options: {
  userId: string;
  memoryPaused?: boolean;
  personalGoals: BriefPersonalGoalRecord[];
  projects: Array<{
    id: string;
    name: string;
    kind: "workshop" | "general";
    status: "active" | "archived";
    memberRole: "facilitator" | "participant" | "observer" | "owner" | null;
    allowedSources: Array<"chat" | "whiteboard" | "transcript" | "survey" | "interview" | "research"> | null;
    slice: BriefProjectSlice;
  }>;
  modelHook?: (call: { purpose: "personal_brief" | "project_preview"; promptPayloadJson: string }) => Promise<{
    modelId: string;
    recommendedOption?: string;
    alternativeOption?: string;
    missingConfirmation?: string;
    previewDraftText?: string;
    extraCitationRefCodes?: string[];
  }>;
}) {
  const byId = new Map(options.projects.map((p) => [p.id, p]));
  const modelCalls: Array<{ purpose: "personal_brief" | "project_preview"; promptPayloadJson: string }> = [];

  const deps: PersonalProjectBriefDeps = {
    ids: { next: () => "dec-pb16" },
    repo: {
      findOrgMembership: async (uid: string, oid: unknown) =>
        uid === options.userId && oid === ORG_A
          ? { orgRole: "consultant", teamId: null }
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
    } as unknown as PersonalProjectBriefDeps["repo"],
    chat: {} as PersonalProjectBriefDeps["chat"],
    knowledge: {} as PersonalProjectBriefDeps["knowledge"],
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
    briefStore: {
      isPersonalMemoryPaused: async () => options.memoryPaused ?? false,
      readPersonalGoals: async (_oid, uid) =>
        guard({ kind: "project", id: `personal:${uid}` }, options.personalGoals),
      readProjectBriefSlice: async (_oid, _uid, pid) => {
        const p = byId.get(pid);
        return guard(
          { kind: "project", id: pid },
          p?.slice ?? {
            claims: [],
            tasks: [],
            degradedChannels: ["graph"],
          },
        );
      },
    },
    briefSynthesizer: {
      synthesize: async (call) => {
        modelCalls.push(call);
        if (options.modelHook) {
          return options.modelHook(call);
        }
        if (call.purpose === "project_preview") {
          return {
            modelId: "qwen3.5:4b-mlx",
            previewDraftText:
              "客户验收改为周四 15:00–16:00，验收清单已提交。会上请确认验收结论由谁记录（建议）。",
          };
        }
        return {
          modelId: "qwen3.5:4b-mlx",
          recommendedOption: "按已确认目标优先保留星河客户验收，询问杉木受访者能否改期。",
          alternativeOption: "协调杉木项目其他成员代为主持周四 15:30 访谈。",
          missingConfirmation: "杉木受访者尚未确认能否改期，也尚未指定代主持人。",
          extraCitationRefCodes: ["HALLUCINATED_OUT_OF_PACK"],
        };
      },
    },
  };

  return { deps, modelCalls };
}

describe("PB16 buildPersonalProjectBrief (deterministic interval overlap, goal-guided options, project preview isolation & offline fallback)", () => {
  const baseGoal: BriefPersonalGoalRecord = {
    id: "clm-p1",
    kind: "goal",
    statement: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
    status: "accepted",
    anchor: {
      segmentId: "msg-p1",
      stance: "supporting",
      sourceKind: "chat_message",
      sourceRef: "msg-p1",
      excerpt: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
      locator: null,
      revoked: false,
    },
  };

  it("detects exact 30-min same-owner cross-timezone overlap, explains two options with personal goal P1, folds done task T1, and strips out-of-pack citations", async () => {
    const { deps } = buildBriefFakeDeps({
      userId: "u-me",
      personalGoals: [baseGoal],
      projects: [
        {
          id: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-a2",
                kind: "decision",
                statement: "星河客户确认验收改到周四 15:00-16:00，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: {
                  segmentId: "msg-a2",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-a2",
                  excerpt: "周二客户确认：改到周四 15:00–16:00，由你主持。",
                  locator: null,
                  revoked: false,
                },
              },
            ],
            tasks: [
              {
                id: "task-t1",
                projectId: "proj-xinghe",
                title: "提交验收清单",
                status: "done",
                ownerUserId: "u-me",
                dueAt: "2027-01-06T18:00:00+08:00",
              },
            ],
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-shanmu",
          name: "杉木项目",
          kind: "workshop",
          status: "active",
          memberRole: "facilitator",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-b1",
                kind: "todo",
                statement: "周四 15:30-16:30 主持杉木受访者访谈，受访者还没确认能否改期。",
                status: "proposed",
                ownerUserId: "u-me",
                dueAt: null,
                // 用 UTC 表达 15:30-16:30+08:00，验证跨时区归一重叠计算
                eventStartAt: "2027-01-07T07:30:00Z",
                eventEndAt: "2027-01-07T08:30:00Z",
                pendingReschedule: true,
                hasContradiction: false,
                anchor: {
                  segmentId: "msg-b1",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-b1",
                  excerpt: "周四 15:30–16:30 的访谈由你主持，受访者还没确认能否改期。",
                  locator: null,
                  revoked: false,
                },
              },
            ],
            tasks: [],
            degradedChannels: ["graph"],
          },
        },
      ],
    });

    const out = await buildPersonalProjectBrief(deps, {
      orgId: ORG_A,
      userId: "u-me",
      actorKind: "human",
      input: {
        purpose: "personal_brief",
        selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
        targetProjectId: null,
        query: "周四哪里有冲突？帮我准备星河周会。",
        windowStartAt: "2027-01-05T00:00:00+08:00",
        windowEndAt: "2027-01-12T00:00:00+08:00",
        timezone: "Asia/Shanghai",
        maxProjectsPerCall: 10,
      },
    });

    expect(out.timeConflicts).toHaveLength(1);
    const conflict = out.timeConflicts[0]!;
    expect(conflict.overlapMinutes).toBe(30);
    expect(Date.parse(conflict.overlapStartAt)).toBe(Date.parse("2027-01-07T15:30:00+08:00"));
    expect(Date.parse(conflict.overlapEndAt)).toBe(Date.parse("2027-01-07T16:00:00+08:00"));
    expect(conflict.ownerUserId).toBe("u-me");
    expect(conflict.goalRefCode).not.toBeNull();
    expect(conflict.recommendedOption).toContain("星河");
    expect(conflict.alternativeOption).toContain("代");
    expect(conflict.missingConfirmation).toContain("改期");

    // 已完成看板任务 T1 折叠进 completedTasks，绝不混入 topActions 催办
    expect(out.completedTasks.map((t) => t.taskId)).toEqual(["task-t1"]);
    expect(out.topActions.some((a) => a.summary.includes("提交验收清单"))).toBe(false);

    // 越界幻觉引用 HALLUCINATED_OUT_OF_PACK 必须被服务端剥离
    const validRefCodes = new Set(out.citations.map((c) => c.refCode));
    for (const action of out.topActions) {
      expect(action.citationRefCodes.length).toBeGreaterThan(0);
      for (const code of action.citationRefCodes) {
        expect(validRefCodes.has(code)).toBe(true);
      }
    }
    expect(validRefCodes.has("HALLUCINATED_OUT_OF_PACK")).toBe(false);
  });

  it("isolates project_preview in a fresh blank model context with ZERO personal goal P1 or other-project B1 input", async () => {
    const { deps, modelCalls } = buildBriefFakeDeps({
      userId: "u-me",
      personalGoals: [baseGoal],
      projects: [
        {
          id: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-a2",
                kind: "decision",
                statement: "客户验收改为周四 15:00-16:00，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: {
                  segmentId: "msg-a2",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-a2",
                  excerpt: "验收改为周四 15:00–16:00",
                  locator: null,
                  revoked: false,
                },
              },
            ],
            tasks: [
              {
                id: "task-t1",
                projectId: "proj-xinghe",
                title: "提交验收清单",
                status: "done",
                ownerUserId: "u-me",
                dueAt: null,
              },
            ],
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-shanmu",
          name: "杉木机密项目",
          kind: "workshop",
          status: "active",
          memberRole: "facilitator",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-b1",
                kind: "todo",
                statement: "周四 15:30 杉木访谈秘密排期",
                status: "proposed",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:30:00+08:00",
                eventEndAt: "2027-01-07T16:30:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
            ],
            tasks: [],
            degradedChannels: ["graph"],
          },
        },
      ],
    });

    // 夹带多项目的 project_preview 必须被拒绝
    await expect(
      buildPersonalProjectBrief(deps, {
        orgId: ORG_A,
        userId: "u-me",
        actorKind: "human",
        input: {
          purpose: "project_preview",
          selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
          targetProjectId: "proj-xinghe",
          windowStartAt: "2027-01-05T00:00:00+08:00",
          windowEndAt: "2027-01-12T00:00:00+08:00",
          timezone: "Asia/Shanghai",
          maxProjectsPerCall: 10,
        },
      }),
    ).rejects.toThrowError(KgHumanActionError);

    const preview = await buildPersonalProjectBrief(deps, {
      orgId: ORG_A,
      userId: "u-me",
      actorKind: "human",
      input: {
        purpose: "project_preview",
        selectedProjectIds: ["proj-xinghe"],
        targetProjectId: "proj-xinghe",
        windowStartAt: "2027-01-05T00:00:00+08:00",
        windowEndAt: "2027-01-12T00:00:00+08:00",
        timezone: "Asia/Shanghai",
        maxProjectsPerCall: 10,
      },
    });

    expect(modelCalls).toHaveLength(1);
    const promptSent = modelCalls[0]!.promptPayloadJson;
    // I-PB-2：送入模型的输入包在物理上零包含个人目标 P1 与另一项目杉木 B1
    expect(promptSent).not.toContain("杉木");
    expect(promptSent).not.toContain("15:30");
    expect(promptSent).not.toContain("不要在客户周报里提其他项目");

    expect(preview.citations.every((c) => c.projectId === "proj-xinghe")).toBe(true);
    expect(preview.previewDraftText).toContain("建议");
    const serialized = JSON.stringify(preview);
    expect(serialized).not.toContain("杉木");
    expect(serialized).not.toContain("clm-p1");
    expect(serialized).not.toContain("clm-b1");
  });

  it("does NOT flag date-only dueAt, boundary-adjacent intervals, or other-owner events as conflicts, and degrades gracefully offline when local model is unavailable", async () => {
    const { deps } = buildBriefFakeDeps({
      userId: "u-me",
      personalGoals: [baseGoal],
      modelHook: async () => {
        throw new Error("LOCAL_OLLAMA_UNREACHABLE");
      },
      projects: [
        {
          id: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-a2",
                kind: "decision",
                statement: "星河验收周四 15:00-16:00，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
              {
                // 边界相接 16:00-17:00：endA === startB -> 绝不判冲突
                id: "clm-adjacent",
                kind: "todo",
                statement: "星河周四 16:00-17:00 内部复盘，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T16:00:00+08:00",
                eventEndAt: "2027-01-07T17:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
            ],
            tasks: [],
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-shanmu",
          name: "杉木项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                // 同日仅截止日期无具体时段 -> 进入 unverifiedItems (DATE_ONLY_NO_INTERVAL)，绝不进 timeConflicts
                id: "clm-date-only",
                kind: "todo",
                statement: "周四截止提交杉木访谈提纲，由我负责。",
                status: "proposed",
                ownerUserId: "u-me",
                dueAt: "2027-01-07T23:59:59+08:00",
                eventStartAt: null,
                eventEndAt: null,
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
              {
                // 同事负责的 15:00-16:00 -> 不同负责人不判本人冲突
                id: "clm-colleague",
                kind: "decision",
                statement: "同事李明周四 15:00-16:00 核对杉木问卷。",
                status: "accepted",
                ownerUserId: "u-colleague",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
              {
                // 未指明负责人 -> 进入 unverifiedItems (OWNER_UNSPECIFIED)
                id: "clm-no-owner",
                kind: "todo",
                statement: "周四 15:15-15:45 接待杉木场地物业检查。",
                status: "proposed",
                ownerUserId: null,
                dueAt: null,
                eventStartAt: "2027-01-07T15:15:00+08:00",
                eventEndAt: "2027-01-07T15:45:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
            ],
            tasks: [],
            degradedChannels: ["graph"],
          },
        },
      ],
    });

    const out = await buildPersonalProjectBrief(deps, {
      orgId: ORG_A,
      userId: "u-me",
      actorKind: "human",
      input: {
        purpose: "personal_brief",
        selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
        targetProjectId: null,
        windowStartAt: "2027-01-05T00:00:00+08:00",
        windowEndAt: "2027-01-12T00:00:00+08:00",
        timezone: "Asia/Shanghai",
        maxProjectsPerCall: 10,
      },
    });

    expect(out.timeConflicts).toEqual([]);
    const reasons = out.unverifiedItems.map((u) => u.reason);
    expect(reasons).toContain("DATE_ONLY_NO_INTERVAL");
    expect(reasons).toContain("OWNER_UNSPECIFIED");
    // 严格离线本地模型不可用时零云端回退，诚实标示 LOCAL_MODEL_UNAVAILABLE 并保留结构化结果
    expect(out.inferenceLocation.mode).toBe("local");
    expect(out.inferenceLocation.degradedReason).toBe("LOCAL_MODEL_UNAVAILABLE");
  });
});
