import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Chat, useChatDraft } from "@/components/workspace-messaging/meeting/meeting-chat";

const api = vi.hoisted(() => ({ listRoomMessages: vi.fn(), sendRoomMessage: vi.fn() }));
vi.mock("@/lib/workspace-messaging/api", () => api);
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

function Panel({ open }: { open: boolean }) {
  const draft = useChatDraft("session", "room");
  return open ? <Chat selfId="self" roomName="测试" token="session" roomId="room" draft={draft} /> : null;
}

it("keeps the draft outside the panel, ignores IME and Shift+Enter and reuses the id on retry", async () => {
  api.listRoomMessages.mockResolvedValue({ items: [] });
  api.sendRoomMessage.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce({});
  const { rerender } = render(<Panel open />);
  const input = () => screen.getByLabelText("发送到 测试");
  fireEvent.change(input(), { target: { value: "早上好\n第二行" } });
  rerender(<Panel open={false} />);
  rerender(<Panel open />);
  expect(input()).toHaveValue("早上好\n第二行");
  fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
  fireEvent.keyDown(input(), { key: "Enter", shiftKey: true });
  expect(api.sendRoomMessage).not.toHaveBeenCalled();
  fireEvent.keyDown(input(), { key: "Enter" });
  fireEvent.keyDown(input(), { key: "Enter", repeat: true });
  fireEvent.click(await screen.findByLabelText("重新发送"));
  await waitFor(() => expect(input()).toHaveValue(""));
  expect(api.sendRoomMessage).toHaveBeenCalledTimes(2);
  expect(api.sendRoomMessage.mock.calls[1]?.[2]).toEqual(api.sendRoomMessage.mock.calls[0]?.[2]);
});

it("leaves scroll position alone while reading history and offers a jump to new messages", async () => {
  vi.useFakeTimers();
  const item = {
    authorUserId: "self",
    createdAt: "2026-12-29T15:42:00Z",
    messageId: "1",
    sequence: 1,
    text: "一条消息",
  };
  api.listRoomMessages
    .mockResolvedValueOnce({ items: [item] })
    .mockResolvedValue({ items: [item, { ...item, messageId: "2", sequence: 2, text: "新内容" }] });
  await act(async () => {
    render(<Panel open />);
  });
  expect(screen.getByText("我")).toBeVisible();
  expect(screen.getByText(/^\d+:\d+$/)).toHaveAttribute("datetime", item.createdAt);
  const box = screen.getByLabelText("会话消息");
  Object.defineProperty(box, "scrollHeight", { value: 900 });
  fireEvent.scroll(box, { target: { scrollTop: 140 } });
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(screen.getByText(/1 条新消息/)).toBeVisible();
  expect(box.scrollTop).toBe(140);
  fireEvent.click(screen.getByText(/回到底部/));
  expect(box.scrollTop).toBe(900);
});
