import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { knowledgeGraph } from "@repo/contracts/chat-knowledge-graph";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

const activeSession = vi.hoisted(() => ({ orgId: "org-local-1", userId: "u-me" }));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: {
      currentOrgId: activeSession.orgId,
      userId: activeSession.userId,
      sessionToken: "tok-local",
    },
    identity: {
      org: { id: activeSession.orgId, name: "我的本地工作区", avatarUrl: null },
      orgRole: "admin",
    },
  }),
  useOptionalSession: () => ({
    session: {
      currentOrgId: activeSession.orgId,
      userId: activeSession.userId,
      sessionToken: "tok-local",
    },
    identity: {
      org: { id: activeSession.orgId, name: "我的本地工作区", avatarUrl: null },
      orgRole: "admin",
    },
  }),
}));

vi.mock("@/components/brain/about-me", () => ({ AboutMe: () => null }));
vi.mock("@/components/brain/personal-memory", () => ({ PersonalMemory: () => null }));
vi.mock("@/components/brain/consolidation-history", () => ({ ConsolidationHistory: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

import { BrainScreen } from "@/components/brain/brain-screen";
import { WeeklyBriefCard } from "@/components/brain/weekly-brief-card";
import { HomeView } from "@/components/home/home-screen";
import type { HomeConfig } from "@/lib/live-home-config";

const emptyPersonal = knowledgeGraph.getPersonalKnowledge.out.parse({
  scope: { kind: "personal", id: "u-me" },
  revision: 0,
  claims: [],
  objects: [],
  edges: [],
  replaced: [],
});

const emptyOverview = knowledgeGraph.getBrainOverview.out.parse({
  threads: [],
  personalOrigins: [],
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderZh(ui: React.ReactElement) {
  return render(<I18nProvider initialLocale="zh-CN">{ui}</I18nProvider>);
}

beforeEach(() => {
  activeSession.orgId = "org-local-1";
  activeSession.userId = "u-me";
  window.localStorage.clear();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-local");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PB17 在大脑页打开周会准备卡 (/home -> /brain?tab=my-projects)", () => {
  it("在 /home 顶栏渲染「准备周会」快捷入口直达 /brain?tab=my-projects", () => {
    const homeCfg: HomeConfig = {
      orgId: "org-local-1",
      updatedAt: "2027-01-02T00:00:00.000Z",
      updatedBy: null,
      title: "本地工作区",
      tagline: null,
      bannerHeadline: "欢迎回来",
      bannerTagline: "开始工作",
      bannerPreset: "ocean",
      bannerColor: null,
      bannerImageUrl: null,
      themeColors: null,
      quickActions: [],
      recommendedAgents: [],
      recommendedCapabilities: [],
      sections: { recentWork: false, currentTasks: false },
    };
    renderZh(
      <HomeView
        config={homeCfg}
        orgId="org-local-1"
        displayName="沈工"
      />,
    );

    const entry = screen.getByTestId("home-prepare-weekly-btn");
    expect(entry.getAttribute("href")).toBe("/brain?tab=my-projects&brief=1");
    expect(entry.textContent).toContain("准备周会");
  });

  it("在 /brain 我的项目展示范围选择、常驻检索通道与遗漏条、最多三项行动、折叠已完成任务、证据原话抽屉与单项目可分享预览", async () => {
    const briefCalls: Array<Record<string, unknown>> = [];

    const scopePayload = {
      projects: [
        {
          projectId: "proj-xinghe",
          name: "星河项目",
          kind: "general",
          status: "active",
          selected: true,
          needsAuthorizationConfirm: false,
          chatAiSourceEnabled: true,
          eligibleForRetrieval: true,
        },
        {
          projectId: "proj-shanmu",
          name: "杉木项目",
          kind: "workshop",
          status: "active",
          selected: true,
          needsAuthorizationConfirm: false,
          chatAiSourceEnabled: true,
          eligibleForRetrieval: true,
        },
        {
          projectId: "proj-new",
          name: "新立项白桦",
          kind: "general",
          status: "active",
          selected: false,
          needsAuthorizationConfirm: true,
          chatAiSourceEnabled: true,
          eligibleForRetrieval: false,
        },
      ],
      selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
      eligibleProjectIds: ["proj-xinghe", "proj-shanmu"],
      excludedByAiSourceProjectIds: [],
      updatedAt: "2027-01-02T10:00:00.000Z",
    };

    const personalBriefPayload = {
      purpose: "personal_brief",
      targetProjectId: null,
      dataAsOf: "2027-01-02T11:00:00+08:00",
      inferenceLocation: {
        mode: "local",
        modelId: "qwen3.5:4b-mlx",
        degradedReason: null,
      },
      coveredProjectIds: ["proj-xinghe", "proj-shanmu"],
      unprocessedProjectIds: ["proj-overflow"],
      excludedScopes: [
        { scopeLabel: "我的长期记忆", reason: "MEMORY_PAUSED" },
      ],
      degradedChannels: ["vector", "graph"],
      omissions: [
        {
          ref: "unprocessed:1",
          reason: "budget",
          compliance: false,
          explain: "还有 1 个已选授权项目超出单次预算未纳入比较，不能视为没有其他冲突。",
        },
      ],
      topActions: [
        {
          rank: 1,
          category: "verified_conflict",
          summary: "时段重叠 30 分钟（15:30–16:00）：优先保留星河客户验收，协调杉木访谈改期。",
          isSuggestion: true,
          citationRefCodes: ["A2", "B1", "P1"],
        },
        {
          rank: 2,
          category: "needs_verification",
          summary: "杉木项目事项（B2）仅有周四截止时间，请核实具体时段。",
          isSuggestion: true,
          citationRefCodes: ["B2"],
        },
      ],
      timeConflicts: [
        {
          overlapStartAt: "2027-01-07T15:30:00+08:00",
          overlapEndAt: "2027-01-07T16:00:00+08:00",
          overlapMinutes: 30,
          ownerUserId: "u-me",
          leftRefCode: "A2",
          rightRefCode: "B1",
          goalRefCode: "P1",
          recommendedOption: "保留星河客户验收，询问杉木受访者能否改期。",
          alternativeOption: "协调杉木项目同事代为主持访谈。",
          missingConfirmation: "杉木受访者尚未确认能否改期。",
        },
      ],
      unverifiedItems: [
        {
          refCode: "B2",
          reason: "DATE_ONLY_NO_INTERVAL",
          promptToVerify: "杉木项目事项（B2）仅有周四截止时间，请核实具体时段。",
        },
      ],
      completedTasks: [
        {
          refCode: "T1",
          taskId: "task-t1",
          projectId: "proj-xinghe",
          title: "提交验收清单",
        },
      ],
      previewDraftText: null,
      citations: [
        {
          refCode: "P1",
          kind: "claim",
          id: "clm-p1",
          projectId: null,
          projectName: null,
          statement: "本季度先保证已约定的客户验收。",
          triState: "confirmed",
          claimKind: "goal",
          anchor: null,
        },
        {
          refCode: "A2",
          kind: "claim",
          id: "clm-a2",
          projectId: "proj-xinghe",
          projectName: "星河项目",
          statement: "星河验收改到周四 15:00–16:00，由我主持。",
          triState: "confirmed",
          claimKind: "decision",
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
        {
          refCode: "B1",
          kind: "claim",
          id: "clm-b1",
          projectId: "proj-shanmu",
          projectName: "杉木项目",
          statement: "周四 15:30–16:30 主持杉木访谈。",
          triState: "pending",
          claimKind: "todo",
          anchor: null,
        },
        {
          refCode: "B2",
          kind: "claim",
          id: "clm-b2",
          projectId: "proj-shanmu",
          projectName: "杉木项目",
          statement: "周四截止提交杉木访谈提纲。",
          triState: "pending",
          claimKind: "todo",
          anchor: null,
        },
        {
          refCode: "T1",
          kind: "board_task",
          id: "task-t1",
          projectId: "proj-xinghe",
          projectName: "星河项目",
          statement: "提交验收清单（状态：done）",
          triState: null,
          claimKind: null,
          anchor: null,
        },
      ],
    };

    const previewBriefPayload = {
      purpose: "project_preview",
      targetProjectId: "proj-xinghe",
      dataAsOf: "2027-01-02T11:02:00+08:00",
      inferenceLocation: {
        mode: "local",
        modelId: "qwen3.5:4b-mlx",
        degradedReason: null,
      },
      coveredProjectIds: ["proj-xinghe"],
      unprocessedProjectIds: [],
      excludedScopes: [],
      degradedChannels: [],
      omissions: [],
      topActions: [
        {
          rank: 1,
          category: "due_commitment",
          summary: "「星河项目」有效事项：星河验收改到周四 15:00–16:00，由我主持。",
          isSuggestion: false,
          citationRefCodes: ["A2"],
        },
      ],
      timeConflicts: [],
      unverifiedItems: [],
      completedTasks: [
        {
          refCode: "T1",
          taskId: "task-t1",
          projectId: "proj-xinghe",
          title: "提交验收清单",
        },
      ],
      previewDraftText: "客户验收改为周四 15:00–16:00，验收清单已提交。会上请确认验收结论由谁记录（建议）。",
      citations: [
        {
          refCode: "A2",
          kind: "claim",
          id: "clm-a2",
          projectId: "proj-xinghe",
          projectName: "星河项目",
          statement: "星河验收改到周四 15:00–16:00，由我主持。",
          triState: "confirmed",
          claimKind: "decision",
          anchor: null,
        },
      ],
    };

    const claimSourcePayload = {
      claim: {
        id: "clm-a2",
        scope: { kind: "chat_session", id: "th-xinghe" },
        kind: "decision",
        statement: "星河验收改到周四 15:00–16:00，由我主持。",
        status: "accepted",
        triState: "confirmed",
        confidence: 0.95,
        createdBy: "human",
        reviewedBy: "u-me",
        supersedesClaimId: null,
        derivedFromClaimId: null,
        aboutObjectIds: [],
        supportingCount: 1,
        contradictingCount: 0,
        createdAt: "2027-01-01T09:00:00.000Z",
        validUntil: null,
        validFrom: null,
        expired: false,
        todoStatus: null,
        dueAt: null,
      },
      evidence: [
        {
          segmentId: "msg-a2",
          stance: "supporting",
          sourceKind: "chat_message",
          sourceRef: "msg-a2",
          excerpt: "周二客户确认：改到周四 15:00–16:00，由你主持。",
          locator: null,
          revoked: false,
        },
      ],
      provenance: [
        {
          at: "2027-01-01T09:00:00.000Z",
          actor: { kind: "human", id: "u-me" },
          action: "confirmClaim",
          pipelineVersion: "pb17-test@1",
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/knowledge-graph/personal")) return jsonResponse(emptyPersonal);
        if (url.endsWith("/knowledge-graph/me/overview")) return jsonResponse(emptyOverview);
        if (url.includes("/knowledge-graph/personal/project-scope")) return jsonResponse(scopePayload);
        if (url.includes("/knowledge-graph/personal/project-brief")) {
          const parsed = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
          briefCalls.push(parsed);
          return jsonResponse(
            parsed.purpose === "project_preview" ? previewBriefPayload : personalBriefPayload,
          );
        }
        if (url.includes("/knowledge-graph/claims/clm-a2/sources")) {
          return jsonResponse(claimSourcePayload);
        }
        if (url.includes("/projects")) {
          return jsonResponse([]);
        }
        return jsonResponse({ items: [] });
      }),
    );

    renderZh(<BrainScreen initialTab="my-projects" openWeeklyBrief />);

    const selector = await screen.findByTestId("brief-scope-selector");
    expect(selector.textContent).toContain("星河项目");
    expect(selector.textContent).toContain("新立项白桦");
    expect(within(selector).getByTestId("brief-reauth-badge").textContent).toContain("需确认纳入");
    const inferenceBadge = await screen.findByTestId("brief-inference-location");
    expect(inferenceBadge.textContent).toContain("qwen3.5:4b-mlx");
    expect(screen.getByTestId("brief-memory-paused-badge").textContent).toContain("记忆已暂停");

    // 检索通道与遗漏状态条（收起态亦常驻可见）
    const channelBar = screen.getByTestId("brief-channel-status");
    expect(channelBar.textContent).toContain("向量检索未就绪");
    expect(channelBar.textContent).toContain("图检索不可用");
    expect(channelBar.textContent).toContain("还有 1 个已选项目未纳入本次比较");

    // 最多 3 项优先行动且已完成任务 T1 折叠在 brief-completed-tasks 不混入催办
    const topActions = screen.getByTestId("brief-top-actions");
    expect(topActions.textContent).toContain("时段重叠 30 分钟");
    expect(topActions.textContent).not.toContain("提交验收清单");

    const completedSection = screen.getByTestId("brief-completed-tasks");
    expect(completedSection.textContent).toContain("提交验收清单");

    // 点击角标 [A2] 打开来源原话抽屉
    fireEvent.click(within(topActions).getAllByTestId("brief-citation-A2")[0]!);
    await waitFor(() => {
      expect(document.body.textContent).toContain("周二客户确认：改到周四 15:00–16:00，由你主持。");
    });

    // 收起卡片正文后，brief-channel-status 依然常驻可见（GAP-PB04-05）
    fireEvent.click(screen.getByTestId("brief-collapse-toggle"));
    expect(screen.getByTestId("brief-channel-status")).toBeTruthy();
    fireEvent.click(screen.getByTestId("brief-collapse-toggle"));

    // 切换到单项目「星河项目」可分享预览：独立请求、零杉木泄露、预览不会自动发送
    fireEvent.click(screen.getByTestId("brief-mode-project-preview"));
    await waitFor(() => {
      expect(screen.getByTestId("brief-preview-lock-banner").textContent).toContain(
        "仅使用「星河项目」项目成员共同可见资料生成 · 预览不会自动发送",
      );
    });
    const draftEl = screen.getByTestId("brief-preview-draft");
    expect(draftEl.textContent).toContain("建议");
    expect(draftEl.textContent).not.toContain("杉木");
    expect(screen.getByTestId("brief-copy-preview-btn")).toBeTruthy();
    expect(
      briefCalls.some(
        (c) =>
          c.purpose === "project_preview" &&
          c.targetProjectId === "proj-xinghe" &&
          Array.isArray(c.selectedProjectIds) &&
          c.selectedProjectIds.length === 1,
      ),
    ).toBe(true);
  });

  it("切换组织时立即清空上一组织的周会准备卡与预览缓存 (I-PB-1)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/knowledge-graph/personal/project-scope")) {
          if (activeSession.orgId === "org-local-1") {
            return jsonResponse({
              projects: [
                {
                  projectId: "proj-org1",
                  name: "甲组织机密项目",
                  kind: "general",
                  status: "active",
                  selected: true,
                  needsAuthorizationConfirm: false,
                  chatAiSourceEnabled: true,
                  eligibleForRetrieval: true,
                },
              ],
              selectedProjectIds: ["proj-org1"],
              eligibleProjectIds: ["proj-org1"],
              excludedByAiSourceProjectIds: [],
              updatedAt: null,
            });
          }
          return jsonResponse({
            projects: [],
            selectedProjectIds: [],
            eligibleProjectIds: [],
            excludedByAiSourceProjectIds: [],
            updatedAt: null,
          });
        }
        if (url.includes("/knowledge-graph/personal/project-brief")) {
          return jsonResponse({
            purpose: "personal_brief",
            targetProjectId: null,
            dataAsOf: "2027-01-02T11:00:00+08:00",
            inferenceLocation: { mode: "local", modelId: "qwen3.5:4b-mlx", degradedReason: null },
            coveredProjectIds: ["proj-org1"],
            unprocessedProjectIds: [],
            excludedScopes: [],
            degradedChannels: [],
            omissions: [],
            topActions: [
              {
                rank: 1,
                category: "due_commitment",
                summary: "甲组织私有冲突摘要",
                isSuggestion: false,
                citationRefCodes: ["A1"],
              },
            ],
            timeConflicts: [],
            unverifiedItems: [],
            completedTasks: [],
            previewDraftText: null,
            citations: [
              {
                refCode: "A1",
                kind: "claim",
                id: "clm-org1",
                projectId: "proj-org1",
                projectName: "甲组织机密项目",
                statement: "甲组织私有冲突摘要",
                triState: "confirmed",
                claimKind: "decision",
                anchor: null,
              },
            ],
          });
        }
        return jsonResponse({ items: [] });
      }),
    );

    const { rerender } = renderZh(<WeeklyBriefCard orgId="org-local-1" />);
    await waitFor(() => {
      expect(screen.getByTestId("brief-top-actions").textContent).toContain("甲组织私有冲突摘要");
    });

    activeSession.orgId = "org-local-2";
    rerender(
      <I18nProvider initialLocale="zh-CN">
        <WeeklyBriefCard orgId="org-local-2" />
      </I18nProvider>,
    );

    await waitFor(() => {
      expect(document.body.textContent).not.toContain("甲组织私有冲突摘要");
      expect(document.body.textContent).not.toContain("甲组织机密项目");
    });
  });
});
