import "fake-indexeddb/auto";
/**
 * #596 —— 组织切换器必须显示**用户注册时填的组织名**，永远不显示内部组织 ID。
 *
 * 人类在 devapp 实测截图：顶栏切换器里躺着 `org-2e5de17f74b8731f` 和
 * `org-local-e30d9514-…`。后端**存对了**（`pg-registration-repository.ts` 的
 * `INSERT INTO organizations (id, name, kind)` 写的是表单里的 orgName，
 * `pg-identity-repository.findOrganization` 也把 `name` 读回来了）——
 * 坏的是前端读侧：`app-shell.tsx` 过去写
 * `label: id === 当前组织 ? identity.org.name : id`，
 * 于是**除当前组织外一律回落成裸 ID**。
 *
 * ## 这些断言断的是渲染出来的 DOM 文本，不是源码字符串
 * 本仓刚栽过一次「`toContain("assertProjectMember")` 命中的是方法定义本身，
 * 把调用注释掉照样全绿」。所以这里跑的是**真的 `SessionProvider` + 真的 `AppShell`**，
 * 只把网络边界（`@/lib/session-api`）换成 mock；断言全部落在
 * `getByTestId("org-switcher")` 渲染出的选项文本上。
 *
 * ⚠ 2026-08-10：切换器从裸 `<select>` 换成手写选择器；2026-08-11 信息架构调整又把它
 *   从顶栏并入**左上角组织菜单**（`components/shell/org-menu.tsx`，人类直接要求）。
 *   `data-testid="org-switcher"` 现在是左上角菜单触发器（呈现组织头像/首字，不再呈现
 *   完整组织名文本）；全部组织要点开菜单（`org-menu`）才出现在 DOM 里，逐项是
 *   `role="menuitemradio"`（带 aria-checked 标当前）。`switcherOptions()` 因此改成
 *   「按需点开菜单 + 读 `role="menuitemradio"` 按钮文本」——验证的还是同一件事：
 *   面板里列出的组织名，一个裸 ID 都不许有。
 *
 * ## 等待形状：一次 `findBy*` 等挂载，之后只用**同步**回调的 `waitFor`（2026-08-09）
 * 本文件曾在高负载下随机抛 `Error: Timed out in waitFor.`，把**任何人**的 push 挡下来
 * （pre-push 跑 `--affected`，动了 web 就带上它）。根因不是「机器慢、不稳」，是
 * `waitFor(async () => … await findByTestId …)` 这个嵌套：两个 1000ms 预算抢同一段
 * 墙钟，且外层在内层挂起期间**停止重查**、`lastError` 为空 —— 详见 `switcherOptions` 上方。
 * 修法是去掉嵌套 + 让重试回调足够便宜，不是加超时、加重试：本仓 e2e fixture 注释里
 * 点名过「间歇失败最后被归因成『不稳』然后加重试掩盖过去」，这里不重蹈。
 *
 * ## 三条反证（对应工单要求 A / B / C）
 *   A 把修复摘掉（`label: … : id`）⇒ 用例 1 必红。
 *   B 红落在「第二个组织显示真名」那一步，之前「当前组织显示真名」仍绿 —— 用例 1 的
 *     断言顺序刻意这么排，摘掉修复时前一条不会跟着红。
 *   C 用例 2 / 3 造「名字还没到 / 拿不到」的时序：界面必须显示**加载态或不可用文案**，
 *     绝不能出现裸 ID。这是本 bug 的本质 —— 旧代码正是在这个时序下露出 ID。
 */
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError, SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { GUEST_MODE_STORAGE_KEY, isGuestModeActive } from "@/lib/onboarding/user-journey";
import {
  ORG_NAME_PENDING_LABEL,
  ORG_NAME_UNAVAILABLE_LABEL,
} from "@/lib/org-display";
import {
  SESSION_COMMIT_STORAGE_KEY,
  SESSION_STORAGE_KEY,
} from "@/components/session/session-provider";

const { replace, resolveIdentity, switchCurrentOrganization, createOrganizationRequest } = vi.hoisted(() => ({
  replace: vi.fn(),
  resolveIdentity: vi.fn(),
  switchCurrentOrganization: vi.fn(),
  createOrganizationRequest: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/projects",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/session-api", () => ({ resolveIdentity, switchCurrentOrganization, createOrganizationRequest }));

import { SessionProvider, useOptionalSession, type SessionContextValue } from "@/components/session/session-provider";
import { AppShell } from "@/components/shell/app-shell";

/** 注册时填的那个组织，以及注册事务顺手建出来的个人本地组织。两者都有真名。 */
const CURRENT_ORG = { id: "org-2e5de17f74b8731f", name: "远洋咨询" } as const;
const OTHER_ORG = { id: "org-local-e30d9514-1b8f-4758-a2f9-4135023042cb", name: "闭环管理员的本地空间" } as const;

function identityFor(orgId: string, name: string, kind: "organization" | "personal-local") {
  return {
    org: { id: orgId, name, kind, team: null },
    orgRole: "admin",
    teamId: null,
    projectRole: null,
    groupId: null,
    displayName: "user-596",
  };
}

function seedSession() {
  const revision = "rev-596";
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "bearer-596");
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({
    version: 2,
    revision,
    userId: "user-596",
    orgs: [CURRENT_ORG.id, OTHER_ORG.id],
    currentOrgId: CURRENT_ORG.id,
    expiresAt: "2099-01-01T00:00:00.000Z",
  }));
  window.localStorage.setItem(SESSION_COMMIT_STORAGE_KEY, revision);
}

function renderShell() {
  return render(
    <SessionProvider>
      <AppShell previewRole={null}>内容区</AppShell>
    </SessionProvider>,
  );
}

/**
 * 面板里逐个 `role="option"` 按钮的可见文本 —— 用户点开切换器真正读到的东西。
 *
 * 2026-08-10：切换器换成手写选择器后，其余组织的选项要点开面板才进 DOM
 * （见 `OrgSwitcher`），所以这里第一次调用会顺手 `fireEvent.click` 触发按钮
 * 把面板打开；一旦 `aria-expanded="true"` 就不再重复点击（面板保持展开，
 * 之后只读不点，不会把它点关）。
 *
 * ⚠ **同步**，而且刻意用最便宜的几步：`getByTestId`（属性选择器）+ `querySelectorAll` +
 * 同步 `fireEvent.click`。它要在 `waitFor` 的回调里被反复调用，回调本身的成本就是
 * 这次 flake 的关键变量。
 *
 * 反面教材（2026-08-09 实测记录，别再走一遍）：
 *   ① 原写法 `async` + 内部 `await screen.findByTestId(…)`，调用点套在
 *      `waitFor(async () => …)` 里 —— `waitFor` 明令禁止的嵌套异步查询。
 *      `wait-for.js` 的 `checkCallback()` 第一行是 `if (promiseStatus === 'pending') return;`：
 *      内层 `findBy*`（自带 1000ms 预算）挂起期间外层**完全停止重查**，`lastError`
 *      始终为 undefined，于是外层到点抛出**没有任何诊断信息的**
 *      `Error: Timed out in waitFor.` —— 正是挡住所有人 push 的那条。
 *   ② 第一版修法改成 `findByRole("option", { name })`，**实测更糟**：40 burner 稳态
 *      负载下 6 轮里红 5 轮，而原写法 6 轮全绿。`byRole` 每次重试都要重算整棵
 *      可及性树并求每个节点的 accessible name，查询本身就把 1000ms 预算吃光了。
 *      教训：`waitFor` 回调必须**便宜**，`byRole` 在热重试路径上不是免费的语义糖。
 */
function switcherOptions(): string[] {
  const trigger = screen.getByTestId("org-switcher");
  // F09：菜单改走 Radix DropdownMenu（`components/ui/menu.tsx`），trigger 靠 pointerdown
  // 开合，不是 click（同步、便宜，跟原来的 `fireEvent.click` 一样不涉及任何异步查询）。
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.pointerDown(trigger, { button: 0 });
  const menu = screen.getByTestId("org-menu");
  return Array.from(menu.querySelectorAll('[role="menuitemradio"]')).map((o) => o.textContent ?? "");
}

beforeEach(() => {
  replace.mockReset();
  resolveIdentity.mockReset();
  switchCurrentOrganization.mockReset();
  createOrganizationRequest.mockReset();
  window.localStorage.clear();
  seedSession();
});

afterEach(() => {
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
});

describe("#596 组织切换器显示真实组织名", () => {
  it("两个组织都显示注册时填的名字，界面上没有任何裸组织 ID", async () => {
    resolveIdentity.mockImplementation(async (orgId: string) =>
      orgId === CURRENT_ORG.id
        ? identityFor(CURRENT_ORG.id, CURRENT_ORG.name, "organization")
        : identityFor(OTHER_ORG.id, OTHER_ORG.name, "personal-local"));

    renderShell();

    // 先等挂载：**唯一**一次异步查询，之后的等待全是同步回调。
    await screen.findByTestId("org-switcher");

    // ── B：这一条在「摘掉修复」时仍必须绿 —— 当前组织的名字本来就拿得到 ──
    await waitFor(() => expect(switcherOptions()).toContain(CURRENT_ORG.name));

    // ── A/B 的靶心：**非当前组织**过去在这里显示成 `org-local-…` ──
    await waitFor(() =>
      expect(switcherOptions()).toEqual([CURRENT_ORG.name, OTHER_ORG.name]));

    // 兜底：切换器整块可见文本里不得出现内部 ID 的任何片段。
    expect(screen.getByTestId("org-switcher").textContent).not.toContain("org-");
  });

  it("C：另一个组织的名字还没回来时显示加载态，不拿 ID 顶替", async () => {
    // 当前组织正常解析；另一个组织的 `/identity/me` **永不返回** —— 这正是旧代码露出 ID 的时序。
    resolveIdentity.mockImplementation(async (orgId: string) => {
      if (orgId === CURRENT_ORG.id) return identityFor(CURRENT_ORG.id, CURRENT_ORG.name, "organization");
      return new Promise(() => {});
    });

    renderShell();

    await screen.findByTestId("org-switcher");
    await waitFor(() =>
      expect(switcherOptions()).toEqual([CURRENT_ORG.name, ORG_NAME_PENDING_LABEL]));
    const switcher = screen.getByTestId("org-switcher");
    expect(switcher.textContent).not.toContain(OTHER_ORG.id);
    expect(switcher.textContent).not.toContain("org-");
  });

  it("C'：某个组织的名字查失败时显示「暂不可用」，不降级成 ID，也不把整个会话打成失败态", async () => {
    resolveIdentity.mockImplementation(async (orgId: string) => {
      if (orgId === CURRENT_ORG.id) return identityFor(CURRENT_ORG.id, CURRENT_ORG.name, "organization");
      throw new Error("identity lookup failed");
    });

    renderShell();

    await screen.findByTestId("org-switcher");
    await waitFor(() =>
      expect(switcherOptions()).toEqual([CURRENT_ORG.name, ORG_NAME_UNAVAILABLE_LABEL]));
    // 会话本身仍然可用：一个组织读不到名字，不该把人踢出应用。
    expect(screen.getByTestId("app-shell")).toBeTruthy();
    expect(screen.queryByTestId("session-dependency-failed")).toBeNull();
  });
  it("创建后刷新真实列表、保留当前组织，用户可选择切换并持久化新组织", async () => {
    window.history.replaceState({}, "", "/home?guest=1");
    window.localStorage.setItem(GUEST_MODE_STORAGE_KEY, "1");
    resolveIdentity.mockImplementation(async (id: string) => identityFor(id, id === CURRENT_ORG.id ? CURRENT_ORG.name : OTHER_ORG.name, "organization"));
    createOrganizationRequest.mockResolvedValue({ orgId: "org-new", orgName: "新组织" });
    switchCurrentOrganization.mockResolvedValue(identityFor("org-new", "新组织", "organization"));
    renderShell();
    await screen.findByTestId("org-switcher");
    switcherOptions();
    fireEvent.click(screen.getByTestId("create-organization-entry"));
    fireEvent.change(screen.getByLabelText("组织名称"), { target: { value: "新组织" } });
    fireEvent.click(screen.getByTestId("create-organization-submit"));
    await screen.findByText("组织已创建");
    expect(isGuestModeActive()).toBe(false);
    expect(createOrganizationRequest).toHaveBeenCalledWith("新组织", expect.any(String), "bearer-596");
    expect(switchCurrentOrganization).not.toHaveBeenCalled();
    const stored = JSON.parse(window.localStorage.getItem(SESSION_STORAGE_KEY)!);
    expect(stored.currentOrgId).toBe(CURRENT_ORG.id); expect(stored.orgs).toContain("org-new");
    fireEvent.click(screen.getByText("完成"));
    await waitFor(() => expect(switcherOptions()).toContain("新组织"));
    fireEvent.click(screen.getByTestId("org-switcher-option-org-new"));
    await waitFor(() => expect(switchCurrentOrganization).toHaveBeenCalledWith("org-new", "bearer-596"));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem(SESSION_STORAGE_KEY)!).currentOrgId).toBe("org-new"));
  });

  it.each(["EMAIL_NOT_VERIFIED", "SESSION_REVOKED"])("创建组织的 401 按真实失败原因处理 %s", async reason => {
    window.history.replaceState({}, "", "/home");
    resolveIdentity.mockResolvedValue(identityFor(CURRENT_ORG.id, CURRENT_ORG.name, "organization"));
    createOrganizationRequest.mockRejectedValue(new ApiError(401, reason, {}));
    renderShell();
    await screen.findByTestId("org-switcher");
    switcherOptions();
    fireEvent.click(screen.getByTestId("create-organization-entry"));
    fireEvent.change(screen.getByLabelText("组织名称"), { target: { value: "AIDT" } });
    fireEvent.click(screen.getByTestId("create-organization-submit"));
    if (reason === "EMAIL_NOT_VERIFIED") {
      expect(await screen.findByRole("alert")).toHaveTextContent("邮箱尚未验证");
      expect(window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBe("bearer-596");
      expect(replace).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/login"));
      expect(window.localStorage.getItem(SESSION_TOKEN_STORAGE_KEY)).toBeNull();
    }
    expect(screen.queryByText(/本机免登录模式/)).toBeNull();
  });

});


describe("organization creation session updates", () => {
  it("concurrent responses merge with latest session rather than losing a created organization", async () => {
    let current: SessionContextValue | null = null;
    function Probe() { current = useOptionalSession(); return null; }
    resolveIdentity.mockResolvedValue(identityFor(CURRENT_ORG.id, CURRENT_ORG.name, "organization"));
    let finishFirst!: (value: { orgId: string; orgName: string }) => void;
    createOrganizationRequest.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ orgId: "org-second", orgName: "Second" });
    render(<SessionProvider><Probe /></SessionProvider>);
    await waitFor(() => expect(current?.status).toBe("authenticated"));
    const first = current!.createOrganization("First", "b9895d9f-e385-46c8-aa29-484dfda7cb02");
    await current!.createOrganization("Second", "b9895d9f-e385-46c8-aa29-484dfda7cb03");
    finishFirst({ orgId: "org-first", orgName: "First" }); await first;
    const stored = JSON.parse(window.localStorage.getItem(SESSION_STORAGE_KEY)!);
    expect(stored.orgs).toEqual(expect.arrayContaining(["org-first", "org-second"]));
    expect(stored.currentOrgId).toBe(CURRENT_ORG.id);
  });
});
