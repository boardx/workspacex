import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AidtProjectMembers } from "@/features/aidt/components/aidt-project-members";
import { I18nProvider } from "@/lib/i18n/provider";
import { apiRequest, ApiError } from "@/lib/api-client";

vi.mock("@/lib/api-client", async original => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: vi.fn(),
}));

const props = { projectId: "p1", orgId: "org-1", canManage: true, owner: true, sessionToken: "test-session", onChanged: vi.fn() };
const api = vi.mocked(apiRequest);
const owner = { userId: "u1", displayName: "黄老师", role: "owner" };
const member = { userId: "u2", displayName: "小王", role: "collaborator" };
const candidate = { userId: "u3", displayName: "小陈", role: "collaborator" };
const other = { userId: "u4", displayName: "小周", role: "collaborator" };
const deadline = "2099-01-20T12:00:00Z";
const link = { invitationId: "inv1", status: "pending", kind: "link", expiresAt: deadline };
const url = "https://app.example.test/projects/join?invite=secret";
const writeText = vi.fn();
const firstGroup = {
  id: "ws-a", name: "一组", memberIds: ["u2"], revision: 7, canOpen: true,
  updatedAt: "2026-12-25T00:00:00Z", completedSteps: 2, reported: false,
};
const secondGroup = { ...firstGroup, id: "ws-b", name: "二组", memberIds: [], revision: 3 };

function mockApis({ existing = false, rejectOne = false } = {}) {
  const roster: Array<typeof owner & { aidtAdmin?: boolean }> = [owner, member];
  let live = existing;
  api.mockImplementation(async (path, opts) => {
    if (path === "/projects/p1/collaborators") {
      if (opts?.method === "POST") {
        const { userId, role, aidtAdmin } = opts.body as { userId: string; role: string; aidtAdmin: boolean };
        if (role !== "collaborator" || userId !== member.userId) throw Error("incorrect role");
        roster[1] = { ...member, aidtAdmin };
        return {};
      }
      return { members: [...roster] };
    }
    if (path === "/projects/p1/collaborators/u2" && opts?.method === "DELETE") { roster.splice(1, 1); return {}; }
    if (path === "/organizations/org-1/members") return {
      members: [...[owner, member, candidate, other].map(m => ({ ...m, status: "active", email: m.userId + "@example.test" })),
        { userId: "u5", displayName: "已停用", status: "suspended", email: "inactive@example.test" }],
    };
    if (path === "/projects/p1/invitations" && opts?.method === "POST") {
      const { emails } = opts.body as { emails: string[] };
      return { invitations: emails.map(email => ({
        email, outcome: rejectOne && email.startsWith("u4@") ? "send_failed" : "sent",
      })) };
    }
    if (path === "/projects/p1/invitations") return { invitations: live ? [link] : [] };
    if (path === "/projects/p1/invitations/link") {
      live = true;
      return { invitationId: "inv1", inviteUrl: url, expiresAt: deadline, replacedInvitationId: null };
    }
    if (path === "/projects/p1/invitations/inv1/revoke") { live = false; return {}; }
    throw Error("Unexpected route " + path);
  });
}

async function openAssignment(groups = [firstGroup, secondGroup]) {
  mockApis();
  render(<AidtProjectMembers {...props} />);
  await screen.findByRole("searchbox");
  expect(api.mock.calls.some(([path]) => path.includes("/aidt-groups"))).toBe(false);
  api.mockResolvedValueOnce({ groups });
  fireEvent.click(screen.getByRole("button", { name: "分配组员" }));
  const dialog = within(await screen.findByRole("dialog", { name: "分配组员" }));
  await dialog.findByRole("combobox", { name: "选择小组" });
  expect(api).toHaveBeenCalledWith("/projects/p1/aidt-groups", { sessionToken: props.sessionToken });
  return dialog;
}

describe("AIDT 项目成员", () => {
  beforeEach(() => {
    api.mockReset();
    props.onChanged.mockReset();
    writeText.mockReset();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  });

  it("普通成员只能读取项目名单，不能读取组织目录或管理链接", async () => {
    mockApis();
    render(<I18nProvider initialLocale="en"><AidtProjectMembers {...props} canManage={false} /></I18nProvider>);
    expect(await screen.findByText("小王")).toBeInTheDocument();
    expect(screen.getByText("Founder")).toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Assign groups" })).toBeNull();
    expect(screen.queryByTestId("aidt-invite-by-link")).toBeNull();
  });

  it("负责人按需加载小组，只能从项目成员中分配，切换小组后按所选小组保存", async () => {
    const dialog = await openAssignment();
    const select = dialog.getByRole("combobox", { name: "选择小组" });
    expect(select).toHaveValue("ws-a");
    expect(dialog.getByRole("checkbox", { name: "小王" })).toBeChecked();
    expect(dialog.queryByRole("checkbox", { name: /小陈/ })).toBeNull();
    fireEvent.change(select, { target: { value: "ws-b" } });
    expect(dialog.getByRole("checkbox", { name: /小王.*一组/ })).toBeDisabled();
    fireEvent.click(dialog.getByRole("checkbox", { name: "黄老师" }));
    api.mockResolvedValueOnce({ group: { ...secondGroup, memberIds: ["u1"], revision: 4 } });
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-b/members", {
      method: "POST", sessionToken: props.sessionToken,
      body: { memberIds: ["u1"], previousMemberIds: [], revision: 3 },
    });
  });

  it("管理员分配普通成员时保留创始人和管理员，禁止操作未分配的管理员", async () => {
    mockApis();
    const roster = [owner, member, { ...candidate, aidtAdmin: true }, { ...other, aidtAdmin: true }];
    api.mockResolvedValueOnce({ members: roster });
    render(<AidtProjectMembers {...props} owner={false} />);
    await screen.findByText("暂无可添加的组织成员。");
    const current = { ...firstGroup, memberIds: ["u1", "u3"] };
    api.mockResolvedValueOnce({ groups: [current] });
    fireEvent.click(screen.getByRole("button", { name: "分配组员" }));
    const dialog = within(await screen.findByRole("dialog", { name: "分配组员" }));
    for (const name of ["黄老师", "小陈", "小周"]) {
      const box = await dialog.findByRole("checkbox", { name });
      expect(box).toBeDisabled();
      if (name !== "小周") expect(box).toBeChecked();
    }
    fireEvent.click(dialog.getByRole("checkbox", { name: "小王" }));
    api.mockResolvedValueOnce({ group: { ...current, memberIds: ["u1", "u2", "u3"], revision: 8 } });
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/members", {
      method: "POST", sessionToken: props.sessionToken,
      body: { memberIds: ["u1", "u2", "u3"], previousMemberIds: ["u1", "u3"], revision: 7 },
    });
  });

  it("分配冲突时提交原名单与版本，保留勾选并提示刷新", async () => {
    const dialog = await openAssignment();
    const current = dialog.getByRole("checkbox", { name: "小王" });
    const next = dialog.getByRole("checkbox", { name: "黄老师" });
    fireEvent.click(current);
    fireEvent.click(next);
    api.mockRejectedValueOnce(new ApiError(409, "AIDT_GROUP_REVISION_CONFLICT", {}));
    fireEvent.click(dialog.getByRole("button", { name: "保存" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("小组或成员分配已变更，请刷新列表后重试。");
    expect(api).toHaveBeenLastCalledWith("/projects/p1/aidt-groups/ws-a/members", {
      method: "POST", sessionToken: props.sessionToken,
      body: { memberIds: ["u1"], previousMemberIds: ["u2"], revision: 7 },
    });
    expect(current).not.toBeChecked();
    expect(next).toBeChecked();
    expect(dialog.getByRole("button", { name: "保存" })).toBeEnabled();
  });

  it("项目名单缺少组内成员时禁止覆盖，刷新后重新读取项目名单", async () => {
    const dialog = await openAssignment([{ ...firstGroup, memberIds: ["u2", "u3"] }]);
    expect(dialog.getByRole("button", { name: "保存" })).toBeDisabled();
    fireEvent.click(dialog.getByRole("button", { name: "刷新列表" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.mock.calls.filter(([path]) => path === "/projects/p1/collaborators")).toHaveLength(2);
    expect(api.mock.calls.some(([, opts]) => opts?.method === "POST")).toBe(false);
  });

  it("按姓名和邮箱筛选，跨搜索多选，排除已加入和已停用，发送邀请后不提前写入成员名单", async () => {
    mockApis();
    render(<AidtProjectMembers {...props} />);
    const field = await screen.findByRole("searchbox");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.queryByText("已停用")).toBeNull();
    fireEvent.change(field, { target: { value: "陈" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(field, { target: { value: "U4@" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "发送邀请（2）" }));
    expect(await screen.findByText("2 位受邀人待确认加入。")).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith("/projects/p1/invitations", {
      method: "POST", body: { projectId: "p1", emails: ["u3@example.test", "u4@example.test"] },
    });
    expect(api.mock.calls.some(([path, opts]) => path.endsWith("/collaborators") && opts?.method === "POST")).toBe(false);
    expect(screen.queryByRole("button", { name: "移除 小陈" })).toBeNull();
    expect(props.onChanged).not.toHaveBeenCalled();
  });

  it("创始人可以任免管理员，自己不能被降级或移除", async () => {
    mockApis();
    render(<AidtProjectMembers {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "将小王设为管理员" }));
    expect(await screen.findByText("管理员")).toBeInTheDocument();
    expect(api).toHaveBeenCalledWith("/projects/p1/collaborators", {
      method: "POST", body: { projectId: "p1", userId: "u2", role: "collaborator", aidtAdmin: true },
    });
    expect(screen.getByText("创始人")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /黄老师/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "将小王设为成员" }));
    expect(await screen.findByText("成员")).toBeInTheDocument();
    expect(props.onChanged).toHaveBeenCalledTimes(2);
  });

  it("管理员可邀请、分组和移除普通成员，但不能任免管理员", async () => {
    mockApis();
    render(<AidtProjectMembers {...props} owner={false} />);
    await screen.findByRole("searchbox");
    expect(screen.getByRole("button", { name: "分配组员" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /设为管理员/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "移除 黄老师" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "移除 小王" }));
    expect(api.mock.calls.some(([path]) => path.endsWith("/u2"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "确认移除" }));
    expect(await screen.findByRole("checkbox", { name: /小王/ })).toBeInTheDocument();
    expect(props.onChanged).toHaveBeenCalledTimes(1);
  });

  it("批量邀请部分失败，只保留失败项供重试", async () => {
    mockApis({ rejectOne: true });
    render(<AidtProjectMembers {...props} />);
    for (const box of await screen.findAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "发送邀请（2）" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 封邀请发送失败");
    expect(screen.queryByRole("button", { name: "移除 小陈" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /小陈/ })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /小周/ })).toBeChecked();
  });

  it("只复制当前项目签发的 AIDT 链接，确认撤销后清除明文", async () => {
    mockApis();
    render(<AidtProjectMembers {...props} />);
    fireEvent.click(await screen.findByTestId("project-invite-url-generate"));
    const copy = await screen.findByTestId("project-invite-url-copy");
    await waitFor(() => expect(copy).toBeEnabled());
    fireEvent.click(copy);
    expect(writeText).toHaveBeenCalledWith(url + "&entry=aidt");
    fireEvent.click(screen.getByTestId("project-invite-url-revoke"));
    fireEvent.click(screen.getByTestId("project-invite-url-revoke-yes"));
    expect(await screen.findByTestId("project-invite-url-generate")).toBeInTheDocument();
    expect(screen.queryByTestId("project-invite-url-value")).toBeNull();
  });

  it("重新进入后已有有效链接，只允许重置或撤销", async () => {
    mockApis({ existing: true });
    render(<AidtProjectMembers {...props} />);
    await screen.findByTestId("project-invite-url-existing");
    expect(screen.queryByTestId("project-invite-url-value")).toBeNull();
    expect(screen.queryByTestId("project-invite-url-generate")).toBeNull();
    expect(screen.getByTestId("project-invite-url-reset")).toBeEnabled();
    expect(screen.getByTestId("project-invite-url-revoke")).toBeEnabled();
  });
});
