import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AIDT_GROUP_MEMBER_LIMIT, type AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { AidtGroupForm } from "@/features/aidt/components/aidt-group-form";
import { AidtProjectGroups } from "@/features/aidt/components/aidt-project-groups";

const mocks = vi.hoisted(() => ({
  query: "",
  request: vi.fn(),
  members: vi.fn(),
  membersPage: vi.fn(),
  frame: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("@/lib/api-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  apiRequest: mocks.request,
}));
vi.mock("@/lib/live-project-collaborators", async original => ({
  ...await original<typeof import("@/lib/live-project-collaborators")>(), listNonWorkshopMembers: mocks.members,
}));
vi.mock("@/lib/i18n/provider", () => ({ useI18n: () => ({ locale: "zh-CN", t: () => "关闭" }) }));
vi.mock("@/components/shell/language-switcher", () => ({ QuickLanguageToggle: () => null }));
vi.mock("@/features/aidt/components/aidt-sheet-brand", () => ({ AidtSheetBrand: () => null }));
vi.mock("@/features/aidt/components/aidt-project-members", () => ({
  AidtProjectMembers: (props: unknown) => { mocks.membersPage(props); return null; },
}));
vi.mock("@/features/aidt/components/aidt-studio-frame", () => ({
  AidtStudioFrame: (props: unknown) => {
    mocks.frame(props);
    return <div data-testid="group-workshop" />;
  },
}));

const project = {
  projectMembers: [
    { userId: "owner", displayName: "林老师", role: "owner" },
    { userId: "alice", displayName: "陈同学", role: "collaborator" },
    { userId: "bob", displayName: "王同学", role: "collaborator" },
    { userId: "student", displayName: "周同学", role: "collaborator" },
  ],
  onProjectMembersChange: vi.fn(),
  projectId: "p1", projectName: "社区服务设计", orgId: "org-1", sessionToken: "test-session", readOnly: false,
} as const;
const group: AidtGroupSummary = {
  id: "ws-a", name: "一组", memberIds: ["alice"], revision: 7,
  updatedAt: "2026-12-25T00:00:00Z", completedSteps: 2, reported: false, canOpen: false,
};
const other = { ...group, id: "ws-b", name: "二组", memberIds: ["bob"] };
const creatorQuery = { includeCreator: "1" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query = "";
  mocks.members.mockResolvedValue({ members: project.projectMembers });
});

describe("AIDT 项目小组", () => {
  it("标题行保留建组和邀请，七步说明可从项目小组标签查看，空列表仍能刷新", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [] });
    render(<AidtProjectGroups {...project} userId="owner" owner />);
    expect(await screen.findByText("项目里还没有小组")).toBeVisible();
    const heading = within(screen.getByRole("heading", { level: 1 }).closest("header")!);
    expect(heading.getByRole("button", { name: "刷新小组" })).toBeEnabled();
    expect(heading.getByRole("link", { name: "邀请项目成员" })).toHaveAttribute("href", "/aidt/p1?members=1");
    expect(heading.getByRole("button", { name: "新建小组" })).toBeEnabled();
    expect(screen.getByRole("link", { name: "项目小组" })).toHaveAttribute("title", expect.stringContaining("第七步"));
  });

  it("从卡片标签筛选后可继续搜索小组资料、查看动态计数和清除条件，清除后焦点回到搜索框", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [
      { ...group, tags: ["访谈"], description: "护士", task: "Research", scenario: "夜班" }, other,
    ] });
    render(<AidtProjectGroups {...project} userId="owner" owner readOnly />);
    const search = await screen.findByRole("searchbox");
    expect(screen.getByRole("status")).toHaveTextContent("共 2 个小组");
    expect(screen.getByText("当前项目只读")).toBeVisible();
    fireEvent.click(within(screen.getAllByRole("listitem")[0]!).getByRole("button", { name: "#访谈" }));
    expect(screen.getByRole("status")).toHaveTextContent("找到 1 个小组");
    for (const value of ["护士", " research ", "夜班"]) {
      fireEvent.change(search, { target: { value } });
      expect(screen.getByRole("listitem")).toHaveTextContent("一组");
    }
    fireEvent.change(search, { target: { value: "二组" } });
    expect(screen.getByRole("status")).toHaveTextContent("没有符合条件的结果");
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "清除筛选" })).toBeNull();
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });

  it("已建组的项目管理员有邀请快捷入口，卡片写明编辑小组", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [group] });
    render(<AidtProjectGroups {...project} userId="student" owner={false} admin />);
    expect(await screen.findByRole("link", { name: "邀请项目成员" })).toHaveAttribute("href", "/aidt/p1?members=1");
    expect(screen.getByRole("button", { name: "编辑小组 一组" })).toHaveTextContent("编辑小组");
  });

  it("未分组的成员可以重新检查分组，加入自己的组后看到编辑入口", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, creatorId: "alice" }] })
      .mockResolvedValueOnce({ groups: [{ ...group, creatorId: "alice", memberIds: ["alice", "student"], canOpen: true }] });
    render(<AidtProjectGroups {...project} userId="student" owner={false} />);
    expect(await screen.findByText(/加入小组后可编辑本组资料/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "邀请项目成员" })).toBeNull();
    expect(screen.queryByRole("button", { name: /编辑小组/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "刷新小组" }));
    expect(await screen.findByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
    expect(screen.queryByText(/加入小组后可编辑本组资料/)).toBeNull();
  });

  it("未分组成员仅以本人身份加入指定小组，成功后只能进入自己的工作坊", async () => {
    mocks.query = "start=3";
    mocks.request.mockResolvedValueOnce({ groups: [group, other] }).mockResolvedValueOnce({
      group: { ...group, creatorId: "alice", memberIds: ["alice", "student"], canOpen: true, revision: 8 },
    });
    render(<AidtProjectGroups {...project} userId="student" owner={false} />);
    const first = (await screen.findAllByRole("listitem"))[0]!;
    expect(mocks.request).toHaveBeenCalledWith("/projects/p1/aidt-groups", expect.objectContaining({
      query: creatorQuery, sessionToken: project.sessionToken,
    }));
    expect(screen.queryByRole("button", { name: "分配组员" })).not.toBeInTheDocument();
    fireEvent.click(within(first).getByRole("button", { name: "加入小组" }));
    expect(await screen.findByRole("link", { name: "进入工作坊" })).toHaveAttribute("href", "/aidt/p1?group=ws-a&start=3");
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/join", {
      method: "POST", body: {}, query: creatorQuery, sessionToken: project.sessionToken,
    });
    expect(within(first).getByText("我的小组")).toBeInTheDocument();
    expect(first).toHaveTextContent("陈同学");
    expect(first).toHaveTextContent("周同学");
    expect(first).not.toHaveTextContent(/alice|student/);
    expect(mocks.members).not.toHaveBeenCalled();
    expect(screen.getByText("仅本组成员可进入")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "加入小组" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新建小组" })).toBeEnabled();
    expect(within(first).getByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "编辑小组 二组" })).toBeNull();
    expect(screen.queryByText("我创建的")).toBeNull();
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });

  it.each(["owner", "student"])("只读项目的已入组创建人 %s 只能进入工作坊", async userId => {
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, creatorId: userId, memberIds: [userId], canOpen: true }] });
    render(<AidtProjectGroups {...project} readOnly userId={userId} owner={userId === "owner"} />);
    expect(await screen.findByText("当前项目只读")).toBeVisible();
    expect(screen.getByRole("link", { name: "进入工作坊" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /新建小组|编辑小组/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "加入小组" })).toBeNull();
  });

  it.each([
    { userId: "owner", owner: true, admin: false },
    { userId: "alice", owner: false, admin: true },
  ])("已入组的项目管理者 $userId 仍能新建和编辑小组", async role => {
    const members = project.projectMembers.map(m => ({ ...m, aidtAdmin: role.admin && m.userId === role.userId }));
    mocks.members.mockResolvedValue({ members });
    mocks.request.mockResolvedValueOnce({ groups: [
      { ...group, memberIds: [role.userId], canOpen: true }, { ...other, canOpen: role.owner },
    ] });
    render(<AidtProjectGroups {...project} {...role} projectMembers={members} />);
    expect(await screen.findByText("我的小组")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "新建小组" }));
    expect(await screen.findByRole("checkbox", { name: "周同学" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByRole("button", { name: "编辑小组 二组" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "编辑小组 一组" }));
    expect(screen.getByLabelText("小组名称")).toHaveValue("一组");
  });

  it("卡片只展示小组标签，可查看全体成员，不显示内部 ID", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [{
      ...group, tags: ["Design Thinking"], name: "第十二组", canOpen: true, memberIds: ["owner", "alice", "bob", "student", "guest"],
    }] });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    const card = await screen.findByRole("listitem");
    const ui = within(card);
    expect(ui.getByText("十二")).toBeInTheDocument();
    expect(ui.getByRole("heading", { name: "第十二组" }).closest("a")).toHaveAttribute("href", "/aidt/p1?group=ws-a");
    expect(ui.getByText(project.projectName)).toBeVisible();
    expect(ui.getByText("#Design Thinking")).toBeVisible();
    expect(card).not.toHaveTextContent("#进行中");
    expect(card.querySelector("time")).toHaveAttribute("datetime", group.updatedAt);
    expect(mocks.members).not.toHaveBeenCalled();
    expect(card).toHaveTextContent("林老师");
    fireEvent.click(ui.getByRole("button", { name: /5 人/ }));
    expect(card).toHaveTextContent("周同学");
    expect(card).toHaveTextContent("未命名成员");
    expect(card).not.toHaveTextContent(/guest|alice/);
    expect(ui.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(ui.getByText("2/7")).toBeVisible();
  });

  it("七步进度包含已确认的报告，未授权和只读小组没有封面跳转或写操作", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [
      { ...group, completedSteps: 6, reported: false, memberIds: [] },
      { ...other, completedSteps: 6, reported: true },
    ] });
    render(<AidtProjectGroups {...project} readOnly userId="student" owner={false} />);
    const cards = await screen.findAllByRole("listitem");
    expect(cards[0]).toHaveTextContent("暂无成员");
    expect(within(cards[0]!).getByText("待确认报告")).toBeVisible();
    expect(within(cards[1]!).getByText("已成稿")).toBeVisible();
    for (const card of cards) {
      const ui = within(card);
      expect(ui.getByText(card === cards[0] ? "6/7" : "7/7")).toBeVisible();
      expect(ui.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "7");
      expect(ui.queryByRole("link")).toBeNull();
      expect(ui.queryByRole("button")).toBeNull();
    }
  });

  it("管理员建组仅能勾选本人和未分组的普通成员", async () => {
    mocks.members.mockResolvedValue({ members: [
      { userId: "owner", displayName: "林老师", role: "owner" },
      { userId: "admin", displayName: "自己", role: "collaborator", aidtAdmin: true },
      { userId: "peer", displayName: "另一位管理员", role: "collaborator", aidtAdmin: true },
      { userId: "bob", displayName: "王同学", role: "collaborator" },
    ] });
    const save = vi.fn();
    render(<AidtGroupForm en={false} projectId="p1" owner={false} userId="admin" canAssign
      groups={[]} saving={false} onCancel={vi.fn()} onSave={save}>{null}</AidtGroupForm>);
    fireEvent.click(await screen.findByRole("checkbox", { name: "自己" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "王同学" }));
    expect(screen.getByText(/自动加入小组/)).toHaveTextContent("只收到站内信，无需确认");
    expect(screen.getByRole("checkbox", { name: "林老师" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "另一位管理员" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    expect(save).toHaveBeenCalledWith({ name: "二组", memberIds: ["admin", "bob"] });
  });

  it("explains automatic group membership and in-app notifications when members are selected", async () => {
    render(<AidtGroupForm en projectId="p1" owner userId="owner" canAssign
      groups={[]} saving={false} onCancel={vi.fn()} onSave={vi.fn()}>{null}</AidtGroupForm>);
    fireEvent.click(await screen.findByRole("checkbox", { name: "王同学" }));
    expect(screen.getByText(/join automatically/)).toHaveTextContent("only an in-app notification");
  });

  it("仅批量切换搜索结果中的可选成员，保留锁定和筛选外的已选成员", async () => {
    const locked = { ...group, memberIds: ["owner", "alice", "bob"] };
    mocks.members.mockResolvedValueOnce({ members: [...project.projectMembers,
      { userId: "peer", displayName: "黄同学", role: "collaborator", aidtAdmin: true },
      { userId: "elsewhere", displayName: "徐同学", role: "collaborator" },
    ] });
    const save = vi.fn();
    render(<AidtGroupForm en={false} projectId="p1" owner={false} userId="alice" canAssign existing={locked}
      groups={[locked, { ...other, memberIds: ["elsewhere"] }]} saving={false} onCancel={vi.fn()} onSave={save}>{null}</AidtGroupForm>);
    const search = await screen.findByRole("searchbox");
    fireEvent.change(search, { target: { value: "同学" } });
    fireEvent.click(screen.getByRole("button", { name: "全选所示成员" }));
    expect(screen.getByText("4 / 6")).toBeVisible();
    for (const name of ["徐同学", "黄同学"]) {
      expect(screen.getByRole("checkbox", { name })).not.toBeChecked();
    }
    fireEvent.change(search, { target: { value: "王" } });
    fireEvent.click(screen.getByRole("button", { name: "取消选中所示成员" }));
    fireEvent.change(search, { target: { value: "陈" } });
    expect(screen.getByRole("button", { name: "全选所示成员" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(save.mock.calls[0]?.[0].memberIds).toEqual(["owner", "alice", "student"]);
  });

  it("批选超过人数上限时不截断名单，缩小范围后可选，满员时仍可取消", async () => {
    const existing = { ...group, memberIds: Array.from({ length: AIDT_GROUP_MEMBER_LIMIT - 1 }, (_, i) => String(i)) };
    render(<AidtGroupForm en projectId="p1" owner userId="owner" canAssign existing={existing}
      groups={[existing]} saving={false} onCancel={vi.fn()} onSave={vi.fn()}>{null}</AidtGroupForm>);
    const search = await screen.findByRole("searchbox");
    expect(screen.getByRole("button", { name: "Select shown" })).toBeDisabled();
    fireEvent.change(search, { target: { value: "周" } });
    fireEvent.click(screen.getByRole("button", { name: "Select shown" }));
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByRole("checkbox", { name: "王同学" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Deselect shown" }));
    expect(screen.getByRole("checkbox", { name: "周同学" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "王同学" })).toBeEnabled();
  });

  it("负责人建组时直接填写描述、标签并选择组员，保存后在卡片回显", async () => {
    const details = { description: "现场观察", tags: ["出行", "通勤"] };
    mocks.members.mockResolvedValueOnce({ members: [...project.projectMembers, ...Array.from({ length: 5 }, (_, i) => ({
      userId: "other-" + i, displayName: "其他同学" + i, role: "collaborator",
    }))] });
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true, memberIds: ["alice"] }] })
      .mockResolvedValueOnce({ group: { ...other, ...details, memberIds: ["bob", "student"], canOpen: true } });
    render(<AidtProjectGroups {...project} userId="owner" owner />);
    const create = await screen.findByRole("button", { name: "新建小组" });
    expect(screen.queryByRole("button", { name: "分配组员" })).toBeNull();
    expect(screen.getByRole("link", { name: "项目成员" })).toHaveAttribute("href", "/aidt/p1?members=1");
    fireEvent.click(create);
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByLabelText("小组描述")).toBeVisible();
    expect(dialog.queryByText("更多信息")).toBeNull();
    expect(dialog.queryByLabelText("小组任务")).toBeNull();
    expect(dialog.queryByLabelText("负责场景")).toBeNull();
    fireEvent.click(await dialog.findByRole("checkbox", { name: "王同学" }));
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "周" } });
    fireEvent.click(dialog.getByRole("checkbox", { name: "周同学" }));
    expect(dialog.getByText("2 / 9")).toBeVisible();
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "" } });
    expect(dialog.getByRole("checkbox", { name: "王同学" })).toBeChecked();
    expect(dialog.getByRole("checkbox", { name: "陈同学" })).toBeDisabled();
    fireEvent.change(dialog.getByLabelText("小组描述"), { target: { value: " 现场观察 " } });
    fireEvent.change(dialog.getByLabelText("标签"), { target: { value: "出行，通勤，出行" } });
    fireEvent.change(dialog.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(dialog.getByRole("button", { name: "创建小组" }));
    expect(await screen.findByRole("heading", { name: "二组" })).toBeVisible();
    const saved = screen.getByRole("heading", { name: "二组" }).closest("li")!;
    expect(within(saved).getByText(details.description)).toBeVisible();
    expect(within(saved).getByText("#通勤")).toBeVisible();
    expect(saved).toHaveTextContent("王同学");
    expect(saved).toHaveTextContent("周同学");
    expect(saved).not.toHaveTextContent("陈同学");
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups", {
      method: "POST", query: creatorQuery, sessionToken: project.sessionToken, body: { name: "二组", ...details, memberIds: ["bob", "student"] },
    });
  });

  it("未分组普通成员建组后自动加入，刷新后仍能管理自己创建的小组", async () => {
    const result = { ...group, creatorId: "student", memberIds: ["student"], completedSteps: 0, canOpen: true };
    mocks.request.mockResolvedValueOnce({ groups: [] }).mockResolvedValueOnce({ group: result })
      .mockResolvedValueOnce({ groups: [{ ...result, tags: [] }] });
    const view = <AidtProjectGroups {...project} userId="student" owner={false} />;
    const { unmount } = render(view);
    fireEvent.click(await screen.findByRole("button", { name: "新建小组" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/自动加入该小组/)).toBeVisible();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "一组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    const check = async () => {
      const card = await screen.findByRole("listitem");
      expect(within(card).getByText("我的小组")).toBeVisible();
      expect(within(card).getByText("我创建的")).toBeVisible();
      expect(within(card).getByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
      expect(within(card).getByRole("link", { name: "进入工作坊" })).toBeVisible();
      expect(card).toHaveTextContent("周同学");
      expect(card).toHaveTextContent("0/7");
      expect(card).not.toHaveTextContent(/#|Design Thinking|进行中|student|林老师/);
    };
    await check();
    expect(mocks.request.mock.calls[1]?.[1].body).toEqual({ name: "一组" });
    unmount();
    render(view);
    await check();
    expect(mocks.members).not.toHaveBeenCalled();
  });

  it("已入组的普通成员仍能建组，保留原组和工作坊权限", async () => {
    const mine = { ...group, creatorId: "alice", memberIds: ["alice", "student"], canOpen: true };
    const created = { ...other, creatorId: "student", memberIds: [], description: "实地观察" };
    mocks.request.mockResolvedValueOnce({ groups: [mine] }).mockResolvedValueOnce({ group: created });
    const { rerender } = render(<AidtProjectGroups {...project} userId="student" owner={false} />);
    const create = await screen.findByRole("button", { name: "新建小组" });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/原有分组不变/)).toBeVisible();
    expect(mocks.members).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: created.name } });
    fireEvent.change(screen.getByLabelText("小组描述"), { target: { value: created.description } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    const card = (await screen.findByText("我创建的")).closest("li")!;
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups", {
      method: "POST", query: creatorQuery, sessionToken: project.sessionToken,
      body: { name: created.name, description: created.description },
    });
    expect(within(card).getByRole("button", { name: "编辑小组 二组" })).toBeEnabled();
    expect(within(card).queryByRole("link")).toBeNull();
    expect(screen.getByText("我的小组").closest("li")).toHaveTextContent("一组");
    expect(screen.getByRole("link", { name: "进入工作坊" })).toHaveAttribute("href", "/aidt/p1?group=ws-a");
    expect(screen.getByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "加入小组" })).toBeNull();
    mocks.query = "members=1";
    rerender(<AidtProjectGroups {...project} userId="student" owner={false} />);
    expect(mocks.membersPage).toHaveBeenLastCalledWith(expect.objectContaining({ owner: false, canManage: false }));
  });

  it("未入本组的创建人能编辑资料和普通组员，不能调整本人、创始人、管理员或其他组", async () => {
    const members = [...project.projectMembers, { userId: "admin", displayName: "张老师", role: "collaborator" as const, aidtAdmin: true }];
    const original = { ...group, creatorId: "student", memberIds: ["owner", "admin", "alice"] };
    const saved = { ...original, description: "入户访谈", memberIds: ["owner", "admin", "bob"], revision: 8 };
    mocks.members.mockResolvedValue({ members });
    mocks.request.mockResolvedValueOnce({ groups: [original, { ...other, creatorId: "bob", memberIds: [] }] })
      .mockResolvedValueOnce({ group: saved });
    render(<AidtProjectGroups {...project} projectMembers={members} userId="student" owner={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑小组 一组" }));
    const dialog = within(screen.getByRole("dialog"));
    const alice = await dialog.findByRole("checkbox", { name: "陈同学" });
    for (const name of ["林老师", "张老师", "周同学"]) {
      expect(dialog.getByRole("checkbox", { name })).toBeDisabled();
    }
    expect(dialog.queryByLabelText("小组创建人")).toBeNull();
    fireEvent.click(alice);
    fireEvent.click(dialog.getByRole("checkbox", { name: "王同学" }));
    fireEvent.change(dialog.getByLabelText("小组描述"), { target: { value: saved.description } });
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    expect(await screen.findByText(saved.description)).toBeVisible();
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/details", {
      method: "PUT", query: creatorQuery, sessionToken: project.sessionToken,
      body: { name: original.name, description: saved.description, tags: [], revision: original.revision,
        previousMemberIds: original.memberIds, memberIds: saved.memberIds },
    });
    expect(screen.queryByRole("link", { name: "进入工作坊" })).toBeNull();
    expect(screen.queryByRole("button", { name: "编辑小组 二组" })).toBeNull();
    expect(screen.getByRole("button", { name: "编辑小组 一组" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "新建小组" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(mocks.members).toHaveBeenCalledTimes(1);
  });

  it("项目名单用 ID 代替姓名时，卡片和选择器都不显示内部 ID", async () => {
    const anonymous = { userId: "user-123", displayName: "user-123", role: "collaborator" as const };
    const members = [...project.projectMembers, anonymous, { ...anonymous, userId: "user-456", displayName: "user-456" }];
    mocks.members.mockResolvedValueOnce({ members });
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, memberIds: ["user-123"] }] });
    render(<AidtProjectGroups {...project} projectMembers={members} userId="owner" owner />);
    const card = await screen.findByRole("listitem");
    expect(card).toHaveTextContent("未命名成员");
    expect(card).not.toHaveTextContent("user-123");
    fireEvent.click(screen.getByRole("button", { name: "新建小组" }));
    const anonymousMembers = await screen.findAllByRole("checkbox", { name: "未命名成员" });
    expect(anonymousMembers[0]).toBeDisabled();
    expect(anonymousMembers[1]).toBeEnabled();
    expect(screen.getByRole("dialog")).not.toHaveTextContent("user-456");
  });

  it("负责人在名单加载失败后重试，允许先建空组", async () => {
    mocks.members.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ members: [] });
    const save = vi.fn();
    render(<AidtGroupForm en={false} projectId="p1" owner userId="owner" canAssign
      groups={[]} saving={false} onCancel={vi.fn()} onSave={save}>{null}</AidtGroupForm>);
    fireEvent.click(await screen.findByRole("button", { name: /重试/ }));
    expect(await screen.findByText("请先在「项目成员」中添加成员。")).toBeVisible();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    expect(save).toHaveBeenCalledWith({ name: "二组", memberIds: [] });
  });

  it("编辑小组回显封面、组员和标签，保存一次后卡片和再次打开的弹窗都反映修改", async () => {
    const legacy = { task: "访谈", scenario: "早高峰" };
    const original = { ...group, ...legacy, description: "现场观察", cover: "data:image/jpeg;base64,/9j/2Q==", tags: ["出行"], canOpen: true };
    const saved = { ...group, ...legacy, name: "晨橙组", tags: ["果农", "设计 研究"], memberIds: ["student"], revision: 8, canOpen: true };
    mocks.request.mockResolvedValueOnce({ groups: [original, other] }).mockResolvedValueOnce({ group: saved });
    render(<AidtProjectGroups {...project} projectTags={["果农"]} userId="owner" owner />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑小组 一组" }));
    const ui = within(screen.getByRole("dialog", { name: "编辑小组" }));
    expect(ui.getByLabelText("小组名称")).toHaveValue("一组");
    expect(ui.getByLabelText("小组描述")).toHaveValue(original.description);
    fireEvent.change(ui.getByLabelText("小组描述"), { target: { value: "" } });
    expect(screen.getByRole("dialog").querySelector("img")).toHaveAttribute("src", original.cover);
    const existing = await ui.findByRole("checkbox", { name: "陈同学" });
    // An older server omitting creatorId does not confirm that the group has no creator.
    expect(ui.queryByLabelText("小组创建人")).toBeNull();
    expect(existing).toBeChecked();
    expect(ui.getByRole("checkbox", { name: "王同学" })).toBeDisabled();
    fireEvent.click(existing);
    fireEvent.click(ui.getByRole("checkbox", { name: "周同学" }));
    expect(ui.getByText("1 / 4")).toBeVisible();
    fireEvent.change(ui.getByLabelText("小组名称"), { target: { value: saved.name } });
    fireEvent.click(ui.getByRole("button", { name: "默认封面" }));
    fireEvent.click(ui.getByRole("button", { name: "移除出行" }));
    fireEvent.click(ui.getByRole("button", { name: "#果农" }));
    const input = ui.getByLabelText("标签");
    fireEvent.change(input, { target: { value: "设计 研究" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(input).toHaveValue("设计 研究");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue("");
    expect(mocks.request).toHaveBeenCalledTimes(1);
    fireEvent.click(ui.getByRole("button", { name: "保存" }));
    const card = (await screen.findByRole("heading", { name: saved.name })).closest("li")!;
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/details", {
      method: "PUT", query: creatorQuery, sessionToken: project.sessionToken,
      body: { name: saved.name, ...legacy, tags: saved.tags, previousMemberIds: ["alice"], revision: 7, memberIds: saved.memberIds },
    });
    expect(card).toHaveTextContent("周同学");
    expect(card).toHaveTextContent("#设计 研究");
    expect(card).not.toHaveTextContent("陈同学");
    expect(card.querySelector("img")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "编辑小组 晨橙组" }));
    expect(await screen.findByRole("checkbox", { name: "周同学" })).toBeChecked();
    expect(screen.getByLabelText("小组描述")).toHaveValue("");
    expect(screen.getByRole("button", { name: "移除设计 研究" })).toBeVisible();
  });

  it.each([null, "bob"])("普通组员能编辑本组资料，原样保留名单且不能管理其他组，创建人 %s", async creatorId => {
    const mine = { ...group, creatorId, canOpen: true, memberIds: creatorId ? ["bob", "alice"] : ["alice"] };
    const updated = { ...mine, name: "阅读组", description: "课堂观察", tags: ["调研"], revision: 8 };
    mocks.request.mockResolvedValueOnce({ groups: [mine, { ...other, creatorId: "student", memberIds: ["student"] }] })
      .mockResolvedValueOnce({ group: updated });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    const card = (await screen.findByText("我的小组")).closest("li")!;
    expect(within(card).getByRole("link", { name: "进入工作坊" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "编辑小组 二组" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "编辑小组 一组" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText(project.projectName)).toBeVisible();
    for (const name of ["AI 生成封面", "上传图片", "默认封面"]) {
      expect(dialog.getByRole("button", { name })).toBeVisible();
    }
    const roster = within(dialog.getByRole("group", { name: "小组成员" }));
    expect(roster.getByText(`${mine.memberIds.length} / ${mine.memberIds.length}`)).toBeVisible();
    expect(roster.getByText("我")).toBeVisible();
    expect(roster.getAllByRole("checkbox")).toHaveLength(mine.memberIds.length);
    for (const box of roster.getAllByRole("checkbox")) {
      expect(box).toBeChecked();
      expect(box).toBeDisabled();
    }
    const search = roster.getByRole("searchbox", { name: "搜索成员姓名" });
    fireEvent.change(search, { target: { value: "周同学" } });
    expect(roster.getByText("没有匹配的成员")).toBeVisible();
    fireEvent.change(search, { target: { value: "陈" } });
    expect(roster.getAllByRole("checkbox")).toHaveLength(1);
    expect(roster.getByRole("checkbox", { name: "陈同学" })).toBeChecked();
    expect(dialog.queryByLabelText("小组创建人")).toBeNull();
    expect(mocks.members).not.toHaveBeenCalled();
    fireEvent.change(dialog.getByLabelText("小组名称"), { target: { value: updated.name } });
    fireEvent.change(dialog.getByLabelText("小组描述"), { target: { value: updated.description } });
    fireEvent.change(dialog.getByLabelText("标签"), { target: { value: "调研" } });
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("button", { name: "编辑小组 阅读组" })).toBeEnabled();
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/details", {
      method: "PUT", query: creatorQuery, sessionToken: project.sessionToken,
      body: { name: updated.name, description: updated.description, tags: updated.tags,
        revision: mine.revision, memberIds: mine.memberIds, previousMemberIds: mine.memberIds },
    });
    expect(card).toHaveTextContent("课堂观察");
    expect(card).toHaveTextContent("#调研");
  });

  it("历史组成员不能自行认领，项目创始人补指定后可刷新获得成员管理权限", async () => {
    const legacy = { ...group, creatorId: null, canOpen: true };
    mocks.request.mockResolvedValueOnce({ groups: [legacy] })
      .mockResolvedValueOnce({ groups: [{ ...legacy, creatorId: "alice", revision: 8 }] });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    expect(await screen.findByText(/「一组」尚未记录创建人/)).toBeVisible();
    expect(screen.getByRole("button", { name: "新建小组" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "编辑小组 一组" }));
    expect(screen.queryByLabelText("小组创建人")).toBeNull();
    expect(mocks.members).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "刷新小组" }));
    fireEvent.click(await screen.findByRole("button", { name: "编辑小组 一组" }));
    expect(await screen.findByRole("checkbox", { name: "陈同学" })).toBeChecked();
    expect(screen.queryByText(/尚未记录创建人/)).toBeNull();
  });

  it("旧接口未返回创建人字段时不向已入组的普通成员提供额外操作", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true }] });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    expect(await screen.findByRole("link", { name: "进入工作坊" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /新建小组|编辑小组/ })).toBeNull();
    expect(screen.getByText(/服务端未返回小组创建人信息/)).toBeVisible();
  });

  it("项目创始人可从历史组的本组成员中补指定创建人，保存后不能再次指定", async () => {
    const legacy = { ...group, creatorId: null, canOpen: true };
    const assigned = { ...legacy, creatorId: "alice", revision: 8 };
    mocks.request.mockResolvedValueOnce({ groups: [legacy, other] }).mockResolvedValueOnce({ group: assigned });
    render(<AidtProjectGroups {...project} userId="owner" owner />);
    const edit = await screen.findByRole("button", { name: "编辑小组 一组" });
    fireEvent.click(edit);
    const select = await screen.findByRole("combobox", { name: "小组创建人" });
    expect(within(select).getByRole("option", { name: "陈同学" })).toHaveValue("alice");
    expect(within(select).queryByRole("option", { name: /王同学|周同学|林老师/ })).toBeNull();
    fireEvent.change(select, { target: { value: "alice" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("button", { name: "新建小组" })).toBeEnabled();
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/details", {
      method: "PUT", query: creatorQuery, sessionToken: project.sessionToken,
      body: { name: legacy.name, tags: [], revision: legacy.revision, memberIds: legacy.memberIds,
        previousMemberIds: legacy.memberIds, assignCreatorId: "alice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "编辑小组 一组" }));
    expect(await screen.findByRole("checkbox", { name: "陈同学" })).toBeChecked();
    expect(screen.queryByLabelText("小组创建人")).toBeNull();
  });

  it("取消勾选拟指定的创建人后清空选择，不提交被移除的人员或改选新组员", async () => {
    const legacy = { ...group, creatorId: null, memberIds: ["alice", "bob"] };
    const save = vi.fn();
    render(<AidtGroupForm en={false} projectId="p1" owner userId="owner" canAssign existing={legacy}
      groups={[legacy]} saving={false} onCancel={vi.fn()} onSave={save}>{null}</AidtGroupForm>);
    const select = await screen.findByRole("combobox", { name: "小组创建人" });
    fireEvent.change(select, { target: { value: "alice" } });
    expect(select).toHaveValue("alice");
    fireEvent.click(screen.getByRole("checkbox", { name: "陈同学" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "周同学" }));
    expect(select).toHaveValue("");
    expect(within(select).queryByRole("option", { name: /陈同学|周同学/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(save).toHaveBeenCalledWith({
      name: legacy.name, tags: [], memberIds: ["bob", "student"], previousMemberIds: legacy.memberIds, revision: legacy.revision,
    });
  });

  it("管理员修改普通组员时保留锁定的原成员，保存出错时保留输入", async () => {
    const locked = { ...group, creatorId: null, memberIds: ["owner", "alice"] };
    mocks.members.mockResolvedValueOnce({ members: project.projectMembers.map(m => ({ ...m, aidtAdmin: m.userId === "alice" })) });
    mocks.request.mockResolvedValueOnce({ groups: [locked] }).mockRejectedValueOnce(new Error("offline"));
    render(<AidtProjectGroups {...project} userId="alice" owner={false} admin />);
    fireEvent.click(await screen.findByRole("button", { name: "编辑小组 一组" }));
    expect(await screen.findByRole("checkbox", { name: "林老师" })).toBeDisabled();
    expect(screen.queryByLabelText("小组创建人")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "陈同学" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "王同学" }));
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "草稿" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("保存失败");
    expect(screen.getByLabelText("小组名称")).toHaveValue("草稿");
    expect(mocks.request.mock.calls[1]?.[1].body.memberIds).toEqual(["owner", "alice", "bob"]);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(screen.getByRole("heading", { name: "一组" })).toBeVisible();
  });

  it("按完成状态、标签和成员名称组合筛选，非本组普通成员看不到编辑操作", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, tags: ["观察"] }, { ...other, completedSteps: 6, reported: true }] });
    render(<AidtProjectGroups {...project} userId="student" owner={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "已完成" }));
    expect(screen.getByRole("listitem")).toHaveTextContent("二组");
    fireEvent.click(screen.getByRole("button", { name: "#观察" }));
    fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "陈同学" } });
    expect(screen.getByRole("listitem")).toHaveTextContent("一组");
    expect(screen.queryByRole("button", { name: /编辑小组/ })).toBeNull();
  });

  it.each(["ws-b", "not-in-project"])("手工访问不可进入的小组 %s 不挂载工作坊", async id => {
    mocks.query = "group=" + id;
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true }, { ...other, creatorId: "alice" }] });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("无法打开该小组");
    expect(mocks.frame).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "进入工作坊" })).toHaveAttribute("href", "/aidt/p1?group=ws-a");
  });

  it("通过小组授权后仅挂载对应项目、小组与指定步骤", async () => {
    mocks.query = "group=ws-a&start=review";
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true }, other] });
    render(<AidtProjectGroups {...project} userId="alice" owner={false} />);
    expect(await screen.findByTestId("group-workshop")).toBeInTheDocument();
    expect(mocks.frame).toHaveBeenCalledWith({
      groupScope: { projectId: "p1", groupId: "ws-a" }, start: "review",
    });
  });
});
