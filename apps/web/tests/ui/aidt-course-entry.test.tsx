import "@testing-library/jest-dom/vitest";
import * as React from "react";
vi.mock("@/features/aidt/components/aidt-courses-panel", () => ({ AidtCoursesPanel: () => null }));
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { AidtHome } from "@/features/aidt/components/aidt-home";
import { AidtCourseEntry } from "@/features/aidt/components/aidt-course-entry";
import type { AidtCourseGroup } from "@/features/aidt/lib/aidt-course-context";
import { fetchAvatarObjectUrl } from "@/lib/live-identity";
vi.mock("@/lib/live-identity", () => ({ fetchAvatarObjectUrl: vi.fn() }));
const mock = vi.hoisted(() => ({ enabled: true, load: vi.fn(), session: { currentOrgId: "org", userId: "student", sessionToken: "token" } }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => ({ session: mock.session, identity: { orgRole: "consultant" } }) }));
vi.mock("@/features/aidt/lib/aidt-module-config", () => ({ isAidtModuleEnabled: () => mock.enabled }));
vi.mock("@/features/aidt/lib/aidt-course-context", () => ({ loadAidtCourseGroups: mock.load }));
vi.mock("@/features/aidt/components/aidt-create-project-form", () => ({ AidtCreateProjectForm: () => <span /> }));
const group = (id = "g1"): AidtCourseGroup => ({ project: { id, name: `小组${id}`, kind: "general", status: "active", readOnlyReason: null, tags: ["workspacex:aidt", "course:unverified"] }, members: [{ userId: "student", displayName: "学生甲" }, { userId: "teacher", displayName: "指导者" }] });
beforeEach(() => { vi.resetAllMocks(); mock.enabled = true; mock.session = { currentOrgId: "org", userId: "student", sessionToken: "token" }; mock.load.mockResolvedValue([group()]); });
it("renders real member names and native group destinations without pretending tags are course enrollment", () => {
  const { container } = render(<AidtCourseEntry courseTags={[]} groups={[group()]} />);
  expect(screen.getByRole("link", { name: /小组g1/ })).toHaveAttribute("href", "/aidt/g1");
  expect(screen.getByTestId("aidt-group-members-g1")).toHaveTextContent("学生甲、指导者");
  expect(container).not.toHaveTextContent("unverified"); expect(container).not.toHaveTextContent("已加入课程");
});
it("shows a default cover for legacy projects and recovers when a saved JPEG cannot decode", () => {
  const item = group();
  const entry = () => <AidtCourseEntry courseTags={[]} groups={[item]} />;
  const { rerender } = render(entry());
  const card = screen.getByTestId("aidt-project-g1");
  const defaultCover = card.firstElementChild;
  expect(defaultCover?.tagName).toBe("svg");
  expect(defaultCover).toHaveAttribute("aria-hidden", "true");
  item.project.aidtCover = "data:image/jpeg;base64," + btoa("\xff\xd8\xff\xe0\x00\xff\xd9");
  rerender(entry());
  const cover = card.querySelector("img")!;
  expect(cover).toHaveAttribute("src", item.project.aidtCover);
  fireEvent.error(cover);
  expect(card.querySelector("img")).toBeNull();
  expect(card.firstElementChild?.isEqualNode(defaultCover)).toBe(true);
});
it("matches avatars by collaborator id without adding removed members or replacing names", async () => {
  const item = group();
  item.project.members = [
    { userId: "former", displayName: "已移除", avatarArtifactId: "private" },
    { userId: "teacher", displayName: "旧称呼", avatarArtifactId: "portrait" },
  ];
  vi.mocked(fetchAvatarObjectUrl).mockRejectedValue(new Error("Unavailable"));
  render(<AidtCourseEntry courseTags={[]} groups={[item]} />);
  const link = screen.getByTestId("aidt-group-invite-g1");
  expect(link).toHaveAttribute("href", "/aidt/g1?members=1");
  expect(link).toHaveTextContent("2 位成员");
  expect(link).not.toHaveTextContent(/已移除|旧称呼/);
  expect(fetchAvatarObjectUrl).toHaveBeenCalledTimes(1);
  expect(fetchAvatarObjectUrl).toHaveBeenCalledWith("/identity/me/avatar/portrait");
  expect(await screen.findByRole("img", { name: "指导者" })).toHaveTextContent("指导");
  expect(screen.getByTestId("aidt-group-members-g1")).toHaveTextContent("学生甲、指导者");
});
it("keeps members beyond the avatar stack searchable", () => {
  const members = Array.from({ length: 7 }, (_, i) => ({ userId: String(i), displayName: `组员${i}` }));
  render(<AidtCourseEntry courseTags={[]} groups={[{ ...group(), members }, group("other")]} />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "组员6" } });
  expect(screen.getByTestId("aidt-group-invite-g1")).toHaveTextContent("7 位成员");
  expect(screen.getByText("+4")).toHaveAttribute("title", expect.stringContaining("组员6"));
  expect(screen.queryByTestId("aidt-project-other")).toBeNull();
});
it("opens the project form with the shared primary button", async () => {
  render(<AidtHome />);
  const button = await screen.findByTestId("aidt-new");
  const menu = within(screen.getByRole("navigation", { name: "工作坊导航" }));
  expect(menu.getByRole("link", { name: "项目", current: "page" })).toHaveAttribute("href", "/aidt");
  expect(menu.getByRole("link", { name: "学习中心" })).toHaveAttribute("href", "/aidt/studio?view=academy");
  expect(menu.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("combobox", { name: "项目状态" })).toBeNull();
  expect(button).toHaveAttribute("data-wsx-button", "primary");
  fireEvent.click(button);
  expect(await screen.findByRole("dialog")).toBeVisible();
});
it("combines archive status with course and member searches and clears all three together", () => {
  const active = group("active"), archived = group("archived"), other = group("other");
  active.project.tags.push("课程：设计");
  archived.project.tags.push("课程：设计");
  archived.project.status = other.project.status = "archived";
  render(<AidtCourseEntry courseTags={["设计"]} groups={[active, archived, other]} />);
  const status = screen.getByRole("combobox", { name: "项目状态" });
  const course = screen.getByRole("combobox", { name: "按课程筛选" });
  const search = screen.getByRole("searchbox");
  fireEvent.change(status, { target: { value: "archived" } });
  fireEvent.change(course, { target: { value: "tag:设计" } });
  expect(screen.getByTestId("aidt-project-archived")).toBeVisible();
  expect(screen.queryByTestId("aidt-project-active")).toBeNull();
  expect(screen.queryByTestId("aidt-project-other")).toBeNull();
  fireEvent.change(search, { target: { value: "学生乙" } });
  expect(screen.getByRole("status")).toHaveTextContent("学生乙");
  expect(screen.queryByTestId("aidt-project-archived")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "清除筛选" }));
  expect(search).toHaveFocus();
  for (const control of [status, course, search]) expect(control).toHaveValue("");
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
});
it("keeps the roster link for everyone and advertises invitations only to managers of writable projects", () => {
  const owner = { ...group("owner"), canLink: true, canManageMembers: true };
  const admin = { ...group("admin"), canLink: false, canManageMembers: true };
  const archived = { ...group("archived"), canManageMembers: true };
  const disabled = { ...group("disabled"), canManageMembers: true };
  archived.project.status = "archived";
  disabled.project.readOnlyReason = "org-disabled";
  render(<AidtCourseEntry courseTags={[]} groups={[owner, admin, group("member"), archived, disabled]} />);
  expect(screen.getByTestId("aidt-project-archived")).toHaveTextContent("已归档 · 只读");
  expect(screen.getByTestId("aidt-project-disabled")).toHaveTextContent("组织已停用 · 只读");
  for (const id of ["owner", "admin", "member", "archived", "disabled"]) {
    const link = screen.getByTestId(`aidt-group-invite-${id}`);
    const label = id === "owner" || id === "admin" ? "成员与邀请" : "项目成员";
    expect(link).toHaveAttribute("href", `/aidt/${id}?members=1`);
    expect(within(link).getByTitle(label)).toHaveTextContent(label);
  }
});
it("treats membership failure as retryable instead of an empty or fake course list", async () => {
  mock.load.mockRejectedValueOnce(new Error("403")); render(<AidtHome />);
  await screen.findByTestId("aidt-home-error"); expect(screen.queryByTestId("aidt-home-empty")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重试" })); await screen.findByTestId("aidt-project-g1");
  expect(mock.load).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org", userId: "student", sessionToken: "token", signal: expect.any(AbortSignal) }), expect.any(Function));
});
it.each(["org", "user", "token", "aba"])("cancels and isolates a late group list after %s changes", async change => {
  let finish!: (value: readonly AidtCourseGroup[]) => void;
  mock.load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValue([group("current")]);
  const { rerender } = render(<AidtHome />); await waitFor(() => expect(mock.load).toHaveBeenCalledTimes(1));
  const signal = mock.load.mock.calls[0]![0].signal as AbortSignal;
  if (change === "org" || change === "aba") mock.session = { ...mock.session, currentOrgId: "other-org" };
  if (change === "user") mock.session = { ...mock.session, userId: "other-student" };
  if (change === "token") mock.session = { ...mock.session, sessionToken: "refreshed-token" };
  rerender(<AidtHome />); await screen.findByTestId("aidt-project-current"); expect(signal.aborted).toBe(true);
  if (change === "aba") { mock.session = { currentOrgId: "org", userId: "student", sessionToken: "token" }; rerender(<AidtHome />); await waitFor(() => expect(mock.load).toHaveBeenCalledTimes(3)); }
  await act(async () => finish([group("old-private")]));
  expect(screen.queryByTestId("aidt-project-old-private")).toBeNull(); expect(screen.getByTestId("aidt-project-current")).toBeVisible();
});
it("keeps the optional module off and clears/aborts reads on unmount", async () => {
  mock.enabled = false; const { rerender, unmount } = render(<AidtHome />); expect(mock.load).not.toHaveBeenCalled();
  mock.enabled = true; rerender(<AidtHome />); await screen.findByTestId("aidt-project-g1");
  const signal = mock.load.mock.calls[0]![0].signal as AbortSignal; unmount(); expect(signal.aborted).toBe(true);
});

it("filters only visible group cards by course tag and keeps legacy groups under unassigned", async () => {
  const first = group("first"), second = group("second");
  first.project.tags.push("课程：设计思维");
  second.project.tags.push("课程：视觉传播");
  mock.load.mockResolvedValue([first, second, group("legacy")]);
  render(<AidtHome />);
  const select = await screen.findByRole("combobox", { name: "按课程筛选" });
  fireEvent.change(select, { target: { value: "tag:设计思维" } });
  expect(screen.getByTestId("aidt-project-first")).toHaveTextContent("设计思维");
  expect(screen.queryByTestId("aidt-project-second")).toBeNull();
  expect(screen.queryByTestId("aidt-project-legacy")).toBeNull();
  fireEvent.change(select, { target: { value: "untagged" } });
  expect(screen.getByTestId("aidt-project-legacy")).toBeVisible();
  expect(screen.queryByTestId("aidt-project-first")).toBeNull();
  fireEvent.change(select, { target: { value: "" } });
  expect(screen.getByTestId("aidt-project-second")).toBeVisible();
  expect(screen.getByTestId("aidt-project-first")).toBeVisible();
});
