"use client";

import * as React from "react";
import { Wifi, WifiOff, RefreshCw, Sparkles, Circle, Bot } from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { getDigitalExpertProfile, isDigitalExpertUser } from "@/lib/workspace-messaging/digital-experts";
import type { YjsConnectionState } from "@/lib/workspace-messaging/yjs-client";

export const PRESENCE_META: Record<
  WorkspacePresence,
  { label: string; labelEn: string; dotClass: string; ringClass: string }
> = {
  online: { label: "在线", labelEn: "Online", dotClass: "bg-success", ringClass: "ring-success/30" },
  away: { label: "离开", labelEn: "Away", dotClass: "bg-warning", ringClass: "ring-warning/30" },
  busy: { label: "忙碌", labelEn: "Busy", dotClass: "bg-destructive", ringClass: "ring-destructive/30" },
  dnd: { label: "勿扰", labelEn: "Do Not Disturb", dotClass: "bg-destructive", ringClass: "ring-destructive/30" },
  in_huddle: { label: "会议中", labelEn: "In Huddle", dotClass: "bg-primary", ringClass: "ring-primary/30" },
  reconnecting: { label: "重连中", labelEn: "Reconnecting", dotClass: "bg-warning animate-pulse", ringClass: "ring-warning/30" },
  offline: { label: "离线", labelEn: "Offline", dotClass: "bg-muted-foreground/40", ringClass: "ring-muted-foreground/20" },
};

const AVATAR_COLORS = [
  "bg-primary",
  "bg-secondary-foreground",
  "bg-success",
  "bg-warning",
  "bg-destructive",
  "bg-accent-foreground",
];

function colorIndex(seed: string): number {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % AVATAR_COLORS.length;
}

export const UserPresenceAvatar = React.memo(function UserPresenceAvatar({
  userId,
  displayName,
  avatarUrl,
  presence = "offline",
  size = "md",
  showDot = true,
  className,
}: {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  presence?: WorkspacePresence;
  size?: "xs" | "sm" | "md" | "lg";
  showDot?: boolean;
  className?: string;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const meta = PRESENCE_META[presence] ?? PRESENCE_META.offline;
  const metaLabel = isZh ? meta.label : meta.labelEn;
  const isExpert = isDigitalExpertUser(userId, displayName);
  const expertProfile = isExpert ? getDigitalExpertProfile(userId, displayName) : null;
  const dims =
    size === "xs"
      ? "h-6 w-6 text-[10px]"
      : size === "sm"
        ? "h-7 w-7 text-xs"
        : size === "lg"
          ? "h-11 w-11 text-base"
          : "h-8 w-8 text-xs";
  const iconDims =
    size === "xs"
      ? "h-3.5 w-3.5"
      : size === "sm"
        ? "h-4 w-4"
        : size === "lg"
          ? "h-5 w-5"
          : "h-4 w-4";
  const dotDims = size === "lg" ? "h-3 w-3" : "h-2.5 w-2.5";
  const initials = (displayName || userId).trim().slice(0, 2).toUpperCase();

  return (
    <span
      className={cn("relative inline-flex shrink-0 items-center justify-center", className)}
      data-actor-kind={isExpert ? "digital-expert" : "human"}
    >
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt={displayName}
          className={cn(isExpert ? "rounded-xl" : "rounded-full", "object-cover", dims)}
        />
      ) : isExpert ? (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-xl bg-gradient-to-br font-semibold text-primary-foreground shadow-xs ring-1 ring-primary/30 select-none",
            dims,
            expertProfile?.accentGradient ?? "from-primary to-primary/80",
          )}
          aria-hidden="true"
        >
          <Bot className={iconDims} />
        </span>
      ) : (
        <span
          className={cn(
            "inline-flex items-center justify-center rounded-full font-semibold text-white select-none",
            dims,
            AVATAR_COLORS[colorIndex(userId)],
          )}
          aria-hidden="true"
        >
          {initials}
        </span>
      )}
      {showDot && (
        <span
          title={isExpert ? (isZh ? "AI 数字专家 · 随时待命" : "AI Digital Expert · Ready") : metaLabel}
          aria-label={isExpert ? (isZh ? "AI 数字专家 · 随时待命" : "AI Digital Expert · Ready") : metaLabel}
          className={cn(
            "absolute -bottom-0.5 -right-0.5 inline-flex items-center justify-center rounded-full ring-2 ring-background",
            dotDims,
            isExpert ? "bg-primary" : meta.dotClass,
          )}
        >
          {!isExpert && (presence === "online" || presence === "in_huddle") && (
            <span
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-0 rounded-full animate-wsx-presence-pulse motion-reduce:hidden",
                presence === "in_huddle" ? "bg-primary" : "bg-success",
              )}
            />
          )}
        </span>
      )}
    </span>
  );
});

export function YjsConnectionBadge({
  state,
  onReconnect,
}: {
  state: YjsConnectionState;
  onReconnect: () => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const isLocalEdition = useEdition() === "local";
  const isLocalStandby = isLocalEdition && state === "offline";
  const label =
    state === "connected"
      ? (isZh ? "Yjs 实时同步" : "Yjs Live Sync")
      : state === "connecting"
        ? (isZh ? "正在连接…" : "Connecting…")
        : state === "reconnecting"
          ? (isZh ? "正在重连…" : "Reconnecting…")
          : isLocalStandby
            ? (isZh ? "本地优先模式" : "Local-First Mode")
            : (isZh ? "离线模式" : "Offline Mode");

  return (
    <div className="flex items-center gap-1.5" data-testid="yjs-connection-badge" data-state={state}>
      <span
        className={cn(
          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium",
          state === "connected"
            ? "bg-success/10 text-success"
            : isLocalStandby
              ? "bg-primary/10 text-primary"
              : state === "offline"
                ? "bg-destructive/10 text-destructive"
                : "bg-warning/10 text-warning",
        )}
      >
        {state === "connected" ? (
          <Wifi className="h-3 w-3" aria-hidden />
        ) : (
          <WifiOff className="h-3 w-3" aria-hidden />
        )}
        <span>{label}</span>
      </span>
      {state !== "connected" && (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-6 w-6"
          onClick={onReconnect}
          aria-label={isZh ? "重新连接 Yjs" : "Reconnect Yjs"}
          title={isZh ? "重新连接" : "Reconnect"}
        >
          <RefreshCw className="h-3 w-3" />
        </Button>
      )}
    </div>
  );
}

const STATUS_OPTIONS: readonly { value: "online" | "away" | "busy" | "dnd"; label: string; labelEn: string }[] = [
  { value: "online", label: "在线", labelEn: "Online" },
  { value: "away", label: "暂时离开", labelEn: "Away" },
  { value: "busy", label: "专注中", labelEn: "Focusing" },
  { value: "dnd", label: "勿扰模式", labelEn: "Do Not Disturb" },
];

const QUICK_STATUS_PRESETS = [
  { emoji: "💻", text: "编码开发中", textEn: "Coding" },
  { emoji: "🎧", text: "在开会 / 讨论中", textEn: "In a huddle" },
  { emoji: "☕", text: "休息片刻", textEn: "Coffee break" },
  { emoji: "🚀", text: "冲刺交付中", textEn: "Shipping sprint" },
];

export function SelfPresencePicker({
  displayName,
  userId,
  presence,
  statusEmoji,
  statusText,
  onChange,
}: {
  displayName: string;
  userId: string;
  presence: "online" | "away" | "busy" | "dnd" | "in_huddle";
  statusEmoji: string | null;
  statusText: string | null;
  onChange: (next: { presence: "online" | "away" | "busy" | "dnd"; statusEmoji: string | null; statusText: string | null }) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [open, setOpen] = React.useState(false);
  const [emoji, setEmoji] = React.useState(statusEmoji ?? "");
  const [text, setText] = React.useState(statusText ?? "");

  React.useEffect(() => {
    setEmoji(statusEmoji ?? "");
    setText(statusText ?? "");
  }, [statusEmoji, statusText]);

  const effectivePresence = presence === "in_huddle" ? "online" : presence;
  const presenceDisplay = isZh ? PRESENCE_META[presence].label : PRESENCE_META[presence].labelEn;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        data-testid="self-presence-trigger"
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted"
      >
        <UserPresenceAvatar userId={userId} displayName={displayName} presence={presence} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-card-foreground">{displayName}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {statusEmoji || statusText ? `${statusEmoji ?? ""} ${statusText ?? ""}`.trim() : presenceDisplay}
          </div>
        </div>
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={isZh ? "设置在线状态" : "Set status"}
          className="absolute bottom-full left-0 z-40 mb-2 w-64 rounded-xl border border-border bg-popover p-3 shadow-lg"
        >
          <p className="mb-2 text-xs font-semibold text-card-foreground">
            {isZh ? "在线状态（Yjs 实时同步）" : "Presence (Yjs Live Sync)"}
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange({ presence: opt.value, statusEmoji: emoji || null, statusText: text || null });
                  setOpen(false);
                }}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors",
                  effectivePresence === opt.value
                    ? "border-primary bg-primary/10 font-medium text-card-foreground"
                    : "border-transparent bg-muted/50 text-muted-foreground hover:bg-muted",
                )}
              >
                <Circle className={cn("h-2.5 w-2.5 fill-current", PRESENCE_META[opt.value].dotClass.replace("bg-", "text-"))} />
                <span>{isZh ? opt.label : opt.labelEn}</span>
              </button>
            ))}
          </div>

          <div className="mt-3 border-t border-border pt-2.5">
            <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">
              {isZh ? "自定义状态" : "Custom status"}
            </p>
            <div className="flex gap-1.5">
              <Input
                value={emoji}
                onChange={(e) => setEmoji(e.target.value.slice(0, 4))}
                placeholder="😀"
                className="h-8 w-12 px-2 text-center text-sm"
                aria-label={isZh ? "状态表情" : "Status emoji"}
              />
              <Input
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 80))}
                placeholder={isZh ? "正在做什么…" : "What are you working on…"}
                className="h-8 flex-1 text-xs"
                aria-label={isZh ? "状态文字" : "Status text"}
              />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {QUICK_STATUS_PRESETS.map((preset) => {
                const labelText = isZh ? preset.text : preset.textEn;
                return (
                  <button
                    key={preset.text}
                    type="button"
                    onClick={() => {
                      setEmoji(preset.emoji);
                      setText(labelText);
                    }}
                    className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted/80 hover:text-card-foreground"
                  >
                    {preset.emoji} {labelText}
                  </button>
                );
              })}
            </div>
            <div className="mt-2.5 flex justify-end gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => {
                  setEmoji("");
                  setText("");
                  onChange({ presence: effectivePresence, statusEmoji: null, statusText: null });
                  setOpen(false);
                }}
              >
                {isZh ? "清除" : "Clear"}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 text-xs"
                onClick={() => {
                  onChange({ presence: effectivePresence, statusEmoji: emoji.trim() || null, statusText: text.trim() || null });
                  setOpen(false);
                }}
              >
                {isZh ? "保存" : "Save"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
