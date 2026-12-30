import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const css = vi.hoisted(() => require.resolve("@copilotkit/react-core/v2/styles.css"));
vi.mock(css, () => ({}));
vi.mock("@/components/chat/knowledge/turn-memory-line", () => ({ TurnMemoryLine: () => null }));
vi.mock("@/components/session/session-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/session/session-provider")>()),
  useOptionalSession: () => ({
    status: "authenticated",
    identity: { org: { id: "org", kind: "organization" }, orgRole: "consultant" },
    session: { currentOrgId: "org", userId: "alice", sessionToken: "cloud-token" },
  }),
}));

import { CopilotKit } from "@copilotkit/react-core/v2";
import { V2AssistantMessage, ArtifactLandingCtx } from "@/components/chat/copilotkit-v2-assistant-message";
import { CopilotKitV2MessageActionsProvider } from "@/components/chat/copilotkit-v2-message-actions";
import { LiveMessagesContext } from "@/lib/chat-workbench/tool-preamble";

const message = { id: "view-1", role: "assistant" as const, content: "Plan the launch" };
const next = { id: "user-2", role: "user" as const, content: "Another task" };

function Reply({ persisted, latest }: { persisted: boolean; latest: boolean }) {
  const identity = { resolve: () => null, resolvePersisted: () => (persisted ? "cm-1" : null) };
  return (
    <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
      <CopilotKitV2MessageActionsProvider value={{ identity, agentId: null, agentLabel: null, landing: null }}>
        <ArtifactLandingCtx.Provider value={{ threadId: "thread", bearer: "cloud-token" }}>
          <LiveMessagesContext.Provider value={latest ? [message] : [message, next]}>
            <V2AssistantMessage message={message} messages={[message]} isRunning />
          </LiveMessagesContext.Provider>
        </ArtifactLandingCtx.Provider>
      </CopilotKitV2MessageActionsProvider>
    </CopilotKit>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("offers the saved, visible latest reply even before RUN_FINISHED; another turn closes the draft", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        version: "0.3.28",
        agents: { default: { description: "Chat agent" } },
        timestamp: "test",
        announcement: "test",
      }),
    ),
  );
  const view = render(<Reply persisted={false} latest />);
  expect(screen.queryByTestId("reply-collaborate")).toBeNull();
  view.rerender(<Reply persisted latest />);
  fireEvent.click(screen.getByTestId("reply-collaborate"));
  expect(await screen.findByTestId("reply-handoff-text", {}, { timeout: 4000 })).toHaveValue(message.content);
  view.rerender(<Reply persisted latest={false} />);
  expect(screen.queryByTestId("reply-collaborate")).toBeNull();
  expect(screen.queryByTestId("reply-handoff-text")).toBeNull();
});
