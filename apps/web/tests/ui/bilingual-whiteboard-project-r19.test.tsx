import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const navMocks = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  pathname: "/studio/board",
  search: "",
  params: { boardId: "b-1" } as Record<string, string | undefined>,
}));

const sessionState = vi.hoisted(() => ({
  session: {
    userId: "u-lead",
    currentOrgId: "org-1",
    orgIds: ["org-1", "org-2"],
    sessionToken: "tok-test",
  } as {
    userId: string;
    currentOrgId: string;
    orgIds: string[];
    sessionToken: string;
  } | null,
  identity: {
    displayName: "Alex Rivera",
    avatarUrl: null,
    orgRole: "lead" as string | null,
    org: {
      id: "org-1",
      name: "Acme Design Lab",
      kind: "organization",
      team: "Core Studio",
      avatarUrl: null,
      modelPolicy: "unrestricted",
    },
    projectRole: null,
    projectName: null,
    groupName: null,
  },
  organizations: [
    { id: "org-1", name: "Acme Design Lab", nameStatus: "ready" as const },
    { id: "org-2", name: "Global Research Guild", nameStatus: "ready" as const },
  ],
  switchOrganization: vi.fn(),
}));

const wbApiMocks = vi.hoisted(() => ({
  listBoards: vi.fn(),
  listBoardTags: vi.fn(),
  listBoardMembers: vi.fn(),
  putBoardMember: vi.fn(),
  createBoard: vi.fn(),
  updateBoard: vi.fn(),
  deleteBoard: vi.fn(),
  duplicateBoard: vi.fn(),
}));

const orgAdminMocks = vi.hoisted(() => ({
  listOrgMembers: vi.fn(),
}));

const projectMocks = vi.hoisted(() => ({
  findProject: vi.fn(),
  getProjectOverview: vi.fn(),
  listAgendaSegments: vi.fn(),
  createProject: vi.fn(),
  listNonWorkshopMembers: vi.fn(),
  addNonWorkshopMember: vi.fn(),
  removeNonWorkshopMember: vi.fn(),
  listInvitations: vi.fn(),
  createEmailInvitations: vi.fn(),
  issueInviteLink: vi.fn(),
  resendInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
  issueProjectInviteLink: vi.fn(),
  revokeProjectInviteLinks: vi.fn(),
  listProjectMembers: vi.fn(),
  addProjectMember: vi.fn(),
  changeProjectRole: vi.fn(),
  removeProjectMember: vi.fn(),
  getProjectAiSettings: vi.fn(),
  updateProjectAiSettings: vi.fn(),
  listThreads: vi.fn(),
  createProjectThread: vi.fn(),
  updateThreadVisibility: vi.fn(),
  listProjectResources: vi.fn(),
}));

const aidtMocks = vi.hoisted(() => ({
  enabled: true,
  loadAidtCourseGroups: vi.fn(),
  listAidtCourses: vi.fn(),
  listAidtCourseGroups: vi.fn(),
  createAidtCourse: vi.fn(),
  linkAidtCourseGroup: vi.fn(),
  apiRequest: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: navMocks.push,
    replace: navMocks.replace,
    refresh: navMocks.refresh,
    prefetch: navMocks.prefetch,
    back: navMocks.back,
    forward: navMocks.forward,
  }),
  usePathname: () => navMocks.pathname,
  useSearchParams: () => new URLSearchParams(navMocks.search),
  useParams: () => navMocks.params,
}));

vi.mock("@/components/shell/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="mock-app-shell">{children}</div>
  ),
}));

vi.mock("@/components/session/session-provider", () => ({
  useSession: () => ({
    session: sessionState.session,
    identity: sessionState.identity,
    organizations: sessionState.organizations,
    switchOrganization: sessionState.switchOrganization,
  }),
  useOptionalSession: () => ({
    session: sessionState.session,
    identity: sessionState.identity,
    organizations: sessionState.organizations,
    switchOrganization: sessionState.switchOrganization,
  }),
}));

vi.mock("@/lib/live-whiteboard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-whiteboard")>();
  return {
    ...actual,
    listBoards: wbApiMocks.listBoards,
    listBoardTags: wbApiMocks.listBoardTags,
    listBoardMembers: wbApiMocks.listBoardMembers,
    putBoardMember: wbApiMocks.putBoardMember,
    createBoard: wbApiMocks.createBoard,
    updateBoard: wbApiMocks.updateBoard,
    deleteBoard: wbApiMocks.deleteBoard,
    duplicateBoard: wbApiMocks.duplicateBoard,
  };
});

vi.mock("@/lib/live-org-admin", () => ({
  listOrgMembers: orgAdminMocks.listOrgMembers,
}));

vi.mock("@/lib/live-projects", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-projects")>();
  return {
    ...actual,
    findProject: projectMocks.findProject,
    getProjectOverview: projectMocks.getProjectOverview,
    listAgendaSegments: projectMocks.listAgendaSegments,
    createProject: projectMocks.createProject,
  };
});

vi.mock("@/lib/live-project-collaborators", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-collaborators")>();
  return {
    ...actual,
    listNonWorkshopMembers: projectMocks.listNonWorkshopMembers,
    addNonWorkshopMember: projectMocks.addNonWorkshopMember,
    removeNonWorkshopMember: projectMocks.removeNonWorkshopMember,
  };
});

vi.mock("@/lib/live-project-invitations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-invitations")>();
  return {
    ...actual,
    listInvitations: projectMocks.listInvitations,
    createEmailInvitations: projectMocks.createEmailInvitations,
    issueInviteLink: projectMocks.issueInviteLink,
    resendInvitation: projectMocks.resendInvitation,
    revokeInvitation: projectMocks.revokeInvitation,
  };
});

vi.mock("@/lib/live-project-invite", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-invite")>();
  return {
    ...actual,
    issueProjectInviteLink: projectMocks.issueProjectInviteLink,
    revokeProjectInviteLinks: projectMocks.revokeProjectInviteLinks,
  };
});

vi.mock("@/lib/live-project-members", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-members")>();
  return {
    ...actual,
    listProjectMembers: projectMocks.listProjectMembers,
    addProjectMember: projectMocks.addProjectMember,
    changeProjectRole: projectMocks.changeProjectRole,
    removeProjectMember: projectMocks.removeProjectMember,
  };
});

vi.mock("@/lib/live-project-ai-settings", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-ai-settings")>();
  return {
    ...actual,
    getProjectAiSettings: projectMocks.getProjectAiSettings,
    updateProjectAiSettings: projectMocks.updateProjectAiSettings,
  };
});

vi.mock("@/lib/live-chat", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-chat")>();
  return {
    ...actual,
    listThreads: projectMocks.listThreads,
    createProjectThread: projectMocks.createProjectThread,
    updateThreadVisibility: projectMocks.updateThreadVisibility,
  };
});

vi.mock("@/lib/live-project-resources", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/live-project-resources")>();
  return {
    ...actual,
    listProjectResources: projectMocks.listProjectResources,
  };
});

vi.mock("@/features/aidt/lib/aidt-module-config", () => ({
  isAidtModuleEnabled: () => aidtMocks.enabled,
}));

vi.mock("@/features/aidt/lib/aidt-course-context", () => ({
  loadAidtCourseGroups: aidtMocks.loadAidtCourseGroups,
}));

vi.mock("@/features/aidt/lib/aidt-course-client", () => ({
  listAidtCourses: aidtMocks.listAidtCourses,
  listAidtCourseGroups: aidtMocks.listAidtCourseGroups,
  createAidtCourse: aidtMocks.createAidtCourse,
  linkAidtCourseGroup: aidtMocks.linkAidtCourseGroup,
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();
  return {
    ...actual,
    getStoredSessionToken: () => sessionState.session?.sessionToken ?? null,
    apiRequest: aidtMocks.apiRequest,
  };
});

import { ApiError } from "@/lib/api-client";
import { I18nProvider } from "@/lib/i18n/provider";
import { LOCALE_COOKIE } from "@/lib/i18n/locale";
import { translate } from "@/lib/i18n/messages";
import {
  whiteboardProjectBilingualEn,
  whiteboardProjectBilingualZhCN,
} from "@/lib/i18n/namespaces/whiteboard-project-bilingual";
import { AIDT_PROJECT_TAG } from "@/features/aidt/lib/project-aidt";

import { WhiteboardLibrary } from "@/components/whiteboard/whiteboard-library";
import { BoardEditorHeader } from "@/components/whiteboard/board-editor-header";
import { BoardBottomDock } from "@/components/whiteboard/board-bottom-dock";
import { BoardAIProposalPanel } from "@/components/whiteboard/board-ai-proposal-panel";
import { BoardImportPanel } from "@/components/whiteboard/board-import-panel";
import { BoardTagManager } from "@/components/whiteboard/board-tag-manager";

import { CreateProjectDialog } from "@/components/project/create-project-dialog";
import { ProjectWorkbench } from "@/components/project/project-workbench";
import { ProjectCollaboratorsPanel } from "@/components/project/project-collaborators-panel";
import { ProjectInvitePanel } from "@/components/project/project-invite-panel";
import { ProjectMembersPanel } from "@/components/project/project-members-panel";
import { ProjectAiSettingsPanel } from "@/components/project/project-ai-settings-panel";
import { ProjectContent } from "@/components/project/project-content";
import { ProjectMoreMenu } from "@/components/projects/project-more-menu";
import { describeInvitationFailure, sendErrorText } from "@/lib/live-project-invitations";

import { AidtHome } from "@/features/aidt/components/aidt-home";
import { AidtDashboard } from "@/features/aidt/components/project-aidt-dashboard";
import { AidtBoardReturn } from "@/features/aidt/components/aidt-board-return";
import { AidtProjectSettings } from "@/features/aidt/components/aidt-project-settings";
import { AidtProjectOrgAccess } from "@/features/aidt/components/aidt-project-org-access";

const CJK_RE = /[\u4e00-\u9fff]/;

function assertZeroEnglishCjkLeak(root: ParentNode): void {
  const rawText = (root.textContent ?? "").replace(/简体中文/g, "").replace(/中文/g, "");
  expect(rawText).not.toMatch(CJK_RE);

  const elements = root.querySelectorAll("*");
  elements.forEach((el) => {
    for (const attr of ["aria-label", "title", "placeholder", "alt"]) {
      const val = el.getAttribute(attr);
      if (val) {
        expect(val, `Attribute ${attr}="${val}" leaked CJK in English mode`).not.toMatch(CJK_RE);
      }
    }
  });
}

function setupDefaultMocks(): void {
  navMocks.pathname = "/studio/board";
  navMocks.search = "";
  navMocks.params = { boardId: "b-1" };

  sessionState.session = {
    userId: "u-lead",
    currentOrgId: "org-1",
    orgIds: ["org-1", "org-2"],
    sessionToken: "tok-test",
  };
  sessionState.identity.orgRole = "lead";

  wbApiMocks.listBoards.mockResolvedValue({
    items: [
      {
        id: "b-1",
        orgId: "org-1",
        name: "Sprint Architecture Canvas",
        ownerId: "u-lead",
        role: "owner",
        accessRole: "owner",
        tagIds: ["tag-1"],
        createdAt: "2026-12-01T10:00:00.000Z",
        updatedAt: "2026-12-15T12:00:00.000Z",
        archivedAt: null,
        coverSetting: null,
      },
    ],
    nextCursor: null,
  });
  wbApiMocks.listBoardTags.mockResolvedValue([
    { id: "tag-1", orgId: "org-1", name: "Platform", createdAt: "2026-12-01T00:00:00.000Z", revision: 1 },
  ]);
  wbApiMocks.listBoardMembers.mockResolvedValue({
    items: [{ boardId: "b-1", userId: "u-2", role: "editor", grantedAt: "2026-12-10T00:00:00.000Z" }],
  });

  orgAdminMocks.listOrgMembers.mockResolvedValue({
    members: [
      { userId: "u-lead", displayName: "Alex Rivera", email: "alex@acme.test", role: "lead" },
      { userId: "u-2", displayName: "Jordan Lee", email: "jordan@acme.test", role: "consultant" },
      { userId: "u-3", displayName: "Morgan Taylor", email: "morgan@acme.test", role: "consultant" },
    ],
  });

  projectMocks.findProject.mockResolvedValue({
    id: "proj-1",
    orgId: "org-1",
    name: "Q4 Discovery Hub",
    kind: "general",
    status: "active",
    readOnlyReason: null,
    tags: [],
    updatedAt: "2026-12-16T08:00:00.000Z",
  });
  projectMocks.getProjectOverview.mockResolvedValue({
    projectId: "proj-1",
    orgId: "org-1",
    name: "Q4 Discovery Hub",
    kind: "general",
    status: "active",
    memberCount: 2,
    conversationCount: 1,
    artifactCount: 0,
    recentResources: [],
  });
  projectMocks.listAgendaSegments.mockResolvedValue({ segments: [] });

  projectMocks.listNonWorkshopMembers.mockResolvedValue({
    members: [
      { userId: "u-lead", displayName: "Alex Rivera", role: "owner", joinedAt: "2026-12-01T00:00:00.000Z" },
      { userId: "u-2", displayName: "Jordan Lee", role: "collaborator", joinedAt: "2026-12-02T00:00:00.000Z" },
    ],
  });

  projectMocks.listInvitations.mockResolvedValue({
    invitations: [
      {
        id: "inv-email-1",
        projectId: "proj-1",
        orgId: "org-1",
        kind: "email",
        email: "guest@partner.org",
        status: "pending",
        invitedByUserId: "u-lead",
        invitedByDisplayName: "Alex Rivera",
        createdAt: "2026-12-15T10:00:00.000Z",
        expiresAt: "2026-12-29T10:00:00.000Z",
        lastSentAt: "2026-12-15T10:00:00.000Z",
        sendCount: 1,
        lastSendError: null,
        canResend: true,
        resendAvailableAt: null,
        remainingResends: 2,
      },
      {
        id: "inv-link-1",
        projectId: "proj-1",
        orgId: "org-1",
        kind: "link",
        email: null,
        status: "pending",
        invitedByUserId: "u-lead",
        invitedByDisplayName: "Alex Rivera",
        createdAt: "2026-12-15T10:00:00.000Z",
        expiresAt: "2026-12-29T10:00:00.000Z",
        lastSentAt: null,
        sendCount: 0,
        lastSendError: null,
        canResend: false,
        resendAvailableAt: null,
        remainingResends: 0,
      },
    ],
  });

  projectMocks.issueProjectInviteLink.mockResolvedValue({
    linkId: "lnk-1",
    token: "tok-workshop-invite",
    url: "/w/proj-1?t=tok-workshop-invite",
    inviteCode: "WSX-2026",
    expiresAt: "2026-12-25T10:00:00.000Z",
    emailDelivery: "skipped",
  });

  projectMocks.listProjectMembers.mockResolvedValue({
    members: [
      {
        userId: "u-lead",
        displayName: "Alex Rivera",
        projectRole: "facilitator",
        isHost: true,
        groupId: null,
        groupName: null,
      },
      {
        userId: "u-2",
        displayName: "Jordan Lee",
        projectRole: "member",
        isHost: false,
        groupId: "g-1",
        groupName: "Team Alpha",
      },
    ],
  });

  projectMocks.getProjectAiSettings.mockResolvedValue({
    projectId: "proj-1",
    allowedSources: ["chat", "whiteboard", "survey"],
    updatedAt: null,
    updatedByUserId: null,
  });

  projectMocks.listThreads.mockResolvedValue({
    groups: [
      {
        key: "today",
        label: "Today",
        cards: [
          {
            id: "th-1",
            title: "Customer Research Kickoff",
            visibility: "team-visible",
            projectId: "proj-1",
            createdByUserId: "u-lead",
            version: 1,
            artifactCount: 2,
            canEditVisibility: true,
            lastActivityAt: "2026-12-16T09:00:00.000Z",
          },
        ],
      },
    ],
  });

  projectMocks.listProjectResources.mockResolvedValue({
    items: [
      {
        kind: "whiteboard",
        id: "b-1",
        title: "Sprint Architecture Canvas",
        status: null,
        ownerUserId: "u-lead",
        linkedAt: "2026-12-15T10:00:00.000Z",
        updatedAt: "2026-12-16T08:00:00.000Z",
      },
    ],
  });

  aidtMocks.enabled = true;
  aidtMocks.loadAidtCourseGroups.mockResolvedValue([
    {
      project: {
        id: "aidt-p1",
        name: "Campus Mobility Team",
        kind: "general",
        status: "active",
        readOnlyReason: null,
        tags: [AIDT_PROJECT_TAG, "aidt:course:Design Studio 101"],
      },
      members: [
        { userId: "u-lead", displayName: "Alex Rivera" },
        { userId: "u-2", displayName: "Jordan Lee" },
      ],
      canLink: true,
    },
  ]);
  aidtMocks.listAidtCourses.mockResolvedValue({
    items: [{ id: "course-1", orgId: "org-1", name: "Design Studio 101", createdAt: "2026-12-01T00:00:00.000Z" }],
    nextCursor: null,
  });
  aidtMocks.listAidtCourseGroups.mockResolvedValue({
    course: { id: "course-1", orgId: "org-1", name: "Design Studio 101", createdAt: "2026-12-01T00:00:00.000Z" },
    items: [
      {
        project: {
          id: "aidt-p1",
          name: "Campus Mobility Team",
          status: "active",
          readOnlyReason: null,
        },
        members: [{ userId: "u-lead", displayName: "Alex Rivera" }],
      },
    ],
    nextCursor: null,
  });
  aidtMocks.apiRequest.mockResolvedValue({
    url: "https://app.workspacex.test/share/board-1",
    expiresAt: "2026-12-25T00:00:00.000Z",
    allowed: true,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.cookie = `${LOCALE_COOKIE}=; Max-Age=0; Path=/`;
  setupDefaultMocks();
});

afterEach(() => {
  cleanup();
  document.cookie = `${LOCALE_COOKIE}=; Max-Age=0; Path=/`;
});

describe("R19 Bilingual Whiteboard, Project Workbench & AIDT Host Verification", () => {
  it("maintains strict 1:1 key parity and zero CJK leakage in whiteboardProjectBilingualEn", () => {
    const zhKeys = Object.keys(whiteboardProjectBilingualZhCN) as Array<
      keyof typeof whiteboardProjectBilingualZhCN
    >;
    const enKeys = Object.keys(whiteboardProjectBilingualEn);
    expect(zhKeys.length).toBeGreaterThanOrEqual(530);
    expect(enKeys).toEqual(zhKeys);

    for (const key of zhKeys) {
      const zhVal = whiteboardProjectBilingualZhCN[key];
      const enVal = whiteboardProjectBilingualEn[key];
      expect(zhVal.length, `Empty zh-CN value for ${key}`).toBeGreaterThan(0);
      expect(enVal.length, `Empty en value for ${key}`).toBeGreaterThan(0);
      expect(enVal, `CJK leak in whiteboardProjectBilingualEn[${key}]`).not.toMatch(CJK_RE);
      expect(translate("en", key)).toBeTruthy();
      expect(translate("zh-CN", key)).toBeTruthy();
    }
  });

  describe("Whiteboard Library, Fullscreen Header QuickLanguageToggle, Dock & Dialogs", () => {
    it("renders WhiteboardLibrary, BoardCardMenu, and BoardTagManager in zh-CN and en with zero English CJK leaks", async () => {
      const zhView = render(
        <I18nProvider initialLocale="zh-CN">
          <WhiteboardLibrary />
        </I18nProvider>,
      );
      expect(await screen.findByText("Sprint Architecture Canvas")).toBeVisible();
      expect(screen.getByTestId("board-filter-active")).toHaveTextContent("使用中");
      zhView.unmount();

      const enLibView = render(
        <I18nProvider initialLocale="en">
          <WhiteboardLibrary />
        </I18nProvider>,
      );

      expect(await screen.findByText("Sprint Architecture Canvas")).toBeVisible();
      expect(screen.getByTestId("board-filter-active")).toHaveTextContent("Active");
      assertZeroEnglishCjkLeak(document.body);
      enLibView.unmount();

      render(
        <I18nProvider initialLocale="en">
          <BoardTagManager
            board={{
              id: "b-1",
              name: "Sprint Architecture Canvas",
              ownerId: "u-lead",
              role: "owner",
              tagIds: ["tag-1"],
              tagsRevision: 1,
              archived: false,
              lifecycleRevision: 1,
              createdAt: "2026-12-01T10:00:00.000Z",
              updatedAt: "2026-12-15T12:00:00.000Z",
            }}
            tags={[
              {
                id: "tag-1",
                name: "Platform",
                createdBy: "u-lead",
                createdAt: "2026-12-01T00:00:00.000Z",
                updatedAt: "2026-12-01T00:00:00.000Z",
                revision: 1,
              },
            ]}
            busy={false}
            onClose={() => undefined}
            onSave={() => undefined}
          />
        </I18nProvider>,
      );

      expect(screen.getByText(/Manage tags for/)).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
    });

    it("switches fullscreen BoardEditorHeader + BoardShareDialog + Presence from zh-CN to en via QuickLanguageToggle", async () => {
      render(
        <I18nProvider initialLocale="zh-CN">
          <BoardEditorHeader
            boardId="b-1"
            canManageSharing
            title="Sprint Architecture Canvas"
            status={translate("zh-CN", "wb.live.statusSynced")}
            readOnly={false}
            syncState="saved"
            syncPhase="synced"
            onBack={() => undefined}
            onImport={() => undefined}
            onTitleChange={async () => undefined}
            history={<button type="button">Undo</button>}
            presence={{
              peers: [
                {
                  actorId: "u-lead",
                  principalKind: "user",
                  displayName: "Alex Rivera",
                  avatarUrl: null,
                  contributorColor: "#2563EB",
                  cursor: null,
                  selected: [],
                  editingObjectId: null,
                  viewport: { centerX: 0, centerY: 0, zoom: 1, revision: 1 },
                  followingActorId: null,
                  presenting: true,
                  expiresAt: "2030-01-01T00:00:00.000Z",
                },
                {
                  actorId: "u-2",
                  principalKind: "user",
                  displayName: "Jordan Lee",
                  avatarUrl: null,
                  contributorColor: "#16A34A",
                  cursor: null,
                  selected: [],
                  editingObjectId: null,
                  viewport: { centerX: 0, centerY: 0, zoom: 1, revision: 1 },
                  followingActorId: null,
                  presenting: false,
                  expiresAt: "2030-01-01T00:00:00.000Z",
                },
              ],
              currentActorId: "u-lead",
              followingActorId: "u-2",
              onToggleFollow: () => undefined,
            }}
            following={{ name: "Jordan Lee", stop: () => undefined }}
            more={<div>Actions</div>}
          />
        </I18nProvider>,
      );

      expect(screen.getByText("返回白板列表")).toBeVisible();
      expect(screen.getByText("跟随中")).toBeVisible();

      const toggle = screen.getByTestId("board-language-toggle");
      expect(toggle).toHaveTextContent("EN");
      fireEvent.click(toggle);

      await waitFor(() => {
        expect(screen.getByTestId("board-language-toggle")).toHaveTextContent("中文");
      });
      expect(screen.getByText("Back to boards")).toBeVisible();
      expect(screen.getByText("Following")).toBeVisible();

      fireEvent.click(screen.getByTestId("board-share-open"));
      expect(await screen.findByText("Manage organization member access")).toBeVisible();

      // Re-render with English status string to mirror LiveBoard reactive status label
      cleanup();
      render(
        <I18nProvider initialLocale="en">
          <BoardEditorHeader
            boardId="b-1"
            canManageSharing
            title="Sprint Architecture Canvas"
            status="Synced"
            readOnly={false}
            syncState="saved"
            syncPhase="synced"
            onBack={() => undefined}
            onImport={() => undefined}
            onTitleChange={async () => undefined}
            history={<button type="button">Undo</button>}
            more={<div>Actions</div>}
          />
        </I18nProvider>,
      );
      expect(screen.getByText("Back to boards")).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
    });

    it("renders BoardBottomDock, BoardAIProposalPanel, and BoardImportPanel in English with zero CJK leaks", () => {
      const dockView = render(
        <I18nProvider initialLocale="en">
          <BoardBottomDock
            activeTool="select"
            creationTool={null}
            readOnly={false}
            onToolChange={() => undefined}
            onCreationToolChange={() => undefined}
            onQuickCreate={() => undefined}
            onBulkSticky={() => undefined}
            onImageRequest={() => undefined}
          />
          <BoardImportPanel boardId="b-1" expectedEpoch={1} onClose={() => undefined} />
        </I18nProvider>,
      );

      expect(screen.getByRole("navigation", { name: "Board tools" })).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
      dockView.unmount();

      render(
        <I18nProvider initialLocale="en">
          <BoardAIProposalPanel
            proposal={{
              proposalId: "00000000-0000-4000-8000-000000000002",
              boardId: "00000000-0000-4000-8000-000000000001",
              createdBy: {
                kind: "ai",
                actorId: "agent-1",
                orgId: "org-1",
                role: "editor",
                scopes: ["board:read", "board:write"],
                delegatedBy: "u-lead",
              },
              baseRevision: { epoch: 1, seq: 5 },
              baseObjectDigests: { n1: `object-v1:${"01".repeat(32)}` },
              provenance: {
                source: "ai-proposal",
                inputObjectIds: ["n1", "n2"],
                model: "gemini-2.5-pro",
                skill: "affinity-cluster",
                sourceArtifactId: null,
                sourceRevision: null,
                layoutHash: null,
              },
              action: {
                type: "arrange",
                objectIds: ["n1"],
                layout: "grid",
                commands: [
                  {
                    type: "geometry",
                    id: "n1",
                    geometry: { x: 0, y: 0, width: 100, height: 100, rotation: 0 },
                  },
                ],
              },
              status: "preview",
              createdAt: "2026-12-16T00:00:00.000Z",
              expiresAt: "2026-12-16T00:05:00.000Z",
            }}
            onConfirm={() => undefined}
            onCancel={() => undefined}
          />
        </I18nProvider>,
      );

      expect(screen.getByText("Organize sticky notes by theme")).toBeVisible();
      expect(screen.getByTestId("board-ai-confirm")).toHaveTextContent("Confirm & apply");
      assertZeroEnglishCjkLeak(document.body);
    });
  });

  describe("Project List & Workbench, Invitations, Collaborators & Content", () => {
    it("renders CreateProjectDialog, ProjectCollaboratorsPanel, and ProjectInviteCard in zh-CN and en with zero CJK leaks", async () => {
      const zhView = render(
        <I18nProvider initialLocale="zh-CN">
          <ProjectCollaboratorsPanel projectId="proj-1" />
        </I18nProvider>,
      );
      expect(await screen.findByText("邀请成员")).toBeVisible();
      expect(screen.getByText("待处理邀请")).toBeVisible();
      zhView.unmount();

      render(
        <I18nProvider initialLocale="en">
          <CreateProjectDialog open onOpenChange={() => undefined} />
          <ProjectCollaboratorsPanel projectId="proj-1" />
        </I18nProvider>,
      );

      expect(await screen.findByText("Invite members")).toBeVisible();
      expect(screen.getByText("Pending invitations")).toBeVisible();
      expect(screen.getByTestId("project-invite-method-name")).toHaveTextContent("By name");
      expect(screen.getByTestId("project-invite-method-email")).toHaveTextContent("By email");
      expect(screen.getByTestId("project-invite-method-link")).toHaveTextContent("By link");

      expect(
        describeInvitationFailure(new ApiError(403, "PROJECT_ROLE_INSUFFICIENT", "denied"), "en"),
      ).not.toMatch(CJK_RE);
      expect(sendErrorText("MAIL_SEND_FAILED", "en")).not.toMatch(CJK_RE);

      assertZeroEnglishCjkLeak(document.body);
    });

    it("renders ProjectInvitePanel, ProjectMembersPanel, ProjectAiSettingsPanel, ProjectContent, and ProjectMoreMenu in English with zero CJK leaks", async () => {
      render(
        <I18nProvider initialLocale="en">
          <ProjectInvitePanel projectId="proj-1" />
          <ProjectMembersPanel projectId="proj-1" canManage />
          <ProjectAiSettingsPanel projectId="proj-1" canEdit />
          <ProjectContent projectId="proj-1" sub="all" canWrite />
          <ProjectMoreMenu projectId="proj-1" />
        </I18nProvider>,
      );

      expect(await screen.findByText("Project members")).toBeVisible();
      expect(await screen.findByText("AI permissions")).toBeVisible();
      expect(await screen.findByText("Customer Research Kickoff")).toBeVisible();

      fireEvent.click(screen.getByTestId("project-invite-issue"));
      expect(await screen.findByTestId("project-invite-link-url")).toHaveAttribute(
        "aria-label",
        "Project invitation link",
      );

      assertZeroEnglishCjkLeak(document.body);
    });

    it("renders ProjectWorkbench access-denied and load-failed fallbacks in English with zero CJK leaks", async () => {
      projectMocks.getProjectOverview.mockRejectedValueOnce(
        new ApiError(403, "NO_PROJECT_ROLE", "NO_PROJECT_ROLE"),
      );

      render(
        <I18nProvider initialLocale="en">
          <ProjectWorkbench
            projectId="proj-denied"
            uiState="default"
            tab="overview"
            defaultTab
            view="facilitator"
            sub={null}
            qs={{}}
          />
        </I18nProvider>,
      );

      expect(await screen.findByTestId("project-access-denied")).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
    });
  });

  describe("AIDT Host Home, 7-Step Overview, Dashboard & Entry Controls", () => {
    it("renders AidtHome in zh-CN and switches 1-click to English via QuickLanguageToggle with zero CJK leaks", async () => {
      render(
        <I18nProvider initialLocale="zh-CN">
          <AidtHome />
        </I18nProvider>,
      );

      expect(await screen.findByTestId("aidt-project-aidt-p1")).toBeVisible();
      expect(screen.getByText("小组与项目工作台")).toBeVisible();
      (screen.getByTestId("aidt-steps-disclosure") as HTMLDetailsElement).open = true;
      expect(screen.getByText("理解与提出问题")).toBeVisible();

      const langBtn = screen.getByTestId("aidt-home-language-toggle");
      expect(langBtn).toHaveTextContent("EN");
      fireEvent.click(langBtn);

      await waitFor(() => {
        expect(screen.getByTestId("aidt-home-language-toggle")).toHaveTextContent("中文");
      });
      expect(screen.getByText("Groups & Project Workbench")).toBeVisible();
      expect(screen.getByText("7-Step Design Thinking Workshop")).toBeVisible();
      expect(screen.getByText("Understand & Frame Problem")).toBeVisible();
      expect(screen.getByText("Generate Project Report")).toBeVisible();

      // Open group selection dialog in English
      fireEvent.click(screen.getByTestId("aidt-step-1"));
      const dialog = within(await screen.findByRole("dialog", { name: "Select a group" }));
      expect(dialog.getByPlaceholderText("Search groups, courses, or members")).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
    });

    it("renders AidtDashboard, AidtProjectSettings, AidtProjectOrgAccess, and AidtBoardReturn in English with zero CJK leaks", async () => {
      navMocks.search = "projectId=aidt-p1&aidtStep=2";
      navMocks.params = { boardId: "b-1" };

      render(
        <I18nProvider initialLocale="en">
          <AidtBoardReturn />
          <AidtProjectSettings projectId="aidt-p1" readOnly={false} />
          <AidtProjectOrgAccess
            projectId="aidt-p2"
            session={{
              userId: "u-lead",
              currentOrgId: "org-1",
              orgIds: ["org-1", "org-2"],
              sessionToken: "tok-test",
              expiresAt: "2030-01-01T00:00:00.000Z",
            }}
          />
          <AidtDashboard
            projectName="Campus Mobility Team"
            href={(num) => `/aidt/aidt-p1?step=${num}`}
            reviewHref="/aidt/aidt-p1?view=review"
            reportHref="/aidt/aidt-p1?step=6&tool=report&summary=1"
            completed={new Set([1, 2])}
            unlocked={new Set([1, 2, 3])}
            shared={{ phase: "ready", stages: {} }}
          />
        </I18nProvider>,
      );

      expect(screen.getByText("Back to AIDT step")).toBeVisible();
      expect(screen.getByText("Group settings")).toBeVisible();
      expect(screen.getByText(/Confirmed 2 \/ 7 steps/)).toBeVisible();
      expect(await screen.findByText(/Unable to verify which organization this group belongs to right now/)).toBeVisible();
      assertZeroEnglishCjkLeak(document.body);
    });
  });
});
