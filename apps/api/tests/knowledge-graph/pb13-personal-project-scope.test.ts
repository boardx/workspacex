import { describe, expect, it } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import { toOrgId } from "../../src/domain/org-id";
import { guard } from "../../src/application/security/permission-filter";
import {
  computePersonalProjectScope,
  planPersonalProjectScopeWrite,
} from "../../src/domain/knowledge-graph/personal-project-scope";
import {
  getPersonalProjectScope,
  setPersonalProjectScope,
} from "../../src/application/knowledge-graph/personal-project-scope";
import { KgHumanActionError } from "../../src/application/knowledge-graph/ports";

describe("PB13 选择本人授权的项目集合（四交集求值、D-18 无内容权剔除与新增再授权）", () => {
  it("契约单源声明 getPersonalProjectScope / setPersonalProjectScope，支持 explicit 与 select_all_current_readable", () => {
    expect(KG.knowledgeGraph.getPersonalProjectScope.path).toBe(
      "/knowledge-graph/personal/project-scope",
    );
    expect(KG.knowledgeGraph.setPersonalProjectScope.path).toBe(
      "/knowledge-graph/personal/project-scope",
    );
    expect(
      KG.SetPersonalProjectScopeInput.safeParse({
        mode: "explicit",
        selectedProjectIds: ["proj-1"],
      }).success,
    ).toBe(true);
    expect(
      KG.SetPersonalProjectScopeInput.safeParse({
        mode: "select_all_current_readable",
      }).success,
    ).toBe(true);
  });

  it("纯领域四交集与新增项目再授权：未决策项目默认不纳入且标需确认，关 chat 来源与归档项目移出检索集合", () => {
    const readable = [
      {
        projectId: "proj-xinghe",
        name: "星河项目",
        kind: "general" as const,
        status: "active" as const,
        chatAiSourceEnabled: true,
      },
      {
        projectId: "proj-shanmu",
        name: "杉木项目",
        kind: "workshop" as const,
        status: "active" as const,
        chatAiSourceEnabled: false,
      },
      {
        projectId: "proj-archived",
        name: "历史归档项目",
        kind: "general" as const,
        status: "archived" as const,
        chatAiSourceEnabled: true,
      },
      {
        projectId: "proj-newborn",
        name: "全选后新建项目",
        kind: "general" as const,
        status: "active" as const,
        chatAiSourceEnabled: true,
      },
    ];

    // 1. 全选当时仅存在星河、杉木、归档三个项目；随后新建了 proj-newborn（无记录）
    const plannedAll = planPersonalProjectScopeWrite(
      { mode: "select_all_current_readable" },
      readable.filter((p) => p.projectId !== "proj-newborn"),
    );
    const savedSelections = new Map(
      plannedAll.map((r) => [
        r.projectId,
        { selected: r.selected, updatedAt: "2026-12-31T05:00:00.000Z" },
      ]),
    );

    const scope = computePersonalProjectScope(readable, savedSelections);
    expect(scope.eligibleProjectIds).toEqual(["proj-xinghe"]);
    expect(scope.excludedByAiSourceProjectIds).toEqual(["proj-shanmu"]);
    // 全选之后新建的 proj-newborn 绝不自动入列，必须显式再授权
    const newborn = scope.projects.find((p) => p.projectId === "proj-newborn")!;
    expect(newborn.selected).toBe(false);
    expect(newborn.needsAuthorizationConfirm).toBe(true);
    expect(newborn.eligibleForRetrieval).toBe(false);

    // 2. 显式提交时夹带异组织 / 不存在 / 无内容读权项目 ID：写入计划只落当前可读项目，零越权回显
    const plannedExplicit = planPersonalProjectScopeWrite(
      {
        mode: "explicit",
        selectedProjectIds: ["proj-newborn", "proj-other-org", "proj-admin-no-content"],
      },
      readable,
    );
    expect(plannedExplicit.filter((p) => p.selected).map((p) => p.projectId)).toEqual([
      "proj-newborn",
    ]);
    expect(
      plannedExplicit.some(
        (p) => p.projectId === "proj-other-org" || p.projectId === "proj-admin-no-content",
      ),
    ).toBe(false);
  });

  it("应用层用例：拒绝 Agent 代调，过滤 D-18 无项目内容读权项目，且经 permission-filter 正门解包 AI 来源设置与个人范围", async () => {
    const orgId = toOrgId("org-alpha");
    const userId = "u-lead";

    const stored = new Map<string, { selected: boolean; updatedAt: string }>();
    const fakeDeps = {
      repo: {
        findOrgMembership: async (_u: string, _o: unknown) => ({
          orgRole: "admin" as const,
          teamId: null,
        }),
        findProjectMembership: async (u: string, projectId: string) =>
          u === userId && (projectId === "proj-xinghe" || projectId === "proj-shanmu")
            ? { projectRole: "facilitator" as const, groupId: null, isHost: true }
            : null,
        findNonWorkshopStanding: async () => null,
        findBindings: async () => new Map(),
      },
      ids: { next: () => "dec-1" },
      chat: {} as never,
      knowledge: {} as never,
      projectList: {
        // 即使某路径把无内容读权的 proj-unreadable 混入候选，authorizeProjectViewer 也会在应用层拦截剔除
        listForActor: async () => [
          {
            id: "proj-xinghe",
            name: "星河项目",
            kind: "workshop" as const,
            status: "active" as const,
            orgStatus: "active" as const,
            updatedAt: null,
            tags: [],
          },
          {
            id: "proj-shanmu",
            name: "杉木项目",
            kind: "workshop" as const,
            status: "active" as const,
            orgStatus: "active" as const,
            updatedAt: null,
            tags: [],
          },
          {
            id: "proj-unreadable",
            name: "他人私有项目",
            kind: "workshop" as const,
            status: "active" as const,
            orgStatus: "active" as const,
            updatedAt: null,
            tags: [],
          },
        ],
      },
      projectAiSettings: {
        find: async (_o: unknown, projectId: string) =>
          guard(
            { kind: "project", id: projectId },
            projectId === "proj-shanmu"
              ? {
                  projectId,
                  allowedSources: ["whiteboard" as const], // 禁用 chat AI 来源
                  updatedAt: "2026-12-31T04:00:00.000Z",
                  updatedBy: userId,
                }
              : null,
          ),
        upsert: async () => ({ kind: "not-found" as const }),
      },
      projectScope: {
        readSelections: async (_o: unknown, u: string) =>
          guard({ kind: "project", id: `personal:${u}` }, new Map(stored)),
        writeSelections: async (
          _o: unknown,
          _u: string,
          entries: readonly { readonly projectId: string; readonly selected: boolean }[],
        ) => {
          const ts = "2026-12-31T05:10:00.000Z";
          for (const e of entries) {
            stored.set(e.projectId, { selected: e.selected, updatedAt: ts });
          }
        },
      },
    };

    // 1. Agent 身份调用必须拒绝（防模型擅自扩大项目授权范围）
    await expect(
      setPersonalProjectScope(fakeDeps as never, {
        orgId,
        userId,
        actorKind: "agent",
        input: { mode: "select_all_current_readable" },
      }),
    ).rejects.toBeInstanceOf(KgHumanActionError);

    // 2. 初始读取：仅可见星河与杉木（他人私有项目零泄露），均未勾选且需确认
    const initial = await getPersonalProjectScope(fakeDeps as never, {
      orgId,
      userId,
      actorKind: "human",
    });
    expect(initial.projects.map((p) => p.projectId)).toEqual(["proj-xinghe", "proj-shanmu"]);
    expect(initial.eligibleProjectIds).toEqual([]);
    expect(initial.projects.every((p) => p.needsAuthorizationConfirm)).toBe(true);

    // 3. 全选当前可读项目：星河进入 eligibleProjectIds，杉木因禁用 chat AI 来源进入 excludedByAiSourceProjectIds，他人项目零出现
    const afterAll = await setPersonalProjectScope(fakeDeps as never, {
      orgId,
      userId,
      actorKind: "human",
      input: { mode: "select_all_current_readable" },
    });
    expect(afterAll.selectedProjectIds).toEqual(["proj-xinghe", "proj-shanmu"]);
    expect(afterAll.eligibleProjectIds).toEqual(["proj-xinghe"]);
    expect(afterAll.excludedByAiSourceProjectIds).toEqual(["proj-shanmu"]);
  });
});
