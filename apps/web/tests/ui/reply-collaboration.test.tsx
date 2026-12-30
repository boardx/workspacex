import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhiteboardOperationRequest } from "@repo/contracts/whiteboard-operation";
import { ReplyCollaboration } from "@/components/chat/workbench/reply-collaboration";
import { I18nProvider } from "@/lib/i18n/provider";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { AIDT_PROJECT_TAG } from "@/lib/project-aidt";

const api = vi.hoisted(() => ({
  session: vi.fn(),
  projects: vi.fn(),
  create: vi.fn(),
  head: vi.fn(),
  write: vi.fn(),
  link: vi.fn(),
  channels: vi.fn(),
  direct: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: api.session }));
vi.mock("@/lib/live-projects", () => ({ listProjects: api.projects }));
vi.mock("@/lib/live-project-resources", () => ({ linkProjectResource: api.link }));
vi.mock("@/lib/live-whiteboard", () => ({ createBoard: api.create }));
vi.mock("@/lib/whiteboard-operation-client", () => ({ executeBoardOperation: api.write, readBoardHead: api.head }));
vi.mock("@/lib/workspace-messaging/api", () => ({
  listChannels: api.channels,
  listDirectRooms: api.direct,
  sendRoomMessage: api.send,
}));

const session = { userId: "alice", sessionToken: "cloud-token", currentOrgId: "org" };
const identity = { org: { id: "org", kind: "organization" }, orgRole: "consultant" };
const props = {
  bearer: session.sessionToken,
  threadId: "thread",
  messageId: "reply",
  projectId: null,
  text: "<think>hidden</think> Task one\nTask two [evidence:hidden]",
};
const board = { ownerId: session.userId, id: "ca03f52c-b0dd-4b6c-bdc4-e3cd4c380000", role: "owner", archived: false };
const project = { id: "p1", name: "发布流程", status: "active", kind: "general", readOnlyReason: null, tags: [] };
const channel = {
  roomId: "launch-1",
  kind: "public_channel",
  name: "发布组",
  slug: "launch",
  isMember: true,
  archived: false,
  memberCount: 5,
};
const byId = screen.getByTestId;
const click = (id: string) => fireEvent.click(byId("reply-handoff-" + id));
const change = (id: string, value: string) => fireEvent.change(byId("reply-handoff-" + id), { target: { value } });
const review = () => click("review");
const confirm = () => click("confirm");
const result = () => screen.findByTestId("reply-handoff-result");

async function open() {
  fireEvent.click(byId("reply-collaborate"));
  await screen.findByTestId("reply-handoff-text", {}, { timeout: 4000 });
}
async function menu() {
  const picker = await screen.findByTestId("reply-handoff-target");
  fireEvent.keyDown(picker, { key: "Enter" });
  return screen.findAllByRole("menuitemradio");
}

beforeEach(() => {
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, session.sessionToken);
  api.session.mockReturnValue({ session, identity, status: "authenticated" });
  api.create.mockResolvedValue(board);
  api.projects.mockResolvedValue([project]);
  api.link.mockImplementation(async (body) => ({ ...body, alreadyLinked: false }));
  api.head.mockResolvedValue({ epoch: 1, seq: 0, role: "owner" });
  api.write.mockImplementation(async (body) => ({ boardId: board.id, requestId: body.requestId }));
  api.channels.mockResolvedValue({ items: [channel] });
  api.direct.mockResolvedValue({ items: [{ roomId: "dm", peer: { userId: "bob", displayName: "Bob" } }] });
  api.send.mockImplementation(async (_token, roomId, body) => ({ ...body, roomId, authorUserId: session.userId }));
});

afterEach(() => {
  cleanup();
  window.localStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
  vi.resetAllMocks();
});

describe("reply collaboration", () => {
  it("hides the cloud handoff for empty, guest, local and mismatched accounts", () => {
    const view = render(<ReplyCollaboration {...props} text="<think>hidden</think> [evidence:internal]" />);
    expect(screen.queryByTestId("reply-collaborate")).toBeNull();
    for (const bearer of ["guest-local-offline", "local-123", "preview-token"]) {
      api.session.mockReturnValue({ session: { ...session, sessionToken: bearer }, identity, status: "authenticated" });
      view.rerender(<ReplyCollaboration {...props} bearer={bearer} />);
      expect(screen.queryByTestId("reply-collaborate")).toBeNull();
    }
    api.session.mockReturnValue({ session: { ...session, currentOrgId: "other" }, identity, status: "authenticated" });
    view.rerender(<ReplyCollaboration {...props} />);
    expect(screen.queryByTestId("reply-collaborate")).toBeNull();
    api.session.mockReturnValue(null);
    view.rerender(<ReplyCollaboration {...props} />);
    expect(screen.queryByTestId("reply-collaborate")).toBeNull();
  });

  it("imports only reviewed edits as real editable notes and never shares a standalone board", async () => {
    render(<ReplyCollaboration {...props} />);
    await open();
    expect(byId("reply-handoff-text")).toHaveValue("Task one\nTask two");
    expect(api.projects).not.toHaveBeenCalled();
    expect(api.channels).not.toHaveBeenCalled();
    change("title", "  My release  ");
    change("text", "  edited \n\nplan  ");
    review();
    expect(byId("reply-handoff-preview").textContent).toBe("edited\nplan");
    expect(api.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "返回编辑" }));
    change("text", "reviewed\nplan");
    review();
    confirm();
    await result();
    expect(api.create).toHaveBeenCalledWith({ name: "My release", requestId: expect.any(String) });
    const input = WhiteboardOperationRequest.parse(api.write.mock.calls[0]![0]);
    expect(input.actor).toMatchObject({ kind: "human", actorId: session.userId, orgId: identity.org.id });
    expect(input.commands).toMatchObject([
      { type: "create", object: { kind: "sticky", text: "reviewed" } },
      { type: "create", object: { kind: "sticky", text: "plan" } },
    ]);
    expect(api.link).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "打开白板" })).toHaveAttribute("href", "/studio/board/" + board.id);
  });

  it("requires a writable general project and links the populated board, with a retry only for the failed link", async () => {
    api.projects.mockResolvedValue([
      project,
      { ...project, id: "p2", status: "archived" },
      { ...project, id: "p3", readOnlyReason: "blocked" },
      { ...project, id: "p4", members: [{ userId: "eve" }] },
      { ...project, id: "p5", tags: [AIDT_PROJECT_TAG] },
    ]);
    api.link.mockRejectedValueOnce(new Error("temporary"));
    render(<ReplyCollaboration {...props} />);
    await open();
    click("project");
    const options = await menu();
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent(project.name);
    fireEvent.click(options[0]!);
    review();
    expect(screen.getByText(/作为项目证据/)).toBeInTheDocument();
    expect(api.link).not.toHaveBeenCalled();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("便签已保存");
    expect(screen.getByRole("link", { name: "打开白板" })).toHaveAttribute("href", "/studio/board/" + board.id);
    confirm();
    await result();
    expect(api.link).toHaveBeenCalledTimes(2);
    expect(api.link).toHaveBeenLastCalledWith({ projectId: project.id, resourceId: board.id, kind: "whiteboard" });
    expect(api.write).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "打开白板" })).toHaveAttribute(
      "href",
      `/studio/board/${board.id}?projectId=p1`,
    );
  });

  it("rejects a changed project before linking without hiding the existing board", async () => {
    api.projects.mockResolvedValueOnce([project]).mockResolvedValue([]);
    render(<ReplyCollaboration {...props} projectId="p1" />);
    await open();
    click("project");
    expect(await screen.findByTestId("reply-handoff-target")).toHaveTextContent(project.name);
    review();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("项目关联未确认");
    expect(api.link).not.toHaveBeenCalled();
    expect(api.write).toHaveBeenCalledTimes(1);
  });

  it("retries uncertain create and write responses with the original keys and payload", async () => {
    api.create.mockRejectedValueOnce(new Error("timeout"));
    api.write.mockRejectedValueOnce(new Error("timeout"));
    render(<ReplyCollaboration {...props} />);
    await open();
    review();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("创建结果未确认");
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("便签写入未确认");
    expect(api.create.mock.calls[0]).toEqual(api.create.mock.calls[1]);
    fireEvent.click(screen.getByRole("button", { name: "返回编辑" }));
    review();
    confirm();
    await result();
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.head).toHaveBeenCalledTimes(1);
    expect(api.write.mock.calls[0]).toEqual(api.write.mock.calls[1]);
  });

  it("requires an explicit, eligible recipient and reviewed plain text before sending once", async () => {
    api.channels.mockResolvedValue({
      items: [
        channel,
        { ...channel, roomId: "archived", archived: true },
        { ...channel, roomId: "other", isMember: false },
      ],
    });
    api.send.mockRejectedValueOnce(new Error("timeout"));
    render(<ReplyCollaboration {...props} />);
    await open();
    click("team");
    const options = await menu();
    expect(options).toHaveLength(2);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /发布组/ }));
    change("text", "  For review  ");
    review();
    expect(byId("reply-handoff-preview")).toHaveTextContent("For review");
    expect(screen.getByText(/公开频道中的消息/)).toBeInTheDocument();
    expect(screen.getByText(/发布组/)).toBeInTheDocument();
    expect(api.send).not.toHaveBeenCalled();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("发送结果未确认");
    confirm();
    await result();
    expect(api.send.mock.calls[0]).toEqual(api.send.mock.calls[1]);
    expect(api.send).toHaveBeenLastCalledWith(session.sessionToken, channel.roomId, {
      text: "For review",
      clientMessageId: expect.any(String),
    });
    expect(api.create).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "打开会话" })).toHaveAttribute("href", "/workspace/messages?room=launch-1");
  });

  it("distinguishes colleagues with identical names when selecting and reviewing", async () => {
    api.direct.mockResolvedValue({
      items: ["alex-sales", "alex-design"].map((userId) => ({
        roomId: "room-" + userId,
        peer: { userId, displayName: "Alex" },
      })),
    });
    render(<ReplyCollaboration {...props} />);
    await open();
    click("team");
    await menu();
    expect(screen.getByRole("menuitemradio", { name: /Alex · alex-sales/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Alex · alex-design/ }));
    review();
    expect(screen.getByText(/Alex · alex-design/)).toBeInTheDocument();
    confirm();
    await result();
    expect(api.send).toHaveBeenCalledWith(session.sessionToken, "room-alex-design", expect.anything());
  });

  it("does not publish a private draft if the channel becomes public during review", async () => {
    api.channels.mockResolvedValueOnce({ items: [{ ...channel, kind: "private_channel" }] });
    render(<ReplyCollaboration {...props} />);
    await open();
    click("team");
    await menu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /私密 · 发布组/ }));
    review();
    confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent("频道可见范围");
    expect(api.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "返回编辑" }));
    expect(await screen.findByTestId("reply-handoff-target")).toHaveTextContent("公开 · 发布组");
    review();
    confirm();
    await result();
    expect(api.send).toHaveBeenCalledTimes(1);
  });

  it("guards per-note length and the number of notes without creating a partial board", async () => {
    render(<ReplyCollaboration {...props} />);
    await open();
    change("text", "a".repeat(20001));
    expect(byId("reply-handoff-review")).toBeDisabled();
    change("text", "a".repeat(20000));
    expect(byId("reply-handoff-review")).toBeEnabled();
    change("text", "item\n".repeat(101));
    expect(byId("reply-handoff-review")).toBeDisabled();
    change("text", "item\n".repeat(100));
    review();
    confirm();
    await result();
    const input = WhiteboardOperationRequest.parse(api.write.mock.calls[0]![0]);
    expect(input.commands).toHaveLength(100);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("supports English direct messages and never clips oversized input", async () => {
    render(
      <I18nProvider initialLocale="en">
        <ReplyCollaboration {...props} />
      </I18nProvider>,
    );
    await open();
    change("text", "item\n".repeat(101));
    expect(byId("reply-handoff-review")).toBeDisabled();
    click("team");
    await menu();
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Direct · Bob/ }));
    change("text", "x".repeat(10001));
    expect(byId("reply-handoff-review")).toBeDisabled();
    change("text", "Hi Bob");
    review();
    expect(screen.getByRole("button", { name: "Send message" })).toBeInTheDocument();
    confirm();
    await result();
    expect(api.send).toHaveBeenCalledWith(session.sessionToken, "dm", {
      text: "Hi Bob",
      clientMessageId: expect.any(String),
    });
  });

  it("discards the draft and aborts further writes across thread or project switches", async () => {
    let complete!: (value: typeof board) => void;
    api.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const view = render(<ReplyCollaboration {...props} />);
    await open();
    change("text", "Private edits");
    review();
    confirm();
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
    view.rerender(<ReplyCollaboration {...props} projectId="new-project" />);
    await act(async () => complete(board));
    expect(api.head).not.toHaveBeenCalled();
    expect(api.write).not.toHaveBeenCalled();
    await open();
    expect(byId("reply-handoff-text")).toHaveValue("Task one\nTask two");
  });

  it("stops before import if the stored bearer changes while waiting for the board", async () => {
    api.head.mockImplementation(async () => {
      window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "another-user");
      return { role: "owner", epoch: 1, seq: 0 };
    });
    render(<ReplyCollaboration {...props} />);
    await open();
    review();
    confirm();
    await screen.findByRole("alert");
    expect(api.write).not.toHaveBeenCalled();
  });
});
