import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { AbstractAgent } from "@ag-ui/client";
import { useChatHistoryHydration } from "@/lib/chat-workbench/use-chat-history-hydration";

const read = vi.hoisted(() => vi.fn());
vi.mock("@/lib/copilotkit-v2-persisted-messages", () => ({
  readAllPersistedMessages: read,
  lastRespondingAgentId: () => null,
}));
vi.mock("@/lib/live-chat", () => ({ listThreadAttachments: async () => ({ items: [] }) }));

it("keeps the live question before its streamed answer when retrying failed history", async () => {
  const prior = { id: "prior", role: "user", content: "前一轮消息" };
  const question = { id: "client-q", role: "user", content: "下一步呢？" };
  const reply = { id: "stream-a", role: "assistant", content: "先核实场地。" };
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  read.mockRejectedValueOnce(new Error("503")).mockImplementationOnce(async () => {
    await pending;
    return {
      messages: [
        { ...prior, clientMessageId: null },
        { ...question, id: "stored-q", clientMessageId: question.id },
        { ...reply, id: "stored-a", clientMessageId: null },
      ],
      pendingRunId: null,
    };
  });
  const agent = { messages: [] as typeof question[], setMessages: vi.fn(), isRunning: false };
  const options = {
    agent: agent as unknown as AbstractAgent,
    initialChatThreadId: "thread", isRegisteredAgentReady: true, projectId: null,
    draftSession: { sessionToken: "test", userId: "viewer", currentOrgId: "org" },
    resolvedDuringThisSessionRef: { current: false }, restoreAgentRef: { current: undefined },
    registerHydrated: vi.fn(), hydrateActiveFiles: vi.fn(), hydrateRunTrace: vi.fn().mockResolvedValue([]),
    resetRunTrace: vi.fn(), setPendingRunId: vi.fn(), setError: vi.fn(), setUserMessageAttachments: vi.fn(),
  };
  const { result, rerender } = renderHook(
    (resolvePersisted: (id: string) => string | null) => useChatHistoryHydration({ ...options, resolvePersisted }),
    { initialProps: (_id: string): string | null => null },
  );
  await waitFor(() => expect(result.current.historyError).not.toBeNull());
  agent.messages.push(question, reply);
  act(() => result.current.retryHistory());
  // The final identity can arrive while the retried GET is still in flight.
  rerender((id: string) => id === reply.id ? "stored-a" : null);
  finish();
  await waitFor(() => expect(result.current.historyLoading).toBe(false));
  expect(result.current.historyError).toBeNull();
  expect(read).toHaveBeenCalledTimes(2);
  expect(agent.setMessages).toHaveBeenCalledWith([prior, question, reply]);
});
