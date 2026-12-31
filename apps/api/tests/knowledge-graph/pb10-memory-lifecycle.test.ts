import { describe, expect, it, vi } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import {
  forgetPersonalClaim,
  getPersonalMemorySetting,
  setPersonalMemorySetting,
} from "../../src/application/knowledge-graph/personal-memory-lifecycle";
import { getSessionBriefing } from "../../src/application/knowledge-graph/session-briefing";
import { toOrgId } from "../../src/domain/org-id";
import { guard } from "../../src/application/security/permission-filter";

const ORG = toOrgId("org-pb10");

function allowMemberReadDeps() {
  return {
    repo: {
      findOrgMembership: async () => ({ orgRole: "consultant", teamId: null }),
      findBindings: async () => new Map(),
    } as never,
    ids: { next: () => "dec-1" } as never,
    chat: {} as never,
    knowledge: {} as never,
  };
}

describe("PB10 分开暂停记忆、忘掉与重索引防复活生命周期契约及应用层守卫", () => {
  it("契约单源：暴露 getPersonalMemorySetting / setPersonalMemorySetting / forgetPersonalClaim", () => {
    expect(KG.knowledgeGraph.getPersonalMemorySetting.path).toBe("/knowledge-graph/personal/setting");
    expect(KG.knowledgeGraph.setPersonalMemorySetting.path).toBe("/knowledge-graph/personal/setting");
    expect(KG.knowledgeGraph.forgetPersonalClaim.path).toBe("/knowledge-graph/personal/claims/:claimId/forget");

    expect(KG.knowledgeGraph.getPersonalMemorySetting.out.parse({ paused: true })).toEqual({ paused: true });
    expect(KG.knowledgeGraph.setPersonalMemorySetting.in.parse({ paused: false })).toEqual({ paused: false });
    expect(
      KG.knowledgeGraph.forgetPersonalClaim.out.parse({
        claimId: "clm-p-1",
        revokedSourceClaimIds: ["clm-s-1"],
        revokedSharedProjectIds: ["proj-xinghe"],
      }),
    ).toEqual({
      claimId: "clm-p-1",
      revokedSourceClaimIds: ["clm-s-1"],
      revokedSharedProjectIds: ["proj-xinghe"],
    });
  });

  it("暂停个人记忆开关：仅限人类本人读写；暂停期间开场简报零读取个人记忆源，恢复后恢复读取", async () => {
    let pausedState = false;
    const sourcesSpy = vi.fn(async () =>
      guard({ kind: "project" as const, id: "personal:u-me" }, {
        personal: [
          {
            id: "clm-p-goal",
            kind: "goal" as const,
            statement: "我的目标是本季度优先保住客户验收",
            triState: "confirmed" as const,
            saidAt: "2026-12-31T01:00:00.000Z",
            createdAt: "2026-12-31T01:00:00.000Z",
            threadId: "thr-1",
          },
        ],
        threadTodos: [],
        cards: [],
        goalOf: new Map(),
      }),
    );

    const lifecyclePort = {
      getPaused: vi.fn(async () => pausedState),
      setPaused: vi.fn(async (_org, _user, next: boolean) => {
        pausedState = next;
        return pausedState;
      }),
      forget: vi.fn(),
    };

    const readDeps = allowMemberReadDeps();

    // 非人类身份拒绝切换暂停开关
    await expect(
      setPersonalMemorySetting(
        { ...readDeps, lifecycle: lifecyclePort },
        { orgId: ORG, userId: "u-me", actorKind: "agent", paused: true },
      ),
    ).rejects.toMatchObject({ code: "KG_ACTOR_NOT_HUMAN" });

    // 本人开启暂停
    const pausedRes = await setPersonalMemorySetting(
      { ...readDeps, lifecycle: lifecyclePort },
      { orgId: ORG, userId: "u-me", actorKind: "human", paused: true },
    );
    expect(pausedRes).toEqual({ paused: true });
    expect(
      await getPersonalMemorySetting({ ...readDeps, lifecycle: lifecyclePort }, { orgId: ORG, userId: "u-me" }),
    ).toEqual({ paused: true });

    // 暂停期间开场简报零读取 sources()
    const briefingWhilePaused = await getSessionBriefing(
      {
        ...readDeps,
        lifecycle: lifecyclePort,
        briefing: {
          dismissed: async () => false,
          sources: sourcesSpy,
          setDismissed: vi.fn(),
          recordEvent: vi.fn(),
        },
      },
      { orgId: ORG, userId: "u-me" },
    );
    expect(briefingWhilePaused).toEqual({ dismissed: false, items: [] });
    expect(sourcesSpy).not.toHaveBeenCalled();

    // 恢复开启后正常读取简报
    await setPersonalMemorySetting(
      { ...readDeps, lifecycle: lifecyclePort },
      { orgId: ORG, userId: "u-me", actorKind: "human", paused: false },
    );
    const briefingResumed = await getSessionBriefing(
      {
        ...readDeps,
        lifecycle: lifecyclePort,
        briefing: {
          dismissed: async () => false,
          sources: sourcesSpy,
          setDismissed: vi.fn(),
          recordEvent: vi.fn(),
        },
      },
      { orgId: ORG, userId: "u-me" },
    );
    expect(sourcesSpy).toHaveBeenCalledTimes(1);
    expect(briefingResumed.items.length).toBeGreaterThan(0);
  });

  it("直接忘掉个人记忆：支持无来源手动条目，返回受影响的私聊来源与项目共享副本列表，拒绝非人类调用", async () => {
    const readDeps = allowMemberReadDeps();
    const lifecyclePort = {
      getPaused: vi.fn(async () => false),
      setPaused: vi.fn(async () => false),
      forget: vi.fn(async (_org, _user, input: { actionId: string; claimId: string }) => ({
        claimId: input.claimId,
        revokedSourceClaimIds: [],
        revokedSharedProjectIds: ["proj-xinghe"],
      })),
    };

    await expect(
      forgetPersonalClaim(
        { ...readDeps, lifecycle: lifecyclePort, newId: () => "act-f-1" },
        { orgId: ORG, userId: "u-me", actorKind: "agent", claimId: "clm-manual-1" },
      ),
    ).rejects.toMatchObject({ code: "KG_ACTOR_NOT_HUMAN" });

    const out = await forgetPersonalClaim(
      { ...readDeps, lifecycle: lifecyclePort, newId: () => "act-f-2" },
      { orgId: ORG, userId: "u-me", actorKind: "human", claimId: "clm-manual-1" },
    );
    expect(out).toEqual({
      claimId: "clm-manual-1",
      revokedSourceClaimIds: [],
      revokedSharedProjectIds: ["proj-xinghe"],
    });
    expect(lifecyclePort.forget).toHaveBeenCalledWith(ORG, "u-me", {
      actionId: "act-f-2",
      claimId: "clm-manual-1",
    });
  });
});
