"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DeviceLevelTest } from "./chat-device-level-test";
import { navigateComposerOptions } from "./chat-composer-tools";
import { useI18n } from "@/lib/i18n/provider";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/locale";
import { translate, type MessageKey } from "@/lib/i18n/messages";
import { SILENCE_HINT_AFTER_SECONDS, SILENCE_AUTO_PAUSE_AFTER_SECONDS, type ComposerVoicePhase, type ComposerVoiceSession } from "@/lib/use-composer-voice-session";

import * as React from "react";
import { AlertTriangle, Check, ChevronDown, Loader2, Mic, Pause, Play, Square, Undo2, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useChatPopoverSlot } from "@/components/chat/chat-popover-coordinator";
import { voiceErrorStatus } from "@/components/chat/chat-composer-status-bar";
import { classifyMediaError } from "@/lib/live-recording";
import type { AsrDraftStatus, UseAsrDraftOptions } from "@/lib/use-asr-draft";

/**
 * 2026-09-02 composer 重设计——**一个按钮承载全部语音状态**的分段胶囊：
 *   语音（描边）→ 连接中（旋转）→ 停止（赭红实底：■ + 音量条 + 计时）→ 继续（赭红描边）
 *   → 出错时「重试」。主会话首次录音前确认转写方式，右侧箭头仅打开设备设置。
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
  devices = [],
  transport,
  refreshDevices,
  selectedDeviceId = null,
  onSelectDevice,
  autoPause,
  onAutoPauseChange,
  deviceMenuRequest = 0,
  hideDeviceMenu = false,
  toolsRef,
  compact = false,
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
  readonly devices?: readonly ComposerVoiceDevice[];
  readonly transport?: UseAsrDraftOptions["transport"];
  readonly refreshDevices?: () => void;
  readonly selectedDeviceId?: string | null;
  readonly onSelectDevice?: (deviceId: string | null) => void;
  readonly autoPause: boolean;
  readonly onAutoPauseChange?: (on: boolean) => void;
  /** 外部（状态栏「换麦克风」）请求打开设备菜单的计数。 */
  readonly deviceMenuRequest?: number;
  readonly hideDeviceMenu?: boolean;
  readonly toolsRef?: React.RefObject<HTMLButtonElement>;
  readonly compact?: boolean;
  readonly inline?: InlineDictation;
}): JSX.Element {
  const { locale, t } = useI18n();
  const [menuOpen, setMenuOpen] = useChatPopoverSlot("chat-composer-mic-devices");
  const containerRef = React.useRef<HTMLDivElement>(null);
  const micRef = React.useRef<HTMLButtonElement>(null);
  const [confirmStart, setConfirmStart] = React.useState(false);
  const acknowledged = React.useRef<typeof transport>(undefined);
  const deviceTrigger = React.useRef<HTMLButtonElement>(null);
  const shortcutUsed = React.useRef(false);
  const returnToTrigger = React.useCallback(() => {
    (shortcutUsed.current ? deviceTrigger.current : toolsRef?.current)?.focus();
    shortcutUsed.current = false;
  }, [toolsRef]);
  const [errorDismissed, setErrorDismissed] = React.useState(false);
  React.useEffect(() => {
    setErrorDismissed(false);
  }, [phase, inline?.error]);
  const lastRequestRef = React.useRef(deviceMenuRequest);
  React.useEffect(() => {
    if (deviceMenuRequest === lastRequestRef.current) return;
    lastRequestRef.current = deviceMenuRequest;
    setMenuOpen(true);
  }, [deviceMenuRequest, setMenuOpen]);
  React.useEffect(() => {
    if (!menuOpen) { shortcutUsed.current = false; return; }
    if (toolsRef) {
      const menu = containerRef.current?.querySelector<HTMLElement>('[role="menu"]');
      const selected = menu?.querySelector<HTMLButtonElement>('button[aria-checked="true"]:enabled');
      (selected ?? menu?.querySelector<HTMLButtonElement>("button:enabled") ?? menu)?.focus();
    }
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        returnToTrigger();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, setMenuOpen, toolsRef, returnToTrigger]);

  const listening = phase === "listening";
  const paused = phase === "paused";
  const canStop = listening || reconnecting;
  const busy = (phase === "connecting" && !reconnecting) || phase === "stopping";
  const inputs = devices.filter((device) => device.deviceId !== "default" && device.deviceId !== "");
  const deviceText = describeVoiceDevice(inputs, selectedDeviceId, locale);
  const defaultLabel = devices.find((device) => device.deviceId === "default")?.label;
  const routeHint = transport && t(transport === "desktop" ? "chatComposer.transcribePolicy"
    : transport === "local" ? "chatComposer.transcribeLocal" : "chatComposer.transcribeCloud");
  const deviceLocked = disabled || canStop || busy;
  const ariaLabel = canStop ? t("chatComposer.voiceStop") : paused ? t("chatComposer.voiceResume") : t(LABEL_BY_STATUS[status]);
  const elapsed = formatElapsed(elapsedSeconds);
  const micWarning = !hideDeviceMenu && listening ? inline?.error : null;
  const silenceHint = micWarning ?? (listening && inline?.silenceHint
    ? t("chatComposer.voiceSilentInline") + (autoPause
      ? t("chatComposer.voiceAutoPauseHint", { seconds: SILENCE_HINT_AFTER_SECONDS + SILENCE_AUTO_PAUSE_AFTER_SECONDS })
      : "")
    : null);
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
    setMenuOpen(false);
    if (compact && transport && acknowledged.current !== transport) {
      setConfirmStart(true);
      return;
    }
    onStart();
  };
  let error: ReturnType<typeof voiceErrorStatus> | null = null;
  if (inline && !errorDismissed && !menuOpen) {
    if (micWarning) {
      error = { title: micWarning, description: null, actions: [] };
    } else if (phase === "error") {
      error = voiceErrorStatus({ status, error: inline.error, errorReason: inline.errorReason }, {
        onRetry: () => { micRef.current?.focus(); openRecording(); },
        retryTestId: "chat-task-workbench-composer-mic-retry",
        helpTestId: "chat-task-workbench-composer-mic-permission-help",
      }, locale);
    }
  }
  const actions = [...(error?.actions ?? [])];
  if (error && !hideDeviceMenu && onSelectDevice && inline?.errorReason === null && (listening || status === "error")) {
    actions.push({
      label: t(listening ? "chatComposer.stopAndChooseMicrophone" : "chatComposer.changeMicrophone"),
      testId: "chat-task-workbench-composer-mic-change",
      onClick: () => {
        if (listening) onStop();
        setMenuOpen(true);
      },
    });
  }

  const iconOnly = compact && inline && phase === "idle";
  const shell = iconOnly
    ? "border-transparent text-card-foreground"
    : listening
    ? "border-destructive bg-destructive text-destructive-foreground"
    : paused
      ? "border-destructive bg-panel-alt text-destructive"
      : "border-border bg-panel-alt text-card-foreground";
  const divider = listening ? "bg-destructive-foreground/30" : "bg-border";
  const hover = listening ? "hover:bg-destructive/90" : "hover:bg-muted";
  const connecting = phase === "connecting";
  const mainText = canStop ? t("chatComposer.stop")
    : connecting ? t(transport === "local" ? "chatComposer.prepareDictation" : "chatComposer.voiceConnectingShort")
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
              iconOnly ? "w-8 justify-center rounded-lg" :
              inline ? `justify-center gap-1 ${canStop ? "shrink-0 rounded-pill px-2"
                : showTimer || done ? "w-7 shrink-0 rounded-pill"
                : "rounded-pill px-2.5"}`
                : `gap-2 ${hideDeviceMenu ? "rounded-pill" : "rounded-l-pill"} pl-3.5 pr-3`
            }`}
          >
            {busy ? (
              <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
            ) : canStop ? (
              <Square aria-hidden className="h-3 w-3 fill-current" />
            ) : inline && paused ? (
              <Play aria-hidden className="h-3.5 w-3.5" />
            ) : (
              <Mic aria-hidden className={iconOnly ? "h-5 w-5 shrink-0" : "h-4 w-4 shrink-0"} />
            )}
            {(!inline || canStop || (!showTimer && !done)) ? (
              <span
                data-testid={inline && busy ? (connecting ? "chat-mic-connecting" : "chat-mic-stopping") : undefined}
                className={iconOnly ? "sr-only" : inline ? (canStop ? "whitespace-nowrap [@container(max-width:25rem)]:sr-only" : "whitespace-nowrap") : undefined}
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
            {phase === "idle" ? [t("chatComposer.voiceTooltip", { device: deviceText }), routeHint].filter(Boolean).join(" · ")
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
      {confirmStart && (
        <Dialog open onOpenChange={setConfirmStart}>
          <DialogContent className="max-w-sm" onCloseAutoFocus={event => {
            event.preventDefault();
            micRef.current?.focus();
          }}>
            <DialogTitle>{t("chatComposer.voiceConfirm")}</DialogTitle>
            <DialogDescription>{routeHint}</DialogDescription>
            <p className="truncate text-13 text-muted-foreground">{deviceText}</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" data-testid="chat-mic-cancel-start" onClick={() => setConfirmStart(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="button" disabled={deviceLocked} data-testid="chat-mic-confirm-start" onClick={() => {
                if (deviceLocked) return;
                acknowledged.current = transport;
                setConfirmStart(false);
                onStart();
              }}>{t("chatComposer.voiceStart")}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      {!hideDeviceMenu && (!toolsRef || iconOnly) && (
        <>
          {!iconOnly ? <span aria-hidden className={`my-1.5 w-px ${divider}`} /> : null}
          <button
            type="button"
            ref={deviceTrigger}
            data-testid={toolsRef ? "chat-mic-devices-toggle" : "chat-task-workbench-composer-mic-devices"}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={t("chatComposer.deviceMenu")}
            title={t("chatComposer.deviceTitle", { device: deviceText })}
            disabled={disabled}
            onClick={() => {
              shortcutUsed.current = !menuOpen;
              setMenuOpen(v => !v);
            }}
            className={`flex ${inline ? "w-6 shrink-0" : "w-7"} items-center justify-center ${iconOnly ? "rounded-lg text-muted-foreground" : "rounded-r-pill"} transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:bg-disabled disabled:text-disabled-foreground ${hover}`}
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
          {actions.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {actions.map((action) => (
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
      {!hideDeviceMenu && menuOpen ? (
        <div
          role="menu"
          onKeyDown={(event) => navigateComposerOptions(event)}
          onBlur={(event) => {
            if (toolsRef && event.relatedTarget && event.relatedTarget !== deviceTrigger.current
              && !event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
          }}
          tabIndex={-1}
          aria-label={t("chatComposer.deviceMenu")}
          data-testid="chat-task-workbench-composer-mic-devices-listbox"
          className="absolute bottom-full right-0 z-20 mb-1.5 max-h-64 w-64 max-w-[calc(100vw-5rem)] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-card-foreground shadow-md"
        >
          {routeHint && <p className="border-b border-border-subtle px-2 py-1.5 text-12 text-muted-foreground">{routeHint}</p>}
          {silenceHint ? <p className="px-2 py-1.5 text-12 text-muted-foreground">{silenceHint}</p> : null}
          <p className="px-2 pb-1 pt-1.5 text-10 text-muted-foreground">{t("chatComposer.inputDevice")}{listening ? t("chatComposer.cannotSwitchRecording") : ""}</p>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={selectedDeviceId === null}
            aria-label={defaultLabel ? t("chatComposer.deviceDefault") + " · " + defaultLabel : undefined}
            disabled={deviceLocked}
            onClick={() => { onSelectDevice?.(null); setMenuOpen(false); returnToTrigger(); }}
            className="flex h-10 w-full items-center gap-2 rounded-md px-2 text-left text-12 transition-colors duration-fast hover:bg-muted disabled:text-disabled-foreground"
          >
            <Check aria-hidden className={`h-3 w-3 shrink-0 ${selectedDeviceId === null ? "" : "invisible"}`} />
            <span className="min-w-0 flex-1 truncate" title={defaultLabel}>{defaultLabel || t("chatComposer.deviceDefault")}</span>
            {defaultLabel && <span className="shrink-0 text-11 text-muted-foreground">{t("chatComposer.systemInput")}</span>}
          </button>
          {inputs.length === 0 && <p className="px-2 py-1.5 text-12 text-muted-foreground">{t("audioInput.empty")}</p>}
          {refreshDevices && !deviceLocked && inputs.every((device) => !device.label) && (
            <MicrophoneAccess refresh={refreshDevices} />
          )}
          {inputs.map((device, index) => (
            <button
              key={device.deviceId}
              type="button"
              role="menuitemradio"
              aria-checked={device.deviceId === selectedDeviceId}
              disabled={deviceLocked}
              onClick={() => { onSelectDevice?.(device.deviceId); setMenuOpen(false); returnToTrigger(); }}
              className="flex h-10 w-full items-center gap-2 rounded-md px-2 text-left text-12 transition-colors duration-fast hover:bg-muted disabled:text-disabled-foreground"
            >
              <Check aria-hidden className={`h-3 w-3 shrink-0 ${device.deviceId === selectedDeviceId ? "" : "invisible"}`} />
              <span className="truncate" title={device.label || undefined}>{device.label !== "" ? device.label : t("chatComposer.deviceAnonymous", { index: index + 1 })}</span>
            </button>
          ))}
          {compact && !deviceLocked && <DeviceLevelTest key={selectedDeviceId ?? ""} deviceId={selectedDeviceId} />}
          {onAutoPauseChange && <>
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
          </>}
        </div>
      ) : null}
    </div>
  );
}

/** Request permission only on explicit action. Never pass the probe stream to ASR. */
function MicrophoneAccess({ refresh }: { refresh: () => void }) {
  const { t } = useI18n();
  const [pending, setPending] = React.useState(false);
  const [failure, setFailure] = React.useState<MessageKey | null>(null);
  const request = async () => {
    setPending(true);
    setFailure(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      try { refresh(); }
      finally { stream.getTracks().forEach((track) => track.stop()); }
    } catch (error) {
      const { kind } = classifyMediaError(error);
      setFailure(kind === "permission-denied" ? "rec.error.permission-denied"
        : kind === "no-microphone" ? "rec.error.no-microphone" : "rec.error.capture-failed");
    } finally {
      setPending(false);
    }
  };
  return <>
    <button
      type="button"
      role="menuitem"
      disabled={pending}
      onClick={() => void request()}
      className="w-full rounded-md px-2 py-1.5 text-left text-12 text-primary transition-colors duration-fast hover:bg-muted disabled:text-disabled-foreground"
    >
      {t(pending ? "chatComposer.allowDevicesPending" : "chatComposer.allowDevices")}
    </button>
    {failure && <p role="alert" className="px-2 py-1.5 text-12 text-destructive">{t(failure)}</p>}
  </>;
}
