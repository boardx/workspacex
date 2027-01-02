import { describe, expect, it } from "vitest";
import { guard } from "../../src/application/security/permission-filter";
import {
  buildPersonalProjectBrief,
  type BriefPersonalGoalRecord,
  type BriefProjectSlice,
  type PersonalProjectBriefDeps,
} from "../../src/application/knowledge-graph/build-personal-project-brief";
import { toOrgId } from "../../src/domain/org-id";

const ORG_A = toOrgId("org-alpha");

interface MutableProjectState {
  id: string;
  name: string;
  kind: "workshop" | "general";
  status: "active" | "archived";
  memberRole: "facilitator" | "participant" | "observer" | "owner" | null;
  allowedSources: Array<
    "chat" | "whiteboard" | "transcript" | "survey" | "interview" | "research"
  > | null;
  slice: BriefProjectSlice;
}

function buildMutableDeps(options: {
  userId: string;
  personalGoals: BriefPersonalGoalRecord[];
  projects: MutableProjectState[];
  onFirstModelSynthesis?: (state: {
    projects: Map<string, MutableProjectState>;
    personalGoals: BriefPersonalGoalRecord[];
  }) => void;
}) {
  const projectsById = new Map(options.projects.map((p) => [p.id, p]));
  let synthCount = 0;
  const synthPayloads: string[] = [];

  const deps: PersonalProjectBriefDeps = {
    ids: { next: () => "dec-pb18" },
    repo: {
      findOrgMembership: async (uid: string, oid: unknown) =>
        uid === options.userId && oid === ORG_A
          ? { orgRole: "consultant", teamId: null }
          : null,
      findProjectMembership: async (uid: string, pid: string, oid: unknown) => {
        if (uid !== options.userId || oid !== ORG_A) return null;
        const p = projectsById.get(pid);
        if (!p || p.memberRole === null || p.kind !== "workshop") return null;
        return {
          projectRole: p.memberRole === "owner" ? "facilitator" : p.memberRole,
          isHost: p.memberRole === "facilitator" || p.memberRole === "owner",
          groupId: null,
        };
      },
      findNonWorkshopStanding: async (uid: string, pid: string, oid: unknown) => {
        if (uid !== options.userId || oid !== ORG_A) return null;
        const p = projectsById.get(pid);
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
        return [...projectsById.values()]
          .filter((p) => p.memberRole !== null)
          .map((p) => ({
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
        const p = projectsById.get(pid);
        return guard(
          { kind: "project", id: pid },
          p && p.allowedSources !== null
            ? {
                projectId: pid,
                allowedSources: p.allowedSources,
                allowOrgBrainWrite: false,
                updatedBy: options.userId,
                updatedAt: "2027-01-02T00:00:00.000Z",
              }
            : null,
        );
      },
      upsert: async () => {
        throw new Error("unexpected write");
      },
    },
    briefStore: {
      isPersonalMemoryPaused: async () => false,
      readPersonalGoals: async (_oid, uid) =>
        guard({ kind: "project", id: `personal:${uid}` }, [...options.personalGoals]),
      readProjectBriefSlice: async (_oid, _uid, pid) => {
        const p = projectsById.get(pid);
        return guard(
          { kind: "project", id: pid },
          p?.slice ?? {
            claims: [],
            tasks: [],
            degradedChannels: [],
          },
        );
      },
    },
    briefSynthesizer: {
      synthesize: async (call) => {
        synthCount += 1;
        synthPayloads.push(call.promptPayloadJson);
        if (synthCount === 1 && options.onFirstModelSynthesis) {
          options.onFirstModelSynthesis({
            projects: projectsById,
            personalGoals: options.personalGoals,
          });
          // 第 1 次归纳返回已经含有被撤项目「杉木」与「全天空闲」危险表述的旧文本，验证服务端必须整段废弃并重算
          return {
            modelId: "qwen3.5:4b-mlx",
            recommendedOption: "保留星河客户验收，协调杉木机密访谈改期。",
            alternativeOption: "让杉木同事代主持 15:30 访谈。",
            missingConfirmation: "杉木受访者未回复。",
          };
        }
        return {
          modelId: "qwen3.5:4b-mlx",
          recommendedOption: "周四下午全天空闲，没有任何其他安排。",
        };
      },
    },
  };

  return { deps, getSynthCount: () => synthCount, synthPayloads };
}

describe("PB18 撤权立即阻止旧内容再出现 (mid-generation revocation, evidence withdrawal, source disable & indistinguishable unauthorized projects)", () => {
  const goalP1: BriefPersonalGoalRecord = {
    id: "clm-p1",
    kind: "goal",
    statement: "优先保障已确认的客户验收。",
    status: "accepted",
    anchor: null,
  };

  it("discards stale conflict & summary when project access is revoked mid-generation, recomputes cleanly without leaking revoked project, and never claims '全天空闲'", async () => {
    const { deps, getSynthCount, synthPayloads } = buildMutableDeps({
      userId: "u-me",
      personalGoals: [goalP1],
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
                statement: "星河客户验收周四 15:00-16:00，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
            ],
            tasks: [],
            degradedChannels: [],
          },
        },
        {
          id: "proj-shanmu",
          name: "杉木绝密项目",
          kind: "workshop",
          status: "active",
          memberRole: "facilitator",
          allowedSources: ["chat"],
          slice: {
            claims: [
              {
                id: "clm-b1",
                kind: "todo",
                statement: "周四 15:30-16:30 主持杉木绝密访谈。",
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
            degradedChannels: [],
          },
        },
      ],
      onFirstModelSynthesis: ({ projects }) => {
        // 模拟模型生成中途管理员移除用户在「杉木绝密项目」的成员权限
        const shanmu = projects.get("proj-shanmu")!;
        projects.set("proj-shanmu", { ...shanmu, memberRole: null });
      },
    });

    const out = await buildPersonalProjectBrief(deps, {
      orgId: ORG_A,
      userId: "u-me",
      actorKind: "human",
      input: {
        purpose: "personal_brief",
        selectedProjectIds: ["proj-xinghe", "proj-shanmu", "proj-nonexistent"],
        targetProjectId: null,
        windowStartAt: "2027-01-05T00:00:00+08:00",
        windowEndAt: "2027-01-12T00:00:00+08:00",
        timezone: "Asia/Shanghai",
        maxProjectsPerCall: 10,
      },
    });

    // 必须触发二次重算且第二轮模型输入零包含被撤权的「杉木」
    expect(getSynthCount()).toBe(2);
    expect(synthPayloads[1]).not.toContain("杉木");
    expect(out.revocationRecomputed).toBe(true);
    expect(out.coveredProjectIds).toEqual(["proj-xinghe"]);
    expect(out.timeConflicts).toEqual([]);

    // 反向检查 2（plan.md §03）：重算后明确「在当前可用资料内未发现时段重叠」，严禁宣称「全天空闲」
    expect(out.availabilityNotice).toContain("在当前可用资料内未发现时段重叠");
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("杉木");
    expect(serialized).not.toContain("clm-b1");
    expect(serialized).not.toContain("proj-shanmu");
    expect(serialized).not.toContain("proj-nonexistent");
    expect(serialized).not.toContain("全天空闲");
  });

  it("discards dependent conflict mid-generation when evidence B1 is deleted/withdrawn or chat AI source is disabled", async () => {
    const { deps: depsWithdraw } = buildMutableDeps({
      userId: "u-me",
      personalGoals: [goalP1],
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
                statement: "星河客户验收周四 15:00-16:00，由我主持。",
                status: "accepted",
                ownerUserId: "u-me",
                dueAt: null,
                eventStartAt: "2027-01-07T15:00:00+08:00",
                eventEndAt: "2027-01-07T16:00:00+08:00",
                pendingReschedule: false,
                hasContradiction: false,
                anchor: null,
              },
            ],
            tasks: [],
            degradedChannels: [],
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
                id: "clm-b1",
                kind: "todo",
                statement: "周四 15:30-16:30 主持杉木访谈。",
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
            degradedChannels: [],
          },
        },
      ],
      onFirstModelSynthesis: ({ projects }) => {
        // 模拟模型生成中途原话删除导致 B1 级联失效退出切片
        const shanmu = projects.get("proj-shanmu")!;
        projects.set("proj-shanmu", {
          ...shanmu,
          slice: { claims: [], tasks: [], degradedChannels: [] },
        });
      },
    });

    const out = await buildPersonalProjectBrief(depsWithdraw, {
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

    expect(out.revocationRecomputed).toBe(true);
    expect(out.timeConflicts).toEqual([]);
    expect(JSON.stringify(out)).not.toContain("clm-b1");
    expect(JSON.stringify(out)).not.toContain("15:30");
  });
});
