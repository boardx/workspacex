/**
 * BP-05（track P P1）—— `/tpl/list` 从 mock 切到真实 `GET/POST /blueprints` 的组件测试。
 *
 * 与 `tests/ui/projects-screen-live.test.tsx`（F353）同一模式：假 `fetch`，不连真实后端。
 * 钉住：① 自动使用 provider 的 currentOrgId；② 只渲染契约 `BlueprintRow` 有的字段（不编
 * tags/draftHint 等 mock 专属字段）；③ 新建（origin=blank）与复制（origin=copy）都真实
 * 调 `POST /blueprints`；④ 「复制」按钮不受 `availableActions` 门控（T14：它走
 * `createBlueprint` 而非未实现的 `copyBlueprint`，见组件文件头注）。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-e2e-bp05" } }),
}));

import { BlueprintListScreenLive } from "@/components/tpl/blueprint-list-screen-live";

const ORG = "org-e2e-bp05";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const REAL_ROW = {
  blueprintId: "bp-real-1",
  name: "真实蓝本一号",
  state: "draft" as const,
  versionNumber: 0,
  agendaSegmentCount: 0,
  durationTier: "custom" as const,
  appliedProjectCount: 0,
  satisfaction: null,
  completeness: { done: 2, denominator: 15 },
  availableActions: [] as const,
};

describe("BP-05 /tpl/list：登录 → 真实列表（无编造字段）", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let postCalls: { path: string; body: unknown }[];

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-e2e-bp05");
    postCalls = [];

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/blueprints" && method === "GET") {
        expect(url.searchParams.get("orgId")).toBe(ORG);
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer tok-e2e-bp05");
        return jsonResponse([REAL_ROW]);
      }
      if (url.pathname === "/blueprints" && method === "POST") {
        const body = JSON.parse(String(init?.body));
        postCalls.push({ path: url.pathname, body });
        return jsonResponse({ blueprintId: "bp-real-2", unmappedDesignFacetKeys: [], machineGenerated: false });
      }
      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps rows during a failed refresh and retries in place", async () => {
    render(<BlueprintListScreenLive />);
    const original = await screen.findByTestId("tpl-live-card-bp-real-1");
    fetchMock.mockResolvedValueOnce(jsonResponse({ reasonCode: "UPSTREAM_UNAVAILABLE" }, 503));
    fireEvent.click(screen.getByTestId("tpl-live-refresh"));
    await screen.findByTestId("tpl-live-list-error");
    expect(original).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tpl-live-retry"));
    await waitFor(() => expect(screen.getByTestId("admin-blueprint-view-container")).toHaveAttribute("aria-busy", "false"));
    expect(screen.queryByTestId("tpl-live-list-error")).toBeNull();
  });

  it("filters by duration and sorts numbered templates and usage without refetch", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { ...REAL_ROW, name: "Plan 10", appliedProjectCount: 4 },
      { ...REAL_ROW, blueprintId: "other/id", name: "Plan 2", durationTier: "one-day" },
    ]));
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");
    fireEvent.click(screen.getByTestId("admin-blueprint-view-toggle-list"));
    fireEvent.change(screen.getByTestId("tpl-live-sort"), {target:{ value:"name" }});
    expect(screen.getAllByTestId("tpl-live-card-name")[0]).toHaveAttribute("href", "/tpl/designer?blueprintId=other%2Fid");
    fireEvent.change(screen.getByTestId("tpl-live-sort"), {target:{ value:"uses" }});
    expect(screen.getAllByTestId("tpl-live-card-name")[0]).toHaveTextContent("Plan 10");
    fireEvent.change(screen.getByTestId("tpl-live-duration"), {target:{ value:"one-day" }});
    fireEvent.change(screen.getByTestId("tpl-live-search"), {target:{ value:"Ｐｌａｎ" }});
    expect(screen.getByTestId("tpl-live-card-name")).toHaveTextContent("Plan 2");
    fireEvent.click(screen.getByTestId("tpl-live-reset"));
    expect(screen.getAllByTestId("tpl-live-card-name")).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("matches reversed words across name and ID and announces the filtered count in both views", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { ...REAL_ROW, name: "八期研讨会" },
      { ...REAL_ROW, blueprintId: "bp-real-2", name: "八期研讨会 副本" },
    ]));
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");
    const search = screen.getByTestId("tpl-live-search");
    const stats = screen.getByTestId("tpl-live-stats");
    expect(stats).toHaveAttribute("role", "status");
    expect(stats).toHaveAttribute("aria-atomic", "true");
    expect(search).toHaveAttribute("aria-describedby", stats.id);
    fireEvent.change(search, { target: { value: "研讨会　八期" } });
    expect(stats).toHaveTextContent("显示 2 / 2 项");
    fireEvent.change(search, { target: { value: "研讨会  ＢＰ－ＲＥＡＬ－２ 八期" } });
    expect(stats).toHaveTextContent("显示 1 / 2 项");
    expect(screen.queryByTestId("tpl-live-card-bp-real-1")).toBeNull();
    expect(screen.getByTestId("tpl-live-card-bp-real-2")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("admin-blueprint-view-toggle-list"));
    expect(screen.getByTestId("tpl-live-list-row-bp-real-2")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tpl-live-reset"));
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(screen.getAllByTestId("tpl-live-card-name")).toHaveLength(2);
    fireEvent.change(search, { target: { value: "副本 bp-real-1" } });
    expect(stats).toHaveTextContent("显示 0 / 2 项");
    const reset = screen.getByTestId("tpl-live-reset");
    reset.focus();
    fireEvent.click(reset);
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("focuses new template name, clears stale validation, cancels and returns focus", async () => {
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");
    fireEvent.click(screen.getByTestId("tpl-live-new"));
    const field = screen.getByTestId("tpl-live-new-name");
    expect(field).toHaveFocus();
    fireEvent.submit(field.closest("form")!);
    expect(field).toHaveAttribute("aria-invalid","true");
    fireEvent.change(field,{ target:{ value:"暂存" } });
    expect(field).toHaveAttribute("aria-invalid","false");
    fireEvent.keyDown(field,{ key:"Escape" });
    expect(screen.getByTestId("tpl-live-new")).toHaveFocus();
    expect(postCalls).toHaveLength(0);
  });

  it("guards repeated copy and links directly to the returned template even when refresh lags", async () => {
    render(<BlueprintListScreenLive />);
    const copy = await screen.findByTestId("tpl-live-card-copy");
    fireEvent.click(copy);
    expect(copy).toBeDisabled();
    fireEvent.click(copy);
    expect((await screen.findByTestId("tpl-live-created")).querySelector("a")).toHaveAttribute("href", "/tpl/designer?blueprintId=bp-real-2");
    fireEvent.change(screen.getByTestId("tpl-live-search"), { target: { value: "蓝本" } });
    fireEvent.click(screen.getByRole("button", { name: "关闭模板保存提示" }));
    expect(screen.queryByTestId("tpl-live-created")).toBeNull();
    expect(screen.getByTestId("tpl-live-search")).toHaveFocus();
    expect(screen.getByTestId("tpl-live-search")).toHaveValue("蓝本");
    expect(postCalls).toHaveLength(1);
  });

  it("search and status survive changing layout, with the designer still reachable", async () => {
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");
    fireEvent.change(screen.getByTestId("tpl-live-search"), { target: { value: "蓝本" } });
    fireEvent.click(screen.getByTestId("tpl-live-filter-published"));
    expect(screen.getByTestId("tpl-live-no-results")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("tpl-live-filter-draft"));
    fireEvent.click(screen.getByTestId("admin-blueprint-view-toggle-list"));
    expect(screen.getByTestId("tpl-live-search")).toHaveValue("蓝本");
    expect(screen.getByTestId("tpl-live-card-edit")).toHaveAttribute("href", "/tpl/designer?blueprintId=bp-real-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("按 provider 的 current-org 自动拉取真实列表，只渲染契约有的字段", async () => {
    render(<BlueprintListScreenLive />);
    const card = await screen.findByTestId("tpl-live-card-bp-real-1");
    expect(card).toHaveTextContent("真实蓝本一号");
    expect(card).toHaveTextContent("2/15 已配");
    // 反证：不得出现 mock 专属字段（tags/draftHint 等）留下的痕迹
    expect(card.textContent ?? "").not.toMatch(/客户共创|内部演练|试跑一场后才能发布/);
  });

  it("localizes card statistics without changing the saved blueprint name", async () => {
    render(
      <I18nProvider initialLocale="en">
        <BlueprintListScreenLive />
      </I18nProvider>,
    );
    const card = await screen.findByTestId("tpl-live-card-bp-real-1");
    expect(card).toHaveTextContent("真实蓝本一号");
    expect(card).toHaveTextContent("0 segments");
    expect(card).toHaveTextContent("Used 0 times");
    expect(card).toHaveTextContent("2/15 configured");
  });

  it("新建模板（origin=blank）真实调 POST /blueprints，成功后刷新列表", async () => {
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");

    fireEvent.click(screen.getByTestId("tpl-live-new"));
    fireEvent.change(screen.getByTestId("tpl-live-new-name"), { target: { value: "新蓝本" } });
    fireEvent.click(screen.getByTestId("tpl-live-create-submit"));

    await waitFor(() => expect(postCalls).toHaveLength(1));
    expect(postCalls[0]).toMatchObject({
      path: "/blueprints",
      body: { orgId: ORG, name: "新蓝本", origin: "blank", sourceId: null },
    });
  });

  it("复制不受 availableActions 门控——走 createBlueprint(origin=copy)，即使 availableActions 为空", async () => {
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");

    // REAL_ROW.availableActions 恒为空数组（BP-01 至今行为），复制按钮仍应可见可点
    fireEvent.click(screen.getByTestId("tpl-live-card-copy"));

    await waitFor(() => expect(postCalls).toHaveLength(1));
    expect(postCalls[0]).toMatchObject({
      path: "/blueprints",
      body: { orgId: ORG, name: "真实蓝本一号 副本", origin: "copy", sourceId: "bp-real-1" },
    });
  });

  it("空名称提交：就地报错，不发请求", async () => {
    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");

    fireEvent.click(screen.getByTestId("tpl-live-new"));
    fireEvent.click(screen.getByTestId("tpl-live-create-submit"));

    expect(await screen.findByTestId("tpl-live-create-error")).toHaveTextContent("名称不能为空");
    expect(postCalls).toHaveLength(0);
  });

  it("有 reasonCode 的创建失败就地显示该码，不编原因", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";
      if (url.pathname === "/blueprints" && method === "GET") return jsonResponse([REAL_ROW]);
      if (url.pathname === "/blueprints" && method === "POST") {
        return jsonResponse({ reasonCode: "ROLE_INSUFFICIENT" }, 403);
      }
      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    render(<BlueprintListScreenLive />);
    await screen.findByTestId("tpl-live-card-bp-real-1");

    fireEvent.click(screen.getByTestId("tpl-live-new"));
    fireEvent.change(screen.getByTestId("tpl-live-new-name"), { target: { value: "新蓝本" } });
    fireEvent.click(screen.getByTestId("tpl-live-create-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("tpl-live-create-error")).toHaveTextContent("ROLE_INSUFFICIENT");
    });
  });

  it("空列表：如实显示空态文案，不是加载失败", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/blueprints") return jsonResponse([]);
      throw new Error(`unexpected fetch: ${url.pathname}`);
    });

    render(<BlueprintListScreenLive />);
    await waitFor(() => {
      expect(screen.getByTestId("tpl-live-empty")).toHaveTextContent("当前组织还没有项目模板");
    });
  });

  describe("后台管理界面统一标准（2026-08-15）——卡片 / 列表视图切换", () => {
    it("默认卡片视图：容器里是 tpl-live-grid，卡片切换按钮处于选中态（aria-pressed=true）", async () => {
      render(<BlueprintListScreenLive />);
      await screen.findByTestId("tpl-live-card-bp-real-1");

      expect(screen.getByTestId("admin-blueprint-view-container")).toBeTruthy();
      expect(screen.getByTestId("tpl-live-grid")).toBeTruthy();
      expect(screen.queryByTestId("tpl-live-list")).toBeNull();
      expect(screen.getByTestId("admin-blueprint-view-toggle-card").getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId("admin-blueprint-view-toggle-list").getAttribute("aria-pressed")).toBe("false");
    });

    it("点「列表视图」按钮：真的切成列表——tpl-live-grid 消失、tpl-live-list 出现，同一行数据仍在", async () => {
      render(<BlueprintListScreenLive />);
      await screen.findByTestId("tpl-live-card-bp-real-1");

      fireEvent.click(screen.getByTestId("admin-blueprint-view-toggle-list"));

      expect(screen.queryByTestId("tpl-live-grid")).toBeNull();
      const row = screen.getByTestId("tpl-live-list-row-bp-real-1");
      expect(row).toHaveTextContent("真实蓝本一号");
      expect(screen.getByTestId("admin-blueprint-view-toggle-list").getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId("admin-blueprint-view-toggle-card").getAttribute("aria-pressed")).toBe("false");

      // 切回卡片视图：还原
      fireEvent.click(screen.getByTestId("admin-blueprint-view-toggle-card"));
      expect(screen.getByTestId("tpl-live-grid")).toBeTruthy();
      expect(screen.queryByTestId("tpl-live-list")).toBeNull();
    });
  });
});
