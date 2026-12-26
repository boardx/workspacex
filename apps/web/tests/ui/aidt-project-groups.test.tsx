import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { AidtGroupForm } from "@/features/aidt/components/aidt-group-form";
import { AidtProjectGroups } from "@/features/aidt/components/aidt-project-groups";

const mocks = vi.hoisted(() => ({
  query: "",
  request: vi.fn(),
  members: vi.fn(),
  frame: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.query) }));
vi.mock("@/lib/api-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(),
  apiRequest: mocks.request,
}));
vi.mock("@/lib/live-project-collaborators", () => ({ listNonWorkshopMembers: mocks.members }));
vi.mock("@/lib/i18n/provider", () => ({ useI18n: () => ({ locale: "zh-CN", t: () => "关闭" }) }));
vi.mock("@/components/shell/language-switcher", () => ({ QuickLanguageToggle: () => null }));
vi.mock("@/features/aidt/components/aidt-sheet-brand", () => ({ AidtSheetBrand: () => null }));
vi.mock("@/features/aidt/components/aidt-project-members", () => ({ AidtProjectMembers: () => null }));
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

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query = "";
  mocks.members.mockResolvedValue({ members: project.projectMembers });
});

describe("AIDT 项目小组", () => {
  it("未分组成员仅以本人身份加入指定小组，成功后只能进入自己的工作坊", async () => {
    mocks.query = "start=3";
    mocks.request.mockResolvedValueOnce({ groups: [group, other] }).mockResolvedValueOnce({
      group: { ...group, memberIds: ["alice", "student"], canOpen: true, revision: 8 },
    });
    render(<AidtProjectGroups {...project} userId="student" owner={false} />);
    const first = (await screen.findAllByRole("listitem"))[0]!;
    expect(screen.queryByRole("button", { name: "分配组员" })).not.toBeInTheDocument();
    fireEvent.click(within(first).getByRole("button", { name: "加入小组" }));
    expect(await screen.findByRole("link", { name: "进入工作坊" })).toHaveAttribute("href", "/aidt/p1?group=ws-a&start=3");
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/join", {
      method: "POST", body: {}, sessionToken: project.sessionToken,
    });
    expect(within(first).getByText("我的小组")).toBeInTheDocument();
    expect(first).toHaveTextContent("陈同学");
    expect(first).toHaveTextContent("周同学");
    expect(first).not.toHaveTextContent(/alice|student/);
    expect(mocks.members).not.toHaveBeenCalled();
    expect(screen.getByText("仅本组成员可进入")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "加入小组" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建小组" })).not.toBeInTheDocument();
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
    expect(ui.getByText("2/6")).toBeVisible();
  });

  it("六步与报告分别展示，未授权和只读小组没有封面跳转或写操作", async () => {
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
      expect(ui.getByText("6/6")).toBeVisible();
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
    expect(screen.queryByRole("checkbox", { name: "林老师" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "另一位管理员" })).toBeNull();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    expect(save).toHaveBeenCalledWith({ name: "二组", memberIds: ["admin", "bob"] });
  });

  it("负责人创建小组时可选未分组的项目成员，卡片显示已保存的任务与标签", async () => {
    const details = { description: "现场观察", task: "记录两次访谈", scenario: "早高峰", tags: ["出行", "通勤"] };
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true, memberIds: ["alice"] }] })
      .mockResolvedValueOnce({ group: { ...other, ...details, memberIds: ["bob", "student"], canOpen: true } });
    render(<AidtProjectGroups {...project} userId="owner" owner />);
    const create = await screen.findByRole("button", { name: "新建小组" });
    expect(screen.queryByRole("button", { name: "分配组员" })).toBeNull();
    expect(screen.getByRole("link", { name: "项目成员" })).toHaveAttribute("href", "/aidt/p1?members=1");
    fireEvent.click(create);
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(await dialog.findByRole("checkbox", { name: "王同学" }));
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "周" } });
    fireEvent.click(dialog.getByRole("checkbox", { name: "周同学" }));
    expect(dialog.getByText("已选 2 人")).toBeVisible();
    fireEvent.change(dialog.getByRole("searchbox"), { target: { value: "" } });
    expect(dialog.getByRole("checkbox", { name: "王同学" })).toBeChecked();
    expect(dialog.queryByRole("checkbox", { name: "陈同学" })).toBeNull();
    for (const [label, value] of [["小组描述", details.description], ["小组任务", details.task], ["负责场景", details.scenario], ["标签", "出行，通勤 出行"]] as const) {
      fireEvent.change(dialog.getByLabelText(label), { target: { value } });
    }
    fireEvent.change(dialog.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(dialog.getByRole("button", { name: "创建小组" }));
    expect(await screen.findByRole("heading", { name: "二组" })).toBeVisible();
    expect(screen.getByText(/记录两次访谈/)).toBeVisible();
    expect(screen.getByText("#通勤")).toBeVisible();
    const saved = screen.getByRole("heading", { name: "二组" }).closest("li")!;
    expect(saved).toHaveTextContent("王同学");
    expect(saved).toHaveTextContent("周同学");
    expect(saved).not.toHaveTextContent("陈同学");
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups", {
      method: "POST", sessionToken: project.sessionToken, body: { name: "二组", ...details, memberIds: ["bob", "student"] },
    });
  });

  it("普通成员不填标签建组，保存和刷新后仅显示实际成员和进度", async () => {
    const result = { ...group, memberIds: ["student"], completedSteps: 0, canOpen: true };
    mocks.request.mockResolvedValueOnce({ groups: [] }).mockResolvedValueOnce({ group: result })
      .mockResolvedValueOnce({ groups: [{ ...result, tags: [] }] });
    const view = <AidtProjectGroups {...project} userId="student" owner={false} />;
    const { unmount } = render(view);
    fireEvent.click(await screen.findByRole("button", { name: "新建小组" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "一组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    const check = async () => {
      const card = await screen.findByRole("listitem");
      expect(card).toHaveTextContent("周同学");
      expect(card).toHaveTextContent("0/6");
      expect(card).not.toHaveTextContent(/#|Design Thinking|进行中|student|林老师/);
    };
    await check();
    expect(mocks.request.mock.calls[1]?.[1].body).toEqual({ name: "一组" });
    unmount();
    render(view);
    await check();
    expect(mocks.members).not.toHaveBeenCalled();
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
    expect(await screen.findByRole("checkbox", { name: "未命名成员" })).toBeVisible();
    expect(screen.getByRole("dialog")).not.toHaveTextContent("user-456");
  });

  it("负责人在名单加载失败后重试，允许先建空组", async () => {
    mocks.members.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ members: [] });
    const save = vi.fn();
    render(<AidtGroupForm en={false} projectId="p1" owner userId="owner" canAssign
      groups={[]} saving={false} onCancel={vi.fn()} onSave={save}>{null}</AidtGroupForm>);
    fireEvent.click(await screen.findByRole("button", { name: /重试/ }));
    expect(await screen.findByText("没有未分组的成员")).toBeVisible();
    fireEvent.change(screen.getByLabelText("小组名称"), { target: { value: "二组" } });
    fireEvent.click(screen.getByRole("button", { name: "创建小组" }));
    expect(save).toHaveBeenCalledWith({ name: "二组", memberIds: [] });
  });

  it.each(["ws-b", "not-in-project"])("手工访问不可进入的小组 %s 不挂载工作坊", async id => {
    mocks.query = "group=" + id;
    mocks.request.mockResolvedValueOnce({ groups: [{ ...group, canOpen: true }, other] });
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
