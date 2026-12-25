import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AidtGroupSummary } from "@repo/contracts/aidt-groups";
import { AidtProjectGroups } from "@/features/aidt/components/aidt-project-groups";
import { ApiError } from "@/lib/api-client";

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
  projectId: "p1", projectName: "社区服务设计", orgId: "org-1", sessionToken: "test-session", readOnly: false,
};
const group: AidtGroupSummary = {
  id: "ws-a", name: "一组", memberIds: ["alice"], revision: 7,
  updatedAt: "2026-12-25T00:00:00Z", completedSteps: 2, reported: false, canOpen: false,
};
const other = { ...group, id: "ws-b", name: "二组", memberIds: ["bob"] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.query = "";
  mocks.members.mockResolvedValue({ members: [
    { userId: "owner", displayName: "林老师", role: "owner" },
    { userId: "alice", displayName: "陈同学", role: "collaborator" },
    { userId: "bob", displayName: "王同学", role: "collaborator" },
    { userId: "student", displayName: "周同学", role: "collaborator" },
  ] });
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
    expect(within(first).getByText("陈同学")).toBeVisible();
    expect(within(first).getByText("周同学")).toBeVisible();
    expect(screen.getByText("仅本组成员可进入")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "加入小组" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建小组" })).not.toBeInTheDocument();
  });

  it("卡片展示小组编号、课程、真实成员与更新时间，人数超过四位可展开", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [{
      ...group, name: "第十二组", canOpen: true, memberIds: ["owner", "alice", "bob", "student", "guest"],
    }] });
    mocks.members.mockResolvedValueOnce({ members: [
      { userId: "owner", displayName: "林老师" }, { userId: "alice", displayName: "陈同学" },
      { userId: "bob", displayName: "王同学" }, { userId: "student", displayName: "周同学" },
      { userId: "guest", displayName: "Taylor Cooper" },
    ] });
    render(<AidtProjectGroups {...project} courseTags={["社会创新"]} userId="alice" owner={false} />);
    const card = await screen.findByRole("listitem");
    const ui = within(card);
    expect(ui.getByText("十二")).toBeInTheDocument();
    expect(ui.getByRole("heading", { name: "第十二组" }).closest("a")).toHaveAttribute("href", "/aidt/p1?group=ws-a");
    expect(ui.getByText(project.projectName)).toBeVisible();
    expect(ui.getByText("#社会创新")).toBeVisible();
    expect(ui.getByText("#进行中")).toBeVisible();
    expect(card.querySelector("time")).toHaveAttribute("datetime", group.updatedAt);
    expect(ui.getByText("Taylor Cooper")).not.toBeVisible();
    fireEvent.click(ui.getByText("+1"));
    expect(ui.getByText("Taylor Cooper")).toBeVisible();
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
    expect(within(cards[0]!).getByText("尚未分配组员")).toBeVisible();
    expect(within(cards[0]!).getByText("#待确认报告")).toBeVisible();
    expect(within(cards[1]!).getByText("#已成稿")).toBeVisible();
    for (const card of cards) {
      const ui = within(card);
      expect(ui.getByText("6/6")).toBeVisible();
      expect(ui.queryByRole("link")).toBeNull();
      expect(ui.queryByRole("button")).toBeNull();
    }
  });

  it("负责人分配组员时同时提交原名单与版本，冲突时保留选择并提示刷新", async () => {
    mocks.request.mockResolvedValueOnce({ groups: [group, other].map(g => ({ ...g, canOpen: true })) })
      .mockRejectedValueOnce(new ApiError(409, "AIDT_GROUP_REVISION_CONFLICT", {}));
    render(<AidtProjectGroups {...project} userId="owner" owner />);
    fireEvent.click((await screen.findAllByRole("button", { name: "分配组员" }))[0]!);
    const dialog = within(await screen.findByRole("dialog", { name: "一组" }));
    const current = dialog.getByRole("checkbox", { name: "陈同学" });
    const next = dialog.getByRole("checkbox", { name: "周同学" });
    expect(current).toBeChecked();
    expect(dialog.getByRole("checkbox", { name: /王同学/ })).toBeDisabled();
    fireEvent.click(current);
    fireEvent.click(next);
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("小组或成员分配已变更，请刷新列表后重试。");
    expect(mocks.request).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/members", {
      method: "POST", sessionToken: project.sessionToken,
      body: { memberIds: ["student"], previousMemberIds: ["alice"], revision: 7 },
    });
    expect(current).not.toBeChecked();
    expect(next).toBeChecked();
    expect(dialog.getByRole("button", { name: "保存" })).toBeEnabled();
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
