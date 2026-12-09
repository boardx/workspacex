"use client";
import { useI18n } from "@/lib/i18n/provider";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { SILENCE_HINT_AFTER_SECONDS, SILENCE_AUTO_PAUSE_AFTER_SECONDS, type ComposerVoicePhase, type ComposerVoiceSession } from "@/lib/use-composer-voice-session";

import * as React from "react";
import { AlertTriangle, Check, ChevronDown, Loader2, Mic, Pause, Play, Square, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useChatPopoverSlot } from "@/components/chat/chat-popover-coordinator";
import { voiceErrorStatus } from "@/components/chat/chat-composer-status-bar";
import type { AsrDraftStatus } from "@/lib/use-asr-draft";

/**
 * 2026-09-02 composer 重设计——**一个按钮承载全部语音状态**的分段胶囊：
 *   语音（描边）→ 连接中（旋转）→ 停止（赭红实底：■ + 音量条 + 计时）→ 继续（赭红描边）
 *   → 出错时「重试」。聊天的设备和静音选项放在录音设置对话框里。
 *   反馈入口使用右侧箭头打开设备和静音选项。
 *
 * 唯一麦克风入口（TW-P0-5⑤）仍是 `chat-task-workbench-composer-mic`；
 * `data-mic-status` 透传采音 hook 的真实状态，`aria-label` 与状态一一对应（TW-A11Y-6）。
 * 箭头的可访问名刻意不含"麦克风/语音"字样：它是入口的二级菜单，不是第二个入口。
 * 尺寸按设计稿 2x 截图折算：高 32、圆角全、主段左右 14、箭头段宽 28、分隔线 1。
 */

export interface ComposerVoiceDevice {
  readonly deviceId: string;
  readonly label: string;
}

type InlineDictation = Pick<ComposerVoiceSession, "pause" | "discard" | "undo" | "silenceHint" | "transcribedChars"> & {
  readonly error: string | null;
  readonly errorReason: string | null;
};

const INLINE_ACTION_CLASS = "flex shrink-0 items-center justify-center rounded-pill transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground";

export function describeVoiceDevice(devices: readonly ComposerVoiceDevice[], selectedDeviceId: string | null, locale: Locale = DEFAULT_LOCALE): string {
  if (selectedDeviceId === null) return translate(locale, "chatComposer.deviceDefault");
  const index = devices.findIndex((d) => d.deviceId === selectedDeviceId);
  if (index === -1) return translate(locale, "chatComposer.deviceDefault");
  const label = devices[index]!.label;
  return label !== "" ? label : translate(locale, "chatComposer.deviceAnonymous", { index: index + 1 });
}

export function formatElapsed(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

const LABEL_BY_STATUS: Record<AsrDraftStatus, MessageKey> = {
  idle: "chatComposer.voiceStart",
  connecting: "chatComposer.voiceConnectingAria",
  listening: "chatComposer.voiceStop",
  stopping: "chatComposer.voiceStoppingAria",
  denied: "chatComposer.voiceStart",
  unsupported: "chatComposer.voiceStart",
  error: "chatComposer.voiceStart",
};

/** 5 根音量条：每根按自己的门槛亮起，高度随 level 平滑变化——读的是真实 RMS。 */
function LevelBars({ level, expanded = false }: { level: number; expanded?: boolean }): JSX.Element {
  const bars = [0.05, 0.15, 0.3, 0.5, 0.7];
  return (
    <span
      aria-hidden
      className={`flex h-4 items-end gap-0.5 ${expanded ? "min-w-0 flex-1 justify-evenly" : ""}`}
      data-testid="chat-task-workbench-composer-recording-level"
      data-level={level.toFixed(3)}
    >
      {bars.map((threshold, i) => {
        const on = level >= threshold;
        const height = on ? Math.min(16, 6 + Math.round(level * 14) + i) : 4;
        return (
          <span
            key={threshold}
            className="w-0.5 rounded-pill bg-current transition-[height] duration-fast"
            style={{ height: `${height}px`, opacity: on ? 1 : 0.45 }}
          />
        );
      })}
    </span>
  );
}

export function ComposerVoiceControl({
  status,
  phase,
  reconnecting,
  elapsedSeconds,
  level,
  disabled,
  onStart,
  onStop,
  onResume,
  onRequireSession,
  devices,
  selectedDeviceId,
  onSelectDevice,
  autoPause,
  onAutoPauseChange,
  deviceMenuRequest = 0,
  setupBeforeRecording = false,
  inline,
}: {
  readonly status: AsrDraftStatus;
  readonly phase: ComposerVoicePhase;
  readonly reconnecting?: boolean;
  readonly elapsedSeconds: number;
  readonly level: number;
  readonly disabled: boolean;
  readonly onStart: () => void;
  readonly onStop: () => void;
  readonly onResume: () => void;
  readonly onRequireSession: () => boolean;
  readonly devices: readonly ComposerVoiceDevice[];
  readonly selectedDeviceId: string | null;
  readonly onSelectDevice: (deviceId: string | null) => void;
  readonly autoPause: boolean;
  readonly onAutoPauseChange: (on: boolean) => void;
  /** 外部（状态栏「换麦克风」）请求打开设备菜单的计数。 */
  readonly deviceMenuRequest?: number;
  readonly setupBeforeRecording?: boolean;
  readonly inline?: InlineDictation;
}): JSX.Element {
  const { locale, t } = useI18n();
  const [menuOpen, setMenuOpen] = useChatPopoverSlot("chat-composer-mic-devices");
  const [setupOpen, setSetupOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const micRef = React.useRef<HTMLButtonElement>(null);
  const [errorDismissed, setErrorDismissed] = React.useState(false);
  React.useEffect(() => {
    if (phase !== "error") setErrorDismissed(false);
  }, [phase]);
  const lastRequestRef = React.useRef(deviceMenuRequest);
  React.useEffect(() => {
    if (deviceMenuRequest === lastRequestRef.current) return;
    lastRequestRef.current = deviceMenuRequest;
    setMenuOpen(true);
  }, [deviceMenuRequest, setMenuOpen]);
  React.useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, setMenuOpen]);

  const listening = phase === "listening";
  const paused = phase === "paused";
  const canStop = listening || reconnecting;
  const busy = (phase === "connecting" && !reconnecting) || phase === "stopping";
  const deviceText = describeVoiceDevice(devices, selectedDeviceId, locale);
  const ariaLabel = canStop ? t("chatComposer.voiceStop") : paused ? t("chatComposer.voiceResume") : t(LABEL_BY_STATUS[status]);
  const elapsed = formatElapsed(elapsedSeconds);
  const silenceHint = listening && inline?.silenceHint
    ? t("chatComposer.voiceSilentInline") + (autoPause
      ? t("chatComposer.voiceAutoPauseHint", { seconds: SILENCE_HINT_AFTER_SECONDS + SILENCE_AUTO_PAUSE_AFTER_SECONDS })
      : "")
    : null;
  const showTimer = listening || paused || reconnecting;
  const done = inline !== undefined && phase === "done";
  const statusMessage = inline && (
    silenceHint ?? (listening ? t("chatComposer.voiceListeningInline")
      : paused ? t("chatComposer.voicePausedInline")
      : reconnecting ? t("voice.reconnecting")
      : phase === "connecting" ? t("chatComposer.voiceConnecting")
      : phase === "stopping" ? t("chatComposer.voiceStopping")
      : done ? t("chatComposer.voiceTranscribed", { count: inline.transcribedChars })
      : "")
  );
  const openRecording = () => {
    if (!onRequireSession()) return;
    if (setupBeforeRecording) setSetupOpen(true);
    else onStart();
  };
  const error = inline && phase === "error" && !errorDismissed && !menuOpen && !setupOpen
    ? voiceErrorStatus({ status, error: inline.error, errorReason: inline.errorReason }, {
      onRetry: () => { micRef.current?.focus(); openRecording(); },
      retryTestId: "chat-task-workbench-composer-mic-retry",
      helpTestId: "chat-task-workbench-composer-mic-permission-help",
    }, locale)
    : null;

  const shell = listening
    ? "border-destructive bg-destructive text-destructive-foreground"
    : paused
      ? "border-destructive bg-panel-alt text-destructive"
      : "border-border bg-panel-alt text-card-foreground";
  const divider = listening ? "bg-destructive-foreground/30" : "bg-border";
  const hover = listening ? "hover:bg-destructive/90" : "hover:bg-muted";
  const connecting = phase === "connecting";
  const mainText = canStop ? t("chatComposer.stop")
    : connecting ? t("chatComposer.voiceConnectingShort")
    : phase === "stopping" ? t("chatComposer.stopping")
    : paused ? t("chatComposer.continue")
    : t("chatComposer.voiceInput");

  // Size the live capsule against the toolbar, including when chat is embedded in a narrow panel.
  const inlineWidth = showTimer ? "w-[clamp(9rem,50cqw,14rem)]" : "";

  return (
    <div ref={containerRef} className={`relative flex h-8 items-stretch overflow-visible rounded-pill border transition-colors duration-fast ${shell} ${inline ? `shrink-0 ${inlineWidth}` : ""}`}>
      {inline ? <span role="status" className="sr-only">{error?.title ?? statusMessage}</span> : null}
      {inline && (paused || (connecting && !reconnecting)) ? (
        <button
          type="button"
          data-testid="chat-task-workbench-composer-recording-cancel"
          aria-label={t(paused ? "chatComposer.discard" : "common.cancel")}
          title={t(paused ? "chatComposer.discard" : "common.cancel")}
          onClick={() => { micRef.current?.focus(); inline.discard(); }}
          className={`${INLINE_ACTION_CLASS} w-6 ${hover}`}
        >
          <X aria-hidden className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {inline && showTimer ? (
        <span
          data-testid={listening ? "chat-mic-listening" : paused ? "chat-task-workbench-composer-paused" : "chat-mic-connecting"}
          title={silenceHint ?? (reconnecting ? t("voice.reconnecting") : t(listening ? "chatComposer.voiceListening" : "chatComposer.voicePaused", { elapsed }))}
          className={`flex min-w-0 flex-1 items-center gap-1 ${paused ? "" : "pl-2"}`}
        >
          {silenceHint ? <AlertTriangle aria-hidden className="h-3.5 w-3.5 shrink-0" /> : listening ? <LevelBars level={level} expanded /> : null}
          {reconnecting ? <Loader2 aria-hidden className="h-3 w-3 shrink-0 animate-spin" /> : null}
          <span
            data-testid="chat-task-workbench-composer-recording-timer"
            className="shrink-0 whitespace-nowrap font-mono text-11 tabular-nums"
          >
            {elapsed}
          </span>
        </span>
      ) : null}
      {inline && listening ? (
        <button
          type="button"
          data-testid="chat-task-workbench-composer-recording-pause"
          aria-label={t("chatComposer.pause")}
          title={t("chatComposer.pause")}
          onClick={() => { micRef.current?.focus(); inline.pause(); }}
          className={`${INLINE_ACTION_CLASS} w-7 ${hover}`}
        >
          <Pause aria-hidden className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {done ? (
        <span
          data-testid="chat-task-workbench-composer-transcribed"
          title={statusMessage || undefined}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap pl-2 pr-1 text-11 text-success"
        >
          <Check aria-hidden className="h-3 w-3 shrink-0" />
          <span>{t("chatComposer.voiceTranscribedShort")}</span>
        </span>
      ) : null}
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
          <button
            type="button"
            ref={micRef}
            data-testid="chat-task-workbench-composer-mic"
            data-mic-status={status}
            data-voice-phase={phase}
            aria-pressed={listening}
            aria-busy={busy}
            aria-label={ariaLabel}
            aria-haspopup={setupBeforeRecording && !canStop && !paused && !busy ? "dialog" : undefined}
            aria-disabled={inline && busy ? true : undefined}
            disabled={(disabled && !(inline && canStop)) || (!inline && busy)}
            onClick={() => {
              if (busy) return;
              if (canStop) onStop();
              else if (paused) {
                if (onRequireSession()) onResume();
              } else {
                if (errorDismissed) setErrorDismissed(false);
                openRecording();
              }
            }}
            className={`flex items-center text-13 font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground ${hover} ${
              inline ? `justify-center gap-1 ${canStop ? "shrink-0 rounded-pill px-2"
                : showTimer || done ? "w-7 shrink-0 rounded-pill"
                : "rounded-pill px-2.5"}`
                : `gap-2 ${setupBeforeRecording ? "rounded-pill" : "rounded-l-pill"} pl-3.5 pr-3`
            }`}
          >
            {busy ? (
              <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
            ) : canStop ? (
              <Square aria-hidden className="h-3 w-3 fill-current" />
            ) : inline && paused ? (
              <Play aria-hidden className="h-3.5 w-3.5" />
            ) : (
              <Mic aria-hidden className="h-4 w-4 shrink-0" />
            )}
            {(!inline || canStop || (!showTimer && !done)) ? (
              <span
                data-testid={inline && busy ? (connecting ? "chat-mic-connecting" : "chat-mic-stopping") : undefined}
                className={inline ? (canStop ? "whitespace-nowrap [@container(max-width:25rem)]:sr-only" : "whitespace-nowrap") : undefined}
              >
                {mainText}
              </span>
            ) : null}
            {!inline && listening ? <LevelBars level={level} /> : null}
            {!inline && (listening || paused) ? (
              <span className="font-mono tabular-nums" data-testid="chat-task-workbench-composer-recording-timer">
                {elapsed}
              </span>
            ) : null}
          </button>
          </TooltipTrigger>
          <TooltipContent data-testid="chat-task-workbench-composer-mic-tooltip">
            {phase === "idle" ? t("chatComposer.voiceTooltip", { device: deviceText })
              : inline && canStop ? `${ariaLabel} · ${t("chatComposer.escapeRecording")}`
              : done ? t("chatComposer.speakAgain")
              : ariaLabel}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      {inline && paused ? (
        <button
          type="button"
          data-testid="chat-task-workbench-composer-recording-confirm"
          aria-label={t("chatComposer.done")}
          title={t("chatComposer.done")}
          onClick={() => { micRef.current?.focus(); onStop(); }}
          className={`${INLINE_ACTION_CLASS} w-7 ${hover}`}
        >
          <Check aria-hidden className="h-4 w-4" />
        </button>
      ) : null}
      {inline && done ? (
        <button
          type="button"
          data-testid="chat-task-workbench-composer-recording-undo"
          aria-label={t("chatComposer.undoTranscription")}
          title={t("chatComposer.undoTranscription")}
          disabled={disabled}
          onClick={() => { micRef.current?.focus(); inline.undo(); }}
          className={`${INLINE_ACTION_CLASS} w-7 ${hover}`}
        >
          <Undo2 aria-hidden className="h-3.5 w-3.5" />
        </button>
      ) : null}
      {!setupBeforeRecording && (
        <>
          <span aria-hidden className={`my-1.5 w-px ${divider}`} />
          <button
            type="button"
            data-testid="chat-task-workbench-composer-mic-devices"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t("chatComposer.deviceMenu")}
            title={t("chatComposer.deviceTitle", { device: deviceText })}
            disabled={disabled}
            onClick={() => setMenuOpen((v) => !v)}
            className={`flex w-7 items-center justify-center rounded-r-pill transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground ${hover}`}
          >
            <ChevronDown aria-hidden className="h-3.5 w-3.5" />
          </button>
        </>
      )}
      {error ? (
        <div data-testid="chat-mic-error" className="absolute bottom-full right-0 z-20 mb-2 w-52 rounded-lg border border-warning/30 bg-popover p-3 text-12 text-card-foreground shadow-md">
          <div className="flex items-start gap-2">
            <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <p className="min-w-0 flex-1 break-words">
              <strong className="block">{error.title}</strong>
              {error.description ? <span className="mt-1 block text-muted-foreground">{error.description}</span> : null}
            </p>
            <button
              type="button"
              aria-label={t("common.close")}
              title={t("common.close")}
              onClick={() => { micRef.current?.focus(); setErrorDismissed(true); }}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden className="h-3.5 w-3.5" />
            </button>
          </div>
          {error.actions.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {error.actions.map((action) => (
                <button
                  key={action.testId}
                  type="button"
                  data-testid={action.testId}
                  disabled={disabled}
                  onClick={action.onClick}
                  className="rounded-sm underline underline-offset-2 transition-colors duration-fast hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-disabled-foreground"
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {!setupBeforeRecording && menuOpen ? (
        <div
          role="menu"
          aria-label={t("chatComposer.deviceMenu")}
          data-testid="chat-task-workbench-composer-mic-devices-listbox"
          className="absolute bottom-full right-0 z-20 mb-1.5 w-64 rounded-lg border border-border bg-popover p-1 text-card-foreground shadow-md"
        >
          {silenceHint ? <p className="px-2 py-1.5 text-12 text-muted-foreground">{silenceHint}</p> : null}
          <p className="px-2 pb-1 pt-1.5 text-10 text-muted-foreground">{t("chatComposer.inputDevice")}{listening ? t("chatComposer.cannotSwitchRecording") : ""}</p>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={selectedDeviceId === null}
            disabled={canStop || busy}
            onClick={() => { onSelectDevice(null); setMenuOpen(false); }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-12 transition-colors duration-fast hover:bg-muted disabled:text-disabled-foreground"
          >
            <Check aria-hidden className={`h-3 w-3 shrink-0 ${selectedDeviceId === null ? "" : "invisible"}`} />
            <span className="truncate">{t("chatComposer.deviceDefault")}</span>
          </button>
          {devices.map((device, index) => (
            <button
              key={device.deviceId}
              type="button"
              role="menuitemradio"
              aria-checked={device.deviceId === selectedDeviceId}
              disabled={canStop || busy}
              onClick={() => { onSelectDevice(device.deviceId); setMenuOpen(false); }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-12 transition-colors duration-fast hover:bg-muted disabled:text-disabled-foreground"
            >
              <Check aria-hidden className={`h-3 w-3 shrink-0 ${device.deviceId === selectedDeviceId ? "" : "invisible"}`} />
              <span className="truncate">{device.label !== "" ? device.label : t("chatComposer.deviceAnonymous", { index: index + 1 })}</span>
            </button>
          ))}
          <div aria-hidden className="my-1 h-px bg-border-subtle" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={autoPause}
            data-testid="chat-task-workbench-composer-mic-silence-autopause"
            onClick={() => onAutoPauseChange(!autoPause)}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-12 transition-colors duration-fast hover:bg-muted"
          >
            <Check aria-hidden className={`h-3 w-3 shrink-0 ${autoPause ? "" : "invisible"}`} />
            <span className="min-w-0 flex-1 truncate">{t("chatComposer.autoPause")}</span>
            <span className="text-10 text-muted-foreground">{t("chatComposer.autoPauseDelay", { seconds: SILENCE_HINT_AFTER_SECONDS + SILENCE_AUTO_PAUSE_AFTER_SECONDS })}</span>
          </button>
        </div>
      ) : null}
      {setupBeforeRecording && <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent
          data-testid="chat-composer-recording-setup"
          onCloseAutoFocus={event => { event.preventDefault(); micRef.current?.focus(); }}
        >
          <DialogTitle>{t("chatComposer.deviceMenu")}</DialogTitle>
          <DialogDescription>{t("chatComposer.voiceSetupDescription")}</DialogDescription>
          <div className="flex min-w-0 flex-col gap-2">
            <span className="text-13 font-medium">{t("chatComposer.inputDevice")}</span>
            <Select
              aria-label={t("chatComposer.inputDevice")}
              value={devices.find(device => device.deviceId === selectedDeviceId)?.deviceId ?? ""}
              onValueChange={id => onSelectDevice(id || null)}
              options={[
                { value: "", label: t("chatComposer.deviceDefault") },
                ...devices.map((device, index) => ({
                  value: device.deviceId,
                  label: device.label || t("chatComposer.deviceAnonymous", { index: index + 1 }),
                })),
              ]}
            />
          </div>
          <Button type="button" variant="outline" role="checkbox" aria-checked={autoPause}
            data-testid="chat-task-workbench-composer-mic-silence-autopause"
            onClick={() => onAutoPauseChange(!autoPause)} className="justify-between gap-2">
            <span className="flex items-center gap-2">
              <Check aria-hidden className={`h-3.5 w-3.5 ${autoPause ? "" : "invisible"}`} />
              {t("chatComposer.autoPause")}
            </span>
            <span className="text-12 text-muted-foreground">{t("chatComposer.autoPauseDelay", {
              seconds: SILENCE_HINT_AFTER_SECONDS + SILENCE_AUTO_PAUSE_AFTER_SECONDS,
            })}</span>
          </Button>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setSetupOpen(false)}>{t("common.cancel")}</Button>
            <Button type="button" data-testid="chat-composer-recording-start" disabled={disabled || busy || canStop || paused}
              onClick={() => {
                if (!onRequireSession()) return;
                setSetupOpen(false);
                onStart();
              }}>
              {t("chatComposer.voiceStart")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
    </div>
  );
}
