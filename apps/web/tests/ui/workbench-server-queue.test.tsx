import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AbstractAgent } from "@ag-ui/client";
import { useRunningReply } from "@/lib/chat-workbench/use-running-reply";
import { useThreadMessageQueue } from "@/lib/chat-workbench/use-thread-message-queue";
import { ApiError } from "@/lib/api-client";
const request = vi.hoisted(() => vi.fn());
// #3317：`describeQueueFailure` 要用真实的 `ApiError` 做 instanceof 判别，所以这里改成部分 mock。
vi.mock("@/lib/api-client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/api-client")>()), apiRequest: request }));
const id = "11111111-1111-4111-8111-111111111111";
const item = { id, clientRequestId: id, text: "next", agentId: "agent", status: "pending", runId: null, createdAt: "now", error: null };
afterEach(() => { request.mockReset(); vi.useRealTimers(); });
describe("server queue transport", () => {
  it("stops polling an unsupported local route without disabling cloud queues after changing session", async () => {
    vi.useFakeTimers();
    request.mockRejectedValue(new ApiError(404, "LOCAL_API_ROUTE_NOT_FOUND", { traceId: "local-core" }));
    const { result, rerender } = renderHook(({ token }) => useThreadMessageQueue("a", null, token),
      { initialProps: { token: "local" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(result.current.error).toBeNull();
    expect(result.current.localOnly).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    request.mockResolvedValue({ items: [item] });
    rerender({ token: "cloud" });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.localOnly).toBe(false);
    expect(result.current.items).toEqual([item]);
  });
  it("does not treat other 404 responses as a local queue", async () => {
    request.mockRejectedValue(new ApiError(404, "THREAD_NOT_FOUND", {}));
    const { result } = renderHook(() => useThreadMessageQueue("a", null, "cloud"));
    await waitFor(() => expect(result.current.error).toContain("THREAD_NOT_FOUND"));
    expect(result.current.localOnly).toBe(false);
  });
  it("keeps the draft for local delivery when enqueue discovers the missing route before the first poll", async () => {
    vi.useFakeTimers();
    request.mockReturnValueOnce(new Promise(() => {}))
      .mockRejectedValue(new ApiError(404, "LOCAL_API_ROUTE_NOT_FOUND", {}));
    const send = vi.fn().mockResolvedValue(true);
    const { result, rerender } = renderHook(({ ready }) => {
      const server = useThreadMessageQueue("a", null, "local");
      const reply = useRunningReply({
        agent: {} as AbstractAgent, threadId: "a", sessionToken: "local", draftScope: "local-race",
        run: { runId: null, status: null }, inputDraft: "next", enqueue: server.enqueue,
        localQueue: server.localOnly ? { ready, send } : undefined, clearDraft: vi.fn(), setError: vi.fn(),
      });
      return { server, reply };
    }, { initialProps: { ready: false } });
    await act(() => result.current.reply.sendWhileRunning({ forceQueue: true }));
    expect(result.current.server.localOnly).toBe(true);
    expect(result.current.server.error).toBeNull();
    expect(result.current.server.items).toEqual([]);
    expect(result.current.reply.queuedReplies.map((item) => item.text)).toEqual(["next"]);
    expect(result.current.reply.queuedFailed).toBe(false);
    expect(send).not.toHaveBeenCalled();
    rerender({ ready: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(request).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith("next", request.mock.calls[1]![1].body.clientRequestId);
    expect(result.current.reply.queuedReplies).toEqual([]);
  });
  it("only acknowledges after persistence and recovers accepted items after remount", async () => {
    request.mockResolvedValue({ items: [] });
    const first = renderHook(() => useThreadMessageQueue("thread", null, "token"));
    await waitFor(() => expect(request).toHaveBeenCalled());
    request.mockResolvedValue(item);
    await act(async () => { expect(await first.result.current.enqueue("next", { clientMessageId: id })).toBe(true); });
    expect(request).toHaveBeenLastCalledWith("/chat/threads/thread/queued-messages", expect.objectContaining({ method: "POST", body: { clientRequestId: id, text: "next", agentId: null } }));
    expect(first.result.current.items).toEqual([item]);
    first.unmount();
    request.mockResolvedValue({ items: [item] });
    const recovered = renderHook(() => useThreadMessageQueue("thread", null, "token"));
    await waitFor(() => expect(recovered.result.current.items).toEqual([item]));
    request.mockResolvedValue({ ...item, status: "cancelled" });
    await act(() => recovered.result.current.cancel(id));
    expect(recovered.result.current.items[0]?.status).toBe("cancelled");
  });
  it("keeps acceptance failures negative and never leaks the previous thread queue", async () => {
    request.mockResolvedValue({ items: [item] });
    const { result, rerender } = renderHook(({ threadId }) => useThreadMessageQueue(threadId, "agent", "token"), { initialProps: { threadId: "a" } });
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    request.mockRejectedValue(new Error("network"));
    await act(async () => { expect(await result.current.enqueue("next", { clientMessageId: id })).toBe(false); });
    request.mockResolvedValue({ items: [] });
    rerender({ threadId: "b" });
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeNull();
  });
  it("edits a pending item in place and surfaces a conflict without dropping the queue", async () => {
    request.mockResolvedValue({ items: [item] });
    const { result } = renderHook(() => useThreadMessageQueue("thread", "agent", "token"));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    request.mockResolvedValue({ ...item, text: "edited" });
    await act(async () => { expect(await result.current.edit(id, "edited")).toBe(true); });
    expect(request).toHaveBeenLastCalledWith(`/chat/threads/thread/queued-messages/${id}`, expect.objectContaining({ method: "PATCH", body: { text: "edited" } }));
    expect(result.current.items[0]?.text).toBe("edited");
    request.mockRejectedValue(new Error("queue_item_conflict"));
    await act(async () => { expect(await result.current.edit(id, "too late")).toBe(false); });
    expect(result.current.items[0]?.text).toBe("edited");
    // #3317：错误出口接了文案层后，这里不再是开发者字符串直出——判据改成「说清哪一步 + 原因可见」。
    expect(result.current.error).toContain("修改这条待发送消息失败");
    expect(result.current.error).toContain("queue_item_conflict");
  });
  it("clears an old read error after the authoritative poll recovers", async () => {
    vi.useFakeTimers();
    request.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useThreadMessageQueue("thread", null, "token"));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(result.current.error).toContain("读取待发送消息列表失败");
    expect(result.current.error).toContain("offline");
    request.mockResolvedValue({ items: [] });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.error).toBeNull();
  });

});
