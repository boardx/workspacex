"use client";

import React, { useMemo, useState } from "react";

export type CommsHubMode = "text" | "voice" | "video" | "3d";
export type CommsYjsSyncState = "synced" | "reconnecting" | "offline";

export interface CommsHubPeer {
  id: string;
  displayName: string;
  status: "online" | "idle" | "dnd" | "in_call";
  speaking: boolean;
  muted: boolean;
  zoneId: string | null;
}

export interface CommsHubMessage {
  id: string;
  authorName: string;
  body: string;
  createdAtLabel: string;
  threadReplyCount: number;
  unread: boolean;
}

export interface CommsHubNotification {
  id: string;
  channelId: string;
  kind: "huddle_ring" | "3d_knock" | "direct_mention" | "dm" | "thread_reply" | "channel_broadcast";
  senderName: string;
  summary: string;
  coalescedCount: number;
  read: boolean;
}

export interface CommsHubTelemetry {
  meshPeerCount: number;
  meshEdges: number;
  observerOverflow: number;
  activeSpeakerCount: number;
  videoTierLabel: "720p@30fps" | "360p@24fps" | "180p@15fps";
}

export const MAX_HUB_MESH_PEERS = 10;

export function computeCommsHubTelemetry(peers: readonly CommsHubPeer[]): CommsHubTelemetry {
  const total = peers.length;
  const meshPeerCount = Math.min(MAX_HUB_MESH_PEERS, total);
  const observerOverflow = Math.max(0, total - MAX_HUB_MESH_PEERS);
  const meshEdges = (meshPeerCount * Math.max(0, meshPeerCount - 1)) / 2;
  const activeSpeakerCount = peers.filter((p) => p.speaking).length;

  let videoTierLabel: CommsHubTelemetry["videoTierLabel"] = "720p@30fps";
  if (meshPeerCount >= 8) {
    videoTierLabel = "180p@15fps";
  } else if (meshPeerCount >= 4) {
    videoTierLabel = "360p@24fps";
  }

  return {
    meshPeerCount,
    meshEdges,
    observerOverflow,
    activeSpeakerCount,
    videoTierLabel,
  };
}

export function filterCommsMessages(
  messages: readonly CommsHubMessage[],
  query: string,
): CommsHubMessage[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...messages];
  }
  return messages.filter(
    (m) => m.body.toLowerCase().includes(needle) || m.authorName.toLowerCase().includes(needle),
  );
}

export interface MultiplayerCommsHubProps {
  channelId: string;
  clientPlatform?: "desktop" | "browser";
  yjsSyncState?: CommsYjsSyncState;
  pendingOutboxCount?: number;
  typingUsers?: readonly string[];
  peers: readonly CommsHubPeer[];
  messages: readonly CommsHubMessage[];
  notifications: readonly CommsHubNotification[];
  onModeChange?: (mode: CommsHubMode) => void;
  onSendMessage?: (text: string) => void;
  onToggleDnd?: (enabled: boolean) => void;
  onRetryOutbox?: () => void;
}

const SMART_REPLY_SUGGESTIONS = [
  "收到，立即跟进",
  "同意，我们切到语音快速对齐",
  "已确认，稍后同步结果",
] as const;

const MODE_TABS: ReadonlyArray<{ id: CommsHubMode; label: string }> = [
  { id: "text", label: "Text" },
  { id: "voice", label: "Voice" },
  { id: "video", label: "Video" },
  { id: "3d", label: "3D" },
];

export function MultiplayerCommsHub({
  channelId,
  clientPlatform = "desktop",
  yjsSyncState = "synced",
  pendingOutboxCount = 0,
  typingUsers = [],
  peers,
  messages,
  notifications,
  onModeChange,
  onSendMessage,
  onToggleDnd,
  onRetryOutbox,
}: MultiplayerCommsHubProps) {
  const [mode, setMode] = useState<CommsHubMode>("text");
  const [micMuted, setMicMuted] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [denoiseEnabled, setDenoiseEnabled] = useState(true);
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const [catchUpOpen, setCatchUpOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dndEnabled, setDndEnabled] = useState(false);
  const [channelMuted, setChannelMuted] = useState(false);
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [composerText, setComposerText] = useState("");

  const telemetry = useMemo(() => computeCommsHubTelemetry(peers), [peers]);
  const visibleMessages = useMemo(
    () => filterCommsMessages(messages, searchQuery),
    [messages, searchQuery],
  );
  const unreadMessages = useMemo(() => messages.filter((m) => m.unread), [messages]);
  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.read && !readIds.has(n.id)).length,
    [notifications, readIds],
  );

  const localAiBadge =
    clientPlatform === "desktop" ? "Local AI · Runtime 2.0" : "Local AI · Browser WebGPU";

  const yjsLabel =
    yjsSyncState === "synced"
      ? "Yjs Synced"
      : yjsSyncState === "reconnecting"
        ? "Yjs Reconnecting"
        : "Yjs Offline";

  const handleModeSelect = (nextMode: CommsHubMode) => {
    setMode(nextMode);
    onModeChange?.(nextMode);
  };

  const handleSend = () => {
    const trimmed = composerText.trim();
    if (!trimmed) return;
    onSendMessage?.(trimmed);
    setComposerText("");
  };

  const handleToggleDnd = () => {
    const next = !dndEnabled;
    setDndEnabled(next);
    onToggleDnd?.(next);
  };

  const handleMarkAllRead = () => {
    setReadIds(new Set(notifications.map((n) => n.id)));
  };

  return (
    <section
      aria-label={`Multiplayer Comms Hub #${channelId}`}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground"
    >
      {/* Header: Channel, 4-Mode Switcher, Telemetry Pills & Notification Bell */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-card-foreground">#{channelId}</h2>
          <div
            role="tablist"
            aria-label="Communication Mode"
            className="flex items-center gap-1 rounded-md bg-muted p-1"
          >
            {MODE_TABS.map((tab) => {
              const selected = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleModeSelect(tab.id)}
                  className={
                    selected
                      ? "rounded px-2.5 py-1 text-xs font-medium bg-primary text-primary-foreground transition-colors"
                      : "rounded px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-card hover:text-card-foreground transition-colors"
                  }
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="comms-p2p-pill"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-card-foreground"
          >
            P2P Mesh {telemetry.meshPeerCount}/{MAX_HUB_MESH_PEERS}
          </span>
          <span
            data-testid="comms-yjs-pill"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-card-foreground"
          >
            {yjsLabel}
          </span>
          <span
            data-testid="comms-local-ai-badge"
            className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs text-card-foreground"
          >
            {localAiBadge}
          </span>
          <button
            type="button"
            data-testid="comms-notif-toggle"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-card-foreground hover:bg-muted transition-colors"
          >
            <span>Alerts</span>
            <span
              data-testid="comms-notif-badge"
              className="rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground"
            >
              {unreadNotifCount}
            </span>
          </button>
        </div>
      </header>

      {/* Observer Capacity Fallback Banner (>10 peers) */}
      {telemetry.observerOverflow > 0 && (
        <div
          data-testid="comms-observer-banner"
          className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-warning"
        >
          Zero-server WebRTC Full-Mesh is capped at {MAX_HUB_MESH_PEERS} active A/V peers.{" "}
          {telemetry.observerOverflow} additional participants are in text-only observer mode.
        </div>
      )}

      {/* Yjs Offline Outbox Queue Banner */}
      {yjsSyncState !== "synced" && pendingOutboxCount > 0 && (
        <div
          data-testid="comms-outbox-banner"
          className="flex items-center justify-between rounded-md border border-border bg-muted px-3 py-2 text-xs text-card-foreground"
        >
          <span>{pendingOutboxCount} offline messages queued in Yjs outbox.</span>
          <button
            type="button"
            data-testid="comms-retry-outbox"
            onClick={() => onRetryOutbox?.()}
            className="rounded bg-primary px-2.5 py-1 text-xs text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Sync Now
          </button>
        </div>
      )}

      {/* Friendly Notification Center Drawer */}
      {notifOpen && (
        <div
          data-testid="comms-notif-drawer"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-card-foreground">
              Friendly Notifications (Quiet Hours: 22:00 - 08:00)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="comms-toggle-dnd"
                aria-pressed={dndEnabled}
                onClick={handleToggleDnd}
                className="rounded border border-border bg-card px-2 py-0.5 text-xs text-card-foreground hover:bg-muted transition-colors"
              >
                {dndEnabled ? "DND On" : "DND Off"}
              </button>
              <button
                type="button"
                data-testid="comms-toggle-channel-mute"
                aria-pressed={channelMuted}
                onClick={() => setChannelMuted((prev) => !prev)}
                className="rounded border border-border bg-card px-2 py-0.5 text-xs text-card-foreground hover:bg-muted transition-colors"
              >
                {channelMuted ? "Channel Muted" : "Mute Channel"}
              </button>
              <button
                type="button"
                data-testid="comms-mark-all-read"
                onClick={handleMarkAllRead}
                className="rounded bg-primary px-2 py-0.5 text-xs text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                Mark All Read
              </button>
            </div>
          </div>

          {notifications.length === 0 ? (
            <p className="text-muted-foreground">All caught up. No pending alerts.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {notifications.map((n) => (
                <li
                  key={n.id}
                  className="flex items-center justify-between rounded border border-border bg-card px-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2">
                    {n.kind === "direct_mention" && (
                      <span className="rounded bg-primary px-1.5 py-0.5 text-xs text-primary-foreground">
                        @Mention
                      </span>
                    )}
                    <span className="text-card-foreground">{n.summary}</span>
                  </div>
                  {n.coalescedCount > 1 && (
                    <span className="text-muted-foreground">{n.coalescedCount} updates</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Voice / Video / 3D Stage */}
      {mode !== "text" && (
        <div
          data-testid="comms-mesh-stage"
          className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-medium text-card-foreground">
              Zero-Server P2P Mesh ({telemetry.meshPeerCount} peers, {telemetry.meshEdges} links)
            </span>
            <span data-testid="comms-video-tier" className="text-muted-foreground">
              Adaptive Tier: {telemetry.videoTierLabel}
            </span>
          </div>
          {mode === "3d" && (
            <div
              data-testid="comms-3d-spatial-panel"
              className="rounded border border-border bg-card px-2.5 py-1.5 text-muted-foreground"
            >
              3D Spatial Voice active: distance attenuation + private booth isolation enabled.
            </div>
          )}
        </div>
      )}

      {/* Local AI & Media Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="comms-toggle-mic"
            aria-pressed={micMuted}
            onClick={() => setMicMuted((prev) => !prev)}
            className="rounded border border-border bg-card px-2.5 py-1 text-card-foreground hover:bg-muted transition-colors"
          >
            {micMuted ? "Mic Muted" : "Mic Live"}
          </button>
          <button
            type="button"
            data-testid="comms-toggle-screenshare"
            aria-pressed={screenSharing}
            onClick={() => setScreenSharing((prev) => !prev)}
            className="rounded border border-border bg-card px-2.5 py-1 text-card-foreground hover:bg-muted transition-colors"
          >
            {screenSharing ? "Stop Share" : "Share Screen"}
          </button>
          <button
            type="button"
            data-testid="comms-toggle-denoise"
            aria-pressed={denoiseEnabled}
            onClick={() => setDenoiseEnabled((prev) => !prev)}
            className="rounded border border-border bg-card px-2.5 py-1 text-card-foreground hover:bg-muted transition-colors"
          >
            {denoiseEnabled ? "Local Denoise On" : "Local Denoise Off"}
          </button>
          <button
            type="button"
            data-testid="comms-toggle-captions"
            aria-pressed={captionsOpen}
            onClick={() => setCaptionsOpen((prev) => !prev)}
            className="rounded border border-border bg-card px-2.5 py-1 text-card-foreground hover:bg-muted transition-colors"
          >
            Live Captions
          </button>
          <button
            type="button"
            data-testid="comms-open-catchup"
            aria-pressed={catchUpOpen}
            onClick={() => setCatchUpOpen((prev) => !prev)}
            className="rounded border border-border bg-card px-2.5 py-1 text-card-foreground hover:bg-muted transition-colors"
          >
            Local Catch-Up ({unreadMessages.length})
          </button>
        </div>

        <input
          type="search"
          data-testid="comms-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search messages (CJK / EN)..."
          className="rounded border border-border bg-card px-2.5 py-1 text-xs text-card-foreground placeholder:text-muted-foreground"
        />
      </div>

      {/* Live Captions Box */}
      {captionsOpen && (
        <div
          data-testid="comms-live-captions-box"
          className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-card-foreground"
        >
          Local Whisper Live Captions ready (zero cloud egress).
        </div>
      )}

      {/* Local Unread Catch-Up Summary Drawer */}
      {catchUpOpen && (
        <div
          data-testid="comms-catchup-panel"
          className="flex flex-col gap-1 rounded-md border border-border bg-muted px-3 py-2 text-xs"
        >
          <span className="font-medium text-card-foreground">
            Local AI Unread Catch-Up (Processed Locally, 0 cloud bytes)
          </span>
          {unreadMessages.length === 0 ? (
            <span className="text-muted-foreground">No unread messages to summarize.</span>
          ) : (
            <ul className="list-disc pl-4 text-card-foreground">
              {unreadMessages.slice(0, 5).map((m) => (
                <li key={m.id}>
                  {m.authorName}: {m.body}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Message Feed */}
      <div className="flex flex-col gap-2">
        {visibleMessages.length === 0 ? (
          <div
            data-testid="comms-empty-messages"
            className="rounded-md border border-border bg-muted px-3 py-4 text-center text-xs text-muted-foreground"
          >
            No matching messages in #{channelId}.
          </div>
        ) : (
          visibleMessages.map((msg) => (
            <article
              key={msg.id}
              data-testid="comms-message-item"
              className="flex flex-col gap-1 rounded-md border border-border bg-card px-3 py-2 text-sm"
            >
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-medium text-card-foreground">{msg.authorName}</span>
                <span>{msg.createdAtLabel}</span>
              </div>
              <p className="text-card-foreground">{msg.body}</p>
              {msg.threadReplyCount > 0 && (
                <span className="text-xs text-muted-foreground">
                  {msg.threadReplyCount} replies
                </span>
              )}
            </article>
          ))
        )}
      </div>

      {/* Yjs Typing Indicator */}
      {typingUsers.length > 0 && (
        <div
          data-testid="comms-typing-indicator"
          className="text-xs text-muted-foreground"
        >
          {typingUsers.slice(0, 3).join(", ")} typing...
        </div>
      )}

      {/* Local Smart Reply Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SMART_REPLY_SUGGESTIONS.map((chip) => (
          <button
            key={chip}
            type="button"
            data-testid="comms-smart-reply-chip"
            onClick={() => setComposerText(chip)}
            className="rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-card-foreground hover:bg-card transition-colors"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Composer */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          data-testid="comms-composer-input"
          value={composerText}
          onChange={(e) => setComposerText(e.target.value)}
          placeholder={`Message #${channelId}...`}
          className="flex-1 rounded-md border border-border bg-card px-3 py-1.5 text-sm text-card-foreground placeholder:text-muted-foreground"
        />
        <button
          type="button"
          data-testid="comms-send-button"
          disabled={composerText.trim().length === 0}
          onClick={handleSend}
          className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:bg-disabled disabled:text-disabled-foreground transition-colors"
        >
          Send
        </button>
      </div>
    </section>
  );
}
