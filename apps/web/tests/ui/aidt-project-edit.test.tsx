import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { project } from "@repo/contracts";
import { AidtHome } from "@/features/aidt/components/aidt-home";
import { AIDT_PROJECT_TAG } from "@/features/aidt/lib/project-aidt";
import type { ProjectListItem } from "@/lib/live-projects";

const api = vi.hoisted(() => ({ request: vi.fn(), upload: vi.fn(), org: "old" }));
vi.mock("@/lib/api-client", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api-client")>(), apiRequest: api.request,
}));
vi.mock("@/lib/prototype-image-upload", () => ({ fileToImageSrc: api.upload }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({
    session: { currentOrgId: api.org, userId: "u", sessionToken: "token-" + api.org },
    identity: { orgRole: "consultant" },
  }),
}));
vi.mock("@/features/aidt/components/aidt-studio-frame", () => ({ AidtStudioFrame: () => null }));

const jpeg = "data:image/jpeg;base64,/9j/2Q==";
let item: ProjectListItem;
let owner: boolean;
const write = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  api.org = "old";
  owner = true;
  item = {
    id: "campus", name: "校园", status: "active", kind: "general", readOnlyReason: null,
    tags: [AIDT_PROJECT_TAG, "private", project.encodeAidtCourseTag("观察"), project.encodeAidtCourseTag("设计")],
  };
  api.request.mockImplementation(async (path, options) => {
    if (path === "/projects") return [item];
    if (path === "/projects/campus/collaborators") return {
      members: [{ userId: "u", displayName: "林悦", role: owner ? "owner" : "collaborator", aidtAdmin: !owner }],
    };
    if (path === "/projects/campus/aidt") return write(options);
    throw new Error("unexpected " + path);
  });
  write.mockImplementation(async ({ body }) => {
    const { name = item.name, aidtCover = item.aidtCover ?? null, courseTags = project.readAidtCourseTags(item.tags) } = body;
    item = { ...item, name, aidtCover: aidtCover ?? undefined, tags: [AIDT_PROJECT_TAG, "private", ...courseTags.map(project.encodeAidtCourseTag)] };
    return { id: item.id, name, aidtCover, courseTags };
  });
});
async function open() {
  fireEvent.click(await screen.findByRole("button", { name: "编辑项目" }));
  return within(await screen.findByRole("dialog", { name: "编辑项目" }));
}

it("edits a project as its owner and reads back the same project with its name, course tags and uploaded cover", async () => {
  const view = render(<AidtHome />);
  const form = await open();
  const name = form.getByLabelText("项目名称");
  expect(name).toHaveValue("校园");
  expect(form.queryByText("private")).toBeNull();
  expect(form.queryByText(AIDT_PROJECT_TAG)).toBeNull();
  fireEvent.change(name, { target: { value: "  " } });
  const save = form.getByRole("button", { name: "保存" });
  expect(save).toBeDisabled();
  fireEvent.change(name, { target: { value: "  校园共创  " } });
  fireEvent.click(form.getByRole("button", { name: "移除标签 观察" }));
  fireEvent.change(form.getByLabelText("添加标签"), { target: { value: "体验创新" } });
  let finish!: (image: string) => void;
  api.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.change(form.getByLabelText("封面图片"), { target: { files: [new File(["cover"], "photo.jpg", { type: "image/jpeg" })] } });
  expect(save).toBeDisabled();
  await act(async () => finish(jpeg));
  fireEvent.click(save);
  await screen.findByRole("heading", { name: "校园共创" });
  expect(write).toHaveBeenCalledTimes(1);
  expect(write).toHaveBeenCalledWith(expect.objectContaining({
    method: "PATCH", sessionToken: "token-old",
    body: { projectId: item.id, name: "校园共创", courseTags: ["设计", "体验创新"], aidtCover: jpeg },
  }));
  view.unmount();
  render(<AidtHome />);
  const entry = await screen.findByTestId("aidt-project-campus");
  expect(entry).toHaveAttribute("href", "/aidt/campus");
  expect(screen.getByTestId("aidt-group-invite-campus")).toHaveAttribute("href", "/aidt/campus?members=1");
  expect(entry).toHaveTextContent("校园共创");
  expect(entry).toHaveTextContent("体验创新");
  expect(entry).not.toHaveTextContent("观察");
  expect(entry.querySelector("img")).toHaveAttribute("src", jpeg);
});

it("keeps edits after failure and removes the saved cover and all course tags on explicit retry", async () => {
  item.aidtCover = jpeg;
  render(<AidtHome />);
  const form = await open();
  fireEvent.click(form.getByRole("button", { name: "默认封面" }));
  for (const label of ["观察", "设计"]) fireEvent.click(form.getByRole("button", { name: "移除标签 " + label }));
  write.mockRejectedValueOnce(new Error("failed"));
  const save = form.getByRole("button", { name: "保存" });
  fireEvent.click(save);
  expect(await form.findByRole("alert")).toBeVisible();
  expect(screen.getByTestId("aidt-project-campus").querySelector("img")).toHaveAttribute("src", jpeg);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(write).toHaveBeenLastCalledWith(expect.objectContaining({
    body: { projectId: item.id, courseTags: [], aidtCover: null },
  }));
  const updated = await screen.findByTestId("aidt-project-campus");
  expect(updated.querySelector("img")).toBeNull();
  expect(updated).not.toHaveTextContent(/观察|设计/);
});

it("only submits the changed name and keeps another tab's new cover and course tags", async () => {
  render(<AidtHome />);
  const form = await open();
  const save = form.getByRole("button", { name: "保存" });
  expect(save).toBeDisabled();
  item = { ...item, aidtCover: jpeg, tags: [AIDT_PROJECT_TAG, project.encodeAidtCourseTag("新课程")] };
  fireEvent.change(form.getByLabelText("项目名称"), { target: { value: "新名称" } });
  fireEvent.click(save);
  await screen.findByRole("heading", { name: "新名称" });
  expect(write).toHaveBeenCalledWith(expect.objectContaining({ body: { projectId: item.id, name: "新名称" } }));
  const updated = screen.getByTestId("aidt-project-campus");
  expect(updated).toHaveTextContent("新课程");
  expect(updated.querySelector("img")).toHaveAttribute("src", jpeg);
});

it("releases a stalled save without losing the draft or accepting a late response", async () => {
  let finish!: () => void;
  write.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ id: item.id, name: "迟到", aidtCover: null, courseTags: [] });
  }));
  render(<AidtHome />);
  const form = await open();
  const name = form.getByLabelText("项目名称");
  fireEvent.change(name, { target: { value: "保留草稿" } });
  vi.useFakeTimers();
  try {
    fireEvent.click(form.getByRole("button", { name: "保存" }));
    expect(form.getByRole("button", { name: "取消" })).toBeDisabled();
    act(() => { vi.advanceTimersByTime(30_000); });
    expect(write.mock.calls[0]![0].signal.aborted).toBe(true);
    await act(async () => finish());
    expect(form.getByRole("alert")).toHaveTextContent("保存超时");
    expect(name).toHaveValue("保留草稿");
    expect(form.getByRole("button", { name: "保存" })).toBeEnabled();
    expect(form.getByRole("button", { name: "取消" })).toBeEnabled();
  } finally {
    vi.useRealTimers();
  }
});

it("reserves tag slots for the project profile and other non-course tags", async () => {
  item.tags = [AIDT_PROJECT_TAG, ...Array.from({ length: project.PROJECT_TAGS_MAX - 2 }, (_, i) => "private-" + i),
    project.encodeAidtCourseTag("观察")];
  render(<AidtHome />);
  const form = await open();
  const input = form.getByLabelText("添加标签");
  expect(input).toBeDisabled();
  expect(form.getByTestId("aidt-project-course-count")).toHaveTextContent("1/1");
  fireEvent.click(form.getByRole("button", { name: "移除标签 观察" }));
  expect(input).toBeEnabled();
  expect(input).toHaveAttribute("maxlength", String(project.AIDT_COURSE_TAG_MAX));
});

it.each(["non-owner", "archived", "org-disabled"])("hides editing for %s while keeping project navigation", async reason => {
  if (reason === "non-owner") owner = false;
  if (reason === "archived") item.status = "archived";
  if (reason === "org-disabled") item.readOnlyReason = "org-disabled";
  render(<AidtHome />);
  await screen.findByTestId("aidt-project-campus");
  expect(screen.queryByRole("button", { name: "编辑项目" })).toBeNull();
});

it("cancels a stale write when changing organization and ignores the result", async () => {
  let finish!: () => void;
  write.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ id: "campus", name: "过期项目", aidtCover: null, courseTags: [] });
  }));
  const view = render(<AidtHome />);
  const form = await open();
  fireEvent.change(form.getByLabelText("项目名称"), { target: { value: "过期项目" } });
  fireEvent.click(form.getByRole("button", { name: "保存" }));
  expect(write).toHaveBeenCalledTimes(1);
  const signal = write.mock.calls[0]![0].signal;
  item.name = "另一个组织的项目";
  api.org = "new";
  view.rerender(<AidtHome />);
  await screen.findByRole("heading", { name: item.name });
  expect(signal.aborted).toBe(true);
  await act(async () => finish());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("过期项目")).toBeNull();
  expect(api.request.mock.calls.filter(([path]) => path === "/projects")).toHaveLength(2);
});
