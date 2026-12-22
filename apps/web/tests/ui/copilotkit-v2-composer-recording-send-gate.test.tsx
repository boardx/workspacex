/**
 * 2026-09-10 人类实测反馈（截图两条）——
 * ①「chat 录音，必须要先停止，才可以发送，现在没有停止，发送按钮也可以用」：录音进行中
 *   输入框里的文字还在被 ASR 持续改写，这时候能点发送 ⇒ 发出去的是一句被截断到"点下去
 *   那一帧"的半截话，随后到达的 `asr.final` 还会继续往已经清空的输入框里写字。
 * ②「下面的绿色提醒要过 5 秒自动消失，不要一直停留」：「已转录 N 字」是一条已完成动作的
 *   回执，看过就没用了，却一直占着 composer 底部 48px。
 *
 * 这里的录音态由测试驱动（`speechStore`），走的是真实的 `useComposerVoiceSession` +
 * 真实的 composer 渲染路径——只有最底层"真的开麦克风/连 WS"的 `useAsrDraft` 被替身，
 * 与 `copilotkit-v2-composer-recording-scroll.test.tsx` 同一套做法。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, fireEvent, within } from "@testing-library/react";

const copilotkitV2CssPath = vi.hoisted(() => require.resolve("@copilotkit/react-core/v2/styles.css"));
vi.mock(copilotkitV2CssPath, () => ({}));

type SpeechSnapshot = {
  status: "idle" | "connecting" | "listening" | "stopping" | "error";
  error?: string | null;
  baseText: string;
  committedText: string;
  partialText: string;
};

const { listMessages, speechStore, startCapture } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let snapshot: SpeechSnapshot = { status: "idle", baseText: "", committedText: "", partialText: "" };
  return {
    startCapture: vi.fn(),
    listMessages: vi.fn(
      async (): Promise<import("@/lib/live-chat").ListMessagesOut> => ({ messages: [], nextCursor: null }),
    ),
    speechStore: {
      onTranscript: (_text: string) => {},
      subscribe(fn: () => void) { listeners.add(fn); return () => listeners.delete(fn); },
      get() { return snapshot; },
      set(next: Partial<SpeechSnapshot>) {
        snapshot = { ...snapshot, ...next };
        listeners.forEach((fn) => fn());
      },
      reset() {
        snapshot = { status: "idle", baseText: "", committedText: "", partialText: "" };
        listeners.forEach((fn) => fn());
      },
    },
  };
});
vi.mock("@/lib/live-chat", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/live-chat")>()),
  listMessages,
}));
vi.mock("@/components/session/session-provider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/session/session-provider")>()),
  useSession: () => ({
    session: { sessionToken: "b", userId: "u", orgIds: ["org-1"], currentOrgId: "org-1", expiresAt: "2099-01-01T00:00:00.000Z" },
  }),
}));
vi.mock("@/lib/use-asr-draft", async (importOriginal) => {
  const React = await import("react");
  const { appendTranscript } = await importOriginal<typeof import("@/lib/use-asr-draft")>();
  return {
    appendTranscript,
    useAsrDraft: ({ deviceId, onTranscript }: import("@/lib/use-asr-draft").UseAsrDraftOptions) => {
      speechStore.onTranscript = onTranscript;
      const snapshot = React.useSyncExternalStore(speechStore.subscribe, speechStore.get, speechStore.get);
      return {
        status: snapshot.status,
        listening: snapshot.status === "listening",
        connecting: snapshot.status === "connecting",
        stopping: snapshot.status === "stopping",
        error: snapshot.error ?? null,
        errorReason: null,
        start: () => {
          startCapture(deviceId);
          speechStore.set({ status: "listening", error: null });
        },
        stop: () => speechStore.set({ status: snapshot.partialText ? "stopping" : snapshot.error ? "error" : "idle" }),
        cancel: () => speechStore.set({ status: "idle", committedText: "", partialText: "" }),
        elapsedSeconds: 5,
        level: 0.4,
        baseText: snapshot.baseText,
        committedText: snapshot.committedText,
        partialText: snapshot.partialText,
      };
    },
  };
});
vi.mock("@/components/chat/chat-skill-mount-panel", () => ({ ChatSkillMountPanel: () => null }));
vi.mock("@/components/chat/chat-diagram-fabric", () => ({ ChatDiagramFabric: () => null }));

import { CopilotKit } from "@copilotkit/react-core/v2";
import { EditionProvider } from "@/lib/edition";
import * as liveRecording from "@/lib/live-recording";
import { MIC_DEVICE_STORAGE_KEY } from "@/lib/use-audio-input-devices";
import { SESSION_TOKEN_STORAGE_KEY } from "@/lib/api-client";
import { CopilotKitV2AgentSelectionProvider } from "@/lib/copilotkit-v2-agent-selection";
import { CopilotKitV2Panel } from "@/components/chat/copilotkit-v2-panel";

function mount(edition: "local" | "cloud" = "cloud") {
  return render(
    <EditionProvider edition={edition}>
      <CopilotKit runtimeUrl="/api/copilotkit" useSingleEndpoint={false}>
        <CopilotKitV2AgentSelectionProvider>
          <CopilotKitV2Panel chatThreadId="thr-rec-send-gate" archived={false} canGeneratePersona={false} />
        </CopilotKitV2AgentSelectionProvider>
      </CopilotKit>
    </EditionProvider>,
  );
}

/** 先打字（保证"发送被禁用"不是因为输入框为空），再开录音。 */
async function mountWithDraftRecording() {
  mount();
  const textarea = await waitFor(() => screen.getByTestId("copilotkit-v2-input"));
  fireEvent.change(textarea, { target: { value: "Thank you." } });
  const send = screen.getByTestId("copilotkit-v2-send");
  await waitFor(() => expect(send).not.toBeDisabled());
  act(() => speechStore.set({ status: "listening", baseText: "Thank you.", committedText: "已经转出来的一段" }));
  await waitFor(() => expect(screen.getByTestId("chat-mic-listening")).toBeTruthy());
  return { textarea, send };
}

beforeEach(() => {
  vi.clearAllMocks();
  speechStore.reset();
  window.localStorage.setItem(SESSION_TOKEN_STORAGE_KEY, "b");
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
});

describe("Chat 录音输入设备", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  });

  it("本地录音时临时文字实时替换，等待停止时保留，最终文字覆盖临时结果", async () => {
    mount("local");
    const input = await screen.findByTestId("copilotkit-v2-input");
    fireEvent.change(input, { target: { value: "提醒我" } });
    act(() => speechStore.set({ status: "connecting", baseText: "提醒我" }));
    expect(input).toHaveAttribute("readonly");
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-recording-cancel"));
    expect(input).not.toHaveAttribute("readonly");
    expect(input).toHaveValue("提醒我");
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
    expect(input).toHaveAttribute("readonly");
    const mirror = screen.getByTestId("chat-task-workbench-composer-live-transcript");
    for (const partialText of ["明天八点", "明天八点到公司"]) {
      act(() => {
        speechStore.set({ baseText: "提醒我", partialText });
        speechStore.onTranscript(`提醒我 ${partialText}`);
      });
      expect(mirror).toBeVisible();
      expect(mirror.textContent).toBe(`提醒我 ${partialText}`);
      expect(within(mirror).getByText(partialText)).toHaveClass("text-muted-foreground");
      expect(input).toHaveValue(`提醒我 ${partialText}`);
      expect(screen.getByTestId("copilotkit-v2-send")).toBeDisabled();
    }
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
    expect(speechStore.get().status).toBe("stopping");
    expect(input).toHaveAttribute("readonly");
    expect(input).toHaveValue("提醒我 明天八点到公司");
    expect(input).not.toHaveClass("text-transparent");
    expect(screen.getByTestId("copilotkit-v2-send")).toBeDisabled();
    act(() => {
      speechStore.set({ status: "idle", committedText: "明天八点半到公司", partialText: "" });
      speechStore.onTranscript("提醒我 明天八点半到公司");
    });
    expect(input).toHaveValue("提醒我 明天八点半到公司");
    expect(input).not.toHaveAttribute("readonly");
    expect(screen.queryByTestId("chat-task-workbench-composer-live-transcript")).toBeNull();
    expect(screen.getByTestId("copilotkit-v2-send")).toBeEnabled();
  });

  it("本地静音时可停止并选麦克风，下一次开始录音应用选择", async () => {
    vi.spyOn(liveRecording, "enumerateInputDevices")
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ deviceId: "usb", label: "USB Mic" }]);
    mount("local");
    const mic = await screen.findByTestId("chat-task-workbench-composer-mic");
    fireEvent.click(mic);
    expect(startCapture).toHaveBeenCalledWith(undefined);
    const hint = "未检测到声音，请选择麦克风。";
    act(() => speechStore.set({ error: hint }));
    const warning = screen.getByTestId("chat-mic-error");
    expect(warning).toBeVisible();
    expect(warning).toHaveTextContent(hint);
    expect(screen.getByTestId("chat-mic-listening")).toBeVisible();
    fireEvent.click(within(warning).getByRole("button", { name: "停止并选择麦克风" }));
    expect(speechStore.get().status).toBe("error");
    expect(screen.queryByRole("menuitemcheckbox")).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "USB Mic" }));
    expect(window.localStorage.getItem(MIC_DEVICE_STORAGE_KEY)).toBe("usb");
    expect(startCapture).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("chat-mic-error")).toHaveTextContent(hint);
    expect(screen.getByRole("button", { name: "换麦克风" })).toBeEnabled();
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic-retry"));
    expect(startCapture).toHaveBeenLastCalledWith("usb");
    expect(screen.queryByTestId("chat-mic-error")).not.toBeInTheDocument();
  });

  it("网页复用录音转写页的选择，支持切换设备，录音中锁定", async () => {
    window.localStorage.setItem(MIC_DEVICE_STORAGE_KEY, "usb");
    vi.spyOn(liveRecording, "enumerateInputDevices").mockResolvedValue([
      { deviceId: "default", label: "Default - Built-in" },
      { deviceId: "usb", label: "USB Mic" },
      { deviceId: "built-in", label: "Built-in Mic" },
    ]);
    mount();
    const menu = await screen.findByTestId("chat-task-workbench-composer-mic-devices");
    fireEvent.click(menu);
    expect(await screen.findByRole("menuitemradio", { name: "USB Mic" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(3);
    expect(screen.getByText(/云端实时转录/)).toBeVisible();
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Built-in Mic" }));
    expect(menu).toHaveAttribute("title", "输入设备：Built-in Mic");
    expect(window.localStorage.getItem(MIC_DEVICE_STORAGE_KEY)).toBe("built-in");
    expect(startCapture).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
    expect(startCapture).toHaveBeenCalledWith("built-in");
    fireEvent.click(menu);
    expect(screen.getByRole("menuitemradio", { name: "USB Mic" })).toBeDisabled();
    const input = screen.getByTestId("copilotkit-v2-input");
    expect(input).not.toHaveAttribute("readonly");
    for (const status of ["stopping", "idle", "connecting"] as const) {
      act(() => speechStore.set({ status }));
      expect(input).not.toHaveAttribute("readonly");
    }
  });
});

describe("composer 录音期的发送闸门（2026-09-10 人类实测）", () => {
  it("① 正在录音（有正文）⇒ 发送按钮禁用，提示先点「停止」", async () => {
    const { send } = await mountWithDraftRecording();
    expect(send).toBeDisabled();
    expect(send.getAttribute("data-send-state")).toBe("disabled");
    expect(send.getAttribute("title")).toContain("停止");
  });

  it("① 正在录音时按 Enter 不发送（输入框内容原样留着）", async () => {
    const { textarea } = await mountWithDraftRecording();
    fireEvent.keyDown(textarea, { key: "Enter" });
    await Promise.resolve();
    expect((textarea as HTMLTextAreaElement).value).toBe("Thank you.");
    expect(screen.getByTestId("chat-mic-listening")).toBeTruthy();
  });

  it("① 连接中 / 正在停止同样禁用发送；停止落定后恢复可发送", async () => {
    const { send } = await mountWithDraftRecording();
    act(() => speechStore.set({ status: "stopping" }));
    await waitFor(() => expect(send).toBeDisabled());

    act(() => speechStore.set({ status: "idle" }));
    await waitFor(() => expect(send).not.toBeDisabled());
  });

  it("② 「已转录」绿色状态栏 5 秒后自动消失，输入框内容不受影响", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { textarea } = await mountWithDraftRecording();
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
    await waitFor(() => expect(screen.getByTestId("chat-task-workbench-composer-transcribed")).toBeTruthy());

    act(() => { vi.advanceTimersByTime(5_000); });
    await waitFor(() => expect(screen.queryByTestId("chat-task-workbench-composer-transcribed")).toBeNull());
    expect((textarea as HTMLTextAreaElement).value).toBe("Thank you.");
  });
});
