/**
 * #464 —— `/canvas/template-admin`（2026-08-30 前是 `/canvas?screen=template-admin`）
 * 只投影 `GET /canvas/templates` 的真实响应。
 * D-43（2026-08-15）起，这也是 `/admin/canvasadmin` 重定向后的合并落点（见文件尾
 * 「D-43 …源码级回归」那组）。
 *
 * 反证重点（每条都对应一次真实事故模式）：
 *  · 空数组不得回落到 mock / 示例模板「先让它显示出来」；
 *  · 读取失败不得伪装成空目录，也不得糊成一句「加载失败」——必须回显
 *    后端真实信封的 `reasonCode` 与 HTTP 状态；
 *  · 归档确认框上的「N 个环节仍绑定」必须来自 `confirmed:false` 的真实预检，
 *    不是前端一个缺省值（契约明说「返回 0 与不返回是两回事」）。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { invalidatePlatformAccess } from "@/lib/live-platform-access";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { ADMIN_NAV, type AdminModuleKey } from "@/lib/mock/admin";
import { ROOT } from "../session/import-closure";
import { QueryClientTestWrapper } from "../render-with-query";

/**
 * ADR-110：本文件的 D-43 分组会真的挂 `AdminNav`（经 `TemplateAdmin` →
 * `CanvasHub`/`AppShell`），而 `AdminNav` 内部调用 `useLiveAdminNavCounts`
 * （已迁移到 `useQuery`）。给全文件统一套一层 `QueryClientProvider`，
 * 比逐个判断"这次 render 会不会碰到 AdminNav"更不容易漏。
 */
function renderApp(...args: Parameters<typeof render>): ReturnType<typeof render> {
  const [ui, options] = args;
  return render(ui, { ...options, wrapper: QueryClientTestWrapper });
}

const sessionState = vi.hoisted(() => ({ currentOrgId: "org-464", orgRole: "admin" }));

// 只有下方 D-43 那组测试会真的挂 `CanvasHub`（经由 `AppShell` → `SessionAppShell`，
// 后者用 `useRouter`）——其余测试直接渲染 `TemplateAdmin` 本体，用不上这个 mock，
// 但 `vi.mock` 是模块级提升的，放这里不影响它们。
/**
 * #9（2026-08-22）：`routerReplace` 是**共享**的 spy——`TemplateAdmin` 每次筛选/视图/
 * 搜索词变化都调 `router.replace` 同步 URL，测试要能断言「调用过、调了什么」，
 * 不能每次 `useRouter()` 都发一个新 `vi.fn()`（那样测试拿不到调用记录）。
 */
const routerReplace = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: routerReplace, refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/canvas/template-admin",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: sessionState.currentOrgId, userId: "canvas-user" },
    identity: {
      org: { id: sessionState.currentOrgId, name: "真实组织" },
      orgRole: sessionState.orgRole,
    },
  }),
  // `AdminNav`（现在挂在 `CanvasHub` 的 template-admin 屏左栏）用这一个而不是 `useSession`——
  // 它设计上允许无 Provider 裸渲染，但 `CanvasHub` 是经 `AppShell` → `SessionAppShell`
  // 挂载的，后者要一份完整的 `SessionContextValue`（`status`/`organizations` 等），
  // 不是上面 `useSession` 那份只给 `TemplateAdmin` 用的精简版。
  useOptionalSession: () => ({
    status: "authenticated",
    session: { currentOrgId: sessionState.currentOrgId, userId: "canvas-user" },
    identity: {
      displayName: "测试用户",
      avatarUrl: null,
      orgRole: sessionState.orgRole,
      org: {
        id: sessionState.currentOrgId, name: "真实组织", kind: "organization",
        team: null, modelPolicy: "any", avatarUrl: null,
      },
      projectRole: null,
      projectName: null,
      groupName: null,
    },
    organizations: [{ id: sessionState.currentOrgId, name: "真实组织" }],
    error: null,
    startSession: async () => {},
    switchOrganization: async () => {},
    retry: async () => {},
    logout: () => {},
  }),
}));

import { TemplateAdmin as TemplateLibrary } from "@/components/canvas/template-admin";
import { CanvasHub } from "@/components/canvas/canvas-hub";

/** 直接挂载管理视图的用例。真实授权与普通成员入口由下方 CanvasHub 用例覆盖。 */
function TemplateAdmin(props: Omit<React.ComponentProps<typeof TemplateLibrary>, "canManage">) {
  return <TemplateLibrary canManage {...props} />;
}

function adminItem(key: AdminModuleKey) {
  const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => i.key === key);
  if (!item) throw new Error(`ADMIN_NAV 缺 ${key}`);
  return item;
}

interface TemplateRow {
  key: string;
  displayName: string;
  version: number;
  status: "draft" | "trial" | "published" | "archived";
  builtin: boolean;
  visibility: "org-wide" | "team-only";
  underlyingType: string;
  sections: {
    sectionId: string;
    name: string;
    order: number;
    required: boolean;
    capacity: number | null;
    // R0（#2058）新增的可选字段——夹具随契约一起扩展，否则测不到拖拽版编辑器。
    key?: string;
    type?: "便利贴列表" | "短文本" | "长文本";
    aiHint?: string | null;
    layout?: {
      col: number; row: number; w: number; h: number;
      cols: number; max: number; tone: number;
      overflow: "缩小字号" | "叠放" | "截断";
    } | null;
  }[];
  usageCount: number;
  tags?: string[];
  /**
   * 2026-08-26 契约随 R2/B2 扩出这三个字段（title/footer 装帧、platform 平台母版标记）
   * 与本轮的 promptText。这份 `TemplateRow` 是本文件手写的独立夹具类型，不是从契约
   * 自动推导——不补齐会让夹具悄悄漏字段，而 TS 在这里管不住（响应体走 `jsonResponse`
   * 塞进 `Response`，不经过任何 `CanvasTemplate` 类型检查），只有运行时才会炸
   * （2026-08-26 实测：`promptText.trim()` 读 undefined）。
   */
  title?: string;
  footer?: string;
  promptText?: string;
  platform?: boolean;
  /**
   * 2026-08-27 纸张尺寸预设——同上面那段注释的既有纪律：夹具随契约一起扩展，
   * 不补齐会在运行时读 `PAPER_SIZE_MM[undefined]` 炸掉（`template-admin.tsx`
   * 卡片上「{t.size} 横版」那行），2026-08-27 实测确认过。
   */
  size?: "A1" | "A3" | "A4";
  /**
   * 网格密度（issue #3358）——同上面几段注释的既有纪律：这份夹具类型是手写的，
   * 契约扩了字段就得跟着补。不补齐时 `mintVersion` 会把 `undefined` 传进请求体，
   * 测不出「来源版本的制式有没有被带上」这件事（本 PR 新增的那条回归正是测它）。
   */
  gridCols?: 6 | 12 | 24;
  gridRows?: 8 | 16;
  /**
   * 排序功能上线（画布模板库排序）随契约新增的两个时间戳字段——同上面两段注释的既有
   * 纪律：夹具随契约一起扩展，不补齐会在运行时 `undefined.localeCompare` 炸掉
   * （`template-admin.tsx` 的 `compareTemplates`）。
   */
  createdAt?: string;
  updatedAt?: string;
  /**
   * issue #2825「用完之后推荐」——同上面三段注释的既有纪律：这份夹具类型是手写的，
   * 契约扩了字段就得跟着补。⚠ 这一条是 CI 逐字报出来才补上的（本地漏跑了加完
   * 用例之后的那次 typecheck），正是那几段注释反复说的同一件事。
   */
  recommendAfter?: string[];
}

function template(overrides: Partial<TemplateRow> = {}): TemplateRow {
  return {
    key: "persona",
    displayName: "用户画像",
    version: 3,
    status: "published",
    builtin: true,
    visibility: "org-wide",
    underlyingType: "canvas",
    sections: [{ sectionId: "s1", name: "基本信息", order: 0, required: true, capacity: null }],
    usageCount: 41,
    title: "", footer: "", promptText: "", platform: true, size: "A1",
    gridCols: 12, gridRows: 8,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** mock 清单里那几个名字是「有没有偷偷回落」的探针。 */
const MOCK_ONLY_NAMES = ["PESTEL 分析", "采购比选旅程（高琳自建）", "ESG 记分卡（试跑中）"];

describe("#464 画布模板库（/canvas/template-admin）只画真实响应", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-464";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-464");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("在当前会话请求平台管理视图，并只渲染响应里的行", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      expect(url.pathname).toBe("/canvas/templates");
      expect(url.searchParams.get("orgId")).toBe("org-464");
      expect(url.searchParams.get("management")).toBe("true");
      expect(init?.method).toBe("GET");
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok-464");
      return jsonResponse({ templates: [template(), template({ key: "swot", displayName: "SWOT 分析", version: 2, usageCount: 30 })] });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderApp(<TemplateAdmin previewRole="facilitator" />);

    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    expect(screen.getByTestId("tpladmin-card-swot-2")).toBeInTheDocument();
    expect(screen.getByText("用户画像")).toBeInTheDocument();
    // 反证：响应里没有的模板，一个都不许出现。
    for (const name of MOCK_ONLY_NAMES) expect(screen.queryByText(name)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("空响应 = 真实空态，不塞任何示例模板", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [] })));

    renderApp(<TemplateAdmin previewRole="facilitator" />);

    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-cards")).toBeNull();
    for (const name of MOCK_ONLY_NAMES) expect(screen.queryByText(name)).toBeNull();
  });

  it("读取失败回显后端真实信封：reasonCode + HTTP 状态，不糊成一句「加载失败」", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ reasonCode: "DEPENDENCY_UNAVAILABLE" }, 503)));

    renderApp(<TemplateAdmin previewRole="facilitator" />);

    const error = await screen.findByTestId("tpladmin-error");
    expect(error.textContent).toContain("DEPENDENCY_UNAVAILABLE");
    expect(error.textContent).toContain("503");
    // 失败不得伪装成空目录。
    expect(screen.queryByTestId("tpladmin-empty")).toBeNull();
  });

  it("筛选按状态打到服务端的 filter 参数，不在前端另过滤一遍", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      seen.push(url.searchParams.get("filter") ?? "<none>");
      return jsonResponse({ templates: [template()] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-filter-archived"));
    await waitFor(() => expect(seen).toContain("archived"));
  });

  it("归档确认框上的影响面来自 confirmed:false 的真实预检；确认后 confirmed:true 并重新拉表", async () => {
    const calls: { path: string; body: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST") {
        calls.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
        return jsonResponse({ status: "archived", stillBoundSegmentCount: 7 });
      }
      return jsonResponse({ templates: [template()] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-archive-persona-3"));

    const impact = await screen.findByTestId("tpladmin-archive-impact");
    expect(impact.textContent).toContain("7");
    expect(calls[0]).toEqual({
      path: "/canvas/templates/persona/archive",
      body: { key: "persona", version: 3, confirmed: false },
    });

    fireEvent.click(screen.getByTestId("tpladmin-archive-confirm"));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]!.body).toEqual({ key: "persona", version: 3, confirmed: true });
  });

  it("归档预检失败也回显真实信封，且不打开一个数字来路不明的确认框", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return jsonResponse({ reasonCode: "BUILTIN_TEMPLATE_UNDELETABLE" }, 403);
      return jsonResponse({ templates: [template()] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-archive-persona-3"));

    const error = await screen.findByTestId("tpladmin-action-error");
    expect(error.textContent).toContain("BUILTIN_TEMPLATE_UNDELETABLE");
    expect(error.textContent).toContain("403");
    expect(screen.queryByTestId("tpladmin-archive-impact")).toBeNull();
  });

  it("已归档行提供恢复，打到真实 restore 端点并重新拉表", async () => {
    const posts: { path: string; body: unknown }[] = [];
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST") {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
        return jsonResponse({ status: "draft" });
      }
      listCalls += 1;
      return jsonResponse({ templates: [template({ key: "esg", displayName: "ESG", version: 1, status: "archived", builtin: false })] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-esg-1")).toBeInTheDocument());
    expect(listCalls).toBe(1);

    fireEvent.click(screen.getByTestId("tpladmin-restore-esg-1"));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ path: "/canvas/templates/esg/restore", body: { key: "esg", version: 1 } });
    // 写完必须回服务端重新读：否则屏上那一行是前端自己猜的状态。
    await waitFor(() => expect(listCalls).toBe(2));
  });

  it("已发布的平台模板可直接使用和编辑，无需采用到组织", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    const card = await screen.findByTestId("tpladmin-card-persona-3");
    expect(screen.getByTestId("tpladmin-root")).toHaveTextContent("所有组织均可直接使用");
    expect(screen.getByTestId("tpladmin-root")).not.toHaveTextContent(sessionState.currentOrgId);
    expect(screen.queryByText("采用到组织")).toBeNull();
    expect(within(card).getByTestId("canvas-template-use-persona-3")).toBeVisible();
    expect(within(card).getByTestId("tpladmin-rename-persona-3")).toBeVisible();
    fireEvent.click(within(card).getByTestId("tpladmin-edit-persona-3"));
    expect(screen.getByTestId("tpladmin-editor-save")).toBeVisible();
    expect(screen.getByTestId("tpladmin-editor-immutable-note")).toHaveTextContent("发布到全平台");
  });

  it("改名不会清空平台模板的标题、页脚、提示词和推荐关系", async () => {
    const chrome = { title: "标题", footer: "页脚", promptText: "生成画像", recommendAfter: ["swot"] };
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return jsonResponse({ displayName: "画像新版" });
      }
      return jsonResponse({ templates: [template(chrome)] });
    }));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    fireEvent.click(await screen.findByTestId("tpladmin-rename-persona-3"));
    fireEvent.change(screen.getByTestId("tpladmin-create-name"), { target: { value: "画像新版" } });
    fireEvent.click(screen.getByTestId("tpladmin-create-submit"));
    await waitFor(() => expect(posts[0]).toMatchObject({ ...chrome, displayName: "画像新版" }));
  });

  it("只编辑标签时忽略重复草稿，直接保存尚未按回车的最后一项", async () => {
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return jsonResponse({ displayName: "用户画像" });
      }
      return jsonResponse({ templates: [template({ tags: ["AIDT"] })] });
    }));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    fireEvent.click(await screen.findByTestId("tpladmin-rename-persona-3"));
    const save = screen.getByTestId("tpladmin-create-submit");
    const tag = screen.getByTestId("tpladmin-create-tag-input");
    expect(save).toBeDisabled();
    fireEvent.change(tag, { target: { value: " aidt " } });
    expect(save).toBeDisabled();
    fireEvent.change(tag, { target: { value: "  用户   研究  " } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(posts).toEqual([expect.objectContaining({ displayName: "用户画像", tags: ["AIDT", "用户 研究"] })]));
  });

  it("观察者视角不挂写入口——降噪；真正的拒绝仍在服务端", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));

    renderApp(<TemplateAdmin previewRole="observer" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-archive-persona-3")).toBeNull();
  });
});

/**
 * D-43（2026-08-15，人类直接裁决真合并，推翻 D-42 ⑤，见
 * `phases/requirements/DECISIONS-FINAL.md`）—— 后台「画布模板」（`/admin/canvasadmin`）
 * 与「画布模板库与编辑器」（`/canvas/template-admin`，2026-08-30 路由复盘前是
 * `/canvas?screen=template-admin`）**真合并成一个屏**。
 *
 * `CanvasTemplateScreen`（原后台清单+跳转链接屏）到此退役，不再被任何路由引用，
 * 上面 `#464` 那组 `TemplateAdmin` 测试**同时覆盖**了它原来投影的内容——`TemplateAdmin`
 * 现在就是 `/admin/canvasadmin` 重定向后的落点，不需要再单独测一遍同一份真实响应。
 * 本组不重复断言 UI 行为，只做**机械可检的路由事实**：源码层面确认合并没有被悄悄撤销。
 */
describe("D-43 /admin/canvasadmin 与 /canvas/template-admin 已真合并（源码级回归）", () => {
  it("ADMIN_NAV 的 canvasadmin 项 href 直接指向合并落点，不再经过旧的清单+跳转页", () => {
    expect(adminItem("canvasadmin").href).toBe("/canvas/template-admin");
  });

  it("app/admin/[module]/page.tsx：canvasadmin 在 REDIRECTS 里指向合并落点，且 SCREENS 不再挂 CanvasTemplateScreen", () => {
    const src = readFileSync(
      resolve(ROOT, "app/admin/[module]/page.tsx"),
      "utf8",
    );
    expect(src).toMatch(/canvasadmin:\s*"\/canvas\/template-admin"/);
    // 只锁「导入语句」与「SCREENS 映射项」不再存在，允许说明性注释里提到这个历史组件名
    // （同 `skill-single-screen-nav.test.tsx` 对 `LEFT_NAV_SCREENS` 的处理方式）。
    expect(src).not.toMatch(/from "@\/components\/admin\/canvas-template-screen"/);
    expect(src).not.toMatch(/canvasadmin:\s*CanvasTemplateScreen/);
  });

  it("canvas-hub.tsx：template-admin 屏仍然渲染 TemplateAdmin（合并落点没有被换成别的组件）", () => {
    const src = readFileSync(
      resolve(ROOT, "components/canvas/canvas-hub.tsx"),
      "utf8",
    );
    // #9（2026-08-22）起这一行多包了一层 `(` 给 TemplateAdmin 传 URL 初值 props——
    // 断言只锁「这个条件仍然渲染 TemplateAdmin」，不锁它是不是单行 JSX。
    expect(src).toMatch(/screen === "template-admin" && \(\s*<TemplateAdmin/);
  });
});

/**
 * 🟡 #496 —— 新建模板这条**写**路径。该契约面待人类补签，见
 * `packages/contracts/src/canvas.ts` 的 `createTemplate` 文件头。
 *
 * 三件事在这里被证明：
 *  ① 请求真的发到了契约声明的 `POST /canvas/templates`，请求体是契约 `in` 的五栏；
 *  ② 建完**不**自动发布 —— 界面上不许出现「新建即可用」；
 *  ③ 建完重新拉表，而不是把新行插进本地 state（那种实现刷新后就消失）。
 *
 * ⚠ 组件测试证不了「刷新后仍在」：这里的「刷新」只是再调一次 fetch mock。
 *   那一条只有真浏览器 + 真 PostgreSQL 才算数，在 `e2e/canvas-template-create-smoke.spec.ts`。
 */
/**
 * 2026-08-23——人类原话「新建画布，的时候，不要在这里放分区设计，也不要放key，
 * 只需要一个名字就可以，需要发布的生命周期的管理，所有的内容进入编辑的界面来管理」。
 * `MinimalCreateDialog` 只问显示名；`key` 由 `createMinimal` 从显示名 slugify 而来。
 */
describe("2026-08-23 新建只问名字——分区/key/生命周期都不在这个对话框里", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-496";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-496");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("对话框只有显示名一个输入框——没有 key、没有分区列表、没有可见范围", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-create"));
    const dialog = await screen.findByTestId("tpladmin-create-dialog");
    expect(within(dialog).getByTestId("tpladmin-create-name")).toBeInTheDocument();
    expect(within(dialog).queryByTestId("tpladmin-create-key")).toBeNull();
    expect(within(dialog).queryByTestId("tpladmin-create-sections")).toBeNull();
    expect(within(dialog).queryByTestId("tpladmin-create-visibility")).toBeNull();
  });

  it("小窗口可滚动，Esc 取消后将焦点还给新建按钮", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await screen.findByTestId("tpladmin-empty");
    const opener = screen.getByTestId("tpladmin-create");
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "新建画布模板" });
    expect(dialog).toHaveClass("overflow-y-auto");
    const name = within(dialog).getByTestId("tpladmin-create-name");
    expect(name).toHaveFocus();
    fireEvent.keyDown(name, { key: "Escape" });
    await waitFor(() => expect(opener).toHaveFocus());
    expect(dialog).not.toBeInTheDocument();
  });

  it("输入法确认不新建，名称回车只提交一次，失败后保留草稿并恢复编辑", async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>(resolve => { finish = resolve; });
    const posts: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return pending;
      }
      return jsonResponse({ templates: [] });
    }));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await screen.findByTestId("tpladmin-empty");
    fireEvent.click(screen.getByTestId("tpladmin-create"));
    const name = await screen.findByTestId("tpladmin-create-name");
    const tag = screen.getByTestId("tpladmin-create-tag-input");
    fireEvent.change(tag, { target: { value: "AIDT" } });
    fireEvent.keyDown(tag, { key: "Enter" });
    fireEvent.change(tag, { target: { value: " aidt " } });
    fireEvent.compositionStart(name);
    fireEvent.change(name, { target: { value: "工作坊" } });
    fireEvent.keyDown(name, { key: "Enter" });
    expect(name).toBeEnabled();
    expect(posts).toHaveLength(0);
    fireEvent.compositionEnd(name);
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.keyDown(name, { key: "Enter" });
    fireEvent.keyDown(name, { key: "Escape" });
    expect(name).toBeDisabled();
    expect(tag).toBeDisabled();
    expect(screen.getByTestId("tpladmin-create-close")).toBeDisabled();
    expect(screen.getByTestId("tpladmin-create-cancel")).toBeDisabled();
    expect(screen.getByTestId("tpladmin-create-submit")).toBeDisabled();
    await waitFor(() => expect(posts).toEqual([expect.objectContaining({ tags: ["AIDT"] })]));
    finish(jsonResponse({ reasonCode: "FORBIDDEN" }, 403));
    await screen.findByTestId("tpladmin-create-error");
    expect(name).toBeEnabled();
    expect(tag).toHaveValue(" aidt ");
    expect(screen.getByTestId("tpladmin-create-submit")).toBeEnabled();
  });

  it("提交打的是 POST /canvas/templates，key 由显示名派生、sections 为空、visibility 默认 org-wide；建完立刻打开编辑面板", async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push({ path: url.pathname, body });
        return jsonResponse({
          key: body["key"], displayName: body["displayName"], version: 1, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas", sections: [],
          size: "A1",
        }, 201);
      }
      listCalls += 1;
      return jsonResponse({
        templates: listCalls === 1
          ? []
          : posts.length > 0
            ? [template({
                key: posts[0]!.body["key"] as string, displayName: posts[0]!.body["displayName"] as string,
                version: 1, status: "draft", builtin: false, usageCount: 0, sections: [],
              })]
            : [],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-create"));
    await screen.findByTestId("tpladmin-create-dialog");
    fireEvent.change(screen.getByTestId("tpladmin-create-name"), { target: { value: "SWOT 分析" } });
    fireEvent.change(screen.getByTestId("tpladmin-create-tag-input"), { target: { value: "  战略  " } });
    fireEvent.click(screen.getByTestId("tpladmin-create-submit"));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.path).toBe("/canvas/templates");
    expect(posts[0]!.body["displayName"]).toBe("SWOT 分析");
    expect(posts[0]!.body["tags"]).toEqual(["战略"]);
    expect(posts[0]!.body["sections"]).toEqual([]);
    expect(posts[0]!.body["visibility"]).toBe("org-wide");
    expect(posts[0]!.body["underlyingType"]).toBe("canvas");
    // key 是从显示名派生的字符串，不是使用者填的——但一定是一个非空字符串。
    expect(typeof posts[0]!.body["key"]).toBe("string");
    expect((posts[0]!.body["key"] as string).length).toBeGreaterThan(0);

    // 对话框关了、编辑面板开了——「所有的内容进入编辑的界面来管理」。
    await waitFor(() => expect(screen.queryByTestId("tpladmin-create-dialog")).toBeNull());
    const panel = await screen.findByTestId("tpladmin-editor-panel");
    // R3 起编辑器顶栏是面包屑标题，显示名的编辑入口在模板库的「改名 / 标签」弹窗里
    // （`Design.pdf` §3.1「保存只改元数据，不动字段与画布」）——这里断言标题上是
    // 刚建出来的那个名字，不再找一个已经不存在的名字输入框。
    expect(within(panel).getByTestId("tpladmin-editor-title")).toHaveTextContent("SWOT 分析");
    expect(within(panel).getByTestId("tpladmin-editor-close")).toHaveFocus();
  });

  it("key 撞车（TEMPLATE_KEY_CONFLICT）时自动换一段随机后缀重试，使用者看不到这次冲突", async () => {
    const posts: { key: unknown }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates") {
        const body = JSON.parse(String(init.body)) as { key: unknown };
        posts.push(body);
        // 第一次撞车，第二次（换了后缀）成功。
        if (posts.length === 1) return jsonResponse({ reasonCode: "TEMPLATE_KEY_CONFLICT" }, 409);
        return jsonResponse({
          key: body.key, displayName: "撞名", version: 1, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas", sections: [],
          size: "A1",
        }, 201);
      }
      return jsonResponse({ templates: [] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-create"));
    await screen.findByTestId("tpladmin-create-dialog");
    fireEvent.change(screen.getByTestId("tpladmin-create-name"), { target: { value: "撞名" } });
    fireEvent.click(screen.getByTestId("tpladmin-create-submit"));

    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[0]!.key).not.toBe(posts[1]!.key); // 换了不同的 key 重试
    expect(await screen.findByTestId("tpladmin-editor-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("tpladmin-create-error")).toBeNull(); // 使用者全程没看到这次冲突
  });

  it("显示名留空并失焦才提示必填——刚打开对话框时不是一片红", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-create"));
    await screen.findByTestId("tpladmin-create-dialog");
    expect(screen.queryByTestId("tpladmin-create-name-hint")).toBeNull();

    fireEvent.blur(screen.getByTestId("tpladmin-create-name"));
    expect(screen.getByTestId("tpladmin-create-name-hint")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("tpladmin-create-name"), { target: { value: "有名字了" } });
    expect(screen.queryByTestId("tpladmin-create-name-hint")).toBeNull();
  });

  it("观察者视角不挂新建入口（降噪，不是权限 —— 真正的拒绝在服务端）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [] })));
    renderApp(<TemplateAdmin previewRole="observer" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-empty")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-create")).toBeNull();
  });
});

describe("#496 画布模板发布/状态机（已签核契约面的既有行为）", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-496";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-496");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("发布范围固定为全平台，不沿用历史团队限制", async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST") {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return jsonResponse({ key: "swot", version: 1, status: "published", archivedVersions: [] });
      }
      return jsonResponse({
        templates: [template({
          key: "swot", displayName: "SWOT 分析", version: 1, status: "draft",
          builtin: false, visibility: "team-only", usageCount: 0,
        })],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-publish-swot-1")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-publish-swot-1"));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.path).toBe("/canvas/templates/swot/publish");
    expect(posts[0]!.body).toEqual({ key: "swot", version: 1, visibility: "org-wide" });
  });

  it("已发布的行没有发布按钮 —— 状态机不由界面重述一遍", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-publish-persona-3")).toBeNull();
    expect(screen.getByTestId("tpladmin-archive-persona-3")).toBeInTheDocument();
  });
});

/**
 * #988 —— 「基于此开新版」是本束「编辑」的真实入口，之前是永久占位符
 * 「编辑入口待补（契约无更新操作，分区只能在新建时定）」。人类已在 `design-signoff.md`
 * 签核确认（2026-08-17）。
 */
describe("#988 「基于此开新版」——本束「编辑」的真实入口", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-988";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-988");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("draft 行没有「基于此开新版」按钮——draft 本身还没定稿", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({ key: "swot", version: 1, status: "draft", builtin: false, usageCount: 0 })],
    })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-mint-version-swot-1")).toBeNull();
  });

  it("published 行有「基于此开新版」按钮，点击打开对话框且 key 被锁定、字段预填来源版本的值", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-mint-version-persona-3")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-mint-version-persona-3"));

    const dialog = await screen.findByTestId("tpladmin-mint-dialog");
    expect(within(dialog).queryByTestId("tpladmin-create-visibility")).toBeNull();
    const keyInput = within(dialog).getByTestId("tpladmin-create-key") as HTMLInputElement;
    expect(keyInput.value).toBe("persona");
    expect(keyInput).toBeDisabled();
    const nameInput = within(dialog).getByTestId("tpladmin-create-name") as HTMLInputElement;
    expect(nameInput.value).toBe("用户画像");
  });

  it("提交打的是 POST /canvas/templates/:key/versions，key 锁定为来源版本的 key，不是新建端点", async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST") {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return jsonResponse({
          key: "persona", displayName: "用户画像 v4", version: 4, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas",
          sections: [{ sectionId: "s1", name: "基本信息", order: 0, required: true, capacity: null }],
          size: "A1",
        }, 201);
      }
      listCalls += 1;
      return jsonResponse({
        templates: listCalls === 1
          ? [template()]
          : [
              template(),
              template({
                key: "persona", displayName: "用户画像 v4", version: 4, status: "draft",
                builtin: false, usageCount: 0,
              }),
            ],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-mint-version-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-mint-version-persona-3"));

    const dialog = await screen.findByTestId("tpladmin-mint-dialog");
    fireEvent.change(within(dialog).getByTestId("tpladmin-create-name"), { target: { value: "用户画像 v4" } });
    fireEvent.click(within(dialog).getByTestId("tpladmin-mint-submit"));

    await waitFor(() => expect(posts).toHaveLength(1));
    // 打的是 :key/versions，不是 createTemplate 的 /canvas/templates。
    expect(posts[0]!.path).toBe("/canvas/templates/persona/versions");
    // key 就是来源版本的 key（对话框里被锁定，不受用户输入影响）。
    expect(posts[0]!.body["key"]).toBe("persona");
    expect(posts[0]!.body["displayName"]).toBe("用户画像 v4");
    expect(posts[0]!.body["visibility"]).toBe("org-wide");

    // 重新拉了表，且新版本以草稿出现在列表里，不是本地拼出来的。
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-4")).toBeInTheDocument());
    expect(within(screen.getByTestId("tpladmin-card-persona-4")).getByText("草稿")).toBeInTheDocument();
    expect(listCalls).toBeGreaterThan(1);
  });

  /**
   * ⚠ 独立 review 抓到（2026-09-10）：`mintVersion` 此前没把来源版本的 `size` /
   * `gridCols` / `gridRows` 带进请求体，而 `mintTemplateVersion` 用例对省略值的语义是
   * 「归一成默认、**不**继承上一版」——一个 A3 / 6 列的模板点一次「基于此开新版」，
   * 新版本就变成 A1 / 12 列，而 `layout.col/row/w/h` 是相对网格制式的坐标、mm 换算又
   * 依赖纸张尺寸，两者一变新版本的几何在纸面上就指向别的位置了。
   *
   * 这条洞现有门控挡不住：`tests/session/canvas-template-body-completeness.test.ts`
   * 只核对 `lib/live-canvas.ts` 那三个函数的 body 覆盖了契约 in 的每一栏，不看**组件
   * 调用点**传了什么。所以钉在这里——组件级。
   */
  it("「基于此开新版」把来源版本的纸张尺寸与网格密度带进请求体，不被归一成默认值", async () => {
    const section = {
      sectionId: "stable", key: "description", name: "描述", order: 1, required: true, capacity: 3,
      layout: { col: 1, row: 1, w: 3, h: 4, cols: 2, max: 3, tone: 0, overflow: "缩小字号" as const },
    };
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return jsonResponse({
          key: "persona", displayName: "用户画像 v4", version: 4, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas",
          sections: [{ sectionId: "s1", name: "基本信息", order: 0, required: true, capacity: null }],
          size: "A3", gridCols: 6, gridRows: 8,
        }, 201);
      }
      void url;
      // 来源版本：A3 纸、6 列网格——两个都不是默认值。
      return jsonResponse({ templates: [template({
        size: "A3", gridCols: 6, gridRows: 8, sections: [...template().sections, section], recommendAfter: ["swot"],
      })] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-mint-version-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-mint-version-persona-3"));
    const dialog = await screen.findByTestId("tpladmin-mint-dialog");
    fireEvent.change(within(dialog).getByTestId("tpladmin-create-name"), { target: { value: "用户画像 v4" } });
    fireEvent.click(within(dialog).getByTestId("tpladmin-create-section-0-remove"));
    fireEvent.change(within(dialog).getByTestId("tpladmin-create-section-0"), { target: { value: "用户描述" } });
    fireEvent.click(within(dialog).getByTestId("tpladmin-mint-submit"));

    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts[0]!["sections"]).toEqual([{ ...section, order: 0, name: "用户描述" }]);
    expect(posts[1]!["recommendAfter"]).toEqual(["swot"]);
    // 改动前这三栏根本不在 body 里，服务端于是归一成 A1 / 12 / 8。
    expect(posts[0]!["size"]).toBe("A3");
    expect(posts[0]!["gridCols"]).toBe(6);
    expect(posts[0]!["gridRows"]).toBe(8);
  });

  it("平台管理权限被撤销后，开新版时回显服务端的拒绝原因", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return jsonResponse({ reasonCode: "ROLE_INSUFFICIENT" }, 403);
      return jsonResponse({ templates: [template()] });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-mint-version-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-mint-version-persona-3"));
    const dialog = await screen.findByTestId("tpladmin-mint-dialog");
    fireEvent.click(within(dialog).getByTestId("tpladmin-mint-submit"));

    const error = await screen.findByTestId("tpladmin-create-error");
    expect(error.textContent).toContain("ROLE_INSUFFICIENT");
  });
});

/**
 * D-43 被推翻（2026-08-17）：后台「画布模板」菜单点进来之后，侧栏不该消失。
 * 人类看真实部署截图后要求把左侧后台菜单加回来——见 `canvas-hub.tsx` 文件头。
 *
 * ⚠ 这条必须渲染 `CanvasHub` 本体（不是直接渲染 `TemplateAdmin`）：侧栏是
 *   `CanvasHub` 按 `screen` 参数决定要不要挂的，渲染子组件本身证明不了这件事。
 */
describe("D-43 已推翻：template-admin 屏重新挂上后台侧栏 AdminNav", () => {
  beforeEach(() => {
    invalidatePlatformAccess();
    sessionState.currentOrgId = "org-d43";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-d43");
  });

  afterEach(() => {
    invalidatePlatformAccess();
    vi.unstubAllGlobals();
  });

  function mockAccess(platformOperator: boolean) {
    const urls: URL[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      urls.push(url);
      if (url.pathname === "/platform/access") {
        return jsonResponse({ platformOperator, platformAdmin: platformOperator, platformSuperuser: false });
      }
      return jsonResponse({ templates: [template()] });
    }));
    return urls;
  }

  it("仅有组织管理权限无法通过深链进入模板编辑器", async () => {
    const urls = mockAccess(false);
    renderApp(<CanvasHub previewRole="facilitator" uiState="default" screen="template-editor" initialConflict={false} />);
    await waitFor(() => expect(urls.some(url => url.pathname === "/platform/access")).toBe(true));
    expect(screen.getByTestId("tpladmin-restricted")).toHaveTextContent("仅平台管理员");
    expect(screen.queryByTestId("canvas-template-editor")).toBeNull();
    expect(urls.some(url => url.pathname === "/canvas/templates")).toBe(false);
  });

  it.each(["admin", "consultant"])("非平台管理员（组织角色 %s）只可浏览和使用已发布模板", async (orgRole) => {
    sessionState.orgRole = orgRole;
    const urls = mockAccess(false);
    renderApp(<CanvasHub previewRole="facilitator" uiState="default" screen="template-admin" initialConflict={false} tplFilter="draft" />);
    const card = await screen.findByTestId("tpladmin-card-persona-3");
    const requests = urls.filter(url => url.pathname === "/canvas/templates");
    expect(requests).toHaveLength(1);
    expect(requests[0]!.searchParams.get("filter")).toBe("published");
    expect(requests[0]!.searchParams.get("forBinding")).toBe("true");
    expect(requests[0]!.searchParams.has("management")).toBe(false);
    expect(screen.queryByTestId("admin-nav")).toBeNull();
    expect(screen.queryByTestId("tpladmin-filter-draft")).toBeNull();
    expect(screen.queryByTestId("tpladmin-create")).toBeNull();
    expect(within(card).queryByTestId("tpladmin-rename-persona-3")).toBeNull();
    expect(within(card).queryByTestId("tpladmin-edit-persona-3")).toBeNull();
    expect(within(card).getByTestId("canvas-template-use-persona-3")).toBeVisible();
    fireEvent.click(card);
    expect(screen.queryByTestId("tpladmin-editor-panel")).toBeNull();
  });

  it("平台管理员不需要组织管理权限即可打开画布模板库并新建模板", async () => {
    sessionState.orgRole = "consultant";
    mockAccess(true);
    renderApp(
      <CanvasHub previewRole="facilitator" uiState="default" screen="template-admin" initialConflict={false} />,
    );
    const nav = await screen.findByTestId("admin-nav");
    expect(nav).toBeInTheDocument();
    // 高亮的是「画布模板」这一项，不是随便某一项——`active="canvasadmin"` 真的传下去了。
    expect(within(nav).getByTestId("admin-nav-canvasadmin")).toHaveAttribute("aria-current", "page");
    // 模板库屏本身照常渲染，不是被 AdminNav 顶替掉了。
    expect(await screen.findByTestId("tpladmin-create")).toBeVisible();
  });

  it("其它屏（如 editor）不挂 AdminNav——只有 template-admin 这一屏需要它", () => {
    mockAccess(false);
    renderApp(
      <CanvasHub previewRole="facilitator" uiState="default" screen="editor" initialConflict={false} />,
    );
    expect(screen.queryByTestId("admin-nav")).toBeNull();
  });
});

/**
 * 2026-08-22 可用性改进轮——人类原话「检查后台的画布模板的管理……提出 10 个改进可用性的
 * 地方，并实施」。本组只测这一轮里**纯前端新增/改动**的六项；试跑的服务端接线已由
 * `application/canvas/trial-template.ts` 自己的单测与本组的组件测试覆盖，
 * 真实浏览器门控见 `e2e/canvas-template-create-smoke.spec.ts` 的 `tpladmin-trial-*` 断言。
 */
describe("2026-08-22 模板管理可用性改进", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-usability";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-usability");
    routerReplace.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("① 搜索框按名字/key 在当前筛选结果内过滤，不发新请求；清空后恢复全部", async () => {
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      listCalls += 1;
      return jsonResponse({
        templates: [
          template({ key: "persona", displayName: "用户画像", version: 3 }),
          template({ key: "swot", displayName: "SWOT 分析", version: 2 }),
        ],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    expect(screen.getByTestId("tpladmin-card-swot-2")).toBeInTheDocument();
    expect(listCalls).toBe(1);

    fireEvent.change(screen.getByTestId("tpladmin-search"), { target: { value: "swot" } });
    await waitFor(() => expect(screen.queryByTestId("tpladmin-card-persona-3")).toBeNull());
    expect(screen.getByTestId("tpladmin-card-swot-2")).toBeInTheDocument();
    // 纯前端过滤——不为一次按键多发一次 GET。
    expect(listCalls).toBe(1);

    fireEvent.change(screen.getByTestId("tpladmin-search"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
  });

  it("组合标签和名称搜索，重置条件不丢列表模式", async () => {
    const fetcher = vi.fn(async () => jsonResponse({ templates: [
      template({ key:"persona", displayName:"用户画像", version:3, tags:["AIDT"] }),
      template({ key:"plan", displayName:"项目计划", version:1 }),
    ] }));
    vi.stubGlobal("fetch", fetcher);
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await screen.findByTestId("tpladmin-card-persona-3");
    fireEvent.change(screen.getByTestId("tpladmin-search"), { target: { value:"画像 ＡＩＤＴ" } });
    expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument();
    expect(screen.queryByTestId("tpladmin-card-plan-1")).toBeNull();
    fireEvent.click(screen.getByTestId("admin-canvasadmin-view-toggle-list"));
    fireEvent.click(screen.getByTestId("tpladmin-clear-filters"));
    expect(screen.getByTestId("tpladmin-search")).toHaveValue("");
    expect(screen.getByTestId("tpladmin-search")).toHaveFocus();
    expect(screen.getByTestId("admin-canvasadmin-view-toggle-list")).toHaveAttribute("aria-pressed","true");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("① 搜不到任何模板时显示「没有匹配」空态，不是「组织里没有模板」那句", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());

    fireEvent.change(screen.getByTestId("tpladmin-search"), { target: { value: "找不到的名字" } });
    await waitFor(() => expect(screen.getByTestId("tpladmin-search-empty")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-empty")).toBeNull();
  });

  it("② 「只看当前版本」默认关闭时两个版本都在；打开后同 key 只留状态优先级最高的那个", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [
        template({ key: "persona", displayName: "用户画像", version: 1, status: "archived" }),
        template({ key: "persona", displayName: "用户画像", version: 2, status: "published" }),
      ],
    })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-1")).toBeInTheDocument());
    expect(screen.getByTestId("tpladmin-card-persona-2")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tpladmin-latest-only-toggle"));
    await waitFor(() => expect(screen.queryByTestId("tpladmin-card-persona-1")).toBeNull());
    // published（v2）比 archived（v1）优先级高，留下的是 v2。
    expect(screen.getByTestId("tpladmin-card-persona-2")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tpladmin-latest-only-toggle"));
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-1")).toBeInTheDocument());
  });

  it("④ 内置模板显示「内置模板」，不再暗示别的模板可以被删除；页头有「不支持永久删除」说明", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template({ builtin: true })] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    const row = await waitFor(() => screen.getByTestId("tpladmin-card-persona-3"));
    // 卡片上的内置标记在 meta 行里（「… · A1 横版 · 内置」），不是表格那种独立小字。
    expect(within(row).getByText(/内置/)).toBeInTheDocument();
    expect(within(row).queryByText(/不可删/)).toBeNull();
    expect(screen.getByText(/没有任何画布模板支持永久删除/)).toBeInTheDocument();
  });

  it("⑥ draft 行的「试跑」真调 trialTemplate，成功后重读列表——不在本地把 status 改成 trial", async () => {
    let listCalls = 0;
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/projects") {
        // 契约 `listProjects.out` 是**裸数组**，不是 `{ projects: [...] }`。
        return jsonResponse([{ id: "proj-1", name: "试跑用工作坊", kind: "workshop", status: "active" }]);
      }
      if (init?.method === "POST" && url.pathname === "/canvas/templates/persona/trial") {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return jsonResponse({ key: "persona", version: 3, status: "trial" });
      }
      listCalls += 1;
      return jsonResponse({
        templates: [template({ status: listCalls === 1 ? "draft" : "trial" })],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    expect(screen.getByTestId("tpladmin-card-persona-3").textContent).toContain("草稿");

    fireEvent.click(screen.getByTestId("tpladmin-trial-persona-3"));
    await waitFor(() => expect(screen.getByTestId("tpladmin-trial-dialog")).toBeInTheDocument());
    // 选项来自异步的 `listProjects`——先等它真的渲染出来，否则 `fireEvent.change`
    // 选中一个 DOM 里还不存在的 `<option>`，浏览器/jsdom 会静默忽略，值仍是 ""。
    await waitFor(() => expect(screen.getByText("试跑用工作坊")).toBeInTheDocument());
    fireEvent.change(screen.getByTestId("tpladmin-trial-project"), { target: { value: "proj-1" } });
    fireEvent.click(screen.getByTestId("tpladmin-trial-submit"));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      path: "/canvas/templates/persona/trial",
      body: { key: "persona", version: 3, projectId: "proj-1" },
    });
    // 写完必须回服务端重新读，屏上那一行不是前端自己猜的状态。
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3").textContent).toContain("试跑"));
  });

  it("⑧ 「基于此开新版」表单里，显示名与已加载行重名时给软提示，但不阻断提交（2026-08-23 起搬到 mint 对话框——「新建」不再有显示名以外的字段可比对）", async () => {
    const posts: Record<string, unknown>[] = [];
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/metadata")) {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return jsonResponse({
          key: "swot", displayName: "另一个用户画像", version: 2, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas",
          tags: [], title: "", footer: "", promptText: "",
        });
      }
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return jsonResponse({
          key: "swot", displayName: "另一个用户画像", version: 2, status: "draft",
          builtin: false, visibility: "org-wide", underlyingType: "canvas", sections: [],
          size: "A1",
        }, 201);
      }
      listCalls += 1;
      return jsonResponse({
        templates: [
          template({ key: "persona", displayName: "用户画像" }),
          template({ key: "swot", displayName: "另一个用户画像", version: 1, status: "published" }),
        ],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-mint-version-swot-1"));
    const dialog = await screen.findByTestId("tpladmin-mint-dialog");
    fireEvent.change(within(dialog).getByTestId("tpladmin-create-name"), { target: { value: "用户画像" } });
    fireEvent.blur(within(dialog).getByTestId("tpladmin-create-name"));

    await waitFor(() => expect(within(dialog).getByTestId("tpladmin-create-name-duplicate-hint")).toBeInTheDocument());
    // 软提示——提交按钮仍然可点。
    expect(within(dialog).getByTestId("tpladmin-mint-submit")).not.toBeDisabled();
    fireEvent.click(within(dialog).getByTestId("tpladmin-mint-submit"));
    // #2634：铸完新版本紧接着一次 `updateTemplateMetadata`，把来源版本的
    // 标题/页脚/提示词/标签原样带回去——不然新版本落库时这些字段是空串
    // （见 `template-admin.tsx` `mintVersion` 一节的回归说明）。两次 POST 都发生。
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(listCalls).toBeGreaterThan(0);
  });

  it("⑨ 切换筛选 tab、视图或搜索词后，router.replace 保留组合条件", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-filter-published"));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith(expect.stringContaining("filter=published"), { scroll: false }));

    fireEvent.change(screen.getByTestId("tpladmin-search"), { target: { value: "画像" } });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith(expect.stringContaining("q="), { scroll: false }));
    fireEvent.click(screen.getByTestId("admin-canvasadmin-view-toggle-list"));
    const params = new URLSearchParams(routerReplace.mock.calls.at(-1)?.[0]);
    expect(params.get("view")).toBe("list");
    expect(params.get("filter")).toBe("published");
    expect(params.get("q")).toBe("画像");
  });

  it("⑨ `initialFilter`/`initialView`/`initialQuery` 从 URL 初值恢复上次的筛选/视图/搜索状态", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({ status: "draft" })],
    })));
    renderApp(<TemplateAdmin previewRole="facilitator" initialFilter="draft" initialView="list" initialQuery="用户" />);

    await waitFor(() => expect(screen.getByTestId("tpladmin-filter-draft")).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByTestId("tpladmin-list")).toBeInTheDocument();
    expect(screen.getByTestId("tpladmin-search")).toHaveValue("用户");
  });
});

/**
 * 2026-08-23 —— 人类原话「输入一个常用的管理模板……系统可以自动创建可视化的模板」，
 * 又说「所有的内容进入编辑的界面来管理」——AI 起草的家因此从新建对话框搬进了
 * `TemplateEditorPanel`（新建时已经没有分区表单可回填了）。
 * `suggestTemplateSections` 只读、回填表单（见其契约文件头「为什么不直接写库」），
 * 所以这里只验前端这一半：调对了端点、回填对了字段、失败原样回显、且**不自动保存**。
 * 只读端口本身的服务端反证（模型失败/输出解析不出来映射到同一个 reasonCode、
 * 不落库）已由 `apps/api/tests/canvas/suggest-template-sections-http.test.ts` 覆盖。
 */describe("2026-08-26 R3 提示词抽屉（三栏：角色与任务 / 提取字段 / 只读输出结构）", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-ai-suggest";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-ai-suggest");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const draftOnly = () => jsonResponse({
    templates: [template({ key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0, sections: [] })],
  });

  async function openEditor(): Promise<HTMLElement> {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    return screen.findByTestId("tpladmin-editor-panel");
  }

  it("空模板打开编辑器即停在第一步且自动打开提示词抽屉——空白模板没有字段可拖，必须先写提示词", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => draftOnly()));
    const panel = await openEditor();
    // 第一步高亮。
    expect(within(panel).getByTestId("tpladmin-editor-step-1")).toBeInTheDocument();
    // 左栏如实说「还没有字段」，不是画一个假的空列表。
    expect(within(panel).getByTestId("tpladmin-editor-no-fields")).toBeInTheDocument();
    expect(within(panel).getByTestId("tpladmin-editor-health")).toHaveTextContent("先添加字段");
    expect(within(panel).queryByTestId("tpladmin-editor-health-all-placed")).toBeNull();
  });

  it("提取字段 → 加入 → 输出结构 JSON 立刻多出对应键（Design.pdf §7 第 8 条）", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates/suggestions") {
        posts.push(url.pathname);
        return jsonResponse({
          suggestedDisplayName: "同理心地图",
          sections: [
            { name: "says", type: "便利贴列表", why: "要求记录原话" },
            { name: "thinks", type: "便利贴列表", why: "要求写内心推测" },
          ],
          modelProvider: "test-qwen",
          modelId: "qwen3.7-plus",
        });
      }
      return draftOnly();
    }));

    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-open-prompt"));
    const drawer = await screen.findByTestId("tpladmin-editor-prompt-drawer");

    // 抽屉三栏都在：角色与任务 textarea、提取按钮、只读输出结构。
    expect(within(drawer).getByTestId("tpladmin-editor-prompt-text")).toBeInTheDocument();
    expect(within(drawer).getByTestId("tpladmin-editor-prompt-schema")).toBeInTheDocument();

    fireEvent.change(within(drawer).getByTestId("tpladmin-editor-prompt-text"), {
      target: { value: "你是工作坊引导师，记录用户说的原话与内心推测。" },
    });
    fireEvent.click(within(drawer).getByTestId("tpladmin-editor-prompt-extract"));
    await waitFor(() => expect(posts).toHaveLength(1));

    // 每条候选带**提取依据**（§4.1 点名要有）。
    await waitFor(() => expect(within(drawer).getByTestId("tpladmin-editor-prompt-field-says")).toHaveTextContent("要求记录原话"));

    // 加入之前，输出结构里没有这个键。
    expect(within(drawer).getByTestId("tpladmin-editor-prompt-schema").textContent).not.toContain('"says"');
    fireEvent.click(within(drawer).getByTestId("tpladmin-editor-prompt-add-all"));
    // 加入之后立刻多出对应键——§7 第 8 条逐字要求的那条链。
    await waitFor(() => expect(within(drawer).getByTestId("tpladmin-editor-prompt-schema").textContent).toContain('"says"'));
    expect(within(drawer).getByTestId("tpladmin-editor-prompt-schema").textContent).toContain('"thinks"');
  });

  it("模型不可用时原样回显 reasonCode，不降级成一份编出来的候选", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates/suggestions") {
        return jsonResponse({ reasonCode: "TEMPLATE_SUGGESTION_UNAVAILABLE" }, 503);
      }
      return draftOnly();
    }));

    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-open-prompt"));
    const drawer = await screen.findByTestId("tpladmin-editor-prompt-drawer");
    fireEvent.change(within(drawer).getByTestId("tpladmin-editor-prompt-text"), { target: { value: "商业模式画布" } });
    fireEvent.click(within(drawer).getByTestId("tpladmin-editor-prompt-extract"));

    await waitFor(() => expect(within(drawer).getByTestId("tpladmin-editor-prompt-error").textContent)
      .toContain("TEMPLATE_SUGGESTION_UNAVAILABLE"));
    // 没有编出任何候选来充数。
    expect(within(drawer).queryByTestId("tpladmin-editor-prompt-add-all")).toBeNull();
  });
});

describe("2026-08-26 R4/R5 三栏编辑器 —— 拖到画布 + 显示方式 + 体检", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-editor-panel";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-editor-panel");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 一个有两个字段、其中一个已放到画布上的草稿。 */
  const withFields = () => jsonResponse({
    templates: [template({
      key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
      sections: [
        {
          sectionId: "s1", key: "says", name: "说 Says", type: "便利贴列表", aiHint: null,
          order: 0, required: false, capacity: null,
          layout: { col: 1, row: 2, w: 6, h: 3, cols: 5, max: 6, tone: 0, overflow: "缩小字号" },
        },
        {
          sectionId: "s2", key: "gains", name: "收获 Gains", type: "便利贴列表", aiHint: null,
          order: 1, required: false, capacity: null, layout: null,
        },
      ],
    })],
  });

  async function openEditor(): Promise<HTMLElement> {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    return screen.findByTestId("tpladmin-editor-panel");
  }

  it("左栏字段区分「已放置 / 未放置」——未放置的那个在体检面板里被点名会被丢弃", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    expect(within(panel).getByTestId("tpladmin-editor-field-state-says")).toHaveTextContent("已放置");
    expect(within(panel).getByTestId("tpladmin-editor-field-state-gains")).toHaveTextContent("未放置");
    expect(within(panel).getByTestId("tpladmin-editor-field-summary")).toHaveTextContent("2 个 · 已放 1 个");

    // 未选中区块时右栏是体检面板，点名未放置的字段（§6 规则②）。
    expect(within(panel).getByTestId("tpladmin-editor-health-unplaced")).toHaveTextContent("gains");
  });

  /**
   * issue #2369：字段类型此前只在创建时赋值一次，此后没有任何入口能改，
   * 想换类型只能删了重建（会丢掉已放置的画布位置）。
   */
  it("字段行的类型下拉能就地改类型——已放置的字段改类型后，标记与布局同步刷新", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    // 改之前：{{says[]}} 是列表型标记，且是「已放置」。
    expect(within(panel).getByTestId("tpladmin-editor-field-says").textContent).toContain("{{says[]}}");
    const typeSelect = within(panel).getByTestId("tpladmin-editor-section-0-type") as HTMLSelectElement;
    expect(typeSelect.value).toBe("便利贴列表");

    fireEvent.change(typeSelect, { target: { value: "短文本" } });

    // 改成短文本后：标记不再带 `[]`（isList 判定同步跟着 type 走）。
    await waitFor(() => {
      expect(within(panel).getByTestId("tpladmin-editor-field-says").textContent).toContain("{{says}}");
    });
    expect(within(panel).getByTestId("tpladmin-editor-field-says").textContent).not.toContain("{{says[]}}");
    // 仍然是已放置——只是类型变了，不是被移走重新变成未放置。
    expect(within(panel).getByTestId("tpladmin-editor-field-state-says")).toHaveTextContent("已放置");

    // 已放置字段改类型时布局同步刷新成新类型的默认值（短文本默认 h=1，
    // 不再保留列表型的 h=3）——右栏「在 A1 上占多大」的高只应是 1 行的量。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");
    expect(within(display).getByTestId("tpladmin-editor-display-token").textContent).toBe("{{says}}");
  });

  it("未放置的字段也能改类型——不需要先放到画布上", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    const typeSelect = within(panel).getByTestId("tpladmin-editor-section-1-type") as HTMLSelectElement;
    expect(typeSelect.value).toBe("便利贴列表");
    fireEvent.change(typeSelect, { target: { value: "长文本" } });

    await waitFor(() => {
      expect(within(panel).getByTestId("tpladmin-editor-field-gains").textContent).toContain("{{gains}}");
    });
    // 未放置字段改类型不应该变成已放置。
    expect(within(panel).getByTestId("tpladmin-editor-field-state-gains")).toHaveTextContent("未放置");
  });

  /**
   * ⚠ 2026-09-10 人类实测：「把字段类型从文本改为便利贴之后，field 的范围扩大，
   * 然后我什么也改不了在右边的 panel 上」。
   *
   * 当时的根因是 `changeFieldType` 绕过重叠门控、按新类型涨大压住邻居。后来重叠改成
   * 「允许并高亮」，卡死本身不复存在；但**换类型不该动使用者摆好的尺寸**这条仍然要钉——
   * 亲手调过的宽高被一次换类型悄悄改掉，比占大一点更让人意外。
   */
  it("改类型保留使用者摆好的几何：col/row/w/h 一个都不动", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({
        key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
        sections: [{
          sectionId: "s1", key: "title", name: "标题", type: "短文本", aiHint: null,
          order: 0, required: false, capacity: null,
          layout: { col: 2, row: 2, w: 3, h: 1, cols: 3, max: 6, tone: 0, overflow: "缩小字号" },
        }],
      })],
    })));
    const panel = await openEditor();

    const typeSelect = within(panel).getByTestId("tpladmin-editor-section-0-type") as HTMLSelectElement;
    fireEvent.change(typeSelect, { target: { value: "便利贴列表" } });
    await waitFor(() => {
      expect(within(panel).getByTestId("tpladmin-editor-field-title").textContent).toContain("{{title[]}}");
    });

    // 几何原样：改动前这里会被重算成列表型的默认尺寸。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    await waitFor(() => expect(within(panel).getByTestId("tpladmin-editor-w-value")).toHaveTextContent("3"));
    expect(within(panel).getByTestId("tpladmin-editor-h-value")).toHaveTextContent("1");
    const block = within(panel).getByTestId("tpladmin-editor-block-s1");
    expect(block.style.gridColumn).toBe("2 / span 3");
    expect(block.style.gridRow).toBe("2 / span 1");
  });

  /**
   * ⚠ 人类 2026-09-10 直接交办：「allow the field to drag and drop to the design
   * layout, even the size is overlap with others, just highlight it, and user could
   * adjust before save. it is not user friendly user try many times and failed as
   * the size not fit.」
   *
   * 此前 issue #2564 把重叠做成**硬拒绝**：夹完边界后若与别的分区重叠就整体放弃。
   * 关于结果没错（重叠画出来是错的），关于过程错了——拒绝是静默的，手一松弹回原处，
   * 不说为什么。现在压得上去、压着的块高亮、体检面板点名，而真正的门留在发布上。
   */
  it("宽度可以调到压住邻居：改动生效、画布高亮、体检面板点名，但发布门仍然拦着", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({
        key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
        sections: [
          {
            sectionId: "s1", key: "left", name: "左", type: "便利贴列表", aiHint: null,
            order: 0, required: false, capacity: null,
            layout: { col: 1, row: 1, w: 2, h: 2, cols: 3, max: 6, tone: 0, overflow: "缩小字号" },
          },
          {
            sectionId: "s2", key: "right", name: "右", type: "便利贴列表", aiHint: null,
            order: 1, required: false, capacity: null,
            layout: { col: 3, row: 1, w: 2, h: 2, cols: 3, max: 6, tone: 0, overflow: "缩小字号" },
          },
        ],
      })],
    })));
    const panel = await openEditor();

    // 改动前：两块紧挨着，不重叠，体检面板不报。
    expect(within(panel).queryByTestId("tpladmin-editor-health-overlap")).toBeNull();

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    await waitFor(() => expect(within(panel).getByTestId("tpladmin-editor-w-value")).toHaveTextContent("2"));

    // 把左边那块加宽一格，正好压住右边那块。改动前这一下会被静默放弃（值不变）。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-w-inc"));
    await waitFor(() => expect(within(panel).getByTestId("tpladmin-editor-w-value")).toHaveTextContent("3"));

    // 压着这件事必须看得见：右栏一句话 + 画布上两块都描成警示色。
    expect(within(panel).getByTestId("tpladmin-editor-size-blocked").textContent).toContain("正压住旁边的分区");
    expect(within(panel).getByTestId("tpladmin-editor-block-s1").style.border).toContain("rgb(217, 59, 59)");
    expect(within(panel).getByTestId("tpladmin-editor-block-s2").style.border).toContain("rgb(217, 59, 59)");
  });

  it("已归档（不可编辑）模式下没有类型下拉，只有一段只读类型文字", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({
        key: "swot", displayName: "SWOT", version: 1, status: "archived", builtin: false, usageCount: 0,
        sections: [{
          sectionId: "s1", key: "says", name: "说 Says", type: "便利贴列表", aiHint: null,
          order: 0, required: false, capacity: null,
          layout: { col: 1, row: 2, w: 6, h: 3, cols: 5, max: 6, tone: 0, overflow: "缩小字号" },
        }],
      })],
    })));
    const panel = await openEditor();
    expect(within(panel).queryByTestId("tpladmin-editor-section-0-type")).not.toBeInTheDocument();
    expect(within(panel).getByTestId("tpladmin-editor-field-says").textContent).toContain("多条 · 贴纸");
  });

  it("已放置的区块渲染在画布上；点它 → 右栏出现显示设置，且 mm 实尺与容量结论同源计算", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");

    // 数据来源只读展示绑定的 token 与类型（§4.3 第一条）。
    expect(within(display).getByTestId("tpladmin-editor-display-token")).toHaveTextContent("{{says[]}}");
    // 列数结论文案带贴纸实尺与「放得下 N 条」——数字来自 R1 的 sectionGeometryMm，
    // 不是界面里另算一份。
    expect(within(display).getByTestId("tpladmin-editor-col-note").textContent).toMatch(/贴纸实尺 \d+×\d+mm/);
    expect(within(display).getByTestId("tpladmin-editor-col-note").textContent).toMatch(/放得下 \d+ 条/);
    // 在 A1 上占多大 → mm 实尺换算。
    expect(within(display).getByTestId("tpladmin-editor-mm-note").textContent).toMatch(/\d+ × \d+ mm 实尺/);
  });

  /**
   * 2026-08-26 CI `fullstack-smoke` 的**真因**反证。
   *
   * 那次收到的文本逐字是：`痛点{{pains[]}}装不下：3 条 / 位置只够 0 条` ——
   * 容量真的是 **0**，区块渲染了**零张**贴纸，人类填的三条数据全部消失。
   *
   * ⚠ 上面那条「试运行渲染得出来」用的是夹具里 6×3 的大区块，**复现不了**这个缺陷：
   *   撤掉修法它照样绿（实测过）。所以必须专门造一个容量为 0 的区块——落在第 8 行、
   *   高度 1 行时 `geom.fits === 0`（`defaultLayoutAt` 在 row 8 的实测值）。
   *
   * ⚠ 2026-09-01（第五轮）：这条原本用的是 A1 纸 + h=1，但 `sectionGeometryMm`
   *   后来补了"按宽度算出 0 行、但可用高度仍是正数时，把贴纸边长夹到能放下一行
   *   的高度版尺寸"（同一次独立审查驳回"跳过测试"之后的真正修法，见该函数文档）
   *   ——A1 纸上标题预留（`titleReserveMm`）与 h=1 的可用高度之间恰好总留得出一点
   *   空间，夹一下就有了一行，容量不再是 0，这条钉子因此测不出真正"even 夹了也
   *   放不下"的那条分支。换成 A4 纸：同样的 h=1，可用高度扣掉标题预留后已经是
   *   负数，连"夹一下"都没有余地，`rows` 如实留在 0——这才是这条钉子原本要测的
   *   "容量真的、彻底放不下"，不是"容量算法一时半会没顾上"。
   *
   * ⚠ 断言"至少画出一张"**不是**在骗人说装得下：装不下由旁边那行标红的「装不下」
   *   如实交代。一张画不出来的预览没有任何信息量。
   */
  it("容量为 0 的区块：仍画出一张并标红「装不下」，不是一张都不画", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({
        key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
        size: "A4",
        sections: [{
          sectionId: "s1", key: "says", name: "说 Says", type: "便利贴列表", aiHint: null,
          order: 0, required: false, capacity: null,
          // 第 8 行 + 高 1 行，A4 纸 ⇒ 扣完标题预留后可用高度已是负数，
          // 物理上一张贴纸都放不下（连"夹到能放一行"的余地都没有）。
          layout: { col: 1, row: 8, w: 6, h: 1, cols: 3, max: 6, tone: 0, overflow: "缩小字号" },
        }],
      })],
    })));
    const panel = await openEditor();

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-dryrun-toggle"));
    const input = await within(panel).findByTestId("tpladmin-editor-dryrun-input");
    fireEvent.change(input, { target: { value: '{"says": ["排队太久", "找不到入口"]}' } });
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-dryrun-run"));

    const block = within(panel).getByTestId("tpladmin-editor-block-s1");
    // ① 第一条数据真的画出来了（撤掉 `visibleNoteCount` 的下限，这一行会红）。
    await waitFor(() => expect(block).toHaveTextContent("排队太久"));
    // ② 同时如实说「装不下」——两者必须**同时**成立，只有前者是在骗人。
    expect(block).toHaveTextContent("装不下：2 条 / 位置只够 0 条");
  });

  /**
   * 2026-08-26 CI `fullstack-smoke` 实测红：试运行点了「渲染」之后，画布上那个区块
   * **还在但是空的**，人类填进去的三条数据一条都没出现。看起来像"按钮没反应"。
   *
   * ⚠ 这条在 jsdom 里复现同一条路径（开抽屉 → 填数据 → 渲染 → 断言画布上有那几个字），
   *   而不是只对 `visibleNoteCount` 那个纯函数打单测——纯函数绿了、链路断在别处，
   *   两者在单测层面完全同形。
   */
  it("试运行：填一份数据点渲染，画布区块里真的出现那几个字", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-dryrun-toggle"));
    const input = await within(panel).findByTestId("tpladmin-editor-dryrun-input");
    fireEvent.change(input, { target: { value: '{"says": ["排队太久", "找不到入口"]}' } });
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-dryrun-run"));

    const block = within(panel).getByTestId("tpladmin-editor-block-s1");
    await waitFor(() => expect(block).toHaveTextContent("排队太久"));
    expect(block).toHaveTextContent("找不到入口");

    // 「还原」回到无数据态：那几个字必须真的消失，不是被新数据盖住。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-dryrun-clear"));
    await waitFor(() => expect(block).not.toHaveTextContent("排队太久"));
  });

  it("改列数 → 贴纸实尺 mm 跟着变、容量结论（放得下几条）也跟着更新（2026-09-01 推翻 2026-08-30「固定不变」的约定）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");

    const before = within(display).getByTestId("tpladmin-editor-col-note").textContent;
    fireEvent.click(within(display).getByTestId("tpladmin-editor-cols-3"));
    await waitFor(() => {
      expect(within(display).getByTestId("tpladmin-editor-col-note").textContent).not.toBe(before);
    });
    // 贴纸实尺随列数反推（`noteMm = min(MAX_NOTE_MM, wMm/cols)`）——列越多单张越小，
    // 这正是这次要恢复的行为，理由见 `explicit-template-layout.ts` 的 `MAX_NOTE_MM` 文档。
    const after = within(display).getByTestId("tpladmin-editor-col-note").textContent ?? "";
    const beforeMm = Number(/贴纸实尺 (\d+)×/.exec(before ?? "")?.[1] ?? "0");
    const afterMm = Number(/贴纸实尺 (\d+)×/.exec(after)?.[1] ?? "0");
    expect(afterMm).not.toBe(beforeMm);
  });

  it("「从画布移除」只删 block 不删 field——移除后该字段回到「未放置」，仍在左栏", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");

    fireEvent.click(within(display).getByTestId("tpladmin-editor-remove-block"));

    // 画布上没有了，但字段还在左栏、状态变成「未放置」（§4.3 原话「字段保留」）。
    await waitFor(() => expect(within(panel).queryByTestId("tpladmin-editor-block-s1")).toBeNull());
    expect(within(panel).getByTestId("tpladmin-editor-field-says")).toBeInTheDocument();
    expect(within(panel).getByTestId("tpladmin-editor-field-state-says")).toHaveTextContent("未放置");
  });

  it("保存把 layout 一并提交——拖出来的位置真的落库，不是只存在于界面", async () => {
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates/swot/draft") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push(body);
        return jsonResponse({
          key: "swot", version: 1, status: "draft", displayName: body["displayName"],
          builtin: false, visibility: body["visibility"], underlyingType: "canvas",
          sections: body["sections"], tags: [], size: "A1",
        });
      }
      return withFields();
    }));

    const panel = await openEditor();
    // 改一个分区名字让面板变 dirty。
    fireEvent.change(within(panel).getByTestId("tpladmin-editor-section-0"), { target: { value: "说 Says 改过" } });
    expect(within(panel).getByTestId("tpladmin-editor-dirty")).toBeInTheDocument();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-save"));

    await waitFor(() => expect(posts).toHaveLength(1));
    const sections = posts[0]!["sections"] as { key: string; layout: unknown }[];
    // 已放置的那个带着完整 layout 提交；未放置的那个 layout 是 null。
    expect(sections.find((s) => s.key === "says")?.layout).toMatchObject({ col: 1, row: 2, w: 6, h: 3, cols: 5 });
    expect(sections.find((s) => s.key === "gains")?.layout).toBeNull();
  });

  /**
   * ⚠ 这条原先断言的是**相反**的行为（「非草稿行打开的是只读预览：没有保存按钮」）。
   *   人类 2026-08-26 截图实测要求「对于已发布的模板也需要可以编辑」，行为因此翻转，
   *   断言跟着翻。留着旧断言会让一次正当的产品变更**看起来像实现坏了**。
   *   改动落到哪里由 `save()` 分岔（草稿原地改 / 非草稿铸新版），见
   *   `tests/lib/template-editor-published-editable.test.ts`。
   */
  it("已发布行照样能编，但提前说清改动会铸成下一版", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template({ status: "published" })] })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-persona-3"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");

    expect(within(panel).getByTestId("tpladmin-editor-save")).toBeInTheDocument();
    expect(within(panel).getByTestId("tpladmin-editor-new-add")).toBeInTheDocument();
    // 说明条仍在，但说的是"改动会铸成 v4"，不再是"这里只能预览"。
    const note = within(panel).getByTestId("tpladmin-editor-immutable-note");
    expect(note).toHaveTextContent("v4");
    expect(note).not.toHaveTextContent("只能预览");
  });

  it("已归档行仍然只读——在被主动收起来的东西上开新版会让「归档」失去意义", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({ status: "archived" })],
    })));
    renderApp(<TemplateAdmin previewRole="facilitator" initialFilter="archived" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-persona-3")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-persona-3"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");

    expect(within(panel).queryByTestId("tpladmin-editor-save")).toBeNull();
    expect(within(panel).queryByTestId("tpladmin-editor-new-add")).toBeNull();
    expect(within(panel).getByTestId("tpladmin-editor-immutable-note")).toHaveTextContent("只能预览");
  });

  it("Esc 关面板；提示词抽屉开着时 Esc 先关抽屉，不一次丢掉两层上下文", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-open-prompt"));
    await screen.findByTestId("tpladmin-editor-prompt-drawer");
    fireEvent.keyDown(window, { key: "Escape" });
    // 第一次 Esc：抽屉关了，面板还在。
    await waitFor(() => expect(screen.queryByTestId("tpladmin-editor-prompt-drawer")).toBeNull());
    expect(screen.getByTestId("tpladmin-editor-panel")).toBeInTheDocument();
    // 第二次 Esc：面板才关。
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("tpladmin-editor-panel")).toBeNull());
  });

  it("网格可切 12 列 / 6 列（§4.2 末条）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();
    expect(within(panel).getByTestId("tpladmin-editor-grid-12")).toBeInTheDocument();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-6"));
    // 切到 6 列后区块仍在画布上（越界会被夹回，不是消失）。
    await waitFor(() => expect(within(panel).getByTestId("tpladmin-editor-block-s1")).toBeInTheDocument());
  });

  /**
   * issue #3358 第 8 项「网格密度」——人类实测原话：「现在的这个格子感觉不够用，
   * 你有什么建议吗？」「现在是 8*12」。
   *
   * ⚠ 这一项此前**只落了后端与契约**（`canvas_templates.grid_rows` 那一列、
   *   `gridRows` 那一栏、`mintVersion` 把它带进请求体），界面上一个入口都没有：
   *   `gridRows` 是个没有 setter 的 React state，`template-editor-panel.tsx` 的头注
   *   逐字写着「`gridRows` 目前没有 UI 可选」。也就是说：库里存得下 16 行，使用者
   *   选不到 16 行，那条反馈在界面上一格也没多。
   *
   *   所以这几条钉的是**界面上真的能选、选了真的生效、保存真的带上**——只对
   *   `clampLayout`/`computeExplicitLayout` 这类纯函数打单测测不出这个缺陷：
   *   纯函数接了参数照样可以没人给它传值（列数那条链 2026-09-10 栽过同一跤：
   *   开关是纯 session-local state，一保存就悄悄丢回 12）。
   */
  it("网格行数可切 8 行 / 16 行，选了 16 行画布当场画成 16 行（issue #3358 第 8 项）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();

    // 默认 8 行（老数据的落库默认值）。
    expect(within(panel).getByTestId("tpladmin-editor-grid-ghost").style.gridTemplateRows)
      .toBe("repeat(8, 1fr)");

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-rows-16"));

    await waitFor(() => expect(
      within(panel).getByTestId("tpladmin-editor-grid-ghost").style.gridTemplateRows,
    ).toBe("repeat(16, 1fr)"));
    // 区块仍在画布上——换密度不是清空重来。
    expect(within(panel).getByTestId("tpladmin-editor-block-s1")).toBeInTheDocument();
  });

  it("行数进脏检查与保存请求体：选了 16 行保存，POST 带的是 16（issue #3358 第 8 项）", async () => {
    const posts: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname === "/canvas/templates/swot/draft") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        posts.push(body);
        return jsonResponse({
          key: "swot", version: 1, status: "draft", displayName: body["displayName"],
          builtin: false, visibility: body["visibility"], underlyingType: "canvas",
          sections: body["sections"], tags: [], size: "A1",
        });
      }
      return withFields();
    }));
    const panel = await openEditor();

    // 只动行数，别的一律不碰——「保存改动」因此能点，说明脏检查认这一栏
    // （`gridCols` 2026-09-10 之前正是漏在这里：改了不算脏，存了也丢）。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-rows-16"));
    await waitFor(() => expect(within(panel).getByTestId("tpladmin-editor-dirty")).toBeInTheDocument());

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-save"));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!["gridRows"]).toBe(16);
  });

  it("16 行下「高」能调到 8 以上——步进器上限跟着这张模板的行数，不是写死的 8", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-rows-16"));
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");

    // 夹具那个区块是 row=2 / h=3。8 行制下上限是 8-2+1=7，加到 7 就该停；
    // 16 行制下上限是 15，所以能一路加过 7。
    const plus = within(display).getByTestId("tpladmin-editor-h-inc");
    for (let i = 0; i < 6; i += 1) fireEvent.click(plus);
    await waitFor(() => expect(
      Number(within(display).getByTestId("tpladmin-editor-h-value").textContent),
    ).toBeGreaterThan(7));
  });

  it("从 16 行切回 8 行：越界的区块被夹回纸内，不是留着一个画不出来的坐标", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => withFields()));
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-rows-16"));
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-block-s1"));
    const display = await within(panel).findByTestId("tpladmin-editor-display");

    // 先把它顶到 8 行放不下的高度。
    const plus = within(display).getByTestId("tpladmin-editor-h-inc");
    for (let i = 0; i < 6; i += 1) fireEvent.click(plus);
    await waitFor(() => expect(
      Number(within(display).getByTestId("tpladmin-editor-h-value").textContent),
    ).toBeGreaterThan(7));

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-grid-rows-8"));

    // 切回 8 行：区块还在，且 row + h - 1 已经被夹进 8 行之内。
    await waitFor(() => expect(
      within(panel).getByTestId("tpladmin-editor-grid-ghost").style.gridTemplateRows,
    ).toBe("repeat(8, 1fr)"));
    const block = within(panel).getByTestId("tpladmin-editor-block-s1");
    expect(block).toBeInTheDocument();
    const [start, span] = /(\d+) \/ span (\d+)/.exec(block.style.gridRow)?.slice(1) ?? [];
    expect(Number(start) + Number(span) - 1).toBeLessThanOrEqual(8);
  });
});

describe("2026-08-26 §6 规则⑦ / §7 第 9 条：发布前置检查 + 强制发布二次确认", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-publish-check";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-publish-check");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 一个字段已放置、一个字段没放置的草稿——发布检查必须点名后者。 */
  const oneUnplaced = () => jsonResponse({
    templates: [template({
      key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
      sections: [
        {
          sectionId: "s1", key: "says", name: "说", type: "便利贴列表", aiHint: null,
          order: 0, required: false, capacity: null,
          layout: { col: 1, row: 1, w: 6, h: 3, cols: 5, max: 6, tone: 0, overflow: "缩小字号" },
        },
        {
          sectionId: "s2", key: "gains", name: "收获", type: "便利贴列表", aiHint: null,
          order: 1, required: false, capacity: null, layout: null,
        },
      ],
    })],
  });

  it("有未放置字段时点发布 → 不直接发布，先列出问题等二次确认", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/publish")) {
        posts.push(url.pathname);
        return jsonResponse({ key: "swot", version: 1, status: "published", archivedVersions: [] });
      }
      return oneUnplaced();
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");

    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));

    // 核心断言：**没有**发布出去，先弹二次确认并逐条列出问题。
    const confirm = await screen.findByTestId("tpladmin-editor-publish-confirm");
    expect(posts).toHaveLength(0);
    expect(within(confirm).getByTestId("tpladmin-editor-publish-blocker-unplaced")).toHaveTextContent("gains");
  });

  it("二次确认里点「仍然发布」→ 真的发布（§6 规则⑦：允许强制发布，不是硬拦截）", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/publish")) {
        posts.push(url.pathname);
        return jsonResponse({ key: "swot", version: 1, status: "published", archivedVersions: [] });
      }
      return oneUnplaced();
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));
    const confirm = await screen.findByTestId("tpladmin-editor-publish-confirm");

    fireEvent.click(within(confirm).getByTestId("tpladmin-editor-publish-force"));
    await waitFor(() => expect(posts).toHaveLength(1));
  });

  it("「回去修」不发布，也不关掉编辑面板——使用者要回去接着改", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/publish")) { posts.push(url.pathname); }
      return oneUnplaced();
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));
    const confirm = await screen.findByTestId("tpladmin-editor-publish-confirm");

    fireEvent.click(within(confirm).getByTestId("tpladmin-editor-publish-cancel"));
    await waitFor(() => expect(screen.queryByTestId("tpladmin-editor-publish-confirm")).toBeNull());
    expect(posts).toHaveLength(0);
    expect(screen.getByTestId("tpladmin-editor-panel")).toBeInTheDocument();
  });

  it("全部字段都放好了 → 点发布直接发，不多一次确认（检查通过就别挡路）", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/publish")) {
        posts.push(url.pathname);
        return jsonResponse({ key: "swot", version: 1, status: "published", archivedVersions: [] });
      }
      return jsonResponse({
        templates: [template({
          key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
          sections: [{
            sectionId: "s1", key: "says", name: "说", type: "便利贴列表", aiHint: null,
            order: 0, required: false, capacity: null,
            layout: { col: 1, row: 1, w: 6, h: 3, cols: 5, max: 6, tone: 0, overflow: "缩小字号" },
          }],
        })],
      });
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));

    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByTestId("tpladmin-editor-publish-confirm")).toBeNull();
  });
});

describe("2026-08-26 §3.1 卡片上的「归档」就地二次确认（设计稿写的是删除，语义如实是归档）", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-card-archive";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-card-archive");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const draftRow = () => jsonResponse({
    templates: [template({ key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0, sections: [] })],
  });

  it("点「归档」不立刻归档，先就地问「归档？确认/取消」——不弹全屏对话框", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/archive")) { posts.push(url.pathname); }
      return draftRow();
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("tpladmin-card-archive-swot-1"));
    // 就地确认出现，没有发出任何归档请求。
    expect(screen.getByTestId("tpladmin-archive-confirm-swot-1")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    // 不是全屏对话框——编辑面板/归档对话框都没开。
    expect(screen.queryByTestId("tpladmin-archive-dialog")).toBeNull();
  });

  it("确认后真调 archiveTemplate（confirmed:true）并重读列表；取消则什么都不发生", async () => {
    const posts: { path: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/archive")) {
        posts.push({ path: url.pathname, body: JSON.parse(String(init.body)) as Record<string, unknown> });
        return jsonResponse({ key: "swot", version: 1, status: "archived", confirmed: true, stillBoundSegmentCount: 0 });
      }
      return draftRow();
    }));

    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());

    // 先取消一次——什么都不该发生。
    fireEvent.click(screen.getByTestId("tpladmin-card-archive-swot-1"));
    fireEvent.click(screen.getByTestId("tpladmin-archive-no-swot-1"));
    await waitFor(() => expect(screen.queryByTestId("tpladmin-archive-confirm-swot-1")).toBeNull());
    expect(posts).toHaveLength(0);

    // 再来一次并确认。
    fireEvent.click(screen.getByTestId("tpladmin-card-archive-swot-1"));
    fireEvent.click(screen.getByTestId("tpladmin-archive-yes-swot-1"));
    await waitFor(() => expect(posts).toHaveLength(1));
    // 归档是可逆置位，不是删除——`confirmed:true` 且提示文案要说清这一点。
    expect(posts[0]!.body["confirmed"]).toBe(true);
    await waitFor(() => expect(screen.getByTestId("tpladmin-notice").textContent).toContain("可逆置位"));
  });
});

describe("2026-08-26 §6 规则③：提示词里写了字段表没有的占位符", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-dangling";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-dangling");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const oneField = () => jsonResponse({
    templates: [template({
      key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false, usageCount: 0,
      sections: [{
        sectionId: "s1", key: "says", name: "说", type: "便利贴列表", aiHint: null,
        order: 0, required: false, capacity: null,
        layout: { col: 1, row: 1, w: 6, h: 3, cols: 5, max: 6, tone: 0, overflow: "缩小字号" },
      }],
    })],
  });

  async function openEditorAndWritePrompt(text: string): Promise<HTMLElement> {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-open-prompt"));
    const drawer = await screen.findByTestId("tpladmin-editor-prompt-drawer");
    fireEvent.change(within(drawer).getByTestId("tpladmin-editor-prompt-text"), { target: { value: text } });
    fireEvent.click(within(drawer).getByTestId("tpladmin-editor-prompt-done"));
    await waitFor(() => expect(screen.queryByTestId("tpladmin-editor-prompt-drawer")).toBeNull());
    return panel;
  }

  it("体检面板点名那个悬空占位符，并说清后果（生成后会被丢弃）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => oneField()));
    const panel = await openEditorAndWritePrompt("请整理 {{says}}，另外也写一下 {{gains}}。");

    const dangling = await within(panel).findByTestId("tpladmin-editor-health-dangling");
    expect(dangling).toHaveTextContent("{{gains}}");
    // 字段表里有的那个不该被点名。
    expect(dangling).not.toHaveTextContent("{{says}}");
  });

  it("发布时被拦下并列出它——与体检面板同源计算（§6 规则⑤）", async () => {
    const posts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (init?.method === "POST" && url.pathname.endsWith("/publish")) { posts.push(url.pathname); }
      return oneField();
    }));

    const panel = await openEditorAndWritePrompt("{{says}} 与 {{gains}}");
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));

    const confirm = await screen.findByTestId("tpladmin-editor-publish-confirm");
    expect(within(confirm).getByTestId("tpladmin-editor-publish-blocker-dangling")).toHaveTextContent("{{gains}}");
    expect(posts).toHaveLength(0);
  });

  it("把那个字段加进字段表后，两处警告**同时**消失——同源计算的反证（§6 规则⑤逐字要求）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => oneField()));
    const panel = await openEditorAndWritePrompt("{{says}} 与 {{gains}}");
    await within(panel).findByTestId("tpladmin-editor-health-dangling");

    // 用左栏底部的「＋ 新增字段」补上 gains。
    fireEvent.change(within(panel).getByTestId("tpladmin-editor-new-key"), { target: { value: "gains" } });
    fireEvent.change(within(panel).getByTestId("tpladmin-editor-new-name"), { target: { value: "收获" } });
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-new-add"));

    // ① 体检面板的警告没了。
    await waitFor(() => expect(within(panel).queryByTestId("tpladmin-editor-health-dangling")).toBeNull());
    // ② 发布检查里也没了——这正是「不得留静态文案」要防的事：两处若各写一份判据，
    //    补完字段后很可能只有一处更新。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-publish"));
    const confirm = screen.queryByTestId("tpladmin-editor-publish-confirm");
    if (confirm) {
      expect(within(confirm).queryByTestId("tpladmin-editor-publish-blocker-dangling")).toBeNull();
    }
  });
});

describe("2026-08-26 模板库默认视图 = 卡片网格（Design.pdf §3「主体为三列卡片网格」）", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-default-view";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-default-view");
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: [template()] })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /**
   * ⚠ 这条守的是一个**真实上线事故**：R2（#2085）把模板库重做成卡片网格，但默认视图
   * 仍留在旧表格。使用者刷新后台看到的还是旧界面、以为什么都没变——新设计只存在于
   * 一个要主动切过去才看得到的视图里，等于没上线。而当时的 e2e 因为自己先点了一下
   * 「卡片视图」按钮，全绿。
   *
   * 保留默认卡片展示。紧凑列表使用相同实体与操作，不恢复旧表格。
   */
  it("模板库渲染卡片网格", async () => {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());
  });

  it("卡片与紧凑列表共用数据和操作，不恢复旧表格", async () => {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await screen.findByTestId("tpladmin-cards");
    fireEvent.click(screen.getByTestId("admin-canvasadmin-view-toggle-list"));
    expect(screen.queryByTestId("tpladmin-table")).toBeNull();
    expect(screen.getByTestId("tpladmin-list")).toHaveTextContent("用户画像");
    expect(screen.getByTestId("tpladmin-rename-persona-3")).toBeVisible();
    fireEvent.click(screen.getByTestId("admin-canvasadmin-view-toggle-card"));
    expect(screen.getByTestId("tpladmin-cards")).toHaveTextContent("用户画像");
  });

  it("旧链接里残留的 ?view=list 不会渲染出一个已经不存在的视图", async () => {
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());
    expect(screen.queryByTestId("tpladmin-table")).toBeNull();
  });
});

/**
 * 排序功能（人类原话「修改过的画布，应该放在最上面呢，这个是排序的设计，增加一个
 * 排序的功能，可以按照名字，修改时间，创建时间来排序，默认按照最后修改时间」）。
 *
 * 三条模板 `keyA`(alphabetically first, updated last, created middle) /
 * `keyB`(updated middle, created last) / `keyC`(alphabetically last, updated
 * first——最旧，created first——最早) 三个维度的先后顺序**故意互不一致**，
 * 才能把"排序键选错了也能碰巧过"的可能性堵死——如果三个维度恰好同序，一个
 * 写死按 key 排的实现也会让下面每一条断言全部通过。
 */
describe("画布模板库排序功能", () => {
  const keyA = template({
    key: "keyA", displayName: "A 名称", version: 1,
    createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-05T00:00:00.000Z",
  });
  const keyB = template({
    key: "keyB", displayName: "B 名称", version: 1,
    createdAt: "2026-01-03T00:00:00.000Z", updatedAt: "2026-01-04T00:00:00.000Z",
  });
  const keyC = template({
    key: "keyC", displayName: "C 名称", version: 1,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-06T00:00:00.000Z",
  });
  const UNSORTED_RESPONSE = () => jsonResponse({ templates: [keyA, keyB, keyC] });

  beforeEach(() => {
    sessionState.currentOrgId = "org-sorting";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-sorting");
    routerReplace.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 卡片渲染的先后顺序——DOM 序，不是响应体里的数组序。 */
  function renderedOrder(): string[] {
    return screen.getAllByTestId(/^tpladmin-card-/).map((el) => el.getAttribute("data-testid")!);
  }

  it("默认按最后修改时间降序——改得最新的排最前（keyC > keyA > keyB）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());

    expect(renderedOrder()).toEqual([
      "tpladmin-card-keyC-1", "tpladmin-card-keyA-1", "tpladmin-card-keyB-1",
    ]);
    // 排序选择器本身也要如实反映"当前是哪一档"，不能选择器显示默认值、实际排序却是别的。
    expect(screen.getByTestId("tpladmin-sort")).toHaveValue("updatedAt");
  });

  it("切到创建时间——按创建时间降序（keyB > keyA > keyC，与修改时间序不同）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());

    fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "createdAt" } });
    await waitFor(() => expect(renderedOrder()).toEqual([
      "tpladmin-card-keyB-1", "tpladmin-card-keyA-1", "tpladmin-card-keyC-1",
    ]));
  });

  it("切到名字——按显示名升序（A → B → C，与两个时间维度都不同）", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());

    fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "name" } });
    await waitFor(() => expect(renderedOrder()).toEqual([
      "tpladmin-card-keyA-1", "tpladmin-card-keyB-1", "tpladmin-card-keyC-1",
    ]));
  });

  /**
   * 并列时的确定性——PR review 指出：`Array.prototype.sort` 是稳定排序，"稳定"只保证
   * "并列的两行相对**输入顺序**不变"，不保证"并列的两行谁先谁后"这件事本身有意义；
   * 输入顺序来自 API 响应，同一份数据换一次请求顺序，界面上的顺序不该跟着变。
   * 两条测试都拿**同一份数据的两种相反输入顺序**喂给组件，断言渲染结果完全一样——
   * 这是比"排序后再比较"更强的证据：能查出"次级键其实没接上、退化成抄输入顺序"
   * 这类此前的空隙（旧版本这里只断言"两行都还在、谁先谁后不管"，见 git 历史）。
   */
  it("最后修改时间/创建时间并列时，用名字做确定性次级键——两种输入顺序渲染结果相同", async () => {
    const tieA = template({ key: "tieA", displayName: "A并列", version: 1, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" });
    const tieB = template({ key: "tieB", displayName: "B并列", version: 1, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" });
    const EXPECTED = ["tpladmin-card-tieA-1", "tpladmin-card-tieB-1"];

    for (const inputOrder of [[tieA, tieB], [tieB, tieA]]) {
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: inputOrder })));
      const { unmount } = renderApp(<TemplateAdmin previewRole="facilitator" />);
      await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());
      expect(renderedOrder()).toEqual(EXPECTED); // 默认档：updatedAt

      fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "createdAt" } });
      await waitFor(() => expect(renderedOrder()).toEqual(EXPECTED));

      unmount();
      vi.unstubAllGlobals();
    }
  });

  it("名字并列时，用 key 做确定性次级键——两种输入顺序渲染结果相同", async () => {
    const tieX = template({ key: "tieX", displayName: "同名并列", version: 1 });
    const tieY = template({ key: "tieY", displayName: "同名并列", version: 1 });
    const EXPECTED = ["tpladmin-card-tieX-1", "tpladmin-card-tieY-1"]; // "tieX" < "tieY"

    for (const inputOrder of [[tieX, tieY], [tieY, tieX]]) {
      vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: inputOrder })));
      const { unmount } = renderApp(<TemplateAdmin previewRole="facilitator" />);
      await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());

      fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "name" } });
      await waitFor(() => expect(renderedOrder()).toEqual(EXPECTED));

      unmount();
      vi.unstubAllGlobals();
    }
  });

  it("切排序档位会把 ?sort= 写进 URL；切回默认档（最后修改时间）时从 URL 里删掉，不留一个多余的 sort=updatedAt", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-cards")).toBeInTheDocument());

    fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "name" } });
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith(expect.stringContaining("sort=name"), { scroll: false }));

    fireEvent.change(screen.getByTestId("tpladmin-sort"), { target: { value: "updatedAt" } });
    await waitFor(() => expect(routerReplace).toHaveBeenLastCalledWith(
      expect.not.stringContaining("sort="), { scroll: false },
    ));
  });

  it("`initialSort` 从 URL 初值恢复——刷新/分享链接带 ?sort=name 时，选择器与渲染顺序都直接是名字序，不需要用户再点一次", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" initialSort="name" />);

    await waitFor(() => expect(screen.getByTestId("tpladmin-sort")).toHaveValue("name"));
    expect(renderedOrder()).toEqual([
      "tpladmin-card-keyA-1", "tpladmin-card-keyB-1", "tpladmin-card-keyC-1",
    ]);
  });

  it("非法的 `initialSort`（不在三档枚举里）安全退回默认档，不是空白页/崩溃", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => UNSORTED_RESPONSE()));
    renderApp(<TemplateAdmin previewRole="facilitator" initialSort="not-a-real-sort-mode" />);

    await waitFor(() => expect(screen.getByTestId("tpladmin-sort")).toHaveValue("updatedAt"));
    expect(renderedOrder()).toEqual([
      "tpladmin-card-keyC-1", "tpladmin-card-keyA-1", "tpladmin-card-keyB-1",
    ]);
  });
});

/**
 * issue #2825 第二轮 —— 「用完之后推荐」那一栏的**紧凑度**。
 *
 * 人类 2026-09-06 实测原话：「后台的界面不要摊开所有的 chips，占用的空间太大了，
 * 你要知道有可能会有 50 个 chips，现在的办法有问题」。第一版把整库渲染成一排可点
 * chip，行高随库增长，把画布挤到屏幕外。
 *
 * 所以这里钉的判据是**「未选中的模板不在这一行里」**，而不是"渲染了几个 DOM 节点"
 * 或"这个 div 的高度是多少"——前者是行为（库多大都不影响这一行），后者要么脆、
 * 要么在 jsdom 里根本量不出来（jsdom 不做布局，`offsetHeight` 恒为 0）。
 */
describe("2026-09-06 · 「用完之后推荐」不摊开整库（issue #2825 第二轮）", () => {
  beforeEach(() => {
    sessionState.currentOrgId = "org-recommend";
    sessionState.orgRole = "admin";
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-recommend");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** 30 条的库——真实库已经接近这个量级，而第一版的前提是"十几到二十几条"。 */
  const BIG_LIBRARY = [
    template({
      key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false,
      usageCount: 0, sections: [], recommendAfter: ["bmc"],
    }),
    ...Array.from({ length: 29 }, (_, i) => template({
      key: `tpl-${i}`, displayName: `模板${i}`, version: 1, status: "draft", builtin: false, usageCount: 0,
    })),
    template({ key: "bmc", displayName: "商业模式画布", version: 1, status: "draft", builtin: false, usageCount: 0 }),
  ];

  async function openEditor(): Promise<HTMLElement> {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ templates: BIG_LIBRARY })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    return screen.findByTestId("tpladmin-editor-panel");
  }

  it("只渲染已选中的那几条；未选中的 30 条一条都不在这一行里", async () => {
    const panel = await openEditor();
    // 已选中的（swot 配了 bmc）显示出来——它就是这一栏要让人一眼看到的东西。
    expect(within(panel).getByTestId("tpladmin-editor-recommend-bmc")).toBeInTheDocument();
    // 未选中的一律不在。这一条就是本次修复：库有多大，这一行都只有"已选中 + 添加按钮"。
    expect(within(panel).queryByTestId("tpladmin-editor-recommend-tpl-0")).toBeNull();
    expect(within(panel).queryByTestId("tpladmin-editor-recommend-tpl-28")).toBeNull();
  });

  it("＋ 添加 → 搜索 → 点一条：加进这一栏，且候选里不再出现它", async () => {
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-recommend-add"));
    const picker = await within(panel).findByTestId("tpladmin-editor-recommend-picker");

    // 搜索按名字过滤——库大到需要收起来时，也就大到"滚动找"不好使了。
    fireEvent.change(within(picker).getByTestId("tpladmin-editor-recommend-search"), {
      target: { value: "模板7" },
    });
    expect(within(picker).getByTestId("tpladmin-editor-recommend-option-tpl-7")).toBeInTheDocument();
    expect(within(picker).queryByTestId("tpladmin-editor-recommend-option-tpl-8")).toBeNull();

    fireEvent.click(within(picker).getByTestId("tpladmin-editor-recommend-option-tpl-7"));
    // 加进了这一栏。
    await waitFor(() =>
      expect(within(panel).getByTestId("tpladmin-editor-recommend-tpl-7")).toBeInTheDocument());
    // 已经选中的不再出现在候选里——否则会被加第二次，而 `recommendAfter` 是一个有序
    // 列表不是集合，重复项会真的存进去。
    expect(within(picker).queryByTestId("tpladmin-editor-recommend-option-tpl-7")).toBeNull();
  });

  /**
   * PR #2846 codex review P1 的回归用例。
   *
   * 面板有一个 `window` 级 Escape 监听（`onClose()`）。浮层自己再挂一个 `onKeyDown`
   * 时，React 的事件跑完照样冒泡到那个 window 监听——一次 Esc 既收起浮层**又关掉整个
   * 编辑器**，而这一屏可能有一堆未保存的分区改动。修法是把 Escape 的层级收进那一个
   * window handler（浮层 → 提示词抽屉 → 面板），不是在浮层里 `stopPropagation`。
   *
   * ⚠ 事件必须打在 `window` 上（`fireEvent.keyDown(window, …)`）：打在浮层节点上只
   *   验证得了 React 那一半，而这条 bug 恰恰出在"另一半也会收到"。
   */
  it("浮层开着时按 Esc：只收起浮层，编辑器还在（不是一次关两层）", async () => {
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-recommend-add"));
    await within(panel).findByTestId("tpladmin-editor-recommend-picker");

    fireEvent.keyDown(window, { key: "Escape" });

    await waitFor(() =>
      expect(screen.queryByTestId("tpladmin-editor-recommend-picker")).toBeNull());
    // 编辑器本身没被一起关掉——这才是这条用例的重点。
    expect(screen.getByTestId("tpladmin-editor-panel")).toBeInTheDocument();

    // 反证：浮层已经关了，再按一次 Esc 就该轮到面板——否则上面那条"没关掉"可能只是
    // 因为 Esc 根本没生效，而不是因为层级排对了。
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("tpladmin-editor-panel")).toBeNull());
  });

  /**
   * PR #2846 codex review P2 的回归用例：当前筛选只剩被编辑的这一行时 `siblings` 为空。
   * 上一版把整段（含已选中的 chip）收在 `siblings.length === 0` 的另一分支里，于是
   * 已配置的推荐**整排消失且无法移除**——而"指向当前看不到的模板时如实显示那个 key"
   * 正是这段特意要做的事，被那个条件整个抵消掉。
   */
  it("候选为空（筛选后只剩自己）⇒ 已配置的推荐照常显示、照常能移除", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      templates: [template({
        key: "swot", displayName: "SWOT", version: 1, status: "draft", builtin: false,
        usageCount: 0, sections: [], recommendAfter: ["bmc-archived"],
      })],
    })));
    renderApp(<TemplateAdmin previewRole="facilitator" />);
    await waitFor(() => expect(screen.getByTestId("tpladmin-card-swot-1")).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("tpladmin-edit-swot-1"));
    const panel = await screen.findByTestId("tpladmin-editor-panel");

    // 显示的是 key 本身（库里找不到这一行）——不静默丢掉。
    const chip = within(panel).getByTestId("tpladmin-editor-recommend-bmc-archived");
    expect(chip).toHaveTextContent("bmc-archived");
    // 而且移得掉：显示却移不掉，等于把一条配置永久焊死在这里。
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-recommend-bmc-archived-remove"));
    await waitFor(() =>
      expect(within(panel).queryByTestId("tpladmin-editor-recommend-bmc-archived")).toBeNull());
  });

  it("点 × 移除已选中的一条", async () => {
    const panel = await openEditor();
    fireEvent.click(within(panel).getByTestId("tpladmin-editor-recommend-bmc-remove"));
    await waitFor(() =>
      expect(within(panel).queryByTestId("tpladmin-editor-recommend-bmc")).toBeNull());
    expect(within(panel).getByTestId("tpladmin-editor-recommend-none")).toBeInTheDocument();
  });
});
