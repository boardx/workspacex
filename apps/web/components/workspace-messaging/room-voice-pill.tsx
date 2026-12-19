"use client";

import * as React from "react";
import { Headphones, Mic, MicOff, PhoneOff, Radio, Settings2, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import type { VoiceMeshState } from "@/lib/workspace-messaging/webrtc-voice-mesh";

/**
 * Persistent Live WebRTC Voice Pill that stays active across 2D Chat, 2D Local Board,
 * and 3D Steelcase Spatial Office so teams talk fluidly without dropping audio when switching views.
 */
export function RoomVoicePill({
  roomName,
  voiceState,
  onJoin,
  onToggleMute,
  onToggleSpatial,
  onSelectInput,
  onLeave,
}: {
  roomName: string;
  voiceState: VoiceMeshState;
  onJoin: () => void;
  onToggleMute: () => void;
  onToggleSpatial: () => void;
  onSelectInput: (deviceId: string) => void;
  onLeave: () => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [showDevices, setShowDevices] = React.useState(false);

  if (!voiceState.joined) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onJoin}
        data-testid="room-join-voice-btn"
        className="h-8 gap-1.5 rounded-full border-primary/40 bg-primary/5 px-3 text-xs font-medium text-primary transition-colors hover:bg-primary/15"
      >
        <Headphones className="h-3.5 w-3.5" aria-hidden />
        <span>{isZh ? "加入实时语音" : "Join Live Voice"}</span>
      </Button>
    );
  }

  return (
    <div
      data-testid="room-live-voice-pill"
      className="relative flex flex-wrap items-center gap-1.5 rounded-full border border-success/40 bg-card px-2.5 py-1 shadow-sm"
    >
      <span className="flex items-center gap-1.5 text-xs font-medium text-card-foreground">
        <span
          className={cn(
            "inline-block h-2 w-2 rounded-full",
            voiceState.speaking ? "bg-success animate-ping" : "bg-success",
          )}
        />
        <span className="max-w-28 truncate">{roomName}</span>
        <span className="text-[10px] text-muted-foreground">
          {voiceState.rttMs > 0 ? `${voiceState.rttMs}ms` : isZh ? "WebRTC 就绪" : "WebRTC Ready"}
        </span>
      </span>

      {/* Live Audio Level Bars */}
      <div className="flex h-3.5 items-end gap-0.5 px-1" aria-hidden="true">
        {[20, 45, 70, 90].map((threshold) => (
          <span
            key={threshold}
            className={cn(
              "w-0.5 rounded-full transition-all",
              voiceState.audioLevel >= threshold && !voiceState.muted ? "h-3.5 bg-success" : "h-1 bg-muted-foreground/30",
            )}
          />
        ))}
      </div>

      <Button
        type="button"
        size="sm"
        variant={voiceState.muted ? "outline" : "primary"}
        className="h-6 gap-1 rounded-full px-2 text-[11px]"
        onClick={onToggleMute}
        aria-label={voiceState.muted ? (isZh ? "取消静音" : "Unmute") : (isZh ? "静音" : "Mute")}
      >
        {voiceState.muted ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
        <span>{voiceState.muted ? (isZh ? "已静音" : "Muted") : (isZh ? "发言中" : "Live")}</span>
      </Button>

      <Button
        type="button"
        size="icon"
        variant={voiceState.spatialAudioEnabled ? "secondary" : "ghost"}
        className="h-6 w-6 rounded-full"
        title={voiceState.spatialAudioEnabled ? (isZh ? "3D 空间音频已开启" : "3D spatial audio on") : (isZh ? "已切换普通立体声" : "Stereo audio")}
        aria-label={isZh ? "切换 3D 空间音频" : "Toggle 3D spatial audio"}
        onClick={onToggleSpatial}
      >
        {voiceState.spatialAudioEnabled ? <Volume2 className="h-3 w-3 text-primary" /> : <VolumeX className="h-3 w-3" />}
      </Button>

      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-6 w-6 rounded-full"
        title={isZh ? "切换麦克风设备" : "Switch microphone"}
        aria-label={isZh ? "切换麦克风设备" : "Switch microphone"}
        onClick={() => setShowDevices((v) => !v)}
      >
        <Settings2 className="h-3 w-3" />
      </Button>

      <Button
        type="button"
        size="icon"
        variant="destructive"
        className="h-6 w-6 rounded-full"
        title={isZh ? "挂断语音" : "Leave voice"}
        aria-label={isZh ? "挂断语音" : "Leave voice"}
        onClick={onLeave}
      >
        <PhoneOff className="h-3 w-3" />
      </Button>

      {showDevices && (
        <div
          role="dialog"
          aria-label={isZh ? "选择语音输入设备" : "Select audio input device"}
          className="absolute right-0 top-full z-40 mt-2 w-64 rounded-xl border border-border bg-popover p-2.5 text-xs shadow-lg"
        >
          <p className="mb-1.5 flex items-center gap-1 font-semibold text-card-foreground">
            <Radio className="h-3.5 w-3.5 text-primary" />
            {isZh ? "麦克风设备（支持回声消除）" : "Microphone (Echo Cancellation)"}
          </p>
          {voiceState.availableInputs.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {isZh ? "使用系统默认音频输入设备。" : "Using system default audio input."}
            </p>
          ) : (
            <ul className="space-y-1">
              {voiceState.availableInputs.map((dev) => (
                <li key={dev.deviceId}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectInput(dev.deviceId);
                      setShowDevices(false);
                    }}
                    className={cn(
                      "w-full truncate rounded-md px-2 py-1 text-left transition-colors hover:bg-muted",
                      voiceState.inputDeviceId === dev.deviceId && "bg-primary/10 font-medium text-primary",
                    )}
                  >
                    {dev.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {voiceState.errorMessage && (
            <p className="mt-2 rounded bg-muted px-2 py-1 text-[11px] text-muted-foreground">{voiceState.errorMessage}</p>
          )}
        </div>
      )}
    </div>
  );
}
