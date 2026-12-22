import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

let mockPath = "/chat";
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

function renderRail() {
  return render(
    <IconRail identity={IDENTITY} organizations={ORGS} onSwitchOrganization={() => undefined} avatarInitial="X" />,
  );
}
describe("IconRail 带名称的应用导航", () => {
  afterEach(() => { cleanup(); mockPath = "/chat"; });

  it("全部有权一级入口直接唯一显示，可见名称与可访问名称一致", () => {
    renderRail();
    const rail = screen.getByTestId("rail-scroll");
    const items = navSegmentsForViewer({ orgName: "x", orgRole: "admin", platformOperator: false }).flatMap(s => s.items);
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
