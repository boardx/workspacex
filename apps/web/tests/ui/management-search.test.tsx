import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ManagementFrame } from "@/components/admin/management-frame";
import { ManagementSearch } from "@/components/admin/management-search";
import { I18nProvider } from "@/lib/i18n/provider";
import { MOCK_ORGS, type Identity } from "@/lib/identity";
import type { AdminModuleKey } from "@/lib/admin-nav-metadata";

const permissions = vi.hoisted(() => ({ platformOperator: false }));
vi.mock("@/lib/live-platform-access", () => ({ usePlatformAccess: () => permissions }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => null }));

beforeEach(() => { permissions.platformOperator = false; window.sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function search(role = "admin", platformOperator = false, active: AdminModuleKey = "org-agent") {
  render(<I18nProvider initialLocale="zh-CN"><ManagementSearch active={active} orgRole={role} platformOperator={platformOperator} /></I18nProvider>);
  fireEvent.click(screen.getByTestId("management-find"));
  return screen.getByRole("combobox");
}
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const options = () => screen.queryAllByRole("option");
const current = () => screen.getByRole("option", { selected: true });

describe("管理模块查找", () => {
  it("按角色过滤后才搜索，普通成员仅看见两个目录", () => {
    const input = search("consultant");
    expect(options().map(n => n.getAttribute("href"))).toEqual(["/org-admin/agent", "/org-admin/skill"]);
    type(input, "成员");
    expect(options()).toHaveLength(0);
    expect(input).not.toHaveAttribute("aria-activedescendant");
    const list = screen.getByRole("listbox");
    list.scrollTop = 100;
    fireEvent.click(screen.getByRole("button", { name: "清空模块搜索" }));
    expect(list.scrollTop).toBe(0);
    expect(input).toHaveFocus();
    expect(options()).toHaveLength(2);
  });
  it("按当前范围排序，同名目录区分平台和组织，支持中英文及路径", () => {
    const input = search("admin", true);
    expect(options()).toHaveLength(26);
    type(input, "ＡＧＥＮＴ");
    expect(options()).toHaveLength(2);
    expect(current()).toHaveAttribute("href", "/org-admin/agent");
    expect(current()).toHaveTextContent("当前页");
    type(input, "平台 skill");
    expect(options()).toHaveLength(1);
    expect(current()).toHaveAttribute("href", "/platform-admin/skill");
    type(input, "/canvas/template-admin");
    expect(current()).toHaveTextContent("画布模板");
    type(input, "members");
    expect(current()).toHaveAttribute("href", "/org-admin/members");
  });
  it("粘贴带参数或锚点的地址只匹配授权菜单中的站内路径", () => {
    const field = search("consultant");
    for (const value of ["https://example.com/org-admin/skill?screen=drafts#foo", "/org-admin/skill?screen=drafts"]) {
      type(field, value);
      expect(options().map(option => option.getAttribute("href"))).toEqual(["/org-admin/skill"]);
    }
    type(field, "https://example.com/platform-admin/skill?screen=drafts#foo");
    expect(options()).toHaveLength(0);
    type(field, "https://example.org/");
    expect(options()).toHaveLength(0);
    expect(field).not.toHaveAttribute("aria-activedescendant");
  });
  it("长列表按页选择，指针移动后回车打开同一个高亮项", () => {
    const field = search("admin", true);
    const rows = options();
    fireEvent.keyDown(field, { key: "PageDown" });
    expect(rows.indexOf(current())).toBeGreaterThan(1);
    expect(field).toHaveAttribute("aria-activedescendant", current().id);
    fireEvent.keyDown(field, { key: "PageUp" });
    expect(current()).toBe(rows[0]);
    const hovered = rows[2]!;
    fireEvent.pointerMove(hovered, { pointerType: "mouse" });
    expect(current()).toBe(hovered);
    expect(field).toHaveAttribute("aria-activedescendant", hovered.id);
    const open = vi.fn((event: Event) => event.preventDefault());
    hovered.addEventListener("click", open);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(open).toHaveBeenCalledOnce();
  });
  it("在平台查找完整路径，回车进入组织成员配额而非任一成员名单", () => {
    const field = search("admin", true, "agent");
    type(field, "/admin/");
    expect(current()).toHaveAttribute("href", "/admin");
    type(field, "/org-admin/agent/");
    expect(current()).toHaveAttribute("href", "/org-admin/agent");
    type(field, "/admin/members");
    expect(options()).toHaveLength(1);
    expect(current()).toHaveAttribute("href", "/admin/members");
    const open = vi.fn((event: Event) => event.preventDefault());
    current().addEventListener("click", open);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(open).toHaveBeenCalledOnce();
  });
  it("匹配首页相同的说明和分组，精确名称优先，清空还原当前后台顺序", () => {
    const field = search("admin", true, "agent");
    type(field, "计价");
    expect(current()).toHaveAttribute("href", "/platform-admin/model");
    expect(current()).toHaveTextContent("配置供应商和计价");
    type(field, "AI 能力 pricing");
    expect(current()).toHaveAttribute("href", "/platform-admin/model");
    type(field, "成员");
    expect(current()).toHaveAttribute("href", "/org-admin/members");
    type(field, "Agent 目录");
    expect(options().map(n => n.getAttribute("href"))).toEqual(["/platform-admin/agent", "/org-admin/agent"]);
    type(field, "");
    expect(options()).toHaveLength(26);
    expect(current()).toHaveAttribute("href", "/platform-admin/agent");
  });
  it("键盘循环选择，输入法确认不会误触跳页", () => {
    const field = search("admin", true);
    type(field,"Agent");
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(field).toHaveAttribute("aria-activedescendant", current().id);
    expect(current()).toHaveAttribute("href", "/platform-admin/agent");
    const onClick = vi.fn((e: Event) => e.preventDefault());
    current().addEventListener("click", onClick);
    fireEvent.keyDown(field, { key: "Enter", isComposing: true, keyCode: 229 });
    expect(onClick).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(current()).toHaveAttribute("href", "/org-admin/agent");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it("快捷键不打断编辑，关闭之后清空旧检索", async () => {
    render(<><textarea aria-label="编辑" /><ManagementSearch active="overview" orgRole="admin" platformOperator={false} /></>);
    const cmd = { key: "k", metaKey: true };
    fireEvent.keyDown(screen.getByLabelText("编辑"),cmd);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, cmd);
    const field = screen.getByRole("combobox");
    expect(field).toHaveFocus();
    expect(options()).toHaveLength(11);
    type(field,"platform-admin");
    expect(options()).toHaveLength(0);
    fireEvent.keyDown(field,{key:"Escape"});
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.keyDown(document.body, { key: "K", ctrlKey: true });
    expect(screen.getByRole("combobox")).toHaveValue("");
  });
});

const identity: Identity = {
  displayName:"管理员", avatarUrl:null, orgRole:"admin", org:MOCK_ORGS[0]!,
  projectRole:null,projectName:null,groupName:null,
};
function Nav({ active }: { active: AdminModuleKey }) { return <span>{active}</span>; }
const renderRail = vi.fn(() => null);
function shell(active: AdminModuleKey) {
  return <ManagementFrame renderRail={renderRail} identity={identity} account={null} organization={null} navigation={<Nav active={active} />}>
    <p>page</p>
  </ManagementFrame>;
}
describe("管理框架", () => {
  it("同一标签内跨页保留折叠选择，切换范围独立记忆", () => {
    permissions.platformOperator=true;
    const first=render(shell("org-members"));
    fireEvent.click(screen.getByTestId("shell-left-collapse"));
    first.unmount();
    const other=render(shell("org-tools"));
    expect(screen.getByTestId("shell-left-expand")).toBeVisible();
    other.rerender(shell("platform"));
    expect(screen.getByTestId("shell-left-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-scope-org")).toBeNull();
    expect(renderRail).toHaveBeenLastCalledWith({
      activeKey: "platform-admin", platformOperator: true,
      destinations: { admin: "/org-admin/members", "platform-admin": "/platform-admin" },
    });
  });
  it("受限环境仍能折叠，长列表返回顶部并将焦点交给内容区", () => {
    vi.spyOn(Storage.prototype,"getItem").mockImplementation(() => { throw Error("disabled"); });
    vi.spyOn(Storage.prototype,"setItem").mockImplementation(() => { throw Error("disabled"); });
    render(shell("org-skill"));
    fireEvent.click(screen.getByTestId("shell-left-collapse"));
    expect(screen.getByTestId("shell-left-expand")).toBeVisible();
    const main=screen.getByRole("main",{name:"Skill 目录"});
    fireEvent.scroll(main,{target:{scrollTop:901}});
    fireEvent.click(screen.getByRole("button",{name:"返回页面顶部"}));
    expect(main.scrollTop).toBe(0);
    expect(main).toHaveFocus();
    expect(screen.queryByRole("button",{name:"返回页面顶部"})).toBeNull();
  });
  it("未获平台权限时不显示平台导航或搜索", () => {
    render(shell("platform"));
    expect(screen.queryByTestId("management-find")).toBeNull();
    expect(screen.queryByTestId("shell-left-panel")).toBeNull();
    expect(screen.queryByTestId("shell-left-collapse")).toBeNull();
    expect(renderRail).toHaveBeenLastCalledWith(expect.objectContaining({ platformOperator: false }));
  });
});

describe("在授权范围查找管理入口", () => {
  it("支持后台名、常用中文名和完整目录根路径，排除纯分隔符", () => {
    const field = search("admin", true);
    for (const [q, count] of [["组织后台", 11], ["平台后台", 15], ["/org-admin/", 11],
      ["/platform-admin", 15], ["智能体", 2], ["技能目录", 2], ["组织成员", 1], ["-", 0]] as const) {
      type(field, q);
      expect(options(), q).toHaveLength(count);
    }
    for (const path of ["platform-admin/model?tab=1", "/platform-admin/model", "https://example.org/platform-admin/model#tab"]) {
      type(field, path);
      expect(options().map(o => o.getAttribute("href"))).toEqual(["/platform-admin/model"]);
    }
  });
  it("跨后台切换时保留查找内容，未获授权时没有切换入口", () => {
    const field = search("admin", true);
    type(field, "Skill");
    fireEvent.click(screen.getByTestId("find-scope-platform"));
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Skill");
    expect(options().map(o => o.getAttribute("href"))).toEqual(["/platform-admin/skill"]);
    type(field, "组织成员");
    expect(options()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "查看全部匹配" }));
    expect(field).toHaveValue("组织成员");
    expect(current()).toHaveAttribute("href", "/org-admin/members");
    cleanup();
    type(search("consultant"), "平台后台");
    expect(screen.queryByTestId("find-scope-platform")).toBeNull();
    expect(options()).toHaveLength(0);
  });
  it("空查询首尾跳转保留文本编辑键，支持新标签和快捷键关闭", async () => {
    const field = search("admin", true);
    fireEvent.keyDown(field, { key: "End" });
    expect(current()).toBe(options().at(-1));
    fireEvent.keyDown(field, { key: "Home" });
    expect(current()).toBe(options()[0]);
    type(field, "Agent");
    expect(fireEvent.keyDown(field, { key: "End" })).toBe(true);
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    fireEvent.keyDown(field, { key: "Enter", metaKey: true });
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/org-admin\/agent$/), "_blank", "noopener,noreferrer");
    fireEvent.keyDown(field, { key: "k", ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
