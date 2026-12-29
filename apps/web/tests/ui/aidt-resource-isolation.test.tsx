import * as React from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AidtHome } from "@/features/aidt/entry/home";
import { AidtProjectWorkspace } from "@/features/aidt/entry/workspace";
import { AidtMaterials } from "@/features/aidt/components/aidt-materials";
import { AidtBoardReturn } from "@/features/aidt/entry/board-return";
import { ApiError } from "@/lib/api-client";
import { AIDT_PROJECT_TAG } from "@/lib/project-aidt";

const mocks = vi.hoisted(() => ({
  session: { currentOrgId: "org", userId: "student-a", sessionToken: "token", orgIds: ["org"] },
  identity: { orgRole: "admin" },
  groups: vi.fn(),
  organizations: [] as { id: string; name: string; nameStatus: "ready" }[], switchOrganization: vi.fn(),
  search: "", request: vi.fn(), roster: vi.fn(), list: vi.fn(), find: vi.fn(), overview: vi.fn(), materials: vi.fn(), workspace: vi.fn(), membership: vi.fn(), breadcrumb: vi.fn(),
}));
const aidtConfig = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/features/aidt/lib/aidt-module-config", () => ({
  isAidtModuleEnabled: () => aidtConfig.enabled,
}));
vi.mock("@/lib/api-client", async (original) => ({
  ...await original<typeof import("@/lib/api-client")>(), apiRequest: mocks.request,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(mocks.search), useParams: () => ({ boardId: "board/1" }) }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: mocks.session, identity: mocks.identity, organizations: mocks.organizations, switchOrganization: mocks.switchOrganization }), useSession: () => ({ session: mocks.session, identity: mocks.identity }) }));
vi.mock("@/features/aidt/lib/aidt-project-membership", async original => ({
  ...await original<typeof import("@/features/aidt/lib/aidt-project-membership")>(),
  readAidtProjectMembership: mocks.membership,
}));
vi.mock("@/lib/live-projects", () => ({ listProjects: mocks.list, findProject: mocks.find, getProjectOverview: mocks.overview }));
vi.mock("@/lib/live-project-resources", () => ({ listProjectResources: mocks.materials, PROJECT_RESOURCE_KIND_LABEL_ZH: { design: "设计", personal_transcription: "个人转录" } }));
vi.mock("@/components/project/project-resource-section", () => ({ projectResourceHref: (_kind: string, id: string) => `/source/${encodeURIComponent(id)}`, describeProjectResourceFailure: () => "资料读取失败，访问资格需重新核对" }));
vi.mock("@/features/aidt/components/aidt-project-members", () => ({ AidtProjectMembers: (props: { canManage: boolean }) => <div data-testid="native-roster" data-readonly={String(!props.canManage)} /> }));
vi.mock("@/features/aidt/components/aidt-project-groups", async original => {
  const { AidtProjectGroups } = await original<typeof import("@/features/aidt/components/aidt-project-groups")>();
  return { AidtProjectGroups: (props: React.ComponentProps<typeof AidtProjectGroups>) => {
    mocks.groups(props);
    return <AidtProjectGroups {...props} />;
  } };
});
vi.mock("@/features/aidt/components/project-aidt", () => ({ ProjectAidt: (props: unknown) => { mocks.workspace(props); return <div data-testid="native-aidt-workspace" />; } }));
vi.mock("@/components/project/create-project-form", () => ({ CreateProjectForm: () => <input aria-label="创建表单草稿" defaultValue="" /> }));
vi.mock("@/components/project/project-breadcrumb", () => ({ ProjectBreadcrumb: (props: unknown) => { mocks.breadcrumb(props); return <nav data-testid="native-board-return" />; } }));

const project = { id: "group", name: "本组", kind: "general", status: "active", readOnlyReason: null, tags: [AIDT_PROJECT_TAG] };
const members = [
  { userId: "student-a", displayName: "学生A", role: "owner" },
  { userId: "student-b", displayName: "学生B", role: "collaborator" },
];
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
beforeEach(() => {
  vi.clearAllMocks(); aidtConfig.enabled = true;
  mocks.organizations = []; mocks.session = { currentOrgId: "org", userId: "student-a", sessionToken: "token", orgIds: ["org"] }; mocks.identity.orgRole = "admin"; mocks.search = "view=overview";
  mocks.list.mockResolvedValue([project]); mocks.find.mockResolvedValue(project);
  // Exercise the real member-filtering loader. Organization management alone is not membership.
  mocks.roster.mockResolvedValue({ members });
  mocks.request.mockImplementation((path: string, options: unknown) => {
    if (path === "/projects") return mocks.list(options);
    if (path === "/projects/group/aidt-groups") return Promise.resolve({ groups: [] });
    if (/^\/projects\/[^/]+\/collaborators$/.test(path)) return mocks.roster(path, options);
    if (path === "/aidt/courses") return Promise.resolve({ items: [], nextCursor: null });
    throw new Error("Unexpected resource-isolation fixture request");
  });
  mocks.overview.mockResolvedValue({ projectId: "group", name: "本组", status: "active", kind: "general" });
  mocks.membership.mockResolvedValue({ role: "owner", members });
  mocks.materials.mockResolvedValue({ items: [] });
});


it("closes and discards a group's creation form on actor or organization change", async () => {
  const { rerender } = render(<AidtHome />);
  await screen.findByTestId("aidt-project-group"); fireEvent.click(screen.getByTestId("aidt-new"));
  fireEvent.change(screen.getByLabelText("创建表单草稿"), { target: { value: "只属于学生A的草稿" } });
  mocks.session = { ...mocks.session, userId: "student-b" }; rerender(<AidtHome />);
  expect(screen.queryByLabelText("创建表单草稿")).toBeNull();
  await screen.findByTestId("aidt-project-group"); fireEvent.click(screen.getByTestId("aidt-new"));
  expect(screen.getByLabelText("创建表单草稿")).toHaveValue("");
  mocks.session = { ...mocks.session, currentOrgId: "other-org" }; rerender(<AidtHome />);
  expect(screen.queryByLabelText("创建表单草稿")).toBeNull();
});

it("does not restore a previous user's late group list in the same organization", async () => {
  const old = deferred<unknown>(); mocks.list.mockImplementationOnce(() => old.promise);
  const { rerender } = render(<AidtHome />);
  await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1));
  const oldSignal = mocks.list.mock.calls[0]![0].signal as AbortSignal;
  mocks.session = { ...mocks.session, userId: "student-b" };
  mocks.list.mockResolvedValue([{ ...project, id: "current", name: "当前学生的小组" }]); rerender(<AidtHome />);
  expect(await screen.findByTestId("aidt-project-current")).toBeVisible();
  await act(async () => { old.resolve([{ ...project, id: "private-old", name: "前一学生的小组" }]); });
  expect(screen.queryByTestId("aidt-project-private-old")).toBeNull();
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect(oldSignal.aborted).toBe(true);
});

it("hides the old workspace synchronously while the new actor's membership is unresolved", async () => {
  const { rerender } = render(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("native-aidt-workspace");
  const access = deferred<unknown>(); mocks.overview.mockImplementationOnce(() => access.promise);
  mocks.session = { ...mocks.session, userId: "student-b" }; rerender(<AidtProjectWorkspace projectId="group" />);
  expect(screen.queryByTestId("native-aidt-workspace")).toBeNull();
  expect(screen.getByTestId("aidt-project-loading")).toBeVisible();
  await act(async () => { access.reject(new ApiError(403, "NO_PROJECT_ROLE", "NO_PROJECT_ROLE")); });
  expect(await screen.findByTestId("aidt-access-denied")).toBeVisible();
  expect(mocks.workspace).toHaveBeenCalledTimes(1);
});

it.each(["currentOrgId", "userId", "sessionToken"] as const)("does not call project/resource services with missing %s", async (key) => {
  mocks.session = { ...mocks.session, [key]: "" };
  render(<><AidtHome /><AidtProjectWorkspace projectId="group" /><AidtMaterials projectId="group" /></>);
  expect(mocks.list).not.toHaveBeenCalled(); expect(mocks.find).not.toHaveBeenCalled();
  expect(mocks.overview).not.toHaveBeenCalled(); expect(mocks.materials).not.toHaveBeenCalled();
  expect(screen.queryByTestId("aidt-new")).toBeNull();
});

it("does not display a former actor's resources or hide an access read failure as an empty list", async () => {
  mocks.materials.mockResolvedValueOnce({ items: [{ kind: "design", id: "private", title: "旧用户的原型", status: "draft", updatedAt: "2026-11-15T00:00:00Z" }] });
  const { rerender } = render(<AidtMaterials projectId="group" />); await screen.findByRole("link", { name: "旧用户的原型" });
  const read = deferred<unknown>(); mocks.materials.mockImplementationOnce(() => read.promise);
  mocks.session = { ...mocks.session, userId: "student-b" }; rerender(<AidtMaterials projectId="group" />);
  expect(screen.queryByRole("link", { name: "旧用户的原型" })).toBeNull();
  await act(async () => { read.reject(new ApiError(403, "PROJECT_ROLE_REQUIRED", "PROJECT_ROLE_REQUIRED")); });
  expect(await screen.findByRole("alert")).toHaveTextContent("访问资格需重新核对");
  expect(screen.queryByText(/当前没有已关联资料/)).toBeNull();
});

it("keeps native design/transcription references and states their evidence boundary", async () => {
  mocks.materials.mockResolvedValue({ items: [
    { kind: "design", id: "design/1", title: "静态原型", status: "draft", updatedAt: "2026-11-15T00:00:00Z" },
    { kind: "personal_transcription", id: "record/1", title: "个人笔记", status: "completed", updatedAt: "2026-11-15T00:00:00Z" },
  ] });
  render(<AidtMaterials projectId="group/1" />);
  expect(await screen.findByRole("link", { name: "静态原型" })).toHaveAttribute("href", "/aidt/group%2F1?step=5&tool=design&resource=design%2F1");
  expect(screen.getByRole("link", { name: "个人笔记" })).toHaveAttribute("href", "/aidt/group%2F1?step=2&tool=transcript&resource=record%2F1");
  expect(screen.getByText(/关联不代表材料已核实/)).toBeVisible();
});

it("leaves ordinary Board navigation untouched unless AIDT is enabled with an explicit valid context", async () => {
  mocks.search = "projectId=group&aidtStep=2"; aidtConfig.enabled = false;
  const { rerender } = render(<AidtBoardReturn />); expect(mocks.breadcrumb).not.toHaveBeenCalled();
  aidtConfig.enabled = true;
  for (const query of ["projectId=group&step=2", "projectId=group&aidtStep=unknown", "projectId=group&aidtStep=7", "aidtStep=2", "projectId=%20&aidtStep=2"]) {
    mocks.search = query; rerender(<AidtBoardReturn />); expect(screen.queryByTestId("native-board-return")).toBeNull();
  }
  mocks.search = "projectId=group%2F1&aidtStep=2"; rerender(<AidtBoardReturn />);
  expect(screen.getByTestId("native-board-return")).toBeVisible();
  await waitFor(() => expect(mocks.breadcrumb).toHaveBeenLastCalledWith({ projectId: "group/1", sub: "whiteboard", hrefOverride: "/aidt/group%2F1?step=2&tool=whiteboard&resource=board%2F1", labelOverride: "返回 AIDT 步骤" }));
});


it("does not revive a previous actor roster result after the actor leaves and returns", async () => {
  const late = deferred<{ role: "owner"; members: typeof members }>(); mocks.membership.mockImplementationOnce(() => late.promise);
  const original = {...mocks.session};const {rerender}=render(<AidtProjectWorkspace projectId="group" />);
  await waitFor(()=>expect(mocks.membership).toHaveBeenCalledTimes(1));
  mocks.session={...original,userId:"student-b"};rerender(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("native-aidt-workspace");
  mocks.membership.mockResolvedValue(null);mocks.session=original;rerender(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("aidt-access-denied");
  await act(async()=>{late.resolve({ role: "owner", members });});expect(screen.queryByTestId("native-aidt-workspace")).toBeNull();
});

it("does not turn organization-admin visibility into actual group membership", async () => {
  mocks.roster.mockResolvedValue({ members: [{ userId: "other-owner", displayName: "其他成员", role: "owner" }] });
  render(<AidtHome />);
  await screen.findByTestId("aidt-home-empty");
  expect(screen.queryByTestId("aidt-project-group")).toBeNull();
  expect(mocks.roster).toHaveBeenCalledWith("/projects/group/collaborators", expect.objectContaining({ sessionToken: "token", signal: expect.any(AbortSignal) }));
});


it("reuses the authorized roster and carries member updates back to groups without changing roles", async () => {
  mocks.search = "members=1";
  const { rerender } = render(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("native-roster");
  const first = mocks.groups.mock.lastCall![0];
  expect(first.projectMembers).toBe(members);
  const updated = [...members, { userId: "student-c", displayName: "学生C", role: "collaborator" }];
  act(() => first.onProjectMembersChange(updated));
  mocks.search = "";
  rerender(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("aidt-project-groups");
  expect(mocks.groups.mock.lastCall![0]).toMatchObject({
    projectMembers: updated, owner: true, admin: false, onProjectMembersChange: first.onProjectMembersChange,
  });
  expect(mocks.membership).toHaveBeenCalledTimes(1);
  expect(mocks.roster).not.toHaveBeenCalled();
});

it("drops management controls and access when the refreshed roster demotes or removes the actor", async () => {
  mocks.search = "members=1";
  render(<AidtProjectWorkspace projectId="group" />);
  expect(await screen.findByTestId("native-roster")).toHaveAttribute("data-readonly", "false");
  act(() => mocks.groups.mock.lastCall![0].onProjectMembersChange([{ ...members[0], role: "collaborator" }]));
  expect(screen.getByTestId("native-roster")).toHaveAttribute("data-readonly", "true");
  act(() => mocks.groups.mock.lastCall![0].onProjectMembersChange([]));
  expect(screen.queryByTestId("native-roster")).toBeNull();
  expect(await screen.findByTestId("aidt-access-denied")).toBeVisible();
});

it("removes the project members page immediately when the actor changes", async () => {
  mocks.search = "members=1";
  const { rerender } = render(<AidtProjectWorkspace projectId="group" />);
  expect(await screen.findByTestId("native-roster")).toHaveAttribute("data-readonly", "false");
  const previous = mocks.groups.mock.lastCall![0];
  mocks.session = { ...mocks.session, userId: "student-b" };
  mocks.membership.mockResolvedValue({ role: "collaborator", members });
  rerender(<AidtProjectWorkspace projectId="group" />);
  expect(screen.queryByTestId("native-roster")).toBeNull();
  expect(await screen.findByTestId("native-roster")).toHaveAttribute("data-readonly", "true");
  act(() => previous.onProjectMembersChange([]));
  expect(mocks.groups.mock.lastCall![0].projectMembers).toBe(members);
});

it("restores group filters only after a fresh membership check and never across actors", async () => {
  mocks.search = "";
  const group = { id: "g", name: "通勤组", memberIds: [], revision: 1, canOpen: false,
    updatedAt: "2026-12-25T00:00:00Z", completedSteps: 1, reported: false, tags: ["访谈"] };
  mocks.request.mockResolvedValue({ groups: [group, { ...group, id: "h", name: "阅读组", tags: ["阅读"] }] });
  const { rerender } = render(<AidtProjectWorkspace projectId="group" />);
  fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "通勤" } });
  fireEvent.click(screen.getByRole("button", { name: "进行中" }));
  fireEvent.click(screen.getByRole("button", { name: "#阅读" }));
  expect(screen.getByRole("link", { name: "邀请项目成员" })).toBeVisible();
  const access = deferred<unknown>();
  mocks.membership.mockReturnValueOnce(access.promise);
  fireEvent.click(screen.getByRole("button", { name: "刷新小组" }));
  expect(screen.queryByTestId("aidt-project-groups")).toBeNull();
  await waitFor(() => expect(mocks.membership).toHaveBeenCalledTimes(2));
  expect(mocks.request).toHaveBeenCalledTimes(1);
  await act(async () => { access.resolve({ role: "collaborator", members }); });
  expect(await screen.findByRole("searchbox")).toHaveValue("通勤");
  expect(screen.getByRole("button", { name: "进行中" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "#阅读" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("没有符合条件的结果")).toBeVisible();
  expect(screen.queryByRole("link", { name: "邀请项目成员" })).toBeNull();
  expect(mocks.request).toHaveBeenCalledTimes(2);
  mocks.session = { ...mocks.session, userId: "student-b" };
  rerender(<AidtProjectWorkspace projectId="group" />);
  expect(await screen.findByRole("searchbox")).toHaveValue("");
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  mocks.membership.mockResolvedValueOnce(null);
  fireEvent.click(screen.getByRole("button", { name: "刷新小组" }));
  expect(await screen.findByTestId("aidt-access-denied")).toBeVisible();
  expect(mocks.request).toHaveBeenCalledTimes(3);
});

it("rechecks read-only status and project roles on explicit refresh, including loss of access", async () => {
  mocks.search = "members=1";
  mocks.find.mockResolvedValueOnce({ ...project, status: "archived", readOnlyReason: "archived" });
  render(<AidtProjectWorkspace projectId="group" />);
  expect(await screen.findByTestId("native-roster")).toHaveAttribute("data-readonly", "true");
  act(() => mocks.groups.mock.lastCall![0].onRefreshProject());
  await waitFor(() => expect(screen.getByTestId("native-roster")).toHaveAttribute("data-readonly", "false"));
  expect(mocks.overview).toHaveBeenCalledTimes(2);
  mocks.membership.mockResolvedValueOnce(null);
  act(() => mocks.groups.mock.lastCall![0].onRefreshProject());
  expect(await screen.findByTestId("aidt-access-denied")).toBeVisible();
  expect(screen.queryByTestId("native-roster")).toBeNull();
});

it("keeps archived project members viewable with editing disabled", async () => {
  mocks.search = "members=1";
  mocks.find.mockResolvedValue({ ...project, status: "archived", readOnlyReason: "archived" });
  mocks.overview.mockResolvedValue({ projectId: "group", name: "本组", status: "archived", kind: "general" });
  render(<AidtProjectWorkspace projectId="group" />);
  expect(await screen.findByTestId("native-roster")).toHaveAttribute("data-readonly", "true");
});

function projectReadDecision(allowed: boolean) {
  return {
    allowed,
    orgLayer: { role: "consultant", teamId: null, passed: true },
    projectLayer: { role: allowed ? "member" : "observer", groupId: null, passed: allowed },
    scopeLayer: { scope: "org-wide", passed: true },
    reasonCode: allowed ? null : "PROJECT_ROLE_INSUFFICIENT",
    decisionId: "test-decision",
  };
}

it("offers the authorized organization on a deep link, then checks the normal roster before opening the same step", async () => {
  mocks.search = "step=2";
  mocks.session.orgIds = ["org", "previous"];
  mocks.organizations = [{ id: "previous", name: "Workspace", nameStatus: "ready" }];
  mocks.overview.mockRejectedValueOnce(new ApiError(403, "NO_PROJECT_ROLE", "NO_PROJECT_ROLE"));
  mocks.request.mockResolvedValue(projectReadDecision(true));
  mocks.switchOrganization.mockResolvedValue(undefined);
  const { rerender } = render(<AidtProjectWorkspace projectId="group" />);
  const button = await screen.findByRole("button", { name: "切换到 Workspace 并打开" });
  expect(mocks.request).toHaveBeenCalledWith("/identity/authorize", expect.objectContaining({
    sessionToken: "token",
    body: { orgId: "previous", projectId: "group", object: { kind: "project", id: "group" }, action: "read.allHands" },
  }));
  expect(mocks.switchOrganization).not.toHaveBeenCalled();
  expect(mocks.workspace).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(mocks.switchOrganization).toHaveBeenCalledWith("previous");

  mocks.session = { ...mocks.session, currentOrgId: "previous" };
  rerender(<AidtProjectWorkspace projectId="group" />);
  await screen.findByTestId("native-aidt-workspace");
  expect(mocks.membership).toHaveBeenCalledWith("group", "student-a", "token", expect.any(AbortSignal));
  expect(mocks.workspace).toHaveBeenCalledWith(expect.objectContaining({ projectId: "group", sub: "aidt-2" }));
});

it("keeps an unrelated organization private and lets an interrupted lookup be retried", async () => {
  mocks.session.orgIds = ["org", "other"];
  mocks.overview.mockRejectedValueOnce(new ApiError(403, "NO_PROJECT_ROLE", "NO_PROJECT_ROLE"));
  mocks.request.mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce(projectReadDecision(false));
  render(<AidtProjectWorkspace projectId="group" />);
  fireEvent.click(await screen.findByRole("button", { name: "重试" }));
  expect(await screen.findByTestId("aidt-access-denied")).toBeVisible();
  expect(mocks.switchOrganization).not.toHaveBeenCalled();
  expect(mocks.workspace).not.toHaveBeenCalled();
});
