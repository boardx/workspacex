import { describe, expect, it } from "vitest";
import { guard } from "../../src/application/security/permission-filter";
import { KgHumanActionError } from "../../src/application/knowledge-graph/ports";
import {
  comparePersonalProjectEvidence,
  type PersonalProjectEvidenceDeps,
  type ProjectEvidenceSlice,
} from "../../src/application/knowledge-graph/compare-personal-project-evidence";
import { toOrgId } from "../../src/domain/org-id";

const ORG_A = toOrgId("org-alpha");

function buildFakeDeps(options: {
  userId: string;
  orgRole?: "admin" | "lead" | "consultant";
  projects: Array<{
    id: string;
    name: string;
    kind: "workshop" | "general";
    status: "active" | "archived";
    memberRole: "facilitator" | "participant" | "observer" | "owner" | null;
    allowedSources: Array<"chat" | "whiteboard" | "transcript" | "survey" | "interview" | "research"> | null;
    slice: ProjectEvidenceSlice;
  }>;
}): PersonalProjectEvidenceDeps {
  const byId = new Map(options.projects.map((p) => [p.id, p]));

  return {
    ids: { next: () => "dec-pb14" },
    repo: {
      findOrgMembership: async (uid: string, oid: unknown) =>
        uid === options.userId && oid === ORG_A
          ? {
              orgRole: options.orgRole ?? "consultant",
              teamId: null,
            }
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
    } as unknown as PersonalProjectEvidenceDeps["repo"],
    chat: {} as PersonalProjectEvidenceDeps["chat"],
    knowledge: {} as PersonalProjectEvidenceDeps["knowledge"],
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
    projectEvidenceComparison: {
      readProjectSlice: async (_oid, _uid, pid) => {
        const p = byId.get(pid);
        return guard(
          { kind: "project", id: pid },
          p?.slice ?? {
            claims: [],
            objects: [],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        );
      },
    },
  };
}

describe("PB14 comparePersonalProjectEvidence (per-project retrieval, counter-evidence, homonym disambiguation & budget)", () => {
  it("retrieves per project, preserves counter-evidence & dates & direct quote anchors, and disambiguates same-name people across projects", async () => {
    const deps = buildFakeDeps({
      userId: "u-lead",
      projects: [
        {
          id: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            objects: [
              {
                id: "obj-xh-zw",
                kind: "person",
                name: "张伟",
                aliases: ["星河客户接口人"],
              },
            ],
            claims: [
              {
                id: "clm-xh-a2",
                originScope: "project",
                originThreadId: "th-xh-1",
                kind: "decision",
                statement: "张伟确认星河客户验收改到周四 15:00-16:00，由我主持。",
                status: "accepted",
                saidAt: "2026-12-29T09:10:00.000Z",
                createdAt: "2026-12-29T09:12:00.000Z",
                dueAt: "2027-01-01T08:00:00.000Z",
                validFrom: null,
                validUntil: null,
                todoStatus: null,
                derivedFromClaimId: "clm-xh-session-dup",
                aboutObjectIds: ["obj-xh-zw"],
                basis: "张伟确认星河客户验收改到周四15:00-16:00由我主持",
              },
              {
                // 同项目会话原结论已被晋升为 clm-xh-a2，应在项目内按 derived_from 去重不重复出现
                id: "clm-xh-session-dup",
                originScope: "chat_session",
                originThreadId: "th-xh-1",
                kind: "decision",
                statement: "张伟确认星河客户验收改到周四 15:00-16:00，由我主持。",
                status: "accepted",
                saidAt: "2026-12-29T09:10:00.000Z",
                createdAt: "2026-12-29T09:10:30.000Z",
                dueAt: "2027-01-01T08:00:00.000Z",
                validFrom: null,
                validUntil: null,
                todoStatus: null,
                derivedFromClaimId: null,
                aboutObjectIds: ["obj-xh-zw"],
                basis: "张伟确认星河客户验收改到周四15:00-16:00由我主持",
              },
              {
                // 同一实体同一话题的数值冲突/反证结论（未 superseded），即使查询更偏「15:00 验收」也必须成对保留
                id: "clm-xh-counter",
                originScope: "chat_session",
                originThreadId: "th-xh-2",
                kind: "decision",
                statement: "张伟提议星河客户验收推迟到周五 10:00-11:00（尚未拍板）。",
                status: "contested",
                saidAt: "2026-12-30T03:20:00.000Z",
                createdAt: "2026-12-30T03:21:00.000Z",
                dueAt: null,
                validFrom: null,
                validUntil: null,
                todoStatus: null,
                derivedFromClaimId: null,
                aboutObjectIds: ["obj-xh-zw"],
                basis: "张伟提议星河客户验收推迟到周五10:00-11:00",
              },
            ],
            edges: [],
            anchorsByClaimId: {
              "clm-xh-a2": [
                {
                  segmentId: "msg-xh-1",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-xh-1",
                  evidenceId: "ev-xh-1",
                  excerpt: "周二纪要：张伟确认验收改到周四 15:00–16:00，由你主持。",
                  locator: null,
                  revoked: false,
                },
                {
                  segmentId: "msg-xh-contra",
                  stance: "contradicting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-xh-contra",
                  evidenceId: "ev-xh-contra",
                  excerpt: "测试环境联调仍有阻塞，周四下午可能来不及。",
                  locator: null,
                  revoked: false,
                },
                {
                  segmentId: "msg-xh-revoked",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-xh-revoked",
                  evidenceId: "ev-xh-revoked",
                  excerpt: "",
                  locator: null,
                  revoked: true,
                },
              ],
              "clm-xh-counter": [
                {
                  segmentId: "msg-xh-2",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-xh-2",
                  evidenceId: "ev-xh-2",
                  excerpt: "周三补充：张伟问能否推迟到周五 10:00–11:00。",
                  locator: null,
                  revoked: false,
                },
              ],
            },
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
            objects: [
              {
                id: "obj-sm-zw",
                kind: "person",
                name: "张伟",
                aliases: ["杉木外部受访者"],
              },
            ],
            claims: [
              {
                id: "clm-sm-b1",
                originScope: "chat_session",
                originThreadId: "th-sm-1",
                kind: "todo",
                statement: "周四 15:30-16:30 主持杉木外部受访者张伟的用户访谈。",
                status: "proposed",
                saidAt: "2026-12-29T11:00:00.000Z",
                createdAt: "2026-12-29T11:01:00.000Z",
                dueAt: "2027-01-01T08:30:00.000Z",
                validFrom: null,
                validUntil: null,
                todoStatus: "open",
                derivedFromClaimId: null,
                aboutObjectIds: ["obj-sm-zw"],
                basis: "周四15:30-16:30主持杉木外部受访者张伟的用户访谈",
              },
            ],
            edges: [],
            anchorsByClaimId: {
              "clm-sm-b1": [
                {
                  segmentId: "msg-sm-1",
                  stance: "supporting",
                  sourceKind: "chat_message",
                  sourceRef: "msg-sm-1",
                  excerpt: "周四 15:30–16:30 的访谈由你主持，受访者张伟还没确认能否改期。",
                  locator: null,
                  revoked: false,
                },
              ],
            },
            degradedChannels: ["graph"],
          },
        },
      ],
    });

    const out = await comparePersonalProjectEvidence(deps, {
      orgId: ORG_A,
      userId: "u-lead",
      actorKind: "human",
      input: {
        selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
        query: "张伟 周四 15:00",
        maxProjectsPerCall: 10,
      },
    });

    expect(out.coveredProjects.map((p) => p.projectId)).toEqual([
      "proj-xinghe",
      "proj-shanmu",
    ]);
    expect(out.unprocessedProjects).toEqual([]);
    expect(out.truncationNotice).toBeNull();

    // 同名「张伟」绝不跨项目合并：两项目各保一条独立实体，且均标记 hasCrossProjectHomonym = true
    const zhangWeis = out.entities.filter((e) => e.name === "张伟");
    expect(zhangWeis).toHaveLength(2);
    expect(new Set(zhangWeis.map((e) => e.scopedEntityKey)).size).toBe(2);
    expect(zhangWeis.every((e) => e.hasCrossProjectHomonym)).toBe(true);

    // 同项目 derived_from 源会话结论已去重；反证结论 clm-xh-counter 与 clm-xh-a2 成对保留
    const claimIds = out.items.map((i) => i.claimId);
    expect(claimIds).toContain("clm-xh-a2");
    expect(claimIds).toContain("clm-xh-counter");
    expect(claimIds).toContain("clm-sm-b1");
    expect(claimIds).not.toContain("clm-xh-session-dup");

    const xhA2 = out.items.find((i) => i.claimId === "clm-xh-a2")!;
    expect(xhA2.saidAt).toBe("2026-12-29T09:10:00.000Z");
    expect(xhA2.originThreadId).toBe("th-xh-1");
    expect(xhA2.supportingAnchors).toHaveLength(1);
    expect(xhA2.supportingAnchors[0]!.sourceRef).toBe("msg-xh-1");
    // 反证锚点必须保留，已撤回锚点必须剔除
    expect(xhA2.contradictingAnchors).toHaveLength(1);
    expect(xhA2.contradictingAnchors[0]!.sourceRef).toBe("msg-xh-contra");
    expect(xhA2.counterClaimIds).toContain("clm-xh-counter");
    // 星河的结论只关联星河的张伟 scopedEntityKey，不串连杉木的张伟
    expect(xhA2.scopedEntityKeys).toEqual(["proj-xinghe:person:张伟"]);

    const smB1 = out.items.find((i) => i.claimId === "clm-sm-b1")!;
    expect(smB1.scopedEntityKeys).toEqual(["proj-shanmu:person:张伟"]);
  });

  it("reports explicit missing-evidence gaps and unprocessedProjects budget truncation without leaking unauthorized or disabled projects", async () => {
    const deps = buildFakeDeps({
      userId: "u-admin",
      orgRole: "admin",
      projects: [
        {
          id: "proj-1-empty",
          name: "空资料项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            objects: [],
            claims: [],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-2-nomatch",
          name: "无匹配项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            objects: [],
            claims: [
              {
                id: "clm-2-unrelated",
                originScope: "project",
                originThreadId: null,
                kind: "decision",
                statement: "采购预算控制在二十万元以内。",
                status: "accepted",
                saidAt: "2026-12-28T08:00:00.000Z",
                createdAt: "2026-12-28T08:00:00.000Z",
                dueAt: null,
                validFrom: null,
                validUntil: null,
                todoStatus: null,
                derivedFromClaimId: null,
                aboutObjectIds: [],
                basis: "采购预算控制在二十万元以内",
              },
            ],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-3-overbudget",
          name: "超预算项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["chat"],
          slice: {
            objects: [],
            claims: [],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-4-chat-off",
          name: "已关聊天来源项目",
          kind: "general",
          status: "active",
          memberRole: "owner",
          allowedSources: ["whiteboard"], // chat 已关闭 -> 连历史证据一并排除
          slice: {
            objects: [],
            claims: [
              {
                id: "clm-4-historical",
                originScope: "project",
                originThreadId: "th-4",
                kind: "decision",
                statement: "周四验收历史记录不应在关闭来源后返回。",
                status: "accepted",
                saidAt: "2026-12-20T08:00:00.000Z",
                createdAt: "2026-12-20T08:00:00.000Z",
                dueAt: null,
                validFrom: null,
                validUntil: null,
                todoStatus: null,
                derivedFromClaimId: null,
                aboutObjectIds: [],
                basis: "周四验收历史记录不应在关闭来源后返回",
              },
            ],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        },
        {
          id: "proj-5-admin-unjoined-ws",
          name: "未入列机密工作坊",
          kind: "workshop",
          status: "active",
          memberRole: null, // D-18 ADMIN_NOT_SUPERUSER
          allowedSources: ["chat"],
          slice: {
            objects: [],
            claims: [],
            edges: [],
            anchorsByClaimId: {},
            degradedChannels: ["graph"],
          },
        },
      ],
    });

    const out = await comparePersonalProjectEvidence(deps, {
      orgId: ORG_A,
      userId: "u-admin",
      actorKind: "human",
      input: {
        selectedProjectIds: [
          "proj-1-empty",
          "proj-2-nomatch",
          "proj-3-overbudget",
          "proj-4-chat-off",
          "proj-5-admin-unjoined-ws",
          "proj-other-org-or-nonexistent",
        ],
        query: "周四验收安排",
        maxProjectsPerCall: 2,
      },
    });

    // 预算 = 2：只处理前两个合法项目，第三个合法项目进入 unprocessedProjects 并给出截断说明
    expect(out.coveredProjects.map((p) => p.projectId)).toEqual([
      "proj-1-empty",
      "proj-2-nomatch",
    ]);
    expect(out.unprocessedProjects.map((p) => p.projectId)).toEqual([
      "proj-3-overbudget",
    ]);
    expect(out.truncationNotice).toContain("1");

    // 两个无证据/无匹配缺口均被明示
    expect(out.gaps.map((g) => `${g.projectId}:${g.reason}`)).toEqual([
      "proj-1-empty:PROJECT_HAS_NO_EVIDENCE",
      "proj-2-nomatch:NO_MATCH_FOR_QUERY",
    ]);

    // 关闭 chat 来源的可读项目连历史证据一并排除，只记入 excludedScopes
    expect(out.items).toHaveLength(0);
    expect(out.excludedScopes).toEqual([
      {
        projectId: "proj-4-chat-off",
        projectName: "已关聊天来源项目",
        reason: "AI_SOURCE_DISABLED",
      },
    ]);

    // D-18 无内容权工作坊与异组织/不存在项目零出现（零存在性探测）
    const serialized = JSON.stringify(out);
    expect(serialized).not.toContain("proj-5-admin-unjoined-ws");
    expect(serialized).not.toContain("未入列机密工作坊");
    expect(serialized).not.toContain("proj-other-org-or-nonexistent");
  });

  it("rejects non-human agent callers with KG_ACTOR_NOT_HUMAN", async () => {
    const deps = buildFakeDeps({ userId: "u-lead", projects: [] });
    await expect(
      comparePersonalProjectEvidence(deps, {
        orgId: ORG_A,
        userId: "u-lead",
        actorKind: "agent",
        input: { selectedProjectIds: [], maxProjectsPerCall: 5 },
      }),
    ).rejects.toThrowError(KgHumanActionError);
  });
});
