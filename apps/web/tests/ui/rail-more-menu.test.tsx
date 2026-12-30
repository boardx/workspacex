import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within, fireEvent } from "@testing-library/react";

let mockPath = "/chat";
let userId = "user-a";
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ status: "authenticated", session: { userId } }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => mockPath,
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {}, back: () => {}, forward: () => {} }),
}));

import { IconRail } from "@/components/shell/icon-rail";
import { MOCK_ORGS, mockIdentity } from "@/lib/identity";
import { navSegmentsForViewer } from "@/lib/navigation";

const IDENTITY = { ...mockIdentity("org-yuanyang", null), orgRole: "admin" as const };
const ORGS = MOCK_ORGS.map((o) => ({ id: o.id, label: o.name }));
const OVERFLOW_KEYS = ["whiteboard", "recording", "survey", "design-workbench"];

function renderRail(orgId = IDENTITY.org.id) {
  return render(
    <IconRail identity={{ ...IDENTITY, org: { ...IDENTITY.org, id: orgId } }} organizations={ORGS} onSwitchOrganization={() => undefined} avatarInitial="X" />,
  );
}
describe("IconRail 带名称的应用导航", () => {
  afterEach(() => { cleanup(); mockPath = "/chat"; userId = "user-a"; window.localStorage.clear(); });

  const openApps = () => fireEvent.pointerDown(screen.getByTestId("rail-apps"), { button: 0 });

  it("消息和会议在协作组可单独固定，未固定的当前会议仍可返回", () => {
    mockPath = "/workspace/meetings";
    renderRail();
    const rail = within(screen.getByTestId("rail-scroll"));
    const collaboration = rail.getByRole("group", { name: "协作" });
    expect(within(collaboration).getAllByRole("link").map((link) => link.textContent)).toEqual(["消息", "会议"]);
    openApps();
    const catalog = within(screen.getByTestId("rail-app-picker")).getByRole("group", { name: "协作" });
    const messages = within(catalog).getByTestId("rail-catalog-workspace-messaging");
    const meetings = within(catalog).getByTestId("rail-catalog-workspace-meetings");
    expect(messages).toHaveAttribute("href", "/workspace/messages");
    expect(meetings).toHaveAttribute("href", "/workspace/meetings");
    expect(meetings).toHaveAttribute("aria-current", "page");
    expect(screen.queryByTestId("rail-pin-chat")).toBeNull();
    for (const key of ["workspace-messaging", "workspace-meetings"]) {
      const pin = within(catalog).getByTestId(`rail-pin-${key}`);
      expect(pin).toHaveAttribute("aria-checked", "true");
      fireEvent.click(pin);
      expect(pin).toHaveAttribute("aria-checked", "false");
    }
    expect(screen.getByTestId("rail-app-picker")).toHaveTextContent("已固定 4 项");
    expect(rail.queryByTestId("rail-workspace-messaging")).toBeNull();
    expect(rail.getByTestId("rail-workspace-meetings")).toHaveAttribute("aria-current", "page");
    cleanup();
    mockPath = "/chat";
    renderRail();
    expect(screen.queryByTestId("rail-workspace-meetings")).toBeNull();
    openApps();
    fireEvent.click(screen.getByTestId("rail-pin-workspace-messaging"));
    expect(screen.getByTestId("rail-workspace-messaging")).toBeVisible();
    expect(screen.queryByTestId("rail-workspace-meetings")).toBeNull();
    fireEvent.click(screen.getByTestId("rail-mode-all"));
    expect(screen.getByTestId("rail-workspace-meetings")).toBeVisible();
    openApps();
    fireEvent.click(screen.getByTestId("rail-mode-favorites"));
    expect(screen.queryByTestId("rail-workspace-meetings")).toBeNull();
    expect(screen.getByTestId("rail-workspace-messaging")).toBeVisible();
  });

  it.each([{ pins: [] }, { pins: ["recording", "survey"] }])(
    "旧版固定列表 $pins 保留原应用，允许下次取消两个新图钉",
    ({ pins }) => {
      const key = `wsx:rail:v1:${userId}:${encodeURIComponent(IDENTITY.org.id)}`;
      localStorage.setItem(key, JSON.stringify({ mode: "favorites", pins }));
      renderRail();
      const links = () => Array.from(screen.getByTestId("rail-scroll").querySelectorAll("a"), (link) => link.dataset.testid);
      const oldPins = pins.map((pin) => `rail-${pin}`);
      expect(links()).toEqual(["rail-home", "rail-chat", "rail-workspace-messaging", "rail-workspace-meetings", ...oldPins]);
      openApps();
      fireEvent.click(screen.getByTestId("rail-pin-workspace-messaging"));
      fireEvent.click(screen.getByTestId("rail-pin-workspace-meetings"));
      cleanup();
      renderRail();
      expect(links()).toEqual(["rail-home", "rail-chat", ...oldPins]);
    },
  );

  it("只显示高频应用，固定与取消固定即时生效，切换组织或账号不串用", () => {
    renderRail();
    const shortcuts = screen.getByTestId("rail-scroll").querySelectorAll("a");
    expect(Array.from(shortcuts, (node) => node.dataset.testid)).toEqual([
      "rail-home", "rail-chat", "rail-workspace-messaging", "rail-workspace-meetings",
      "rail-whiteboard", "rail-research", "rail-interview", "rail-recording",
    ]);
    openApps();
    const menu = screen.getByRole("menu", { name: "全部应用" });
    expect(menu).toHaveTextContent("已固定 6 项");
    expect(screen.getByTestId("rail-catalog-survey")).toHaveAttribute("href", "/studio/survey");
    expect(screen.queryByTestId("rail-pin-home")).toBeNull();
    fireEvent.click(screen.getByTestId("rail-pin-survey"));
    expect(menu).toHaveTextContent("已固定 7 项");
    expect(screen.getByTestId("rail-pin-survey")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByTestId("rail-pin-recording"));
    expect(menu).toHaveTextContent("已固定 6 项");
    expect(screen.getByTestId("rail-survey")).toBeVisible();
    expect(screen.queryByTestId("rail-recording")).toBeNull();
    cleanup();
    renderRail("another-org");
    expect(screen.queryByTestId("rail-survey")).toBeNull();
    cleanup();
    userId = "user-b";
    renderRail();
    expect(screen.queryByTestId("rail-survey")).toBeNull();
    cleanup();
    userId = "user-a";
    renderRail();
    expect(screen.getByTestId("rail-survey")).toBeVisible();
    expect(screen.queryByTestId("rail-recording")).toBeNull();
  });

  it("失去管理权限后，之前固定的入口也不可见", () => {
    renderRail();
    openApps();
    fireEvent.click(screen.getByTestId("rail-pin-admin"));
    expect(screen.getByTestId("rail-admin")).toBeVisible();
    cleanup();
    render(<IconRail identity={{ ...IDENTITY, orgRole: "consultant" }} organizations={ORGS}
      onSwitchOrganization={() => undefined} avatarInitial="X" />);
    expect(screen.queryByTestId("rail-admin")).toBeNull();
    openApps();
    expect(screen.queryByTestId("rail-catalog-admin")).toBeNull();
    expect(screen.getByTestId("rail-app-picker")).toHaveTextContent("已固定 6 项");
  });

  it("菜单标明当前应用，不把未固定的当前应用计入常用", () => {
    mockPath = "/studio/survey";
    renderRail();
    openApps();
    expect(screen.getByTestId("rail-catalog-survey")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("rail-pin-survey")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("rail-app-picker")).toHaveTextContent("已固定 6 项");
    expect(screen.getByTestId("rail-catalog-recording")).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("group", { name: "侧栏显示" })).toContainElement(screen.getByTestId("rail-mode-all"));
  });

  it("注册用户可在个人菜单查看聊天页收起的账号状态", () => {
    renderRail();
    fireEvent.pointerDown(screen.getByTestId("rail-profile-menu"), { button: 0 });
    expect(screen.getByTestId("personal-menu-status")).toHaveTextContent("已登录");
  });

  it("全部常驻可记忆，切回常用模式仍保留图钉", () => {
    renderRail();
    openApps();
    fireEvent.click(screen.getByTestId("rail-pin-survey"));
    fireEvent.click(screen.getByTestId("rail-mode-all"));
    cleanup();
    renderRail();
    expect(screen.getByTestId("rail-aidt")).toBeVisible();
    openApps();
    fireEvent.click(screen.getByTestId("rail-mode-favorites"));
    expect(screen.queryByTestId("rail-aidt")).toBeNull();
    expect(screen.getByTestId("rail-survey")).toBeVisible();
  });

  it("全部有权一级入口直接唯一显示，可见名称与可访问名称一致", () => {
    renderRail();
    openApps();
    fireEvent.click(screen.getByTestId("rail-mode-all"));
    const rail = screen.getByTestId("rail-scroll");
    const items = navSegmentsForViewer({ orgName: "x", orgRole: "admin", platformOperator: false, workspaceMessaging: true }).flatMap(s => s.items);
    for (const item of items) {
      // 项目已归入个人菜单的测试功能。
      if (item.key === "projects") {
        expect(screen.queryByTestId("rail-projects")).toBeNull();
        continue;
      }
      const link = within(rail).getByTestId(`rail-${item.key}`);
      expect(screen.getAllByTestId(`rail-${item.key}`)).toHaveLength(1);
      expect(link.getAttribute("aria-label")).toBeTruthy();
      expect(link.textContent).toBe(link.getAttribute("aria-label"));
      expect(link.querySelector("svg")).not.toBeNull();
    }
    for (const key of OVERFLOW_KEYS) expect(within(rail).getByTestId(`rail-${key}`)).toBeTruthy();
    expect(screen.queryByTestId("rail-feedback-drafts")).toBeNull();
    expect(screen.queryByTestId("rail-agent-directory")).toBeNull();
    expect(screen.queryByTestId("rail-work-skill-catalog")).toBeNull();
    expect(screen.queryByTestId("rail-more")).toBeNull();
    expect(screen.queryByTestId("rail-platform-admin")).toBeNull();
  });

  it.each(["/canvas/template-admin", "/tpl/list"])("从 %s 管理模板只高亮平台后台", path => {
    mockPath = path;
    render(<IconRail identity={IDENTITY} organizations={ORGS} onSwitchOrganization={() => undefined} avatarInitial="X"
      management={{ activeKey: "platform-admin", destinations: { admin: "/org-admin", "platform-admin": "/platform-admin" }, platformOperator: true }} />);
    const current = screen.getByTestId("shell-rail").querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toBe(screen.getByTestId("rail-platform-admin"));
    expect(screen.getByTestId("rail-admin")).toHaveAttribute("href", "/org-admin");
    openApps();
    expect(screen.getByTestId("rail-catalog-platform-admin")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("rail-catalog-admin")).not.toHaveAttribute("aria-current");
  });

  it("仅有平台权限时保留同一条工作区导航，不展示组织后台", () => {
    mockPath = "/platform-admin/skill";
    render(<IconRail identity={{ ...IDENTITY, orgRole: "consultant" }} organizations={ORGS}
      onSwitchOrganization={() => undefined} avatarInitial="X"
      management={{ activeKey: "platform-admin", destinations: { admin: "/org-admin/skill", "platform-admin": "/platform-admin" }, platformOperator: true }} />);
    expect(screen.queryByTestId("rail-admin")).toBeNull();
    expect(screen.getByTestId("rail-platform-admin")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("rail-top")).toContainElement(screen.getByTestId("org-switcher"));
    expect(screen.getByTestId("rail-bottom")).toContainElement(screen.getByTestId("rail-profile-menu"));
  });

  it("保留的一级入口直接高亮", () => {
    for (const [path, key] of [["/studio/board", "whiteboard"], ["/studio/design-workbench", "design-workbench"]]) {
      mockPath = path!;
      renderRail();
      expect(screen.getByTestId(`rail-${key}`).getAttribute("aria-current")).toBe("page");
      cleanup();
    }
  });
});
