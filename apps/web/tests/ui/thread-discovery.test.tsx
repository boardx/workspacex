import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readThreadDetails, readThreadFiles, useThreadDiscovery } from "@/components/chat/thread-discovery";
import { shortTime } from "@/components/chat/thread-list-shell";
import { displayThreadTitle } from "@/lib/thread-title-display";
import { observeChatPrivacy } from "@/lib/chat/history-privacy";
import { listMessages, listThreadArtifacts, listThreadAttachments, type ListPersonalThreadsOut } from "@/lib/live-chat";

vi.mock("@/lib/live-chat", () => ({
  listMessages: vi.fn(), listThreadArtifacts: vi.fn(), listThreadAttachments: vi.fn(), ATTACHMENT_MIME_ALLOWLIST: [],
}));

const legacy = "（用户已请求重试这次失败的任务，请重新执行。）";
const page = (text: string, id: string, nextCursor: string | null = null) => ({
  messages: [{
    id, text, authorKind: "human" as const, authorId: "user", agentId: null,
    agentRunId: "run", clientMessageId: null, replyToMessageId: null, createdAt: "2026-12-10T00:00:00Z",
  }],
  nextCursor,
});

describe("authorized conversation discovery", () => {
  it("drops completed hits when another view observes a revocation without any activity change", async () => {
    const read = vi.mocked(listMessages).mockReset();
    const bearer = "observed-session";
    observeChatPrivacy("t", bearer, 1);
    read.mockResolvedValueOnce({ ...page("internal", "revoked"), privacyEpoch: 1 })
      .mockResolvedValueOnce({ ...page("public", "visible"), privacyEpoch: 2 });
    const threads: ListPersonalThreadsOut = {
      groups: [{ label: "今天", cards: [{
        id: "t", title: "t", status: "done", subtitle: "", badges: [], pinned: false,
        artifactCount: 0, lastActivityAt: "2026-12-10T00:00:00Z", visibilityScope: "private",
      }] }], nextCursor: null, capabilities: [],
    };
    const { result } = renderHook(() => useThreadDiscovery({
      threads, bearer, local: false, project: null, query: "internal", body: true, filter: "all", current: "t",
    }));
    await waitFor(() => expect(result.current.groups[0]?.cards).toHaveLength(1));
    act(() => observeChatPrivacy("t", bearer, 2));
    expect(result.current.groups[0]?.cards).toHaveLength(0);
    await waitFor(() => expect(result.current.data.get("t")?.latest).toBe("public"));
    expect(result.current.groups[0]?.cards).toHaveLength(0);
  });

  it("discards all search excerpts if the privacy boundary changes between pages", async () => {
    const read = vi.mocked(listMessages).mockReset();
    read.mockResolvedValueOnce({ ...page("internal", "revoked", "next"), privacyEpoch: 0 })
      .mockResolvedValueOnce({ ...page("public", "visible"), privacyEpoch: 1 });
    const signal = new AbortController().signal;
    await expect(readThreadDetails("t", { bearer: "session", local: false }, signal, "internal"))
      .rejects.toThrow("对话可见范围已更新");
  });

  it("keeps completed hits and in-flight work across equivalent polling results", async () => {
    const read = vi.mocked(listMessages).mockReset();
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    read.mockImplementation(async id => {
      if (id !== "one") await delayed;
      return page("match", id);
    });
    const list = (stamp = "2026-12-10T00:00:00Z"): ListPersonalThreadsOut => ({
      groups: [{ label: "今天", cards: ["one", "two", "three", "four"].map(id => ({
        id, title: id, status: "done" as const, subtitle: "", badges: [], pinned: false,
        artifactCount: 0, lastActivityAt: stamp, visibilityScope: "private" as const,
      })) }], nextCursor: null, capabilities: [],
    });
    const { result, rerender } = renderHook((threads: ListPersonalThreadsOut) => useThreadDiscovery({
      threads, bearer: "session", local: false, project: null, query: "match", body: true, filter: "all", current: "one",
    }), { initialProps: list() });
    await waitFor(() => expect(result.current.data.size).toBe(1));
    expect(read).toHaveBeenCalledTimes(3);
    const signal = read.mock.calls[1]?.[1]?.signal;
    rerender(list());
    expect(signal?.aborted).toBe(false);
    expect(result.current.data.get("one")?.hits).toHaveLength(1);
    await act(async () => { release(); });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.groups[0]?.cards).toHaveLength(4);
    expect(read).toHaveBeenCalledTimes(4);
    rerender(list("2026-12-10T01:00:00Z"));
    expect(result.current.data.size).toBe(0);
    await waitFor(() => expect(result.current.data.size).toBe(4));
    expect(read).toHaveBeenCalledTimes(8);
  });

  it("keeps the first task through a legacy retry and searches across message pages", async () => {
    const read = vi.mocked(listMessages).mockReset();
    read.mockResolvedValueOnce(page("收集样本。另附图表", "m1", "other"))
      .mockResolvedValueOnce(page(legacy, "retry", "final"))
      .mockResolvedValueOnce(page("WX体验1229", "m3"));
    const signal = new AbortController().signal;
    const detail = await readThreadDetails("allowed", { bearer: "session", local: false }, signal, "ｗｘ体验");
    expect(detail.first).toBe("收集样本。");
    expect(detail.hits).toEqual([{ id: "m3", text: "WX体验1229" }]);
    expect(detail.latest).toBe("WX体验1229");
    expect(read).toHaveBeenLastCalledWith("allowed", { cursor: "final", limit: 100, signal }, "session");
    expect(displayThreadTitle(legacy)).toBeUndefined();
  });

  it("does not reuse a body result if the next session is denied access", async () => {
    const read = vi.mocked(listMessages).mockReset();
    read.mockResolvedValueOnce(page("internal", "m1")).mockRejectedValueOnce(new Error("NOT_VISIBLE"));
    const threads = {
      groups: [{ label: "今天", cards: [{
        id: "t", title: "t", status: "done", subtitle: "", badges: [], pinned: false,
        artifactCount: 0, lastActivityAt: "2026-12-10T00:00:00Z", visibilityScope: "private",
      }] }], nextCursor: null, capabilities: [],
    } as ListPersonalThreadsOut;
    const { result, rerender } = renderHook((bearer: string) => useThreadDiscovery({
      threads, bearer, local: false, project: null, query: "internal", body: true, filter: "all", current: "t",
    }), { initialProps: "session-A" });
    await waitFor(() => expect(result.current.groups[0]?.cards).toHaveLength(1));
    rerender("session-B");
    expect(result.current.groups[0]?.cards).toHaveLength(0);
    await waitFor(() => expect(result.current.incomplete).toBe(true));
    expect(result.current.groups[0]?.cards).toHaveLength(0);
  });

  it("counts accessible uploads and outputs by id, never by name, and uses verified types", async () => {
    const one = { id: "a", filename: "notes.txt", mime: "text/plain", messageId: "m", bytes: 2, createdAt: "2026-12-10T00:00:00Z" };
    const output = { artifactId: "o", title: "report.pdf", mode: "draft" as const, version: null,
      messageId: "m", pinnedBy: null, pinnedAt: null, hasSource: false };
    const uploads = vi.mocked(listThreadAttachments).mockReset();
    const outputs = vi.mocked(listThreadArtifacts).mockReset();
    uploads.mockResolvedValueOnce({ items: [one, one, { ...one, id: "b", mime: "image/jpeg" },
      { ...one, id: "c", messageId: "" }] });
    outputs.mockResolvedValueOnce({ items: [output, output] });
    const signal = new AbortController().signal;
    const card = { id: "t", artifactCount: 2 };
    const scope = { project: "p", bearer: "session-A", local: false };
    expect(await readThreadFiles(card, scope, signal)).toEqual({ count: 3, types: "TXT · JPG · PDF" });
    expect(uploads).toHaveBeenCalledWith("t", "p", "session-A");
    expect(outputs).toHaveBeenCalledWith("t", "p", "session-A");
    uploads.mockRejectedValueOnce(new Error("THREAD_NOT_VISIBLE"));
    await expect(readThreadFiles(card, { ...scope, bearer: "session-B" }, signal)).rejects.toThrow("THREAD_NOT_VISIBLE");
    expect(outputs).toHaveBeenCalledTimes(1);
    uploads.mockResolvedValueOnce({ items: [one] });
    expect(await readThreadFiles({ ...card, artifactCount: 0 }, scope, signal)).toEqual({ count: 1, types: "TXT" });
    expect(outputs).toHaveBeenCalledTimes(1);
  });

  it("uses local calendar days and preserves unparseable timestamps", () => {
    const today = new Date(2026, 11, 29, 13);
    expect(shortTime(new Date(2026, 11, 29, 9, 2).toISOString(), today)).toBe("09:02");
    expect(shortTime(new Date(2026, 11, 28, 9, 2).toISOString(), today)).toBe("12/28");
    expect(shortTime("unknown", today)).toBe("unknown");
  });
});
