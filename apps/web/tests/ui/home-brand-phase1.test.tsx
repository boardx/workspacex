/**
 * 组织首页品牌升级第一阶段（Refs #8867 / #8871，ANTIGRAVITY-HANDOFF.md §2–§4）：
 *   · 首屏主卡选取：仅在 recentWork 开启且存在进行中（active）研究时取最近更新的一项，链到真实阶段路由；
 *   · 无数据与失败回退：未加载完先给骨架加载态；无进行中研究 / 接口失败 / 后台 orgId=null 预览时回退至首个启用快捷入口；全关则不渲染空按钮；
 *   · 板块开关与隐私边界：关闭 recentWork 后首屏绝不泄露研究内容；关闭 currentTasks 后主内容铺满无空栏；
 *   · 当前任务来源项目与非工作坊成员体验：保留来源项目名与空态，非工作坊成员仍可看到自己的通用项目；
 *   · 交汇装饰图形（crossing.svg）：仅在默认浅暖背景留白处显示且对读屏隐藏，上传横幅图/自定义色/深色预设自动隐藏，横幅加载失败时回退；
 *   · 主题优先级与同屏错误降级：无自定义主题走 action 玫粉，自定义主题由 homeThemeStyle 局部映射，同屏报错时退回深墨 primary；
 *   · 切换组织不残留上个组织的首页数据。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { homeConfig } from "@repo/contracts";
import { I18nProvider } from "@/lib/i18n/provider";
import type { HomeConfig } from "@/lib/live-home-config";
import type { HomeProject, HomeResearch, HomeTasks, Load } from "@/components/home/use-home-work";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  getHomeConfig: vi.fn(),
  startChatWithSkill: vi.fn(),
  authedSrc: { current: null as string | null },
  session: {
    current: {
      identity: {
        org: { id: "org-1", name: "星河创新工作室", avatarUrl: null },
        orgRole: "consultant",
        displayName: "李明",
      },
    } as {
      identity: {
        org: { id: string; name: string; avatarUrl: string | null };
        orgRole: string;
        displayName: string | null;
      } | null;
    },
  },
  work: {
    current: {
      threads: { status: "ready", items: [] } as Load<never[]>,
      projects: { status: "ready", items: [] } as Load<HomeProject[]>,
      research: { status: "ready", items: [] } as Load<HomeResearch[]>,
      interviews: { status: "ready", items: [] } as Load<never[]>,
      surveys: { status: "ready", items: [] } as Load<never[]>,
    },
  },
  tasks: {
    current: { status: "ready", items: null } as Load<HomeTasks | null>,
  },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => mocks.session.current,
  useOptionalSession: () => mocks.session.current,
}));
vi.mock("@/components/shell/org-menu", () => ({ useOrgAvatarUrl: () => null }));
vi.mock("@/components/feedback/feedback-provider", () => ({ useOptionalFeedback: () => null }));
vi.mock("@/lib/use-authed-image-src", () => ({
  useAuthedImageSrc: (url: string | null) => ({ src: url ? mocks.authedSrc.current : null, failed: url !== null && mocks.authedSrc.current === null }),
}));
vi.mock("@/lib/live-home-config", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-home-config")>()),
  getHomeConfig: mocks.getHomeConfig,
}));
vi.mock("@/lib/start-chat-with-skill", () => ({ startChatWithSkill: mocks.startChatWithSkill }));
vi.mock("@/components/home/use-home-work", () => ({
  useHomeWork: () => mocks.work.current,
  useHomeTasks: () => mocks.tasks.current,
}));

import { HomeScreen, HomeView } from "@/components/home/home-screen";

function buildConfig(overrides: Partial<HomeConfig> = {}): HomeConfig {
  return {
    orgId: "org-1",
    title: "星河创新工作室",
    tagline: "产品与体验研究团队",
    bannerHeadline: "把分散的工作变成可复用的成果",
    bannerTagline: "在同一个工作面上推进研究、设计与团队决策。",
    themeColors: null,
    bannerPreset: "ocean",
    bannerColor: null,
    bannerImageUrl: null,
    quickActions: [
      { key: "research", enabled: true, order: 2 },
      { key: "projects", enabled: true, order: 1 },
      { key: "chat", enabled: false, order: 0 },
    ],
    recommendedCapabilities: [],
    recommendedAgents: [],
    sections: { recentWork: true, currentTasks: true },
    updatedAt: "2026-12-30T00:00:00.000Z",
    updatedBy: "u-admin",
    ...overrides,
  };
}

beforeEach(() => {
  mocks.push.mockReset();
  mocks.getHomeConfig.mockReset();
  mocks.startChatWithSkill.mockReset();
  mocks.authedSrc.current = null;
  mocks.session.current = {
    identity: {
      org: { id: "org-1", name: "星河创新工作室", avatarUrl: null },
      orgRole: "consultant",
      displayName: "李明",
    },
  };
  mocks.work.current = {
    threads: { status: "ready", items: [] },
    projects: { status: "ready", items: [] },
    research: { status: "ready", items: [] },
    interviews: { status: "ready", items: [] },
    surveys: { status: "ready", items: [] },
  };
  mocks.tasks.current = { status: "ready", items: null };
});
afterEach(cleanup);

describe("首屏主行动点选取与真实去处", () => {
  it("recentWork 开启且有多条研究时：选取最近更新的 active 研究，链到真实阶段路由且不编造反例文案", () => {
    mocks.work.current.research = {
      status: "ready",
      items: [
        { sessionId: "r-done", title: "已归档研究", status: "completed", progress: 100, stage: "report", updatedAt: "2026-12-30T10:00:00Z" },
        { sessionId: "r-older", title: "较早进行中研究", status: "active", progress: 25, stage: "import", updatedAt: "2026-12-28T08:00:00Z" },
        { sessionId: "r-latest", title: "企业试用流失原因调研", status: "active", progress: 65, stage: "plan", updatedAt: "2026-12-29T18:00:00Z" },
      ],
    };
    render(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig()} orgId="org-1" displayName="李明" /></I18nProvider>);

    const card = screen.getByTestId("home-primary-research");
    expect(card.textContent).toContain("企业试用流失原因调研");
    expect(card.textContent).toContain("研究计划");
    expect(card.textContent).toContain("进度 65%");
    expect(card.textContent).not.toMatch(/反例|位成员参与|待确认/);

    const cta = screen.getByTestId("home-primary-cta");
    expect(cta.getAttribute("href")).toBe("/research/r-latest/plan");
    expect(cta.textContent).toContain("继续研究");
    expect(cta.getAttribute("data-wsx-button")).toBe("action");
  });

  it("研究数据尚未加载完成时先显示加载骨架，不提前跳到回退入口", () => {
    mocks.work.current.research = { status: "loading" };
    render(<HomeView config={buildConfig()} orgId="org-1" displayName="李明" />);
    expect(screen.getByTestId("home-primary-loading")).toBeTruthy();
    expect(screen.queryByTestId("home-primary-cta")).toBeNull();
  });

  it("无进行中研究（仅已完成/为空/接口报错）时，回退至按组织 order 排列的首个已启用快捷入口", () => {
    mocks.work.current.research = {
      status: "ready",
      items: [{ sessionId: "r-done", title: "已完成报告", status: "completed", progress: 100, stage: "report", updatedAt: "2026-12-30T10:00:00Z" }],
    };
    const { rerender } = render(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig()} orgId="org-1" displayName="李明" /></I18nProvider>);
    const cta = screen.getByTestId("home-primary-cta");
    // chat order=0 已关闭，projects order=1 为首个已启用快捷入口
    expect(cta.getAttribute("href")).toBe("/projects");
    expect(cta.textContent).toContain("项目");

    mocks.work.current.research = { status: "error" };
    rerender(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig()} orgId="org-1" displayName="李明" /></I18nProvider>);
    expect(screen.getByTestId("home-primary-cta").getAttribute("href")).toBe("/projects");
  });

  it("后台紧凑实时预览（orgId 为 null）不卡在加载态，直接展示首个启用快捷入口；全关时仅保留欢迎与文案", () => {
    mocks.work.current.research = { status: "loading" };
    const { rerender } = render(<HomeView config={buildConfig()} orgId={null} displayName="管理员" />);
    expect(screen.queryByTestId("home-primary-loading")).toBeNull();
    expect(screen.getByTestId("home-primary-cta").getAttribute("href")).toBe("/projects");

    rerender(<HomeView config={buildConfig({ quickActions: [] })} orgId={null} displayName="管理员" />);
    expect(screen.queryByTestId("home-primary-cta")).toBeNull();
    expect(screen.getByTestId("home-greeting").textContent).toContain("管理员");
    expect(screen.getByText("把分散的工作变成可复用的成果")).toBeTruthy();
  });
});

describe("板块开关、双栏布局与非工作坊成员路径", () => {
  it("recentWork 关闭后：首屏不泄露进行中研究，底部也不渲染继续工作区块", () => {
    mocks.work.current.research = {
      status: "ready",
      items: [{ sessionId: "r-secret", title: "不应露出的研究标题", status: "active", progress: 50, stage: "plan", updatedAt: "2026-12-30T01:00:00Z" }],
    };
    render(<HomeView config={buildConfig({ sections: { recentWork: false, currentTasks: true } })} orgId="org-1" displayName="李明" />);
    expect(screen.queryByTestId("home-primary-research")).toBeNull();
    expect(screen.queryByText("不应露出的研究标题")).toBeNull();
    expect(screen.queryByTestId("home-recent-work")).toBeNull();
    expect(screen.getByTestId("home-primary-cta").getAttribute("href")).toBe("/projects");
  });

  it("currentTasks 开启时采用宽屏 8:4 双栏并保留来源项目名；关闭时主内容铺满无空栏", () => {
    mocks.tasks.current = {
      status: "ready",
      items: {
        anchorProjectName: "供应链共创工作坊",
        mine: [
          {
            id: "tk-1",
            title: "复核访谈抽样标准",
            status: "in_progress",
            sourceKind: "手工创建",
            ownerUserId: "u-1",
            executor: { kind: "agent", id: "ag-1" },
            dueAt: "2026-12-31T00:00:00.000Z",
            riskLevel: null,
            waitingOn: null,
            syncStatus: "synced",
            projectId: "p-ws",
          },
        ],
      },
    };
    const { rerender } = render(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig()} orgId="org-1" displayName="李明" /></I18nProvider>);
    expect(screen.getByTestId("home-hero-grid").className).toContain("lg:grid-cols-12");
    expect(screen.getByTestId("home-tasks-source-project").textContent).toContain("供应链共创工作坊");
    expect(screen.getByTestId("home-current-tasks").textContent).toContain("复核访谈抽样标准");
    expect(screen.getByTestId("home-current-tasks").textContent).toContain("AI 执行中");

    rerender(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig({ sections: { recentWork: true, currentTasks: false } })} orgId="org-1" displayName="李明" /></I18nProvider>);
    expect(screen.queryByTestId("home-current-tasks")).toBeNull();
    expect(screen.getByTestId("home-hero-grid").className).not.toContain("lg:grid-cols-12");
  });

  it("从未参加工作坊的成员：任务区如实显示空态，同时仍能直接回到研究并打开自己的通用项目", () => {
    mocks.work.current.research = {
      status: "ready",
      items: [{ sessionId: "r-1", title: "新客户试用阻碍分析", status: "active", progress: 40, stage: "research", updatedAt: "2026-12-30T02:00:00Z" }],
    };
    mocks.work.current.projects = {
      status: "ready",
      items: [{ id: "proj-general", name: "2027 客户增长专项", kind: "general", tags: ["增长"], collaborators: [{ userId: "u2", displayName: "王芳" }] }],
    };
    mocks.tasks.current = { status: "ready", items: null };

    render(<I18nProvider initialLocale="zh-CN"><HomeView config={buildConfig()} orgId="org-1" displayName="李明" /></I18nProvider>);
    expect(screen.getByTestId("home-primary-cta").getAttribute("href")).toBe("/research/r-1/report");
    expect(screen.getByTestId("home-tasks-empty").textContent).toContain("目前没有需要你处理的任务");
    expect(screen.getByTestId("home-recent-project-proj-general").getAttribute("href")).toBe("/projects/proj-general");
  });
});

describe("交汇装饰图形、组织自定义主题与同屏错误降级", () => {
  it("交汇图形仅在默认浅暖背景展示且对读屏隐藏；有横幅图或深色预设时隐藏，横幅图失败时回退", () => {
    const { rerender } = render(<HomeView config={buildConfig()} orgId={null} displayName="李明" />);
    const crossing = screen.getByTestId("home-banner-crossing");
    expect(crossing.getAttribute("aria-hidden")).toBe("true");
    expect(crossing.querySelector("img")?.getAttribute("alt")).toBe("");

    // 上传图片可用时隐藏交汇图形
    mocks.authedSrc.current = "blob:org-banner";
    rerender(<HomeView config={buildConfig({ bannerImageUrl: "/organizations/org-1/home-banner-file/b1" })} orgId={null} displayName="李明" />);
    expect(screen.getByTestId("home-banner").getAttribute("data-banner-source")).toBe("image");
    expect(screen.queryByTestId("home-banner-crossing")).toBeNull();

    // 图片读取失败时自动回退默认预设与交汇图形
    mocks.authedSrc.current = null;
    rerender(<HomeView config={buildConfig({ bannerImageUrl: "/organizations/org-1/home-banner-file/b1" })} orgId={null} displayName="李明" />);
    expect(screen.getByTestId("home-banner").getAttribute("data-banner-source")).toBe("preset");
    expect(screen.getByTestId("home-banner-crossing")).toBeTruthy();

    // 深色预设不叠交汇图形
    rerender(<HomeView config={buildConfig({ bannerPreset: "midnight" })} orgId={null} displayName="李明" />);
    expect(screen.queryByTestId("home-banner-crossing")).toBeNull();
  });

  it("无自定义主题时保持全局默认变量、主按钮走 action；配置自定义主题时局部映射 --action；同屏报错时退回深墨 primary", async () => {
    mocks.startChatWithSkill.mockRejectedValueOnce(new Error("boom"));
    const withSkill = buildConfig({
      recommendedCapabilities: [{ kind: "skill", refId: "sk-1", name: "证据核查", note: null }],
    });
    const { rerender } = render(<HomeView config={withSkill} orgId={null} displayName="李明" />);
    expect(screen.getByTestId("home-screen").style.getPropertyValue("--action")).toBe("");
    expect(screen.getByTestId("home-primary-cta").getAttribute("data-wsx-button")).toBe("action");

    // 触发同屏错误：主按钮从玫粉 action 退回深墨 primary，避免与危险色争夺注意
    fireEvent.click(screen.getByTestId("home-recommended-skill-sk-1"));
    await screen.findByTestId("err-home-skill");
    expect(screen.getByTestId("home-primary-cta").getAttribute("data-wsx-button")).toBe("primary");

    // 组织配置自定义主题色时，局部注入 --action 与 --primary
    rerender(
      <HomeView
        config={buildConfig({ themeColors: { ...homeConfig.DEFAULT_HOME_THEME, primary: "#1B5E7A" } })}
        orgId={null}
        displayName="李明"
      />,
    );
    expect(screen.getByTestId("home-screen").style.getPropertyValue("--action")).not.toBe("");
    expect(screen.getByTestId("home-screen").style.getPropertyValue("--action")).toBe(
      screen.getByTestId("home-screen").style.getPropertyValue("--primary"),
    );
  });

  it("切换组织时立即清空上一组织首页配置，不残留旧组织标题或推荐项", async () => {
    let resolveOrg2!: (c: HomeConfig) => void;
    mocks.getHomeConfig
      .mockResolvedValueOnce(buildConfig({ orgId: "org-1", title: "第一组织专属标题" }))
      .mockImplementationOnce(() => new Promise<HomeConfig>((r) => { resolveOrg2 = r; }));

    const view = render(<HomeScreen />);
    await waitFor(() => expect(screen.getByText("第一组织专属标题")).toBeTruthy());

    mocks.session.current = {
      identity: {
        org: { id: "org-2", name: "第二组织", avatarUrl: null },
        orgRole: "consultant",
        displayName: "李明",
      },
    };
    view.rerender(<HomeScreen />);
    expect(screen.getByTestId("loading")).toBeTruthy();
    expect(screen.queryByText("第一组织专属标题")).toBeNull();

    resolveOrg2(buildConfig({ orgId: "org-2", title: "第二组织专属标题" }));
    await waitFor(() => expect(screen.getByText("第二组织专属标题")).toBeTruthy());
  });
});
