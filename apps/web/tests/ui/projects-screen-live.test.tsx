/**
 * F353 —— `/projects` 列表页从 mock 切到真实 `GET /projects` 的组件测试。
 * F185（2026-08-16 delta）—— 两段式（member/managed）改扁平数组 + tags + 卡片/列表视图切换。
 *
 * 与 `tests/ui/project-live-page.test.tsx`（F122）同一模式：假 `fetch`，不连真实后端。
 * SessionProvider 已在壳层完成登录与 current-org 解析。本组件测试钉住：① 自动使用
 * provider 的 currentOrgId；② 扁平列表只渲染契约字段（含 tags）；③ 不生成伪数据；
 * ④ 标签筛选与卡片/列表视图切换是纯前端行为。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({ session: { currentOrgId: "org-e2e-demo" }, identity: { orgRole: "admin" } }),
}));

import { ProjectsScreen } from "@/components/projects/projects-screen";
import * as identityApi from "@/lib/live-identity";

const ORG = "org-e2e-demo";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("F353/F185 /projects：登录 → 真实扁平列表（无编造字段）", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-e2e-353");

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/projects" && method === "GET") {
        expect(url.searchParams.get("orgId")).toBe(ORG);
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer tok-e2e-353");
        return jsonResponse([
          { id: "p-real-1", name: "真实项目一号", kind: "workshop", status: "active", readOnlyReason: null, tags: ["客户"] },
        ]);
      }

      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("按 provider 的 current-org 自动拉取真实列表，只渲染契约有的字段，没有分组标题", async () => {
    render(<ProjectsScreen />);

    const list = await screen.findByTestId("projects-list");
    expect(within(list).getByTestId("projects-card-p-real-1-name")).toHaveTextContent("真实项目一号");
    expect(within(list).getByTestId("projects-card-p-real-1-status")).toHaveTextContent("进行中");

    // 反证「不生成伪数据」+「不再有两段式分组」：旧的两段容器 testid 不应存在。
    expect(screen.queryByTestId("projects-member-list")).not.toBeInTheDocument();
    expect(screen.queryByTestId("projects-managed-list")).not.toBeInTheDocument();

    // 「进入项目」链接必须带上 org id，overview 才查得到真实数据
    const enterLink = within(list).getByTestId("projects-card-p-real-1-enter");
    expect(enterLink).toHaveAttribute("href", `/projects/p-real-1?org=${ORG}`);
  });

  it("keeps the server order in each status view and searches only within it", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([
      { id: "archived", name: "历史共享项目", kind: "general", status: "archived", readOnlyReason: "archived", tags: ["历史"] },
      { id: "z-new", name: "新共享项目", kind: "general", status: "active", readOnlyReason: null, tags: ["客户"] },
      { id: "a-old", name: "旧共享项目", kind: "general", status: "active", readOnlyReason: null, tags: [] },
    ]));
    render(<ProjectsScreen />);
    const names = () => within(screen.getByTestId("projects-list")).getAllByRole("heading").map((item) => item.textContent);
    await screen.findByTestId("projects-list");
    expect(names()).toEqual(["新共享项目", "旧共享项目"]);
    expect(screen.queryByTestId("projects-tag-历史")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("projects-tag-客户"));
    fireEvent.change(screen.getByTestId("projects-search"), { target: { value: "共享项目" } });
    fireEvent.click(screen.getByTestId("projects-status-archived"));
    expect(names()).toEqual(["历史共享项目"]);
    expect(screen.queryByTestId("projects-new")).not.toBeInTheDocument();
    expect(screen.getByTestId("projects-tag-历史")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("projects-status-active"));
    expect(names()).toEqual(["新共享项目", "旧共享项目"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("卡片显示成员图片与姓名缩写，图片失效时回退到缩写", async () => {
    const avatarUrl = "blob:project-member";
    vi.stubGlobal("URL", class extends URL { static createObjectURL = () => avatarUrl; static revokeObjectURL = vi.fn(); });
    vi.spyOn(identityApi, "fetchAvatarObjectUrl").mockResolvedValue(avatarUrl);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(input.toString()).pathname;
      if (path === "/identity/me/avatar/avatar-1") return new Response(new Blob(["avatar"]));
      return jsonResponse([{ id: "p", name: "研究", kind: "general", status: "active", readOnlyReason: null, tags: [],
        members: [{ userId: "u1", displayName: "Ada Chen", avatarArtifactId: "avatar-1" },
          { userId: "u2", displayName: "小谢", avatarArtifactId: null }] }]);
    });
    const view = render(<ProjectsScreen />);

    const ada = await screen.findByRole("img", { name: "Ada Chen" });
    await waitFor(() => expect(ada.querySelector("img")).toHaveAttribute("src", avatarUrl));
    expect(screen.getByRole("img", { name: "小谢" })).toHaveTextContent("小谢");
    fireEvent.error(ada.querySelector("img")!);
    expect(ada).toHaveTextContent("AC");
    view.unmount();
  });

  it("在项目菜单保存新名称并从服务端刷新卡片", async () => {
    let name = "真实项目一号";
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input.toString());
      if (url.pathname === "/projects/p-real-1/name" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        expect(body).toEqual({ name: "更新项目" });
        name = body.name;
        return jsonResponse({ id: "p-real-1", name });
      }
      if (url.pathname === "/projects") {
        return jsonResponse([{ id: "p-real-1", name, kind: "workshop", status: "active", readOnlyReason: null, tags: [] }]);
      }
      throw new Error(`unexpected fetch: ${url.pathname}`);
    });
    render(<ProjectsScreen />);
    fireEvent.pointerDown(await screen.findByTestId("projects-card-p-real-1-more"), { button: 0 });
    fireEvent.click(await screen.findByTestId("projects-more-p-real-1-edit"));
    const nameInput = await screen.findByRole("textbox", { name: "项目名称" });
    expect(nameInput).toHaveValue("真实项目一号");
    fireEvent.change(nameInput, { target: { value: "  更新项目  " } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.getByTestId("projects-card-p-real-1-name")).toHaveTextContent("更新项目"));
  });

  it("R4 列表读取失败：友好说明 + 重试，且不同时说「当前组织还没有项目」；重试成功后恢复列表", async () => {
    let calls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/projects" && (init?.method ?? "GET") === "GET") {
        calls += 1;
        if (calls === 1) return jsonResponse({ message: "boom" }, 500);
        return jsonResponse([{ id: "p-real-1", name: "真实项目一号", kind: "workshop", status: "active", readOnlyReason: null, tags: [] }]);
      }
      throw new Error(`unexpected fetch: ${url.pathname}`);
    });
    render(<ProjectsScreen />);
    const err = await screen.findByTestId("projects-list-error");
    expect(err).toHaveTextContent("项目列表暂时读不出来");
    expect(screen.queryByTestId("projects-list-empty-state")).toBeNull();
    fireEvent.click(screen.getByTestId("dep-failed-retry"));
    expect(await screen.findByTestId("projects-card-p-real-1-name")).toHaveTextContent("真实项目一号");
    expect(screen.queryByTestId("projects-list-error")).toBeNull();
  });

  it.each([
    new Response("<!DOCTYPE html><html>projects page</html>", { status: 200 }),
    new Error("fetch failed: internal upstream address"),
  ])("protocol/network failure uses dependency shell without raw diagnostics", async (failure) => {
    fetchMock.mockImplementationOnce(async () => {
      if (failure instanceof Error) throw failure;
      return failure;
    });
    render(<ProjectsScreen />);
    const shell = await screen.findByTestId("dep-failed");
    expect(shell).toHaveAttribute("role", "alert");
    expect(shell).toHaveTextContent("项目列表暂时读不出来，请稍后重试。");
    expect(shell).not.toHaveTextContent(/Unexpected|HTTP 200|fetch failed|upstream|DOCTYPE/);
    expect(screen.queryByTestId("projects-list-empty-state")).toBeNull();
    fireEvent.click(screen.getByTestId("dep-failed-retry"));
    expect(await screen.findByTestId("projects-card-p-real-1-name")).toHaveTextContent("真实项目一号");
    expect(screen.queryByTestId("dep-failed")).toBeNull();
  });

  it("R8 标签：重复的标签就地提示「已经有这个标签了」（不再静默吞），输入框有 40 字上限", async () => {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");
    fireEvent.click(screen.getByTestId("projects-card-p-real-1-tag-add"));
    const input = screen.getByTestId("projects-card-p-real-1-tag-input");
    expect(input).toHaveAttribute("maxlength", "40");
    fireEvent.change(input, { target: { value: "客户" } });     // 该项目已有「客户」
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByTestId("projects-card-p-real-1-tags-error")).toHaveTextContent("已经有这个标签了");
    fireEvent.change(input, { target: { value: "客户2" } });    // 继续输入 ⇒ 提示消失
    expect(screen.queryByTestId("projects-card-p-real-1-tags-error")).toBeNull();
  });

  it("搜索框按名称过滤真实列表", async () => {
    render(<ProjectsScreen />);

    await waitFor(() => screen.getByTestId("projects-list"));

    fireEvent.change(screen.getByTestId("projects-search"), { target: { value: "不存在的名字" } });
    expect(screen.getByTestId("projects-list-empty")).toBeInTheDocument();
  });

  it("标签筛选：点标签只显示带该标签的项目，清除筛选后恢复", async () => {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");

    const chip = screen.getByTestId("projects-tag-客户");
    expect(chip).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("projects-card-p-real-1")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("projects-tag-all"));
    expect(chip).toHaveAttribute("aria-pressed", "false");
  });

  it("视图切换：默认卡片视图，点列表视图后 aria-pressed 状态跟着换，且偏好写进 localStorage", async () => {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");

    expect(screen.getByTestId("projects-view-toggle-card")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("projects-view-toggle-list")).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByTestId("projects-view-toggle-list"));

    expect(screen.getByTestId("projects-view-toggle-list")).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem("projects-view-mode")).toBe("list");
  });
});

/**
 * F185（2026-08-16 delta）—— 标签的增/删：整体替换语义，提交前不本地乐观拼接。
 */
describe("F185 /projects：标签增删接真实 PATCH /projects/:id/tags", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let patchCalls: { path: string; body: unknown }[];
  let afterPatch: unknown = null;

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-e2e-185");
    patchCalls = [];
    afterPatch = null;

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/projects" && method === "GET") {
        if (afterPatch !== null) return jsonResponse(afterPatch);
        return jsonResponse([
          { id: "p-tag-1", name: "待打标签的项目", kind: "workshop", status: "active", readOnlyReason: null, tags: [] },
        ]);
      }

      if (url.pathname === "/projects/p-tag-1/tags" && method === "PATCH") {
        const body = JSON.parse((init?.body as string) ?? "{}");
        patchCalls.push({ path: url.pathname, body });
        return jsonResponse({ id: "p-tag-1", tags: body.tags });
      }

      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("新增标签：发出整体替换的 PATCH，成功后刷新列表看到新标签", async () => {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");

    fireEvent.click(screen.getByTestId("projects-card-p-tag-1-tag-add"));
    fireEvent.change(screen.getByTestId("projects-card-p-tag-1-tag-input"), { target: { value: "高优先级" } });

    afterPatch = [
      { id: "p-tag-1", name: "待打标签的项目", kind: "workshop", status: "active", readOnlyReason: null, tags: ["高优先级"] },
    ];
    fireEvent.keyDown(screen.getByTestId("projects-card-p-tag-1-tag-input"), { key: "Enter" }); // 共享内联编辑器：回车确认

    await waitFor(() => expect(patchCalls).toHaveLength(1));
    expect(patchCalls[0]).toMatchObject({ path: "/projects/p-tag-1/tags", body: { tags: ["高优先级"] } });

    await waitFor(() => {
      expect(screen.getByTestId("projects-card-p-tag-1-tag-高优先级")).toBeInTheDocument();
    });
  });

  it("移除标签：整体替换语义——发出去掉该标签后的完整集合，不是单条删除请求", async () => {
    fetchMock.mockImplementationOnce(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      expect(url.pathname).toBe("/projects");
      return jsonResponse([
        { id: "p-tag-1", name: "已有两个标签", kind: "workshop", status: "active", readOnlyReason: null, tags: ["a", "b"] },
      ]);
    });

    render(<ProjectsScreen />);
    await screen.findByTestId("projects-card-p-tag-1-tag-a");

    afterPatch = [
      { id: "p-tag-1", name: "已有两个标签", kind: "workshop", status: "active", readOnlyReason: null, tags: ["b"] },
    ];
    fireEvent.click(screen.getByTestId("projects-card-p-tag-1-tag-remove-a"));

    await waitFor(() => expect(patchCalls).toHaveLength(1));
    // ⚠ 反证整体替换：body 里的 tags 是「剩下的那个」，不是一个「删除了 a」的动作描述。
    expect(patchCalls[0]?.body).toMatchObject({ tags: ["b"] });

    await waitFor(() => {
      expect(screen.queryByTestId("projects-card-p-tag-1-tag-a")).not.toBeInTheDocument();
      expect(screen.getByTestId("projects-card-p-tag-1-tag-b")).toBeInTheDocument();
    });
  });
});

/**
 * F164 —— `⋯` 菜单接真 archive / unarchive。
 *
 * 这里钉的是「**真的发了那个 POST**」而不是「菜单画出来了」：真栈卡片此前完全没有
 * `⋯` 菜单，而仓库里那个孤儿原型组件的归档动作是 `window.alert("演示")`——
 * 一个只画菜单不发请求的实现看起来和真的一模一样，所以每条断言都落在 fetch 上。
 */
describe("F164 /projects：⋯ 菜单接真 archiveProject / unarchiveProject", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let listCalls: number;
  let archiveCalls: { path: string; method: string; auth?: string }[];
  /** 归档后第二次 listProjects 返回的形状——由每个用例自己设定 */
  let afterArchive: unknown = null;
  /** 归档端点的响应；用例可换成失败 */
  let archiveResponder: () => Response = () =>
    jsonResponse({ projectId: "p-real-1", status: "archived", provenanceEventId: "ev-1" });

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-e2e-164");
    listCalls = 0;
    archiveCalls = [];
    afterArchive = null;
    archiveResponder = () => jsonResponse({ projectId: "p-real-1", status: "archived", provenanceEventId: "ev-1" });

    fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/projects" && method === "GET") {
        listCalls += 1;
        if (listCalls > 1 && afterArchive !== null) return jsonResponse(afterArchive);
        return jsonResponse([
          { id: "p-real-1", name: "真实项目一号", kind: "workshop", status: "active", readOnlyReason: null, tags: [] },
        ]);
      }

      if (/^\/projects\/[^/]+\/(archive|unarchive)$/.test(url.pathname) && method === "POST") {
        archiveCalls.push({
          path: url.pathname,
          method,
          auth: (init?.headers as Record<string, string> | undefined)?.Authorization,
        });
        return archiveResponder();
      }

      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function openMenu() {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");
    fireEvent.pointerDown(screen.getByTestId("projects-card-p-real-1-more"), { button: 0 });
    return screen.getByTestId("projects-more-menu-p-real-1");
  }

  it("菜单提供复制项目链接、编辑和归档，没有删除项，也没有禁用占位和内部备注", async () => {
    const menu = await openMenu();

    expect(within(menu).getByTestId("projects-more-p-real-1-copy-link")).not.toHaveAttribute("data-disabled");
    expect(within(menu).getByTestId("projects-more-p-real-1-archive")).not.toHaveAttribute("data-disabled");
    const items = within(menu).getAllByRole("menuitem");
    expect(items).toHaveLength(3);
    expect(items.some((el) => el.hasAttribute("data-disabled"))).toBe(false);
    expect(items.some((el) => /删除/.test(el.textContent ?? ""))).toBe(false);
    expect(menu.textContent ?? "").not.toMatch(/Q-9|尚未实现/);
  });

  it("复制项目链接：写入剪贴板并就地反馈「已复制」", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const menu = await openMenu();
    fireEvent.click(within(menu).getByTestId("projects-more-p-real-1-copy-link"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/projects/p-real-1`));
    expect(await within(menu).findByText("已复制项目链接")).toBeInTheDocument();
  });

  it("归档要二次确认：确认前不发任何请求，取消也不发", async () => {
    const menu = await openMenu();

    fireEvent.click(within(menu).getByTestId("projects-more-p-real-1-archive"));
    expect(screen.getByTestId("projects-archive-confirm-p-real-1")).toBeInTheDocument();
    expect(archiveCalls).toHaveLength(0);            // 只是打开确认，还没发

    fireEvent.click(screen.getByTestId("projects-archive-cancel-p-real-1"));
    expect(archiveCalls).toHaveLength(0);            // 取消 = 不发
    expect(screen.queryByTestId("projects-more-menu-p-real-1")).not.toBeInTheDocument();
  });

  it("确认后发出真实 POST /projects/:id/archive（带鉴权头），成功后列表刷新并出现只读徽标", async () => {
    afterArchive = [
      { id: "p-real-1", name: "真实项目一号", kind: "workshop", status: "archived", readOnlyReason: "archived", tags: [] },
    ];

    const menu = await openMenu();
    fireEvent.click(within(menu).getByTestId("projects-more-p-real-1-archive"));
    fireEvent.click(screen.getByTestId("projects-archive-submit-p-real-1"));

    await waitFor(() => expect(archiveCalls).toHaveLength(1));
    expect(archiveCalls[0]).toMatchObject({
      path: "/projects/p-real-1/archive",
      method: "POST",
      auth: "Bearer tok-e2e-164",
    });

    await waitFor(() => expect(screen.queryByTestId("projects-card-p-real-1")).not.toBeInTheDocument());
    fireEvent.click(screen.getByTestId("projects-status-archived"));
    expect(screen.getByTestId("projects-card-p-real-1-readonly")).toHaveTextContent("已归档");
    expect(screen.getByTestId("projects-card-p-real-1-status")).toHaveTextContent("已归档");
  });

  it("已归档项目的菜单提供恢复，走 unarchive 端点", async () => {
    render(<ProjectsScreen />);
    await screen.findByTestId("projects-list");
    // 第一次就是归档态：改用一个已归档的列表重新渲染
    afterArchive = null;

    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";
      if (url.pathname === "/projects" && method === "GET") {
        return jsonResponse([
          { id: "p-real-1", name: "真实项目一号", kind: "workshop", status: "archived", readOnlyReason: "archived", tags: [] },
        ]);
      }
      if (url.pathname === "/projects/p-real-1/unarchive" && method === "POST") {
        archiveCalls.push({ path: url.pathname, method });
        return jsonResponse({ projectId: "p-real-1", status: "active", provenanceEventId: "ev-2" });
      }
      throw new Error(`unexpected fetch: ${method} ${url.pathname}`);
    });

    fireEvent.click(screen.getByTestId("projects-refresh"));
    fireEvent.click(screen.getByTestId("projects-status-archived"));
    expect(await screen.findByTestId("projects-card-p-real-1-status")).toHaveTextContent("已归档");

    fireEvent.pointerDown(screen.getByTestId("projects-card-p-real-1-more"), { button: 0 });
    const archiveItem = screen.getByTestId("projects-more-p-real-1-archive");
    expect(archiveItem).toHaveTextContent("恢复项目");

    fireEvent.click(archiveItem);
    fireEvent.click(screen.getByTestId("projects-archive-submit-p-real-1"));

    await waitFor(() => expect(archiveCalls.some((c) => c.path === "/projects/p-real-1/unarchive")).toBe(true));
  });

  it("有 reasonCode 的失败就地显示该码", async () => {
    archiveResponder = () => jsonResponse({ reasonCode: "ORG_ROLE_INSUFFICIENT" }, 403);

    const menu = await openMenu();
    fireEvent.click(within(menu).getByTestId("projects-more-p-real-1-archive"));
    fireEvent.click(screen.getByTestId("projects-archive-submit-p-real-1"));

    await waitFor(() => {
      expect(screen.getByTestId("projects-archive-error-p-real-1")).toHaveTextContent("ORG_ROLE_INSUFFICIENT");
    });
  });

  /**
   * P7 反证（KNOWN_CONTRACT_GAPS.P7 / issue #999）：「有进行中环节时拒绝归档」后端
   * 抛的是**裸 400、没有 reasonCode**。此时前端**只许说「操作失败」，不许编原因**。
   * 这条断言就是钉住「不编」——如果哪天有人顺手写上「因为有环节正在进行」，它会红。
   */
  it("无错误码的裸 400：只说操作失败，绝不编造原因", async () => {
    archiveResponder = () => jsonResponse({}, 400);

    const menu = await openMenu();
    fireEvent.click(within(menu).getByTestId("projects-more-p-real-1-archive"));
    fireEvent.click(screen.getByTestId("projects-archive-submit-p-real-1"));

    const err = await screen.findByTestId("projects-archive-error-p-real-1");
    expect(err).toHaveTextContent("操作失败");
    expect(err).toHaveTextContent("400");
    // 反证：不得出现任何「猜出来的原因」
    expect(err.textContent ?? "").not.toMatch(/环节|进行中|正在|收尾/);
  });
});
