import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GrowthProjectRoom } from "@/components/project/growth/growth-project-room";
import type { UseAsrDraftOptions } from "@/lib/use-asr-draft";

const fixture = vi.hoisted(() => ({
  createThread: vi.fn(async () => ({ threadId: "thread-demo" })),
  createMessage: vi.fn(async () => ({})),
  start: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
  status: "idle",
  transcript: (_value: string) => {},
}));

vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({ session: { sessionToken: "browser-test", userId: "facilitator", currentOrgId: "org-demo" } }),
}));
vi.mock("@/lib/agent-directory", () => ({
  listAgentDirectory: async () => [{ agentId: "researcher", name: "林澈", roleLabel: "增长研究员", readiness: "ready" }],
  agentDisplayName: ({ name }: { name: string }) => name,
}));
vi.mock("@/lib/live-chat", () => ({
  ATTACHMENT_MIME_ALLOWLIST: ["text/plain"],
  listThreads: async () => ({ groups: [], capabilities: ["thread.mutate"] }),
  createThread: fixture.createThread,
  createMessage: fixture.createMessage,
}));
vi.mock("@/lib/use-asr-draft", () => ({
  useAsrDraft: (options: UseAsrDraftOptions) => {
    fixture.transcript = options.onTranscript;
    return {
      status: fixture.status,
      connecting: false,
      stopping: false,
      listening: fixture.status === "listening",
      elapsedSeconds: 3,
      error: fixture.status === "error" ? "语音连接中断" : null,
      start: fixture.start,
      stop: fixture.stop,
      cancel: fixture.cancel,
    };
  },
}));

const room = () => <GrowthProjectRoom projectId="project-demo" step="experiment" locale="zh-CN" readOnly={false} />;

describe("growth room voice handoff", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.status = "idle";
  });

  it("keeps dictation private until the team assignment is confirmed", async () => {
    const view = render(room());
    await screen.findByRole("option", { name: "林澈 · 增长研究员" });
    fireEvent.change(screen.getByTestId("growth-room-agent"), { target: { value: "researcher" } });
    const composer = screen.getByRole("textbox", { name: "交代一件事" });
    const send = screen.getByRole("button", { name: "交给数字人 · 项目内共享" });
    fireEvent.click(screen.getByRole("button", { name: "语音交代" }));
    expect(fixture.start).toHaveBeenCalledOnce();

    fixture.status = "listening";
    view.rerender(room());
    act(() => fixture.transcript("验证首响改善是否影响复购"));
    expect(composer).toHaveValue("验证首响改善是否影响复购");
    expect(send).toBeDisabled();
    expect(fixture.createMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /结束录音/ }));
    expect(fixture.stop).toHaveBeenCalledOnce();

    fixture.status = "idle";
    view.rerender(room());
    fireEvent.change(composer, { target: { value: "用真实回访数据验证首响改善是否影响复购" } });
    fireEvent.click(send);
    await screen.findByRole("link", { name: "已共享 · 打开对话" });
    expect(fixture.createThread).toHaveBeenCalledWith(expect.objectContaining({ projectId: "project-demo", visibilityScope: "plenary" }), "browser-test");
    expect(fixture.createMessage).toHaveBeenCalledWith("thread-demo", expect.objectContaining({
      text: expect.stringContaining("用真实回访数据验证首响改善是否影响复购"),
      agentId: "researcher",
    }), "browser-test");
  });

  it("keeps the transcribed draft editable after a connection error", async () => {
    const view = render(room());
    const composer = await screen.findByRole("textbox", { name: "交代一件事" });
    act(() => fixture.transcript("保留已经识别的部分"));
    fixture.status = "error";
    view.rerender(room());
    expect(screen.getByRole("alert")).toHaveTextContent("语音连接中断");
    fireEvent.click(screen.getByRole("button", { name: "继续用文字" }));
    await waitFor(() => expect(composer).toHaveFocus());
    expect(composer).toHaveValue("保留已经识别的部分");
    expect(fixture.createMessage).not.toHaveBeenCalled();
  });
});
