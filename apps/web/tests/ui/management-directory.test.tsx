import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ManagementDirectory } from "@/components/admin/management-directory";
import { managementDestination } from "@/components/admin/management-frame";
import { AdminNav } from "@/components/admin/admin-nav";
import { I18nProvider } from "@/lib/i18n/provider";
import { isNavDestination } from "@/lib/navigation";
import { QueryClientTestWrapper } from "../render-with-query";

const viewer = vi.hoisted(() => ({ orgRole: "admin" as string | undefined }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ identity: viewer, session: { currentOrgId: "test-org" } }),
}));
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  viewer.orgRole = "admin";
});

function mount(scope: "org" | "platform", locale: "zh-CN" | "en" = "zh-CN") {
  render(<I18nProvider initialLocale={locale}><ManagementDirectory scope={scope} /></I18nProvider>);
  return screen.getByRole("searchbox");
}
const filter = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const links = () => screen.queryAllByRole("link");

describe("管理首页", () => {
  it("按分组和说明筛选，重置空结果会恢复全量和键盘焦点", () => {
    const field = mount("platform");
    expect(links()).toHaveLength(15);
    const group = screen.getByRole("button", { name: /AI 能力/ });
    fireEvent.click(group);
    expect(group).toHaveAttribute("aria-pressed", "true");
    expect(links()).toHaveLength(6);
    filter(field, "计价");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/platform-admin/model");
    expect(screen.getByRole("status")).toHaveTextContent("1 个模块");
    filter(field, "unmatched");
    expect(links()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    expect(field).toHaveFocus();
    expect(field).toHaveValue("");
    expect(group).toHaveAttribute("aria-pressed", "false");
    expect(links()).toHaveLength(15);
  });

  it("输入法选词不跳转，方向键定位首项，回车进入组织 Skill，Esc 清除筛选", () => {
    const field = mount("org");
    expect(links()).toHaveLength(11);
    filter(field, " ＳＫＩＬＬ ");
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/org-admin/skill");
    const open = vi.spyOn(link, "click").mockImplementation(() => {});
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 229 });
    expect(open).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(link).toHaveFocus();
    field.focus();
    fireEvent.keyDown(field, { key: "Enter" });
    expect(open).toHaveBeenCalledOnce();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(links()).toHaveLength(11);
  });

  it("当前分类没有结果时查看全部匹配保留关键词，非空结果也可重置", () => {
    const field = mount("org");
    const group = screen.getByRole("button", { name: /AI 能力/ });
    fireEvent.click(group);
    filter(field, "邀请");
    expect(links()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: /查看全部匹配/ }));
    expect(field).toHaveValue("邀请");
    expect(group).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("link", { name: "邀请" })).toHaveAttribute("href", "/org-admin/invites");
    fireEvent.click(screen.getByRole("button", { name: "重置筛选" }));
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    expect(links()).toHaveLength(11);
  });

  it("搜索框按两次 Esc 依次取消关键词、分类", () => {
    const field = mount("org");
    const group = screen.getByRole("button", { name: /AI 能力/ });
    fireEvent.click(group);
    const groupResults = links().length;
    filter(field, "邀请");
    field.focus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field).toHaveValue("");
    expect(group).toHaveAttribute("aria-pressed", "true");
    expect(links()).toHaveLength(groupResults);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(group).toHaveAttribute("aria-pressed", "false");
    expect(links()).toHaveLength(11);
  });

  it("搜索框向上进入末项，卡片支持首末定位与保留查询返回", () => {
    const field = mount("org");
    filter(field, "成员");
    const cards = links();
    expect(cards.length).toBeGreaterThan(1);
    const first = cards[0]!;
    const last = cards[cards.length - 1]!;
    field.focus();
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: "Home" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "End" });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: "Escape" });
    expect(field).toHaveFocus();
    expect(field).toHaveValue("成员");
  });

  it("成员优先于说明和分组命中，分类数字和回车跟随可见结果", () => {
    const field = mount("org");
    filter(field, "成员");
    expect(links()[0]).toHaveAttribute("href", "/org-admin/members");
    expect(screen.getByRole("button", { name: /全部\s*5/ })).toBeVisible();
    expect(screen.getByRole("button", { name: /成员与权限\s*4/ })).toBeVisible();
    const open = vi.spyOn(screen.getByRole("link", { name: "成员" }), "click").mockImplementation(() => {});
    fireEvent.keyDown(field, { key: "Enter" });
    expect(open).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: /^组织\s*1/ }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(screen.getByRole("link")).toHaveFocus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(links()[0]).toHaveAttribute("href", "/admin");
  });

  it("只在当前后台筛选完整路径，支持另一种界面语言的说明和分组", () => {
    const field = mount("platform", "en");
    filter(field, "/admin/members");
    expect(links()).toHaveLength(0);
    filter(field, "AI 能力 计价");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/platform-admin/model");
  });

  it("英文界面可按中文查找，读屏名称与说明分别关联", () => {
    const field = mount("org", "en");
    filter(field, "组织 Skill 目录");
    expect(screen.getByRole("link", { name: "Skill directory" })).toHaveAccessibleDescription(/Manage skills/);
    expect(links()).toHaveLength(1);
  });

  it("已存在会话但角色未知时侧栏不显示管理员专属入口", () => {
    viewer.orgRole = undefined;
    render(<QueryClientTestWrapper><AdminNav active={null} scope="org" /></QueryClientTestWrapper>);
    expect(links().map(link => link.getAttribute("href"))).toEqual(["/org-admin/agent", "/org-admin/skill"]);
  });

  it("两个组织路径均标记当前入口，并排除相似前缀和平台路径", () => {
    for (const path of ["/admin", "/admin/members", "/org-admin", "/org-admin/profile"]) {
      expect(isNavDestination(path, "/org-admin")).toBe(true);
    }
    for (const path of ["/admin-tools", "/org-administrator", "/platform-admin"]) {
      expect(isNavDestination(path, "/org-admin")).toBe(false);
    }
  });

  it("切换范围保留对应模块，没有对应页时回到目标范围首页", () => {
    expect(managementDestination("org-skill", "platform")).toBe("/platform-admin/skill");
    expect(managementDestination("model", "org")).toBe("/org-admin");
    expect(managementDestination("overview", "platform")).toBe("/platform-admin");
    expect(managementDestination(null, "org")).toBe("/org-admin");
  });
});
