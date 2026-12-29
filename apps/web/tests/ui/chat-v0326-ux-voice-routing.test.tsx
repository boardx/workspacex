// @vitest-environment jsdom
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { runtimeExecution } from "@repo/contracts";
import { I18nProvider } from "@/lib/i18n/provider";
import { buildChatRoutePlan } from "@/lib/chat-capability-router";
import { ChatRuntimeRouteBadge } from "@/components/chat/chat-runtime-route-badge";
import { CopilotKitV2ReadAloudButton } from "@/components/chat/copilotkit-v2-message-actions";
import { AiMessage } from "@/components/chat/ai-message";
import { NativeChatComposer } from "@/components/chat/native-chat-composer";
import { CopilotKitV2PanelView } from "@/components/chat/copilotkit-v2-panel-view";
import { useAsrDraft } from "@/lib/use-asr-draft";
import type { CopilotKitV2PanelViewProps } from "@/components/chat/copilotkit-v2-panel-body";

vi.mock("@/lib/edition", () => ({
  useEdition: () => "local",
}));

vi.mock("@/components/chat/personal-decision-draft", () => ({
  PersonalDecisionDraft: () => null,
}));

vi.mock("@/components/chat/chat-task-workbench-capability-picker", () => ({
  CapabilityPicker: () => <div data-testid="mock-capability-picker" />,
}));

vi.mock("@/components/chat/local-voice-turn-control", () => ({
  LocalVoiceTurnControl: () => null,
}));

vi.mock("@/components/chat/workbench/queued-messages-panel", () => ({
  QueuedMessagesPanel: () => null,
}));

vi.mock("@/components/chat/workbench/queue-next-turn-action", () => ({
  QueueNextTurnAction: () => null,
}));

vi.mock("@/components/chat/workbench/child-cancellation-notice", () => ({
  ChildCancellationNotice: () => null,
}));

vi.mock("@/components/chat/chat-live-announcer", () => ({
  ChatLiveAnnouncer: () => null,
}));

vi.mock("@/components/chat/copilotkit-v2-tool-renderers", () => ({
  CopilotKitV2ToolRenderers: () => null,
}));

vi.mock("@/components/chat/copilotkit-v2-agent-interrupts", () => ({
  CopilotKitV2AgentInterrupts: () => null,
}));

vi.mock("@/components/chat/chat-host-tool-permission", () => ({
  ChatHostToolPermission: () => null,
}));

vi.mock("@/components/chat/copilotkit-v2-plan-control", () => ({
  CopilotKitV2PlanControl: () => null,
}));

vi.mock("@/components/chat/workbench/task-timeline", () => ({
  TaskTimeline: () => <div data-testid="mock-task-timeline" />,
}));

vi.mock("@/components/chat/chat-composer-attachments", () => ({
  ChatComposerAttachmentStrip: () => null,
  ChatAttachmentDock: () => null,
  ChatAttachmentBanner: () => null,
  ChatFullSurfaceDropOverlay: () => null,
}));

vi.mock("@/components/chat/subtask-run-live-panel", () => ({
  SubtaskRunLivePanel: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
});

function createMinimalComposerProps(
  overrides: Partial<CopilotKitV2PanelViewProps> = {},
): CopilotKitV2PanelViewProps {
  const noop = vi.fn();
  return {
    draftStoredForTab: false,
    EMPTY_INPUT_REASON: "chatComposer.empty",
    RECORDING_SEND_REASON: "chatComposer.recording",
    actingAgentId: null,
    agent: { isRunning: false, messages: [] } as unknown as CopilotKitV2PanelViewProps["agent"],
    agentOptions: { status: "ready", agents: [], listings: [], reload: noop },
    archived: false,
    artifactLandingContextValue: { threadId: undefined, bearer: undefined, projectId: null },
    attach: {
      attachments: [],
      hasUploading: false,
      uploadedIds: [],
      uploadedAttachments: [],
      uploadingCount: 0,
      dragActive: false,
      dragHandlers: {},
      banner: null,
      pickFiles: noop,
      clear: noop,
    } as unknown as CopilotKitV2PanelViewProps["attach"],
    attachDisabled: true,
    attachOpen: false,
    attachmentMention: null,
    attachmentOptions: [],
    bannerRunRef: { current: null },
    beginRunDispatch: vi.fn(),
    canDecide: true,
    canWrite: true,
    cancellation: { requested: false, canCancel: true, cancel: noop, childNotice: null } as unknown as CopilotKitV2PanelViewProps["cancellation"],
    chatThreadIdRef: { current: null },
    composerFooterVisible: false,
    composerInputRef: { current: null },
    composerMirrorRef: { current: null },
    decisionDraftScope: "scope",
    emptySendHint: false,
    error: null,
    flashEmptySendHint: noop,
    followUpSuggestions: { texts: [], loading: false } as unknown as CopilotKitV2PanelViewProps["followUpSuggestions"],
    handleMessagesScroll: noop,
    handleUserScrollIntent: noop,
    historyError: null,
    retryHistory: vi.fn(),
    historyLoading: false,
    hostRunPresent: false,
    initialChatThreadId: null,
    inputDraft: "",
    insertAttachmentMention: noop,
    interjectPending: false,
    interjectionRun: { runId: null, status: null },
    isAtBottom: true,
    isEmptyThread: false,
    isGuestLocal: true,
    isRegisteredAgentReady: true,
    isSettledMessageId: () => true,
    lastSentRef: { current: null },
    livePlan: { status: "none", steps: [] } as unknown as CopilotKitV2PanelViewProps["livePlan"],
    messageActionsContextValue: {} as CopilotKitV2PanelViewProps["messageActionsContextValue"],
    messageIdentity: { resolvePersisted: () => null } as unknown as CopilotKitV2PanelViewProps["messageIdentity"],
    messagesContainerRef: { current: null },
    messagesContentRef: { current: null },
    mountedSkillIds: [],
    mountedSkillsCount: 0,
    notice: null,
    onComposerScroll: noop,
    onSelectAgent: noop,
    onSkillMentionMounted: noop,
    orgId: null,
    panelActiveFiles: [],
    pendingMaterialsCount: 0,
    pendingPermission: null,
    personaFailure: null,
    planLedgerRefetchTick: 0,
    planStepRecoveryOffered: false,
    prefersReducedMotion: () => false,
    producedFilesContextValue: { files: [], threadId: null },
    projectId: null,
    projectedMessages: [],
    queuedFailed: false,
    queuedReplies: [],
    cancelQueuedReply: noop,
    moveQueuedReply: noop,
    recomputeMention: noop,
    requestHostText: vi.fn(),
    resendInterjection: noop,
    resolvedChatThreadId: null,
    retryQueuedReply: noop,
    runIsRunning: false,
    runPhaseLabel: null,
    runPhaseLabelOwned: true,
    runTrace: { events: {}, messageRuns: {}, toolCallMessageIds: new Set() } as unknown as CopilotKitV2PanelViewProps["runTrace"],
    runningReplyAck: null,
    scrollMessagesToBottom: noop,
    selectedAgentId: null,
    selectedVoiceAgent: null,
    send: vi.fn(async () => true),
    sendDisabled: false,
    sendDisabledReason: null,
    sendIsBlocked: false,
    sendWhileRunning: vi.fn(),
    serverQueue: { items: [], enqueue: vi.fn() } as unknown as CopilotKitV2PanelViewProps["serverQueue"],
    sessionToken: null,
    setAttachOpen: noop,
    setEmptySendHint: noop,
    setError: noop,
    setInputDraft: noop,
    setLivePlan: noop,
    setMountedSkillIds: noop,
    setMountedSkillsCount: noop,
    setPendingRunId: noop,
    setPlanStepRecoveryOffered: noop,
    setSkillOpenRequest: noop,
    setSkillTrigger: noop,
    skillMention: null,
    skillOpenRequest: 0,
    skillTrigger: { canOpen: false, mountedCount: 0, loading: false },
    micDevices: { devices: [], selectedDeviceId: null, select: noop, refresh: noop },
    speech: {
      transport: "local",
      status: "idle",
      listening: false,
      connecting: false,
      stopping: false,
      error: null,
      errorReason: null,
      start: noop,
      stop: noop,
      cancel: noop,
      elapsedSeconds: 0,
      level: 0,
      baseText: "",
      committedText: "",
      partialText: "",
      reconnecting: false,
    },
    streamSlots: { lead: null, tail: null, emptyState: undefined, draftSeed: null },
    templateSuggestions: [],
    threadId: "thr-test",
    userMessageAttachmentsContextValue: { threadId: "", byMessageId: new Map(), sentThisSession: new Set() },
    visibleAttachmentOptions: [],
    voice: {
      phase: "idle",
      totalSeconds: 0,
      transcribedChars: 0,
      silentSeconds: 0,
      silenceHint: false,
      autoPause: false,
      setAutoPause: noop,
      start: noop,
      pause: noop,
      finish: noop,
      discard: noop,
      undo: noop,
      dismiss: noop,
      deviceMenuRequest: 0,
      requestDeviceMenu: noop,
    },
    voiceThread: {} as CopilotKitV2PanelViewProps["voiceThread"],
    ...overrides,
  };
}

describe("v0.3.26 Chat Apple UX, Local-First Voice & Plan B/C/D Routing", () => {
  it("keeps each queued submission above the composer and leaves a newer draft untouched", () => {
    const cancelQueuedReply = vi.fn(), moveQueuedReply = vi.fn(), setInputDraft = vi.fn();
    const props = createMinimalComposerProps({
      runIsRunning: true, inputDraft: "新草稿", cancelQueuedReply, moveQueuedReply, setInputDraft,
      queuedReplies: [
        { id: "a", text: "生成用户旅程图画布" },
        { id: "b", text: "上下文窗口是多少？" },
        { id: "c", text: "补充\n第三条" },
      ],
    });
    render(<I18nProvider initialLocale="zh-CN"><CopilotKitV2PanelView {...props} /></I18nProvider>);
    const queue = screen.getByRole("region", { name: "待发送消息" });
    expect(queue.querySelectorAll("li")).toHaveLength(3);
    expect(queue.compareDocumentPosition(screen.getByTestId("copilotkit-v2-input")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "上移第 1 条消息" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "下移第 3 条消息" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "上移第 3 条消息" }));
    expect(moveQueuedReply).toHaveBeenCalledWith("c", -1);
    fireEvent.click(screen.getByRole("button", { name: "取消第 2 条消息" }));
    expect(cancelQueuedReply).toHaveBeenCalledWith("b");
    expect(setInputDraft).not.toHaveBeenCalled();
  });

  it("(a) starts local-first voice input in guest mode without login error and streams Web Speech transcript", () => {
    const setError = vi.fn();
    const voiceStart = vi.fn();
    const props = createMinimalComposerProps({
      sessionToken: null,
      isGuestLocal: true,
      setError,
      voice: { ...createMinimalComposerProps().voice, start: voiceStart },
    });

    render(
      <I18nProvider initialLocale="zh-CN">
        <NativeChatComposer {...props} />
      </I18nProvider>,
    );

    const micBtn = screen.getByTestId("chat-task-workbench-composer-mic");
    fireEvent.click(micBtn);

    expect(setError).not.toHaveBeenCalled();
    expect(voiceStart).toHaveBeenCalledTimes(1);

    // Verify useAsrDraft runs Web Speech API without sessionToken
    let capturedInstance: {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onstart: (() => void) | null;
      onresult: ((e: unknown) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    } | null = null;

    class MockSpeechRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn(() => {
        this.onstart?.();
      });
      stop = vi.fn(() => {
        this.onend?.();
      });
      abort = vi.fn(() => {
        this.onend?.();
      });
      constructor() {
        capturedInstance = this;
      }
    }

    (window as unknown as Record<string, unknown>).SpeechRecognition = MockSpeechRecognition;
    const onTranscript = vi.fn();
    const { result } = renderHook(() =>
      useAsrDraft({
        onTranscript,
        getBaseText: () => "",
        sessionToken: "",
        locale: "zh-CN",
      }),
    );

    act(() => {
      result.current.start();
    });

    const inst = capturedInstance as {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((e: unknown) => void) | null;
    } | null;
    expect(result.current.listening).toBe(true);
    expect(inst?.lang).toBe("zh-CN");
    expect(inst?.continuous).toBe(true);
    expect(inst?.interimResults).toBe(true);

    act(() => {
      inst?.onresult?.({
        results: {
          length: 1,
          0: { isFinal: true, length: 1, 0: { transcript: "你好世界" } },
        },
      });
    });

    expect(onTranscript).toHaveBeenCalledWith("你好世界");
  });

  it("(b) renders chat-thinking-indicator while running without assistant text and (e) never renders duplicate guest bar above composer", () => {
    const props = createMinimalComposerProps({
      runIsRunning: true,
      projectedMessages: [
        { id: "u-1", role: "user", content: "Hello" } as unknown as CopilotKitV2PanelViewProps["projectedMessages"][number],
      ],
    });

    render(
      <I18nProvider initialLocale="zh-CN">
        <CopilotKitV2PanelView {...props} />
      </I18nProvider>,
    );

    const indicator = screen.getByTestId("chat-thinking-indicator");
    expect(indicator.textContent).toContain("正在思考…");
    expect(screen.queryByTestId("guest-skills-digital-human-bar")).toBeNull();
    expect(screen.queryByTestId("guest-voice-mic-btn")).toBeNull();
  });

  it("(c) falls back to speechSynthesis after local read-aloud fails and stops on a second click", async () => {
    const localTts = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(null, { status: 503 }));
    const speak = vi.fn();
    const cancel = vi.fn();
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: { speak, cancel },
    });
    class MockUtterance {
      text: string;
      lang = "";
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance = MockUtterance;

    render(
      <I18nProvider initialLocale="zh-CN">
        <CopilotKitV2ReadAloudButton messageId="msg-1" text="这是测试回复" />
        <AiMessage
          msg={{
            id: "msg-ai-2",
            kind: "ai",
            agentId: "agent-default",
            agentName: "Assistant",
            agentRole: "Helper",
            initials: "AI",
            time: "10:00",
            text: "Hello from AI",
            badges: [],
          }}
        />
      </I18nProvider>,
    );

    const buttons = screen.getAllByTestId("assistant-read-aloud-btn");
    expect(buttons.length).toBe(2);

    fireEvent.click(buttons[0]!);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(localTts).toHaveBeenCalledWith("/_core/audio/tts", expect.objectContaining({ method: "POST" }));
    await waitFor(() => expect(speak).toHaveBeenCalledTimes(1));
    expect(buttons[0]!.getAttribute("data-speaking")).toBe("true");

    cancel.mockClear();
    fireEvent.click(buttons[0]!);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(buttons[0]!.getAttribute("data-speaking")).toBe("false");
  });

  it("(d) routes Plan B/C to WorkspaceX managed cloud (not silently local qwen3.5:4b) and collapses header to one clickable pill", () => {
    const healthyLocalProbe = {
      healthy: true,
      availableCapabilities: ["text.generate"] as const,
      readyTextModelId: "qwen3.5:4b",
    };

    const planBPolicy = runtimeExecution.createDefaultPolicyForPreset("hybrid-cn");
    const planBAuth = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: healthyLocalProbe,
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      policy: planBPolicy,
      hasLocalAttachment: false,
      locale: "zh",
    });
    expect(planBAuth.target).toBe("cloud-api");
    expect(planBAuth.modelId).toBe(planBPolicy.slots["chat.reasoning"].modelId);
    expect(planBAuth.badgeLabel).toBe("B · 云端均衡");

    const planBGuest = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: healthyLocalProbe,
      hasAuthenticatedSession: false,
      cloudAuthorized: false,
      policy: planBPolicy,
      hasLocalAttachment: false,
      locale: "zh",
    });
    expect(planBGuest.target).toBe("blocked");
    expect(planBGuest.reasonCode).toBe("SIGN_IN_REQUIRED");
    expect(planBGuest.recoveryAction).toBe("sign-in");
    expect(planBGuest.badgeLabel).toBe("B · 需登录使用云端模型");

    const planDPolicy = runtimeExecution.createDefaultPolicyForPreset("custom");
    const planDNoKey = buildChatRoutePlan({
      securityMode: "hybrid-ai",
      probe: healthyLocalProbe,
      hasAuthenticatedSession: true,
      cloudAuthorized: true,
      policy: planDPolicy,
      hasLocalAttachment: false,
      locale: "zh",
    });
    expect(planDNoKey.target).toBe("blocked");
    expect(planDNoKey.recoveryAction).toBe("open-model-manager");
    expect(planDNoKey.badgeLabel).toBe("D · 需配置云端 Key");

    // Verify ChatRuntimeRouteBadge renders a SINGLE clickable pill
    const onOpenModelManager = vi.fn();
    render(
      <I18nProvider initialLocale="zh-CN">
        <ChatRuntimeRouteBadge
          securityMode="hybrid-ai"
          hasAuthenticatedSession
          cloudAuthorized
          policy={planBPolicy}
          initialProbe={healthyLocalProbe}
          onOpenModelManager={onOpenModelManager}
        />
      </I18nProvider>,
    );

    const badgeRoot = screen.getByTestId("chat-runtime-route-badge");
    const buttons = badgeRoot.querySelectorAll("button");
    expect(buttons.length).toBe(1);
    expect(buttons[0]!.textContent).toContain("B · 云端均衡");
    fireEvent.click(buttons[0]!);
    expect(onOpenModelManager).toHaveBeenCalledTimes(1);
  });
});
