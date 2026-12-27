import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { I18nProvider } from "@/lib/i18n/provider";
import { ProjectCollaboratorsPanel } from "@/components/project/project-collaborators-panel";

const sessionMock = {
  session: {
    userId: "u-teacher",
    currentOrgId: "org-1",
    orgIds: ["org-1"],
    sessionToken: "tok-test",
  },
};

const listMembersMock = vi.fn();
const listOrgMembersMock = vi.fn();
const listInvitationsMock = vi.fn();
const inviteMembersMock = vi.fn();

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => sessionMock,
}));

vi.mock("@/lib/live-project-collaborators", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-collaborators")>();
  return {
    ...actual,
    listNonWorkshopMembers: (...args: unknown[]) => listMembersMock(...args),
    addNonWorkshopMember: vi.fn(),
    removeNonWorkshopMember: vi.fn(),
  };
});

vi.mock("@/lib/live-org-admin", () => ({
  listOrgMembers: (...args: unknown[]) => listOrgMembersMock(...args),
}));

vi.mock("@/lib/live-project-invitations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-invitations")>();
  return {
    ...actual,
    listInvitations: (...args: unknown[]) => listInvitationsMock(...args),
    inviteAidtOrgMembers: (...args: unknown[]) => inviteMembersMock(...args),
  };
});

describe("AIDT Group Members RBAC (UB-30)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listMembersMock.mockResolvedValue({
      members: [
        { userId: "u-teacher", displayName: "王老师", role: "owner", addedAt: "2026-12-18T00:00:00Z" },
        { userId: "u-student", displayName: "李同学", role: "collaborator", addedAt: "2026-12-18T00:00:00Z" },
      ],
    });
    listOrgMembersMock.mockResolvedValue({
      members: [
        { userId: "u-teacher", displayName: "王老师" },
        { userId: "u-student", displayName: "李同学" },
        { userId: "u-student-2", displayName: "张同学", status: "active", email: null },
      ],
    });
    listInvitationsMock.mockResolvedValue({ invitations: [] });
  });

  it.each(["aidt", "default"] as const)("uses direct invitations and keeps existing role management through %s settings", async variant => {
    sessionMock.session.userId = "u-teacher";
    const roster = { members: [
      { userId: "u-teacher", displayName: "王老师", role: "owner" },
      { userId: "u-student", displayName: "李同学", role: "collaborator" },
    ], ...(variant === "default" ? { aidt: true } : {}) };
    listMembersMock.mockResolvedValueOnce(roster).mockResolvedValueOnce({ ...roster,
      members: [...roster.members, { userId: "u-student-2", displayName: "张同学", role: "collaborator" }],
    });
    inviteMembersMock.mockResolvedValueOnce({ invitations: [{ userId: "u-student-2", outcome: "joined" }] });
    render(
      <I18nProvider initialLocale="zh-CN">
        <ProjectCollaboratorsPanel projectId="aidt-g1" variant={variant} />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("aidt-member-admin-banner")).toHaveTextContent("管理员 / 老师");
    expect(screen.getByTestId("aidt-invite-role-guide")).toBeVisible();
    expect(screen.queryByTestId("project-invite-method-email")).toBeNull();
    expect(screen.queryByTestId("project-invite-pending-list")).toBeNull();
    expect(screen.queryByTestId("project-collaborators-add")).toBeNull();
    expect(screen.getByTestId("aidt-invite-by-link")).toHaveTextContent("自动加入项目");
    expect(screen.getByTestId("project-collaborator-role-u-student")).toBeVisible();
    expect(screen.getByTestId("project-collaborator-remove-u-student")).toBeVisible();
    fireEvent.click(await screen.findByRole("checkbox", { name: "张同学" }));
    fireEvent.click(screen.getByRole("button", { name: "发送邀请（1）" }));
    await waitFor(() => expect(inviteMembersMock).toHaveBeenCalledWith("aidt-g1", ["u-student-2"]));
    expect(await screen.findByTestId("project-collaborator-u-student-2")).toHaveTextContent("张同学");
    expect(listOrgMembersMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("aidt-invite-from-org")).toHaveTextContent("已加入项目，已发送站内信");
  });

  it("lets a delegated AIDT administrator invite without exposing owner-only role controls", async () => {
    sessionMock.session.userId = "u-admin";
    listMembersMock.mockResolvedValueOnce({ aidt: true, members: [
      { userId: "u-teacher", displayName: "王老师", role: "owner" },
      { userId: "u-admin", displayName: "陈老师", role: "collaborator", aidtAdmin: true },
    ] });
    render(<ProjectCollaboratorsPanel projectId="aidt-g1" />);
    expect(await screen.findByTestId("aidt-member-admin-banner")).toHaveTextContent("邀请成员加入项目");
    expect(await screen.findByRole("checkbox", { name: "张同学" })).toBeEnabled();
    expect(screen.queryByTestId("project-collaborator-role-u-admin")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-remove-u-admin")).toBeNull();
  });

  it("does not let a nonmember manage AIDT invitations when the roster has no owner", async () => {
    sessionMock.session.userId = "u-outside";
    listMembersMock.mockResolvedValueOnce({ aidt: true, members: [] });
    render(<ProjectCollaboratorsPanel projectId="aidt-g1" />);
    expect(await screen.findByTestId("aidt-member-readonly-notice")).toBeVisible();
    expect(listOrgMembersMock).not.toHaveBeenCalled();
    expect(listInvitationsMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("aidt-invite-from-org")).toBeNull();
    expect(screen.queryByTestId("project-invite-card")).toBeNull();
  });

  it("blocks Regular Member / Student (collaborator) from modifying roles or inviting members", async () => {
    sessionMock.session.userId = "u-student";
    render(
      <I18nProvider initialLocale="zh-CN">
        <ProjectCollaboratorsPanel projectId="aidt-g1" variant="aidt" />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("aidt-member-readonly-notice")).toHaveTextContent("普通组员不能修改成员角色或邀请新成员");
    expect(screen.queryByTestId("project-invite-card")).toBeNull();
    expect(screen.queryByTestId("aidt-invite-from-org")).toBeNull();
    expect(screen.queryByTestId("aidt-invite-by-link")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-role-u-teacher")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-remove-u-teacher")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-remove-u-student")).toBeNull();
  });
});
