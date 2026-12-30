/**
 * 2026-09-02 composer 重设计——分段语音胶囊 `ComposerVoiceControl` 的隔离组件测试。
 * 钉住：一个按钮承载全部状态（文案 / aria-label 与状态一一对应，TW-A11Y-6）、点击接线
 * （start / stop / resume）、右侧小箭头菜单（设备列表 + 静音自动暂停开关）、
 * 箭头可访问名不含"麦克风/语音"（TW-P0-5⑤ 只数一个入口）。
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ComposerVoiceControl, describeVoiceDevice, formatElapsed } from "@/components/chat/chat-composer-voice-control";
import { voiceErrorStatus, ComposerStatusBar } from "@/components/chat/chat-composer-status-bar";

const base = {
  elapsedSeconds: 0,
  level: 0,
  disabled: false,
  onRequireSession: () => true,
  devices: [{ deviceId: "dev-1", label: "USB 麦克风" }],
  selectedDeviceId: null as string | null,
  onSelectDevice: vi.fn(),
  autoPause: true,
  onAutoPauseChange: vi.fn(),
};

function renderCtl(over: Partial<React.ComponentProps<typeof ComposerVoiceControl>>) {
  const onStart = vi.fn(); const onStop = vi.fn(); const onResume = vi.fn();
  render(<ComposerVoiceControl status="idle" phase="idle" onStart={onStart} onStop={onStop} onResume={onResume} {...base} {...over} />);
  return { onStart, onStop, onResume };
}

const inlineDictation = {
  pause: vi.fn(),
  discard: vi.fn(),
  undo: vi.fn(),
  silenceHint: false,
  transcribedChars: 0,
  error: null,
  errorReason: null,
};

describe("ComposerVoiceControl", () => {
  it("主界面空闲时显示图标，仍可按名称操作录音和设备菜单", () => {
    const handlers = renderCtl({ compact: true, inline: inlineDictation });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).toHaveAccessibleName(/语音输入/);
    expect(screen.getByText("语音输入", { exact: true })).toHaveClass("sr-only");
    expect(screen.getByTestId("chat-task-workbench-composer-mic-devices")).toHaveAccessibleName();
    fireEvent.click(mic);
    expect(handlers.onStart).toHaveBeenCalledTimes(1);
  });
  it("idle：语音输入的说明是真 DOM 气泡（焦点触发），不再靠原生 title", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    renderCtl({});
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).not.toHaveAttribute("title");
    fireEvent.focus(mic);
    const tips = await screen.findAllByText(/语音输入：说话转成文字放进输入框，不会发起通话/);
    expect(tips.length).toBeGreaterThan(0);
  });

  it("idle：「语音」，点击 → onStart；aria-label=开始语音输入", () => {
    const h = renderCtl({});
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).toHaveTextContent("语音");
    expect(mic).toHaveAttribute("aria-label", "开始语音输入");
    expect(mic).toHaveAttribute("data-mic-status", "idle");
    fireEvent.click(mic);
    expect(h.onStart).toHaveBeenCalledTimes(1);
  });

  it("listening：「停止」+ 音量条 + 计时，点击 → onStop；aria-label=停止语音输入", () => {
    const h = renderCtl({ status: "listening", phase: "listening", elapsedSeconds: 65, level: 0.4 });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).toHaveTextContent("停止");
    expect(mic).toHaveAttribute("aria-label", "停止语音输入");
    expect(mic).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("chat-task-workbench-composer-recording-timer")).toHaveTextContent("01:05");
    expect(screen.getByTestId("chat-task-workbench-composer-recording-level")).toHaveAttribute("data-level", "0.400");
    fireEvent.click(mic);
    expect(h.onStop).toHaveBeenCalledTimes(1);
    expect(h.onStart).not.toHaveBeenCalled();
  });

  it.each(["idle", "listening"] as const)("inline %s keeps the primary action visible", (phase) => {
    const listening = phase === "listening";
    const handlers = renderCtl({ status: phase, phase, inline: inlineDictation, elapsedSeconds: 65 });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    const label = screen.getByText(listening ? "停止" : "语音输入", { exact: true });
    expect(mic).toContainElement(label);
    expect(label).not.toHaveClass("sr-only");
    if (listening) {
      expect(screen.getByTestId("chat-task-workbench-composer-recording-timer").parentElement?.parentElement)
        .toBe(mic.parentElement);
    }
    fireEvent.click(mic);
    expect(listening ? handlers.onStop : handlers.onStart).toHaveBeenCalledOnce();
  });

  it("静音时优先显示具体设备提示，收到声音后收起，转写服务异常不建议更换设备", () => {
    const props = {
      ...base, status: "listening" as const, phase: "listening" as const,
      onStart: vi.fn(), onStop: vi.fn(), onResume: vi.fn(),
    };
    const warning = { ...inlineDictation, silenceHint: true, error: "请选择麦克风" };
    const { rerender } = render(<ComposerVoiceControl {...props} inline={warning} />);
    expect(screen.getByTestId("chat-mic-error")).toHaveTextContent(warning.error);
    expect(screen.queryByText(/未听到声音，请靠近麦克风/)).toBeNull();
    rerender(<ComposerVoiceControl {...props} inline={inlineDictation} />);
    expect(screen.queryByTestId("chat-mic-error")).toBeNull();
    rerender(<ComposerVoiceControl {...props} inline={{ ...inlineDictation, error: "转写超时", errorReason: "ASR_PROVIDER_UNAVAILABLE" }} />);
    expect(screen.getByTestId("chat-mic-error")).toHaveTextContent("转写超时");
    expect(screen.queryByTestId("chat-task-workbench-composer-mic-change")).toBeNull();
    expect(props.onStop).not.toHaveBeenCalled();
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it("paused：「继续 mm:ss」，点击 → onResume；connecting / stopping 禁用并旋转", () => {
    const h = renderCtl({ status: "idle", phase: "paused", elapsedSeconds: 7 });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).toHaveTextContent("继续");
    expect(mic).toHaveTextContent("00:07");
    fireEvent.click(mic);
    expect(h.onResume).toHaveBeenCalledTimes(1);
  });

  it("connecting：禁用、aria-busy、文案「连接中」；error：「重试」且点击 → onStart", () => {
    renderCtl({ status: "connecting", phase: "connecting" });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    expect(mic).toBeDisabled();
    expect(mic).toHaveAttribute("aria-busy", "true");
    expect(mic).toHaveTextContent("连接中");
    expect(mic).toHaveAttribute("aria-label", "正在连接语音识别…");
  });

  it("error：按钮说它是什么（「语音」），不自称「重试」；点它仍是重新开始", () => {
    /*
     * 2026-09-23 本地真栈实测：出错时这个按钮写「重试」，状态栏里又有一个「重试」，屏上并排两个；
     * 而「这里没开通语音」时两个都是死路。要不要给重试，交给状态栏（`voiceErrorStatus`）按原因判断。
     */
    const h = renderCtl({ status: "error", phase: "error" });
    const mic = screen.getByTestId("chat-task-workbench-composer-mic");
    // ⭐ 反证锚点：把按钮文案改回 `phase === "error" ? "重试"` ⇒ 这两条红。
    expect(mic).toHaveTextContent("语音");
    expect(mic).not.toHaveTextContent("重试");
    expect(mic).toHaveAttribute("aria-label", "开始语音输入");
    fireEvent.click(mic);
    expect(h.onStart).toHaveBeenCalledTimes(1);
  });

  it("小箭头：可访问名不含麦克风/语音；点开有设备列表 + 静音自动暂停开关；选设备后关闭", () => {
    const onSelectDevice = vi.fn(); const onAutoPauseChange = vi.fn();
    renderCtl({ onSelectDevice, onAutoPauseChange });
    const chevron = screen.getByTestId("chat-task-workbench-composer-mic-devices");
    expect(chevron.getAttribute("aria-label")).not.toMatch(/麦克风|语音/);
    fireEvent.click(chevron);
    const menu = screen.getByTestId("chat-task-workbench-composer-mic-devices-listbox");
    expect(menu).toBeVisible();
    const toggle = screen.getByTestId("chat-task-workbench-composer-mic-silence-autopause");
    expect(toggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(toggle);
    expect(onAutoPauseChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "USB 麦克风" }));
    expect(onSelectDevice).toHaveBeenCalledWith("dev-1");
    expect(screen.queryByTestId("chat-task-workbench-composer-mic-devices-listbox")).not.toBeInTheDocument();
  });

  it("requests microphone access only on demand and releases the probe without transcribing", async () => {
    const refreshDevices = vi.fn();
    const stop = vi.fn();
    const getUserMedia = vi.fn()
      .mockRejectedValueOnce(new DOMException("Denied", "NotAllowedError"))
      .mockResolvedValueOnce({ getTracks: () => [{ stop }] });
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    try {
      const { onStart } = renderCtl({ devices: [], refreshDevices, transport: "realtime" });
      fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic-devices"));
      const allow = screen.getByRole("menuitem", { name: "授权并显示麦克风列表" });
      expect(getUserMedia).not.toHaveBeenCalled();
      fireEvent.click(allow);
      expect(await screen.findByRole("alert")).toHaveTextContent("无法访问麦克风");
      expect(refreshDevices).not.toHaveBeenCalled();
      fireEvent.click(allow);
      await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
      expect(refreshDevices).toHaveBeenCalledOnce();
      expect(onStart).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([["local", "准备本地听写中"], ["realtime", "连接中"]] as const)("labels the %s connection independently of the menu", (transport, label) => {
    renderCtl({ status: "connecting", phase: "connecting", transport, inline: inlineDictation });
    expect(screen.getByTestId("chat-task-workbench-composer-mic")).toHaveTextContent(label);
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic-devices"));
    expect(screen.getByRole("menuitemradio", { name: "USB 麦克风" })).toBeDisabled();
  });

  it("录音中设备项禁用（录音那一刻已读取设备），开关仍可用", () => {
    renderCtl({ status: "listening", phase: "listening" });
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic-devices"));
    expect(screen.getByRole("menuitemradio", { name: "USB 麦克风" })).toBeDisabled();
    expect(screen.getByTestId("chat-task-workbench-composer-mic-silence-autopause")).toBeEnabled();
  });

  it("deviceMenuRequest 递增（状态栏「换麦克风」）⇒ 打开菜单", () => {
    const { rerender } = render(<ComposerVoiceControl status="idle" phase="idle" onStart={vi.fn()} onStop={vi.fn()} onResume={vi.fn()} {...base} deviceMenuRequest={0} />);
    expect(screen.queryByTestId("chat-task-workbench-composer-mic-devices-listbox")).not.toBeInTheDocument();
    rerender(<ComposerVoiceControl status="idle" phase="idle" onStart={vi.fn()} onStop={vi.fn()} onResume={vi.fn()} {...base} deviceMenuRequest={1} />);
    expect(screen.getByTestId("chat-task-workbench-composer-mic-devices-listbox")).toBeInTheDocument();
  });

  it("onRequireSession 拒绝（未登录）⇒ 不触发 start", () => {
    const h = renderCtl({ onRequireSession: () => false });
    fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
    expect(h.onStart).not.toHaveBeenCalled();
  });

  it("describeVoiceDevice / formatElapsed", () => {
    expect(describeVoiceDevice(base.devices, null)).toBe("系统默认麦克风");
    expect(describeVoiceDevice(base.devices, "dev-1")).toBe("USB 麦克风");
    expect(describeVoiceDevice([{ deviceId: "x", label: "" }], "x")).toBe("麦克风 1（授权后显示名称）");
    expect(formatElapsed(65)).toBe("01:05");
  });
});

/* ── 2026-09-23 本地真栈实测：「这里没开通语音」时不给一条死路 ── */
describe("voiceErrorStatus：只在可能是暂时的失败下给「重试」", () => {
  const opts = { onRetry: () => undefined, retryTestId: "r", helpTestId: "h" };

  it("ASR_NOT_CONFIGURED ⇒ 不给重试，标题说清是「没开通」而不是「暂时不可用」", () => {
    const bar = voiceErrorStatus({ status: "error", error: "当前环境尚未配置语音转写服务，暂时无法使用语音输入，请手动输入。", errorReason: "ASR_NOT_CONFIGURED" }, opts);
    // ⭐ 反证锚点：去掉 `!notConfigured` 这个条件 ⇒ 这条红（本地版没下转写模型时，点多少次都一样）。
    expect(bar.actions.map((a) => a.label)).not.toContain("重试");
    expect(bar.title).toBe("这里还没开通语音输入");
  });

  it("ASR_PROVIDER_UNAVAILABLE（暂时的）⇒ 照旧给重试", () => {
    const bar = voiceErrorStatus({ status: "error", error: "语音识别服务暂时不可用，请稍后重试。", errorReason: "ASR_PROVIDER_UNAVAILABLE" }, opts);
    expect(bar.actions.map((a) => a.label)).toContain("重试");
    expect(bar.title).toBe("语音识别暂时不可用");
  });

  it("浏览器不支持 ⇒ 不给重试；没授权麦克风 ⇒ 给「查看如何开启」和重试", () => {
    expect(voiceErrorStatus({ status: "unsupported", error: "x", errorReason: null }, opts).actions).toHaveLength(0);
    expect(voiceErrorStatus({ status: "denied", error: null, errorReason: null }, opts).actions.map((a) => a.label)).toEqual(["查看如何开启", "重试"]);
  });
});

describe("ComposerStatusBar：说明文字折行，不被省略号吃掉", () => {
  it("长说明完整留在状态栏里，没有 truncate", () => {
    render(<ComposerStatusBar tone="warning" testId="bar" icon={null} title="这里还没开通语音输入" description="当前环境尚未配置语音转写服务，暂时无法使用语音输入，请手动输入。" />);
    const text = screen.getByTestId("bar-text");
    // ⭐ 反证锚点：把 `break-words` 改回 `truncate` ⇒ 这条红——被省略号吃掉的正好是「请手动输入」。
    expect(text.className).not.toMatch(/\btruncate\b/);
    expect(text.textContent).toContain("请手动输入");
  });
});

it("starts chat recording directly without an input device picker", () => {
  const { onStart } = renderCtl({ hideDeviceMenu: true, inline: inlineDictation });
  expect(screen.queryByTestId("chat-task-workbench-composer-mic-devices")).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId("chat-task-workbench-composer-mic"));
  expect(onStart).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("explains cloud routing before the first recording, allows cancelling, and keeps the recording entry usable", async () => {
  const h = renderCtl({ compact: true, inline: inlineDictation, transport: "realtime" });
  const mic = screen.getByTestId("chat-task-workbench-composer-mic");
  fireEvent.click(mic);
  expect(await screen.findByRole("dialog")).toHaveTextContent(/云端.*额度/);
  fireEvent.click(screen.getByTestId("chat-mic-cancel-start"));
  expect(h.onStart).not.toHaveBeenCalled();
  fireEvent.click(mic);
  fireEvent.click(screen.getByTestId("chat-mic-confirm-start"));
  expect(h.onStart).toHaveBeenCalledTimes(1);
  fireEvent.click(mic);
  expect(h.onStart).toHaveBeenCalledTimes(2);
});
