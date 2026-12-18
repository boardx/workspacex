import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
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
  };
});

describe("AIDT Group Members RBAC (UB-30)", () => {
  beforeEach(() => {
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
        { userId: "u-student-2", displayName: "张同学" },
      ],
    });
    listInvitationsMock.mockResolvedValue({ invitations: [] });
  });

  it("allows Admin / Teacher (owner) to invite teachers & students and manage roles", async () => {
    sessionMock.session.userId = "u-teacher";
    render(
      <I18nProvider initialLocale="zh-CN">
        <ProjectCollaboratorsPanel projectId="aidt-g1" variant="aidt" />
      </I18nProvider>,
    );

    expect(await screen.findByTestId("aidt-member-admin-banner")).toHaveTextContent("管理员 / 老师");
    expect(screen.getByTestId("aidt-invite-role-guide")).toBeVisible();
    expect(screen.getByTestId("project-invite-card")).toBeVisible();
    expect(screen.getByTestId("project-collaborator-role-u-student")).toBeVisible();
    expect(screen.getByTestId("project-collaborator-remove-u-student")).toBeVisible();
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
    expect(screen.queryByTestId("project-collaborator-role-u-teacher")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-remove-u-teacher")).toBeNull();
    expect(screen.queryByTestId("project-collaborator-remove-u-student")).toBeNull();
  });
});
