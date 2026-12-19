/**
 * #520 —— `/skill` 的 Skill 库屏接真实 API 的**组件测试**。
 *
 * ⚠ **F192（design-delta `skill-model-a-b-convergence` 选项②，issue #598，
 * 2026-08-16 已签核）之后**：「完全新建（契约表单）」入口已下线，`POST /skills`
 * 恒 410——本文件里所有原来打 `POST /skills` 的创建流程测试已随之移除或改写。
 * 「入口不可达」这条本身的反证锚在专门的 `skill-catalog-no-create-panel.test.tsx`，
 * 此处使用模拟 fetch 验证客户端请求与界面反馈，跨刷新持久化另由真实浏览器和数据库验证。
 *
 * 这里证的是**请求与渲染的形状**：
 *   ① 空结果渲染**真实空态**，不生成任何示例 skill；
 *   ② 列表读取失败态回显后端**真实错误信封**：reasonCode ＋ HTTP 状态，不糊成「加载失败」；
 *   ③ tag 过滤真的生效；
 *   ④ 「从 GitHub 导入」打的是契约的路径与方法，成功后真的刷新列表。
 *   ⑤ 从模板保存组织草稿只写当前组织的目录，服务端确认后才显示成功入口。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Entry } from "@repo/contracts/ai-catalog-admin";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { GUEST_SKILL_DRAFTS_STORAGE_KEY } from "@/lib/guest-skills-agents-store";

const viewer = vi.hoisted(() => ({ role: "admin", path: "/skill" }));
vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: { currentOrgId: "org-520", sessionToken: "tok-520" },
    identity: { org: { name: "测试组织" }, orgRole: viewer.role },
  }),
}));

/**
 * 人类实测反馈（2026-08-30）：「编辑源码」现在带 `?from=<这个屏当前的 URL>`——
 * 见 `skill-catalog-live.tsx` 里 `editSourceHref` 的头注（「返回」不能写死回
 * `/skill?screen=catalog`，必须回到真的点进来的那个屏）。
 */
vi.mock("next/navigation", () => ({
  usePathname: () => viewer.path,
  useSearchParams: () => new URLSearchParams(viewer.path === "/org-admin/skill" ? "screen=library" : ""),
}));

import { SkillCatalogLive } from "@/components/skill/skill-catalog-live";

const ORG = "org-520";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Recorded {
  readonly method: string;
  readonly pathname: string;
  readonly search: URLSearchParams;
  readonly body: unknown;
}

describe("#520 Skill 库屏接真实 API", () => {
  let calls: Recorded[];

  function install(handler: (call: Recorded) => Response | Promise<Response>) {
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString());
        const call: Recorded = {
          method: init?.method ?? "GET",
          pathname: url.pathname,
          search: url.searchParams,
          body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
        };
        calls.push(call);
        return handler(call);
      }),
    );
  }

  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-520");
  });

  afterEach(() => {
    viewer.path = "/skill";
    vi.unstubAllGlobals();
  });

  it("组织目录会话失效时显示 401，不以访客列表代替", async () => {
    viewer.path = "/org-admin/skill";
    install(() => jsonResponse({ error: "unauthorized", traceId: "expired-520" }, 401));
    render(<SkillCatalogLive />);
    expect(await screen.findByTestId("skill-catalog-error")).toHaveTextContent("401");
    expect(screen.queryByTestId("skill-catalog-list")).toBeNull();
  });

  it("空结果渲染真实空态，不生成任何示例 skill", async () => {
    install(() => jsonResponse({ items: [], total: 0 }));
    render(<SkillCatalogLive />);

    await waitFor(() => expect(screen.getByTestId("skill-catalog-empty")).toBeTruthy());
    // 反空转：确实是「读成功且为空」，不是「还在加载」。
    expect(screen.queryByTestId("skill-catalog-loading")).toBeNull();
    expect(screen.queryByTestId("skill-catalog-error")).toBeNull();
    expect(screen.queryByTestId("skill-entry-points")).toBeNull();
    expect(screen.queryByTestId("skill-catalog-list")).toBeNull();

    const list = calls.find((c) => c.method === "GET" && c.pathname === "/skills");
    expect(list).toBeTruthy();
    expect(list!.search.get("orgId")).toBe(ORG);
    // 契约 I-14：四入口共用同一份可见性过滤，入口选择器不能漏。
    expect(list!.search.get("entry")).toBe("library");
  });

  it("列表读取失败也回显真实信封，并给出重试", async () => {
    install(() => jsonResponse({ error: "forbidden", traceId: "t-2", reasonCode: "PERMISSION_REVOKED" }, 403));
    render(<SkillCatalogLive />);

    const error = await screen.findByTestId("skill-catalog-error");
    expect(error.textContent).toContain("PERMISSION_REVOKED");
    expect(error.textContent).toContain("403");
    // 失败不是空态：两者在界面上必须分得开。
    expect(screen.queryByTestId("skill-catalog-empty")).toBeNull();
    expect(screen.getByTestId("skill-catalog-retry")).toBeTruthy();
  });

  /**
   * 2026-08-13 —— tag 过滤 chip（人类原话：「另外需要有一个 tags，用来过滤」）。
   *
   * 断言的是**过滤真的生效**（点了 chip，列表真的收窄；再点一次，列表真的恢复），
   * 不是「chip 渲染出来了」这种空转断言。
   */
  describe("tag 过滤", () => {
    function twoSkills() {
      return jsonResponse({
        items: [
          {
            skillId: "sk-a", name: "排序器", duty: "排序", source: "自建",
            status: "草稿", visibility: "org-wide", currentVersionId: "sv-a", satisfaction: null,
          },
          {
            skillId: "sk-b", name: "翻译器", duty: "翻译", source: "晋升生成",
            status: "已启用", visibility: "team-only", currentVersionId: "sv-b", satisfaction: 0.8,
          },
        ],
        total: 2,
      });
    }

    it("点一个来源标签之后，列表只剩匹配的那一行；再点一次恢复全部", async () => {
      install((call) => (call.method === "GET" ? twoSkills() : jsonResponse({}, 500)));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("排序器");
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("翻译器");
      // 标签由现有行汇总、后跟数量——不是写死的枚举。
      expect(screen.getByTestId("skill-catalog-tag-self-built").textContent).toContain("自建 1");

      fireEvent.click(screen.getByTestId("skill-catalog-tag-self-built"));
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("排序器");
      expect(screen.getByTestId("skill-catalog-list").textContent).not.toContain("翻译器");

      fireEvent.click(screen.getByTestId("skill-catalog-tag-self-built"));
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("排序器");
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("翻译器");
    });

    it("多个标签是「且」：同时选来源=晋升生成 与 状态=草稿，没有任何一行同时满足，显示无匹配态", async () => {
      install((call) => (call.method === "GET" ? twoSkills() : jsonResponse({}, 500)));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());

      fireEvent.click(screen.getByTestId("skill-catalog-tag-promoted")); // source=晋升生成 → 只剩「翻译器」
      fireEvent.click(screen.getByTestId("skill-catalog-tag-draft")); // status=草稿 → 「翻译器」是已启用，被排除
      expect(screen.queryByTestId("skill-catalog-list")).toBeNull();
      expect(screen.getByTestId("skill-catalog-no-match")).toBeTruthy();
      // 这不是真实空态——真实数据还在，只是被过滤条件收窄没了：两者必须分得开。
      expect(screen.queryByTestId("skill-catalog-empty")).toBeNull();

      fireEvent.click(screen.getByTestId("skill-catalog-tag-all"));
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("排序器");
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("翻译器");
      expect(screen.queryByTestId("skill-catalog-no-match")).toBeNull();
    });

    it("搜索框按名字 / 职责本地过滤，不发第二次请求", async () => {
      install((call) => (call.method === "GET" ? twoSkills() : jsonResponse({}, 500)));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      const listCalls = calls.filter((c) => c.pathname === "/skills").length;

      fireEvent.change(screen.getByTestId("skill-catalog-search"), { target: { value: "翻译" } });
      expect(screen.getByTestId("skill-catalog-list").textContent).toContain("翻译器");
      expect(screen.getByTestId("skill-catalog-list").textContent).not.toContain("排序器");

      fireEvent.change(screen.getByTestId("skill-catalog-search"), { target: { value: "没有这个" } });
      expect(screen.getByTestId("skill-catalog-no-match")).toBeTruthy();
      expect(calls.filter((c) => c.pathname === "/skills").length).toBe(listCalls);
    });

    it("真实空态（没有任何 skill）时不渲染过滤条——没有行可过滤", async () => {
      install(() => jsonResponse({ items: [], total: 0 }));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-empty")).toBeTruthy());
      expect(screen.queryByTestId("skill-catalog-tag-filters")).toBeNull();
    });
  });

  /**
   * 2026-08-13 —— 「新建 Skill」曾有三条路径（人类拿两张后台原型截图核对）。
   *
   * ⚠ **F192（design-delta `skill-model-a-b-convergence` 选项②）之后只剩两条**：
   * 「完全新建（契约表单）」已下线（`POST /skills` 恒 410），默认 tab 从它改成
   * 「从 GitHub 导入」——「入口彻底不可达」这条本身的反证锚在专门的
   * `skill-catalog-no-create-panel.test.tsx`，这里保留的两条仍然真实有效：
   *   · 「从 GitHub 导入」tab 打开的就是真实组件 `SkillUrlImportPanel`，
   *     点「确认导入」真的打 `POST /admin/skills/url-imports`，请求体形状对，
   *     导入成功后真的触发一次 `GET /skills` 刷新（`onImported` 接的是真实 `load`）。
   *   · 「从目录模板复制为草稿」在组织内走组织目录的创建接口，保留失败后的重试路径。
   */
  describe("新建 Skill 两条路径（F192 之后）", () => {
    it("默认 tab 是「从 GitHub 导入」：点 skill-create-open 后 SkillUrlImportPanel 立即可见，不需要先选 tab", async () => {
      install(() => jsonResponse({ items: [], total: 0 }));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-empty")).toBeTruthy());

      fireEvent.click(screen.getByTestId("skill-create-open"));
      expect(screen.getByTestId("skill-create-mode-import").getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByTestId("skill-url-import-panel")).toBeTruthy();
      expect(screen.queryByTestId("skill-create-panel")).toBeNull();
    });

    it("切到「从 GitHub 导入」：渲染的是真实 SkillUrlImportPanel，确认导入打 POST /admin/skills/url-imports 且参数正确，成功后刷新列表", async () => {
      install((call) => {
        if (call.method === "GET" && call.pathname === "/skills") return jsonResponse({ items: [], total: 0 });
        if (call.method === "POST" && call.pathname === "/admin/skills/url-imports") {
          return jsonResponse(
            {
              skillId: "sk-imported",
              versionId: "sv-imported",
              filePaths: ["SKILL.md", "reference.md"],
              contentDigest: "a".repeat(64),
              replayed: false,
            },
            201,
          );
        }
        return jsonResponse({}, 500);
      });
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-empty")).toBeTruthy());

      fireEvent.click(screen.getByTestId("skill-create-open"));
      fireEvent.click(screen.getByTestId("skill-create-mode-import"));
      expect(screen.getByTestId("skill-url-import-panel")).toBeTruthy();

      // #1941 —— 面板默认已展开；只在意外收起时才点开，不无条件点击。
      const opener = screen.getByTestId("skill-url-import-open");
      if (opener.getAttribute("aria-expanded") !== "true") fireEvent.click(opener);
      fireEvent.change(screen.getByTestId("skill-url-import-url"), {
        target: { value: "https://github.com/org/skill-repo" },
      });
      fireEvent.change(screen.getByTestId("skill-url-import-name"), {
        target: { value: "导入的 skill" },
      });
      fireEvent.click(screen.getByTestId("skill-url-import-confirm"));

      await waitFor(() => expect(screen.getByTestId("skill-url-import-result")).toBeTruthy());
      expect(screen.getByTestId("skill-url-import-result").textContent).toContain("2 个文件");

      const importCall = calls.find(
        (c) => c.method === "POST" && c.pathname === "/admin/skills/url-imports",
      );
      expect(importCall).toBeTruthy();
      const body = importCall!.body as Record<string, unknown>;
      expect(body.sourceUrl).toBe("https://github.com/org/skill-repo");
      expect(body.name).toBe("导入的 skill");
      expect(typeof body.idempotencyKey).toBe("string");

      // ⚠ 断言的是「真的重新打了一次 GET /skills」，不是「界面上有没有文字」——
      //   `onImported` 接的必须是本屏真实的 `load`，不是一个假装成功的 no-op。
      const listCallsAfterImport = calls.filter(
        (c) => c.method === "GET" && c.pathname === "/skills",
      );
      expect(listCallsAfterImport.length).toBeGreaterThanOrEqual(2);
    });

    const draftName = "季度竞品简报";
    const prompt = "按销售区域输出竞品差异与行动建议。";
    const createPath = `/organizations/${ORG}/ai-catalog`;
    function savedDraft() {
      return jsonResponse(Entry.parse({
        orgId: ORG, id: "sk-org-520", kind: "skill", entityType: "skill", name: draftName,
        description: "竞品差异分析", avatarUrl: null, versionId: "sv-org-520",
        scope: "organization", published: false, enabled: true, authoredByMe: true, hasDraft: true,
      }), 201);
    }

    async function openTemplate(save: () => Response | Promise<Response>) {
      viewer.path = "/org-admin/skill";
      install(({ method, pathname }) => {
        if (method === "GET" && pathname === "/skills") return jsonResponse({ items: [], total: 0 });
        if (method === "POST" && pathname === createPath) return save();
        return jsonResponse({ error: "Unexpected endpoint" }, 404);
      });
      render(<SkillCatalogLive />);
      await screen.findByTestId("skill-catalog-empty");
      fireEvent.click(screen.getByTestId("skill-create-open"));
      fireEvent.click(screen.getByTestId("skill-create-mode-market"));
      fireEvent.change(screen.getByTestId("skill-fork-name-input"), { target: { value: draftName } });
      fireEvent.change(screen.getByTestId("skill-fork-prompt-input"), { target: { value: prompt } });
      expect(calls.filter(call => call.method === "POST")).toHaveLength(0);
    }

    function expectDraftRequests(count: number) {
      const writes = calls.filter(call => call.method === "POST");
      expect(writes).toHaveLength(count);
      for (const write of writes) {
        expect(write).toMatchObject({
          pathname: createPath,
          body: { kind: "skill", input: { name: draftName, content: expect.stringContaining(prompt) } },
        });
      }
      expect(window.localStorage.getItem(GUEST_SKILL_DRAFTS_STORAGE_KEY)).toBeNull();
    }

    it("等组织目录确认保存后才提供我的草稿入口，不写访客草稿", async () => {
      let confirm!: (response: Response) => void;
      const pending = new Promise<Response>(resolve => { confirm = resolve; });
      await openTemplate(() => pending);
      fireEvent.click(screen.getByTestId("skill-fork-submit"));
      await waitFor(() => expectDraftRequests(1));
      expect(screen.queryByTestId("skill-fork-drafts")).toBeNull();
      expect(screen.queryByTestId("skill-catalog-notice")).toBeNull();
      expect(screen.queryByTestId("skill-catalog-list")).toBeNull();
      confirm(savedDraft());
      expect(await screen.findByTestId("skill-fork-drafts")).toHaveAttribute("href", "/org-admin/skill?screen=drafts");
      await waitFor(() => expect(screen.getByTestId("skill-fork-drafts")).toHaveFocus());
      expectDraftRequests(1);
    });

    it("组织管理链接带 guest=1 时仍按已登录的组织会话保存", async () => {
      const previous = window.location.href;
      window.history.replaceState({}, "", "/org-admin/skill?screen=library&guest=1");
      try {
        await openTemplate(savedDraft);
        fireEvent.click(screen.getByTestId("skill-fork-submit"));
        expect(await screen.findByTestId("skill-fork-drafts")).toBeVisible();
        expectDraftRequests(1);
      } finally {
        window.history.replaceState({}, "", previous);
      }
    });

    it("组织草稿保存失败时提示错误、保留输入，原表单可以重试", async () => {
      let attempts = 0;
      await openTemplate(() => ++attempts === 1
        ? jsonResponse({ error: "save_failed", traceId: "retry-520" }, 503)
        : savedDraft());
      fireEvent.click(screen.getByTestId("skill-fork-submit"));
      const modal = within(screen.getByTestId("skill-create-modal"));
      expect(await modal.findByRole("alert")).not.toBeEmptyDOMElement();
      expect(modal.getByTestId("skill-fork-name-input")).toHaveValue(draftName);
      expect(modal.getByTestId("skill-fork-prompt-input")).toHaveValue(prompt);
      expect(screen.queryByTestId("skill-fork-drafts")).toBeNull();
      expect(screen.queryByTestId("skill-catalog-notice")).toBeNull();
      expect(screen.queryByTestId("skill-catalog-list")).toBeNull();
      expectDraftRequests(1);
      fireEvent.click(modal.getByTestId("skill-fork-submit"));
      expect(await screen.findByTestId("skill-fork-drafts")).toHaveAttribute("href", "/org-admin/skill?screen=drafts");
      expectDraftRequests(2);
    });
  });

  /**
   * G3（2026-08-14，人类原话：「新建skill应该弹出来一个新的popup界面」）——
   * 「新建 Skill」现在是一个真正的 Dialog（复用 `components/files/overlay.tsx` 的
   * `Modal`），不是内嵌在页面里的一块区域。
   */
  describe("G3：新建 Skill 是弹窗", () => {
    it("点「新建 skill」后出现 role=dialog 的弹窗；点关闭按钮后消失", async () => {
      install(() => jsonResponse({ items: [], total: 0 }));
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-empty")).toBeTruthy());

      expect(screen.queryByTestId("skill-create-modal")).toBeNull();
      fireEvent.click(screen.getByTestId("skill-create-open"));

      const dialog = screen.getByTestId("skill-create-modal");
      expect(dialog).toBeTruthy();
      expect(dialog.getAttribute("role")).toBe("dialog");
      // 三条路径的 tab 切换器仍在弹窗内部，不是被弹窗遮住的另一块。
      expect(screen.getByTestId("skill-create-mode-tabs")).toBeTruthy();

      fireEvent.click(screen.getByTestId("skill-create-modal-close"));
      expect(screen.queryByTestId("skill-create-modal")).toBeNull();
      await waitFor(() => expect(screen.getByTestId("skill-create-open")).toHaveFocus());
    });
  });

  /**
   * G5（2026-08-14，人类原话：「新建的时候要支持添加tags」）—— 契约字段
   * `tags?: string[]`（design delta：`phases/phase-01-run-a-project/design-deltas/
   * skill-tags/`）。
   *
   * ⚠ **F192 之后**：「提交时 tags 输入框随请求体一起发出」那条用例随「完全新建」
   *   表单一起下线了（`skill-create-tags` 输入框只存在于那个已移除的面板里，
   *   本轮任何真实入口都不再提供填 tags 的表单）。保留渲染那一半——`tags` 仍是
   *   `SkillListItem` 的既有字段，列表渲染逻辑本身没有变化，仍需要覆盖。
   */
  describe("G5：卡片上能看见 tags", () => {
    it("没有 tags 的行不渲染 skill-catalog-tags 这个区块", async () => {
      install(() =>
        jsonResponse({
          items: [
            {
              skillId: "sk-no-tags", name: "无标签", duty: "职责", source: "自建",
              status: "草稿", visibility: "org-wide", currentVersionId: "sv-x", satisfaction: null,
              tags: [],
            },
          ],
          total: 1,
        }),
      );
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      expect(screen.queryByTestId("skill-catalog-tags")).toBeNull();
    });
  });

  /**
   * G2/G6（2026-08-14，人类实测：卡片 404 `SKILL_NOT_FOUND`）—— `duty` 命中 wave2
   * 标记（`isSourceFileBacked`）的行显示「编辑源码」而不是「查看契约」，见
   * `skill-catalog-live.tsx` 文件头长注。
   */
  describe("G2/G6：wave2（skills 表来源）行不再摆一个必 404 的「查看契约」", () => {
    it("duty 命中标记的行显示「编辑源码」链接，目标是独立编辑页 /platform-admin/skill/<skillId>；普通行仍是「查看契约」", async () => {
      install(() =>
        jsonResponse({
          items: [
            {
              skillId: "sk-wave2", name: "URL 导入的", duty: "这个 skill 的内容是文件形式（导入 / 由文件浏览器维护），不是声明式契约表单——查看/编辑源码请点卡片上的「编辑源码」。",
              source: "自建", status: "已启用", visibility: "org-wide",
              currentVersionId: "sv-wave2", satisfaction: null, tags: [],
            },
            {
              skillId: "sk-form", name: "契约表单建的", duty: "普通职责说明",
              source: "自建", status: "草稿", visibility: "org-wide",
              currentVersionId: null, satisfaction: null, tags: [],
            },
          ],
          total: 2,
        }),
      );
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());

      fireEvent.click(screen.getByTestId("skill-catalog-row-sk-wave2"));
      const editLink = screen.getByTestId("skill-catalog-edit-source") as HTMLAnchorElement;
      // 人类反馈（2026-08-17）：「编辑」现在打开独立页面，不再是同页 query 参数深链。
      // 2026-08-30：href 带 `?from=/skill`——「返回」要回到这个屏，不是硬编码的目的地。
      expect(editLink.getAttribute("href")).toBe("/platform-admin/skill/sk-wave2?from=%2Fskill");

      // 普通行（未命中标记）仍然是原来的「查看契约」按钮，两者只能各出现一次。
      expect(screen.queryByTestId("skill-catalog-detail")).toBeNull();
      expect(screen.getAllByTestId("skill-catalog-edit-source")).toHaveLength(1);
    });
  });

  /**
   * 2026-09-02（人类原话：「通过一个侧边面板来展示当前的实体的内容」）——「查看契约」
   * 与点卡片都打开右侧面板 `skill-detail-panel`；契约三件套与门禁在面板里，
   * 面板按 skillId 记，只对非 wave2 行发 `GET /skills/:id`。
   */
  describe("侧边面板", () => {
    const DETAIL = {
      skill: {
        skillId: "sk-form", name: "契约表单建的", duty: "普通职责说明", source: "自建", status: "草稿",
        visibility: "org-wide", currentVersionId: null, satisfaction: null, tags: [],
      },
      currentVersionId: "sv-form-1",
      contract: {
        promptTemplate: "请把 {{input}} 排序", inputSchema: "{}", outputSchema: "{}",
        dataScope: [], fallbackDeclaration: "无法排序时原样返回",
      },
      gateResults: { securityScan: null, methodologyReviewPassed: false },
      latestTrialRun: null,
    };

    it("点「查看契约」打开面板：列表字段 + 契约 + 门禁区都在；只发一次详情请求", async () => {
      install((call) => {
        if (call.pathname === "/skills/sk-form") return jsonResponse(DETAIL);
        return jsonResponse({ items: [DETAIL.skill], total: 1 });
      });
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      expect(screen.queryByTestId("skill-detail-panel")).toBeNull();

      fireEvent.click(screen.getByTestId("skill-catalog-row-sk-form"));
      const panel = screen.getByTestId("skill-detail-panel");
      expect(panel.textContent).toContain("普通职责说明");
      await waitFor(() => expect(within(panel).getByTestId("skill-detail-contract")).toBeTruthy());
      expect(panel.textContent).toContain("请把 {{input}} 排序");
      expect(within(panel).getByTestId("skill-gate-panel")).toBeTruthy();
      expect(within(panel).getByTestId("skill-detail-trialrun-empty")).toBeTruthy();
      expect(calls.filter((c) => c.pathname === "/skills/sk-form")).toHaveLength(1);

      fireEvent.click(within(panel).getByTestId("skill-detail-panel-close"));
      expect(screen.queryByTestId("skill-detail-panel")).toBeNull();
    });

    it("wave2 行的面板不发详情请求（必 404），只给「编辑源码」", async () => {
      install((call) => {
        if (call.pathname.startsWith("/skills/")) return jsonResponse({ reasonCode: "SKILL_NOT_FOUND" }, 404);
        return jsonResponse({
          items: [{
            skillId: "sk-wave2", name: "URL 导入的",
            duty: "查看/编辑源码请点卡片上的「编辑源码」。",
            source: "自建", status: "已启用", visibility: "org-wide",
            currentVersionId: "sv-wave2", satisfaction: null, tags: ["销售"],
          }],
          total: 1,
        });
      });
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      fireEvent.click(screen.getByTestId("skill-catalog-row-sk-wave2"));
      const panel = screen.getByTestId("skill-detail-panel");
      const editor = within(panel).getByRole("link", { name: "编辑源码" });
      expect(editor).toHaveAttribute("href", "/platform-admin/skill/sk-wave2?from=%2Fskill");
      expect(panel.textContent).toContain("销售");
      expect(calls.filter((c) => c.pathname.startsWith("/skills/"))).toHaveLength(0);
      expect(screen.queryByTestId("skill-detail-error")).toBeNull();
    });

    it("详情读取失败：面板仍开着，里面如实回显信封", async () => {
      install((call) => {
        if (call.pathname === "/skills/sk-form") return jsonResponse({ reasonCode: "SKILL_NOT_FOUND" }, 404);
        return jsonResponse({ items: [DETAIL.skill], total: 1 });
      });
      render(<SkillCatalogLive />);
      await waitFor(() => expect(screen.getByTestId("skill-catalog-list")).toBeTruthy());
      fireEvent.click(screen.getByTestId("skill-catalog-row-sk-form"));
      await waitFor(() => expect(screen.getByTestId("skill-detail-error").textContent).toContain("SKILL_NOT_FOUND（HTTP 404）"));
      expect(screen.getByTestId("skill-detail-panel")).toBeTruthy();
    });
  });
});


it("ordinary members can browse the Skill library without a create action", async () => {
  viewer.role = "consultant";
  vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ items: [], total: 0 })));
  try {
    render(<SkillCatalogLive />);
    await screen.findByTestId("skill-catalog-empty");
    expect(screen.queryByTestId("skill-create-open")).toBeNull();
  } finally {
    viewer.role = "admin";
    vi.unstubAllGlobals();
  }
});
