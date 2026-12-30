import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DevelopmentStart } from "@/components/home/development-start";
import { seedComposerDraft, useComposerDraft, type DraftScope } from "@/lib/chat-workbench/use-composer-draft";
import { AIDT_PROJECT_TAG } from "@/lib/project-aidt";

const api = vi.hoisted(() => ({
  session: vi.fn(),
  push: vi.fn(),
  create: vi.fn(),
  list: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("@/components/session/session-provider", () => ({ useSession: api.session }));
vi.mock("@/lib/live-projects", () => ({ listProjects: api.list, createProject: api.create }));

const account = { userId: "alice", currentOrgId: "org", sessionToken: "alice-session" };
const identity = { org: { id: "org", kind: "organization" }, orgRole: "consultant" };
const personal: DraftScope = { userId: account.userId, orgId: identity.org.id, projectId: null, threadId: null };
const project = { id: "p1", name: "发布流程", kind: "general", status: "active", readOnlyReason: null, tags: [] };
const goal = "梳理 A&B 的内部发布流程";
const byId = screen.getByTestId;

function draft(scope: DraftScope = personal) {
  return renderHook(() => useComposerDraft(scope)).result.current.text;
}

function open() {
  const view = render(<DevelopmentStart />);
  fireEvent.click(byId("start-development"));
  return view;
}

function enterGoal(value = goal) {
  fireEvent.change(byId("start-goal"), { target: { value } });
}

function startProject() {
  fireEvent.click(byId("start-new"));
  fireEvent.change(byId("project-new-name"), { target: { value: "  发布流程  " } });
  enterGoal();
  fireEvent.click(byId("project-new-create"));
}

beforeEach(() => {
  api.session.mockReturnValue({ status: "authenticated", session: account, identity });
  api.list.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.resetAllMocks();
});

describe("start development from home", () => {
  it("starts empty, keeps blank input disabled and defers all project requests", () => {
    open();
    expect(byId("start-personal")).toHaveAttribute("aria-pressed", "true");
    expect(byId("start-goal")).toHaveValue("");
    expect(byId("start-open-draft")).toBeDisabled();
    enterGoal("   ");
    expect(byId("start-open-draft")).toBeDisabled();
    expect(byId("start-billing")).toHaveAttribute("href", "/billing");
    expect(byId("start-billing")).toHaveAttribute("rel", "noopener noreferrer");
    expect(api.list).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
    expect(api.push).not.toHaveBeenCalled();
  });

  it("turns the selected example into a personal draft only after confirmation", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "设计原型" }));
    fireEvent.click(byId("start-example"));
    const example = "做一个小团队共用的发布看板";
    expect(byId("start-goal")).toHaveValue(example);
    expect(draft()).toBe("");
    fireEvent.click(byId("start-open-draft"));
    expect(api.push).toHaveBeenCalledWith("/chat");
    expect(draft()).toContain(example + "\n\n请设计");
    expect(draft({ ...personal, projectId: "p1" })).toBe("");
    expect(draft({ ...personal, userId: "bob" })).toBe("");
    expect(draft({ ...personal, orgId: "other" })).toBe("");
    expect(api.create).not.toHaveBeenCalled();
  });

  it("preserves both the occupied composer and the proposed goal", () => {
    expect(seedComposerDraft(personal, "旧草稿")).toBe(true);
    open();
    enterGoal();
    fireEvent.click(byId("start-open-draft"));
    expect(byId("start-conflict")).toHaveTextContent("原文已保留");
    expect(screen.getByRole("link", { name: "查看原草稿" })).toHaveAttribute("href", "/chat");
    expect(byId("start-goal")).toHaveValue(goal);
    expect(byId("start-open-draft")).toBeDisabled();
    expect(api.push).not.toHaveBeenCalled();
    expect(draft()).toBe("旧草稿");
  });

  it("copies the new draft on request before opening the original in the same tab", async () => {
    expect(seedComposerDraft(personal, "旧草稿")).toBe(true);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      open();
      enterGoal();
      fireEvent.click(byId("start-open-draft"));
      expect(writeText).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "复制新草稿" }));
      await screen.findByText("已复制");
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining(goal + "\n\n请先明确"));
      expect(draft()).toBe("旧草稿");
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("lets a user rename a replayed archived project without writing a draft into it", async () => {
    api.create
      .mockResolvedValueOnce({ id: "old", status: "archived" })
      .mockResolvedValueOnce({ id: "p1", status: "active" });
    open();
    startProject();
    expect(await screen.findByTestId("project-new-error")).toHaveTextContent("同名项目已归档");
    expect(api.push).not.toHaveBeenCalled();
    expect(draft({ ...personal, projectId: "old" })).toBe("");
    expect(byId("start-goal")).toHaveValue(goal);
    fireEvent.change(byId("project-new-name"), { target: { value: "发布流程 v2" } });
    fireEvent.click(byId("project-new-create"));
    await waitFor(() => expect(api.push).toHaveBeenCalledWith("/chat?projectId=p1"));
    expect(draft({ ...personal, projectId: "p1" })).toContain(goal);
  });

  it("creates only a named project and hands the goal to the matching project composer off URL", async () => {
    api.create.mockResolvedValue({ id: "new/1" });
    open();
    startProject();
    await waitFor(() => expect(api.push).toHaveBeenCalledWith("/chat?projectId=new%2F1"));
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledWith({
      orgId: "org",
      name: "发布流程",
      kind: "general",
      blueprintVersionId: null,
    });
    expect(api.push).toHaveBeenCalledTimes(1);
    expect(draft({ ...personal, projectId: "new/1" })).toContain(goal + "\n\n");
    expect(draft({ ...personal, projectId: "p1" })).toBe("");
    expect(draft()).toBe("");
  });

  it("keeps project creation available without a goal and opens the project itself", async () => {
    api.create.mockResolvedValue({ id: "p1" });
    open();
    fireEvent.click(byId("start-new"));
    expect(byId("project-new-create")).toBeDisabled();
    fireEvent.change(byId("project-new-name"), { target: { value: project.name } });
    fireEvent.click(byId("project-new-create"));
    await waitFor(() => expect(api.push).toHaveBeenCalledWith("/projects/p1?org=org"));
    expect(draft({ ...personal, projectId: "p1" })).toBe("");
  });

  it("does not repeat creation or replace a draft when the returned project already has one", async () => {
    const scope = { ...personal, projectId: "p1" };
    expect(seedComposerDraft(scope, "先前的项目草稿")).toBe(true);
    api.create.mockResolvedValue({ id: "p1" });
    api.list.mockResolvedValue([project]);
    open();
    startProject();
    expect(await screen.findByTestId("start-project-picker")).toHaveTextContent(project.name);
    expect(screen.queryByTestId("project-new-create")).toBeNull();
    expect(screen.getByRole("link", { name: "查看原草稿" })).toHaveAttribute("href", "/chat?projectId=p1");
    expect(byId("start-open-draft")).toBeDisabled();
    expect(byId("start-goal")).toHaveValue(goal);
    expect(draft(scope)).toBe("先前的项目草稿");
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.push).not.toHaveBeenCalled();
  });

  it("finds a seventh project in the full list and respects explicit membership and read-only restrictions", async () => {
    const other = { userId: "bob", displayName: "Bob", avatarArtifactId: null };
    const me = { userId: account.userId, displayName: "Alice", avatarArtifactId: null };
    const seventh = { ...project, id: "p7", name: "第七个项目", members: [other, me] };
    api.list.mockResolvedValue([
      project,
      { ...project, id: "w", name: "工作坊", kind: "workshop" },
      { ...project, id: "a", name: "课程", tags: [AIDT_PROJECT_TAG] },
      { ...project, id: "r", name: "只读", readOnlyReason: "org-disabled" },
      { ...project, id: "s", name: "已归档", status: "archived", readOnlyReason: "archived" },
      { ...project, id: "admin", name: "仅管理", members: [other] },
      seventh,
      { ...project, id: "empty", name: "无成员", members: [] },
    ]);
    open();
    enterGoal();
    fireEvent.click(byId("start-existing"));
    const picker = await screen.findByTestId("start-project-picker");
    expect(api.list).toHaveBeenCalledWith("org");
    expect(byId("start-open-draft")).toBeDisabled();
    fireEvent.keyDown(picker, { key: "Enter" });
    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((item) => item.textContent)).toEqual([project.name, seventh.name]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: seventh.name }));
    fireEvent.click(byId("start-open-draft"));
    expect(api.push).toHaveBeenCalledWith("/chat?projectId=p7");
    expect(draft({ ...personal, projectId: seventh.id })).toContain(goal);
    expect(draft({ ...personal, projectId: project.id })).toBe("");
    expect(draft()).toBe("");
    expect(api.create).not.toHaveBeenCalled();
  });

  it("keeps a failed full project list distinct from an empty list and allows retry", async () => {
    api.list.mockRejectedValueOnce(new Error("offline"));
    open();
    enterGoal();
    fireEvent.click(byId("start-existing"));
    expect(await screen.findByRole("alert")).toHaveTextContent("无法读取可用项目");
    expect(byId("start-open-draft")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText(/还没有可用的通用项目/)).toBeVisible();
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("start-project-picker")).toBeNull();
    expect(byId("start-open-draft")).toBeDisabled();
    expect(api.push).not.toHaveBeenCalled();
    expect(draft()).toBe("");
  });

  it("retains personal and existing destinations for compliance without suggesting creation", async () => {
    api.session.mockReturnValue({ session: account, identity: { ...identity, orgRole: "compliance" } });
    open();
    expect(byId("start-personal")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("start-new")).toBeNull();
    fireEvent.click(byId("start-existing"));
    expect(await screen.findByText(/还没有可用的通用项目/)).toBeVisible();
    expect(byId("development-dialog")).not.toHaveTextContent("新建项目");
    expect(byId("start-open-draft")).toBeDisabled();
    fireEvent.click(byId("start-personal"));
    enterGoal();
    fireEvent.click(byId("start-open-draft"));
    expect(api.push).toHaveBeenCalledWith("/chat");
    expect(draft()).toContain(goal);
    expect(api.create).not.toHaveBeenCalled();
  });

  it("limits a local guest to their own draft and guest project list", () => {
    const guest = { userId: "guest", currentOrgId: "guest-local-org", sessionToken: "guest-local-offline" };
    api.session.mockReturnValue({ session: guest, identity: { org: { id: guest.currentOrgId, kind: "local" } } });
    open();
    expect(screen.queryByTestId("start-billing")).toBeNull();
    expect(screen.queryByTestId("start-existing")).toBeNull();
    expect(screen.queryByTestId("start-new")).toBeNull();
    expect(screen.getByRole("link", { name: "查看全部项目" })).toHaveAttribute("href", "/projects?guest=1");
    enterGoal();
    fireEvent.click(byId("start-open-draft"));
    expect(api.push).toHaveBeenCalledWith("/chat");
    expect(draft({ ...personal, userId: guest.userId, orgId: guest.currentOrgId })).toContain(goal);
    expect(draft()).toBe("");
    expect(api.create).not.toHaveBeenCalled();
    expect(api.list).not.toHaveBeenCalled();
  });

  it("hides the entry until session and identity agree on the organization", () => {
    api.session.mockReturnValue({ session: null, identity: null });
    const view = render(<DevelopmentStart />);
    expect(screen.queryByTestId("start-development")).toBeNull();
    api.session.mockReturnValue({ session: { ...account, currentOrgId: "other" }, identity });
    view.rerender(<DevelopmentStart />);
    expect(screen.queryByTestId("start-development")).toBeNull();
  });

  it.each([
    { userId: "bob", orgId: "org" },
    { userId: "alice", orgId: "other" },
  ])("ignores a late creation result after switching to $userId in $orgId", async ({ userId, orgId }) => {
    let finish!: (value: { id: string }) => void;
    const pending = new Promise<{ id: string }>((resolve) => {
      finish = resolve;
    });
    api.create.mockReturnValue(pending);
    const view = open();
    startProject();
    expect(byId("project-new-create")).toBeDisabled();
    api.session.mockReturnValue({
      session: { ...account, userId, currentOrgId: orgId },
      identity: { ...identity, org: { ...identity.org, id: orgId } },
    });
    view.rerender(<DevelopmentStart />);
    expect(screen.queryByTestId("development-dialog")).toBeNull();
    await act(async () => {
      finish({ id: "late" });
      await pending;
    });
    expect(api.push).not.toHaveBeenCalled();
    expect(draft({ ...personal, projectId: "late" })).toBe("");
    expect(draft({ ...personal, userId, orgId, projectId: "late" })).toBe("");
    fireEvent.click(byId("start-development"));
    expect(byId("start-goal")).toHaveValue("");
  });
});
