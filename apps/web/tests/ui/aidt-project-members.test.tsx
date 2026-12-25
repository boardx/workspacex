import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AidtProjectMembers } from "@/features/aidt/components/aidt-project-members";
import { I18nProvider } from "@/lib/i18n/provider";
import { apiRequest } from "@/lib/api-client";

vi.mock("@/lib/api-client", async original => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: vi.fn(),
}));

const props = { projectId: "p1", orgId: "org-1", canManage: true, onChanged: vi.fn() };
const api = vi.mocked(apiRequest);
const owner = { userId: "u1", displayName: "黄老师", role: "owner" };
const member = { userId: "u2", displayName: "小王", role: "collaborator" };
const candidate = { userId: "u3", displayName: "小陈", role: "collaborator" };
const other = { userId: "u4", displayName: "小周", role: "collaborator" };
const deadline = "2099-01-20T12:00:00Z";
const link = { invitationId: "inv1", status: "pending", kind: "link", expiresAt: deadline };
const url = "https://app.example.test/projects/join?invite=secret";
const writeText = vi.fn();

function mockApis({ existing = false, rejectOne = false } = {}) {
  const roster = [owner, member];
  let live = existing;
  api.mockImplementation(async (path, opts) => {
    if (path === "/projects/p1/collaborators") {
      if (opts?.method === "POST") {
        const { userId, role } = opts.body as { userId: string; role: string };
        if (role !== "collaborator") throw Error("incorrect role");
        if (rejectOne && userId === other.userId) throw Error("failure");
        roster.push(userId === candidate.userId ? candidate : other);
        return {};
      }
      return { members: [...roster] };
    }
    if (path === "/projects/p1/collaborators/u2" && opts?.method === "DELETE") { roster.splice(1, 1); return {}; }
    if (path === "/organizations/org-1/members") return {
      members: [...[owner, member, candidate, other].map(m => ({ ...m, status: "active", email: m.userId + "@example.test" })),
        { userId: "u5", displayName: "已停用", status: "suspended", email: "inactive@example.test" }],
    };
    if (path === "/projects/p1/invitations") return { invitations: live ? [link] : [] };
    if (path === "/projects/p1/invitations/link") {
      live = true;
      return { invitationId: "inv1", inviteUrl: url, expiresAt: deadline, replacedInvitationId: null };
    }
    if (path === "/projects/p1/invitations/inv1/revoke") { live = false; return {}; }
    throw Error("Unexpected route " + path);
  });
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
    expect(screen.getByText("Owner")).toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
    expect(screen.queryByTestId("aidt-invite-by-link")).toBeNull();
  });

  it("按姓名和邮箱筛选，跨搜索多选，排除已加入和已停用，批量添加后回读", async () => {
    mockApis();
    render(<AidtProjectMembers {...props} />);
    const field = await screen.findByRole("searchbox");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.queryByText("已停用")).toBeNull();
    fireEvent.change(field, { target: { value: "陈" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(field, { target: { value: "U4@" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "加入项目（2）" }));
    await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(1));
    for (const userId of ["u3", "u4"]) {
      expect(api).toHaveBeenCalledWith("/projects/p1/collaborators", {
        method: "POST", body: { projectId: "p1", userId, role: "collaborator" },
      });
    }
    expect(await screen.findByRole("button", { name: "移除 小陈" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "移除 黄老师" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "移除 小王" }));
    expect(api.mock.calls.some(([path]) => path.endsWith("/u2"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "确认移除" }));
    expect(await screen.findByRole("checkbox", { name: /小王/ })).toBeInTheDocument();
    expect(props.onChanged).toHaveBeenCalledTimes(2);
  });

  it("批量添加部分失败，只保留失败项供重试", async () => {
    mockApis({ rejectOne: true });
    render(<AidtProjectMembers {...props} />);
    for (const box of await screen.findAllByRole("checkbox")) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "加入项目（2）" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("1 位成员更新失败");
    await screen.findByRole("button", { name: "移除 小陈" });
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
