import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const copilotkitV2CssPath = vi.hoisted(() => require.resolve("@copilotkit/react-core/v2/styles.css"));
vi.mock(copilotkitV2CssPath, () => ({}));

const {
  startSession,
  listMessages,
  getAgentRun,
  createPersonalThread,
  listCapabilities,
} = vi.hoisted(() => ({
  startSession: vi.fn(async () => undefined),
  listMessages: vi.fn(async () => ({ messages: [], nextCursor: null })),
  getAgentRun: vi.fn(),
  createPersonalThread: vi.fn(async () => ({ threadId: "thr-pb06", version: 1 })),
  listCapabilities: vi.fn(async () => ({ items: [] })),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/chat",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/session/session-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/session/session-provider")>()),
  useSession: () => ({
    status: "anonymous",
    startSession,
    session: {
      sessionToken: "tok-pb06",
      userId: "u-pb06",
      orgIds: ["org-workspace"],
      currentOrgId: "org-workspace",
      expiresAt: "2099-01-01T00:00:00.000Z",
    },
  }),
}));

vi.mock("@/lib/live-chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-chat")>()),
  listMessages,
  createPersonalThread,
}));

vi.mock("@/lib/live-capabilities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-capabilities")>()),
  listCapabilities,
}));

vi.mock("@/lib/agent-run", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/agent-run")>()),
  getAgentRun,
}));

vi.mock("@/lib/use-asr-draft", () => ({
  appendTranscript: (base: string, addition: string) => (addition === "" ? base : base === "" ? addition : `${base} ${addition}`),
  useAsrDraft: () => ({
    status: "idle",
    listening: false,
    connecting: false,
    stopping: false,
    error: null,
    start: vi.fn(),
    stop: vi.fn(),
    cancel: vi.fn(),
    elapsedSeconds: 0,
    level: 0,
    baseText: "",
    committedText: "",
    partialText: "",
  }),
}));

vi.mock("@/lib/use-audio-input-devices", () => ({
  useAudioInputDevices: () => ({ devices: [], selectedDeviceId: null, select: vi.fn() }),
}));

vi.mock("@/components/chat/chat-skill-mount-panel", () => ({
  ChatSkillMountPanel: () => null,
}));

import { CopilotKit, useCopilotKit } from "@copilotkit/react-core/v2";
import { LocalSessionHandoff } from "@/components/entry/local-session-handoff";
import { PlanFailureRecovery } from "@/components/plan-control/plan-failure-recovery";
import { EditionProvider } from "@/lib/edition";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { CopilotKitV2AgentSelectionProvider } from "@/lib/copilotkit-v2-agent-selection";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";

class SilentWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readyState = 1;
  constructor(readonly url: string, readonly protocols?: string[]) {
    super();
  }
  send(): void {}
  close(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
}

type ErrorBus = {
  emitError(params: { error: Error; code: string; context?: Record<string, unknown> }): Promise<void>;
};
type AgentLike = { subscribers: Array<{ onCustomEvent?: (params: { event: unknown }) => void }> };

let errorBus: ErrorBus | null = null;
let agents: Readonly<Record<string, AgentLike>> = {};

function CoreProbe(): null {
  const { copilotkit } = useCopilotKit();
  React.useEffect(() => {
    errorBus = copilotkit as unknown as ErrorBus;
    agents = (copilotkit as unknown as { agents: Readonly<Record<string, AgentLike>> }).agents;
  });
  return null;
}

describe("PB06 desktop IPC session handoff and missing-model chat guidance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    errorBus = null;
    agents = {};
    vi.stubGlobal("WebSocket", SilentWebSocket);
    window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "tok-pb06");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("consumes one-shot local session from workspaceXDesktop IPC in local edition", async () => {
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...window.location,
        hash: "",
        pathname: "/login",
        search: "",
        assign,
      },
    });
    const payload = {
      sessionToken: "sess-desktop-1",
      userId: "u-local",
      orgs: ["org-workspace", "org-local-u"],
      expiresAt: "2099-01-01T00:00:00.000Z",
    };
    const consumeLocalSession = vi.fn(async () => payload);
    vi.stubGlobal("workspaceXDesktop", { consumeLocalSession });

    render(
      <EditionProvider edition="local">
        <LocalSessionHandoff next="/brain" />
      </EditionProvider>,
    );

    await waitFor(() => expect(consumeLocalSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(startSession).toHaveBeenCalledWith(payload));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/brain"));
  });

  it("renders human-readable offline model import guidance and one-click openLocalModels button on chat model failure", async () => {
    const openLocalModels = vi.fn(async () => true);
    vi.stubGlobal("workspaceXDesktop", { openLocalModels });
    getAgentRun.mockResolvedValue({
      runId: "run-missing-model",
      threadId: "thr-pb06",
      status: "failed",
      error: "MODEL_CALL_FAILED",
      failureReason: "provider_rejected",
      resultMessageId: null,
    });

    render(
      <EditionProvider edition="local">
        <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
          <CopilotKitV2AgentSelectionProvider>
            <CoreProbe />
            <CopilotKitV2Panel chatThreadId="thr-pb06" archived={false} canGeneratePersona={false} />
          </CopilotKitV2AgentSelectionProvider>
        </CopilotKit>
      </EditionProvider>,
    );

    await waitFor(() => expect(errorBus).not.toBeNull());
    await waitFor(() => expect(Object.keys(agents).length).toBeGreaterThan(0));

    for (const agent of Object.values(agents)) {
      for (const subscriber of agent.subscribers ?? []) {
        subscriber.onCustomEvent?.({
          event: {
            name: "execution_event",
            value: {
              runId: "run-missing-model",
              seq: 0,
              kind: "status",
              status: "running",
              emittedAt: "2026-12-30T10:00:00.000Z",
            },
          },
        });
      }
    }

    await screen.findByTestId("copilotkit-v2-running-indicator");
    await errorBus!.emitError({
      error: new Error("MODEL_CALL_FAILED"),
      code: "agent_run_error_event",
      context: {
        source: "onRunErrorEvent",
        runtimeErrorCode: "MODEL_CALL_FAILED",
        event: { type: "RUN_ERROR", message: "MODEL_CALL_FAILED", code: "MODEL_CALL_FAILED" },
      },
    });

    const banner = await screen.findByTestId("copilotkit-v2-error");
    await waitFor(() => expect(banner.textContent).toContain("导入离线模型包"));

    const openBtn = await screen.findByTestId("copilotkit-v2-open-local-models");
    fireEvent.click(openBtn);
    expect(openLocalModels).toHaveBeenCalledTimes(1);
  });

  it("renders one-click openLocalModels button inside PlanFailureRecovery card when local model run fails", async () => {
    const onOpenLocalModels = vi.fn();
    render(
      <PlanFailureRecovery
        inline
        reason="模型这次没能返回可用结果。下一步：若尚未安装或未启用本机聊天模型，请打开「本机模型管理」导入离线模型包后重试。"
        onRetryStep={vi.fn()}
        onEditInput={vi.fn()}
        onOpenLocalModels={onOpenLocalModels}
      />,
    );

    const openBtn = await screen.findByTestId("copilotkit-v2-open-local-models");
    expect(openBtn.textContent).toContain("打开本机模型管理 / 导入离线模型包");
    fireEvent.click(openBtn);
    expect(onOpenLocalModels).toHaveBeenCalledTimes(1);
  });

  it("auto-signs into 我的本地工作区 via workspacex-core v0.3.59 /_core/mode strict_offline handoff", async () => {
    const assign = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...window.location,
        hash: "",
        pathname: "/login",
        search: "",
        assign,
      },
    });
    const loginPayload = {
      sessionToken: "wsx-offline-v0359-1",
      userId: "guest-local-user",
      orgs: ["org-local-workspace"],
      expiresAt: "2099-01-01T00:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/_core/mode") {
        return new Response(JSON.stringify({ ok: true, strict_offline: true, cloud_region_selectable: false }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "/api/auth/login") {
        return new Response(JSON.stringify(loginPayload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <EditionProvider edition="local">
        <LocalSessionHandoff next="/brain" />
      </EditionProvider>,
    );

    await waitFor(() => expect(startSession).toHaveBeenCalledWith(loginPayload));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/brain"));
  });

  it("opens Tauri v0.3.59 top-bar local-model-manager-btn from copilotkit-v2-open-local-models without Electron IPC", async () => {
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    const topBarBtn = document.createElement("button");
    topBarBtn.setAttribute("data-testid", "local-model-manager-btn");
    const onTopBarClick = vi.fn();
    topBarBtn.addEventListener("click", onTopBarClick);
    document.body.appendChild(topBarBtn);

    try {
      getAgentRun.mockResolvedValue({
        runId: "run-tauri-missing",
        threadId: "thr-pb06",
        status: "failed",
        error: "LOCAL_CHAT_MODEL_UNAVAILABLE",
        failureReason: "provider_rejected",
        resultMessageId: null,
      });

      render(
        <EditionProvider edition="local">
          <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
            <CopilotKitV2AgentSelectionProvider>
              <CoreProbe />
              <CopilotKitV2Panel chatThreadId="thr-pb06" archived={false} canGeneratePersona={false} />
            </CopilotKitV2AgentSelectionProvider>
          </CopilotKit>
        </EditionProvider>,
      );

      await waitFor(() => expect(errorBus).not.toBeNull());
      await errorBus!.emitError({
        error: new Error("LOCAL_CHAT_MODEL_UNAVAILABLE"),
        code: "agent_run_error_event",
        context: {
          source: "onRunErrorEvent",
          runtimeErrorCode: "LOCAL_CHAT_MODEL_UNAVAILABLE",
          event: { type: "RUN_ERROR", message: "LOCAL_CHAT_MODEL_UNAVAILABLE", code: "LOCAL_CHAT_MODEL_UNAVAILABLE" },
        },
      });

      const openBtn = await screen.findByTestId("copilotkit-v2-open-local-models");
      fireEvent.click(openBtn);
      expect(onTopBarClick).toHaveBeenCalledTimes(1);
    } finally {
      topBarBtn.remove();
    }
  });
});
