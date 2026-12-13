import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  MultiplayerCommsHub,
  computeCommsHubTelemetry,
  filterCommsMessages,
  type CommsHubMessage,
  type CommsHubPeer,
  type CommsHubNotification,
} from "../../components/workspace-messaging/multiplayer-comms-hub";

const samplePeers: CommsHubPeer[] = [
  { id: "u1", displayName: "Alice", status: "in_call", speaking: true, muted: false, zoneId: "open" },
  { id: "u2", displayName: "Bob", status: "in_call", speaking: false, muted: false, zoneId: "open" },
  { id: "u3", displayName: "Carol", status: "online", speaking: false, muted: true, zoneId: "booth-1" },
];

const sampleMessages: CommsHubMessage[] = [
  { id: "m1", authorName: "Alice", body: "WebRTC 10人直连音频非常清晰", createdAtLabel: "10:00", threadReplyCount: 2, unread: false },
  { id: "m2", authorName: "Bob", body: "@Alice Yjs 离线队列已自动合并", createdAtLabel: "10:02", threadReplyCount: 0, unread: true },
  { id: "m3", authorName: "Carol", body: "Local AI noise suppression enabled", createdAtLabel: "10:05", threadReplyCount: 1, unread: true },
];

const sampleNotifications: CommsHubNotification[] = [
  { id: "n1", channelId: "general", kind: "direct_mention", senderName: "Bob", summary: "@Alice 请确认发布窗口", coalescedCount: 1, read: false },
  { id: "n2", channelId: "design", kind: "channel_broadcast", senderName: "Carol", summary: "3 updates in #design", coalescedCount: 3, read: false },
];

describe("Round 16 (11 issues): 4-Mode Comms Switcher & Zero-Server 10-Peer WebRTC P2P Mesh Pill", () => {
  it("R16-01: renders all 4 communication modes (Text / Voice / Video / 3D)", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByRole("tab", { name: /Text/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Voice/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Video/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /3D/i })).toBeTruthy();
  });

  it("R16-02: defaults to Text mode with aria-selected=true", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByRole("tab", { name: /Text/i }).getAttribute("aria-selected")).toBe("true");
  });

  it("R16-03: switches to Voice Huddle mode and displays P2P Mesh active speaker indicator", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByRole("tab", { name: /Voice/i }));
    expect(screen.getByRole("tab", { name: /Voice/i }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("comms-mesh-stage")).toBeTruthy();
  });

  it("R16-04: switches to Video mode and shows adaptive resolution tier", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByRole("tab", { name: /Video/i }));
    expect(screen.getByTestId("comms-video-tier").textContent).toMatch(/720p|360p|180p/);
  });

  it("R16-05: switches to 3D Spatial Voice mode and shows spatial attenuation notice", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByRole("tab", { name: /3D/i }));
    expect(screen.getByTestId("comms-3d-spatial-panel")).toBeTruthy();
  });

  it("R16-06: displays Zero-Server WebRTC P2P Mesh pill with peerCount / 10", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-p2p-pill").textContent).toContain("3/10");
  });

  it("R16-07: displays observer fallback banner when peers exceed 10", () => {
    const twelvePeers: CommsHubPeer[] = Array.from({ length: 12 }, (_, i) => ({
      id: `p${i}`,
      displayName: `Peer ${i}`,
      status: "in_call",
      speaking: i === 0,
      muted: false,
      zoneId: "open",
    }));
    render(<MultiplayerCommsHub channelId="general" peers={twelvePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-observer-banner")).toBeTruthy();
  });

  it("R16-08: toggles microphone mute state via button", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    const micBtn = screen.getByTestId("comms-toggle-mic");
    expect(micBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(micBtn);
    expect(micBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R16-09: toggles screen share state via button", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    const shareBtn = screen.getByTestId("comms-toggle-screenshare");
    fireEvent.click(shareBtn);
    expect(shareBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R16-10: invokes onModeChange callback when switching tabs", () => {
    const onModeChange = vi.fn();
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} onModeChange={onModeChange} />);
    fireEvent.click(screen.getByRole("tab", { name: /3D/i }));
    expect(onModeChange).toHaveBeenCalledWith("3d");
  });

  it("R16-11: renders cleanly with zero peers", () => {
    render(<MultiplayerCommsHub channelId="general" peers={[]} messages={[]} notifications={[]} />);
    expect(screen.getByTestId("comms-p2p-pill").textContent).toContain("0/10");
  });
});

describe("Round 17 (11 issues): Local AI Enhancement Bar (Noise Suppression, Captions, Catch-Up & Smart Replies)", () => {
  it("R17-01: displays Desktop Local Runtime 2.0 badge when clientPlatform='desktop'", () => {
    render(<MultiplayerCommsHub channelId="general" clientPlatform="desktop" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-local-ai-badge").textContent).toContain("Runtime 2.0");
  });

  it("R17-02: displays Browser WebGPU badge when clientPlatform='browser'", () => {
    render(<MultiplayerCommsHub channelId="general" clientPlatform="browser" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-local-ai-badge").textContent).toContain("WebGPU");
  });

  it("R17-03: defaults local AI noise suppression to ON (aria-pressed=true)", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-toggle-denoise").getAttribute("aria-pressed")).toBe("true");
  });

  it("R17-04: toggles local live captions panel on click", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    const btn = screen.getByTestId("comms-toggle-captions");
    fireEvent.click(btn);
    expect(screen.getByTestId("comms-live-captions-box")).toBeTruthy();
  });

  it("R17-05: toggles local unread catch-up summary drawer showing unread bullets", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-open-catchup"));
    expect(screen.getByTestId("comms-catchup-panel").textContent).toContain("Bob");
  });

  it("R17-06: renders 3 one-click local smart reply chips", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getAllByTestId("comms-smart-reply-chip")).toHaveLength(3);
  });

  it("R17-07: clicking a smart reply chip populates the message composer input", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    const chip = screen.getAllByTestId("comms-smart-reply-chip")[0]!;
    fireEvent.click(chip);
    const input = screen.getByTestId("comms-composer-input") as HTMLInputElement;
    expect(input.value).toBe(chip.textContent);
  });

  it("R17-08: submitting composer calls onSendMessage and clears input", () => {
    const onSendMessage = vi.fn();
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} onSendMessage={onSendMessage} />);
    const input = screen.getByTestId("comms-composer-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Hello P2P Mesh" } });
    fireEvent.click(screen.getByTestId("comms-send-button"));
    expect(onSendMessage).toHaveBeenCalledWith("Hello P2P Mesh");
    expect(input.value).toBe("");
  });

  it("R17-09: disables send button when composer is empty", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    const sendBtn = screen.getByTestId("comms-send-button") as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
  });

  it("R17-10: ignores whitespace-only submissions", () => {
    const onSendMessage = vi.fn();
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} onSendMessage={onSendMessage} />);
    const input = screen.getByTestId("comms-composer-input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "    " } });
    fireEvent.click(screen.getByTestId("comms-send-button"));
    expect(onSendMessage).not.toHaveBeenCalled();
  });

  it("R17-11: shows zero-cloud-egress indicator in catch-up summary", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-open-catchup"));
    expect(screen.getByTestId("comms-catchup-panel").textContent).toContain("Local");
  });
});

describe("Round 18 (11 issues): Friendly Notification Center (DND, Mute, Coalesced Alerts & Badge)", () => {
  it("R18-01: displays unread notification count badge accurately", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByTestId("comms-notif-badge").textContent).toBe("2");
  });

  it("R18-02: opens Friendly Notification drawer on bell click", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer")).toBeTruthy();
  });

  it("R18-03: renders coalesced burst badge for multi-update notifications", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer").textContent).toContain("3 updates");
  });

  it("R18-04: toggles Do Not Disturb (DND) cleanly", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    const dndBtn = screen.getByTestId("comms-toggle-dnd");
    fireEvent.click(dndBtn);
    expect(dndBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R18-05: toggles per-channel mute cleanly", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    const muteBtn = screen.getByTestId("comms-toggle-channel-mute");
    fireEvent.click(muteBtn);
    expect(muteBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("R18-06: clears unread count to 0 when Mark All Read is clicked", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    fireEvent.click(screen.getByTestId("comms-mark-all-read"));
    expect(screen.getByTestId("comms-notif-badge").textContent).toBe("0");
  });

  it("R18-07: highlights direct_mention notifications with @Mention tag", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer").textContent).toContain("@Mention");
  });

  it("R18-08: displays quiet hours schedule (22:00 - 08:00) in notification drawer", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer").textContent).toContain("22:00");
  });

  it("R18-09: shows empty-state copy when notifications list is empty", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer").textContent).toContain("All caught up");
  });

  it("R18-10: invokes onToggleDnd callback when DND is toggled", () => {
    const onToggleDnd = vi.fn();
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} onToggleDnd={onToggleDnd} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    fireEvent.click(screen.getByTestId("comms-toggle-dnd"));
    expect(onToggleDnd).toHaveBeenCalledWith(true);
  });

  it("R18-11: uses aria-live='polite' on notification drawer for screen readers", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    fireEvent.click(screen.getByTestId("comms-notif-toggle"));
    expect(screen.getByTestId("comms-notif-drawer").getAttribute("aria-live")).toBe("polite");
  });
});

describe("Round 19 (11 issues): Yjs CRDT Sync Pill, Offline Outbox Banner, Typing & Instant Search", () => {
  it("R19-01: displays Yjs CRDT Synced pill when yjsSyncState='synced'", () => {
    render(<MultiplayerCommsHub channelId="general" yjsSyncState="synced" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.getByTestId("comms-yjs-pill").textContent).toContain("Yjs Synced");
  });

  it("R19-02: displays Offline Outbox banner when yjsSyncState='offline' and pendingOutboxCount > 0", () => {
    render(<MultiplayerCommsHub channelId="general" yjsSyncState="offline" pendingOutboxCount={4} peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.getByTestId("comms-outbox-banner").textContent).toContain("4");
  });

  it("R19-03: hides Offline Outbox banner when synced and pendingOutboxCount === 0", () => {
    render(<MultiplayerCommsHub channelId="general" yjsSyncState="synced" pendingOutboxCount={0} peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.queryByTestId("comms-outbox-banner")).toBeNull();
  });

  it("R19-04: invokes onRetryOutbox when Sync Now button is clicked", () => {
    const onRetryOutbox = vi.fn();
    render(<MultiplayerCommsHub channelId="general" yjsSyncState="offline" pendingOutboxCount={2} onRetryOutbox={onRetryOutbox} peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    fireEvent.click(screen.getByTestId("comms-retry-outbox"));
    expect(onRetryOutbox).toHaveBeenCalledTimes(1);
  });

  it("R19-05: shows live typing indicator when typingUsers is non-empty", () => {
    render(<MultiplayerCommsHub channelId="general" typingUsers={["Alice", "Bob"]} peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.getByTestId("comms-typing-indicator").textContent).toContain("Alice");
  });

  it("R19-06: hides typing indicator when nobody is typing", () => {
    render(<MultiplayerCommsHub channelId="general" typingUsers={[]} peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.queryByTestId("comms-typing-indicator")).toBeNull();
  });

  it("R19-07: filters messages instantaneously with CJK search query", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    fireEvent.change(screen.getByTestId("comms-search-input"), { target: { value: "离线队列" } });
    expect(screen.getAllByTestId("comms-message-item")).toHaveLength(1);
  });

  it("R19-08: filters messages instantaneously with case-insensitive English search query", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    fireEvent.change(screen.getByTestId("comms-search-input"), { target: { value: "noise suppression" } });
    expect(screen.getAllByTestId("comms-message-item")).toHaveLength(1);
  });

  it("R19-09: shows thread reply count pill on threaded messages", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.getByText(/2 replies/i)).toBeTruthy();
  });

  it("R19-10: displays Reconnecting state cleanly", () => {
    render(<MultiplayerCommsHub channelId="general" yjsSyncState="reconnecting" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    expect(screen.getByTestId("comms-yjs-pill").textContent).toContain("Reconnecting");
  });

  it("R19-11: shows no-match empty state when search finds 0 messages", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={[]} />);
    fireEvent.change(screen.getByTestId("comms-search-input"), { target: { value: "nonexistent-xyz-999" } });
    expect(screen.getByTestId("comms-empty-messages")).toBeTruthy();
  });
});

describe("Round 20 (11 issues): Full-Scale 10-Peer Mesh, 2,000-Message Yjs Search & 50-Org Stress Benchmarks", () => {
  it("R20-01: computes telemetry for 10-peer full mesh = 45 P2P links with 180p@15fps tier", () => {
    const tenPeers: CommsHubPeer[] = Array.from({ length: 10 }, (_, i) => ({
      id: `p${i}`,
      displayName: `Peer ${i}`,
      status: "in_call",
      speaking: i === 0,
      muted: false,
      zoneId: "open",
    }));
    const t = computeCommsHubTelemetry(tenPeers);
    expect(t.meshPeerCount).toBe(10);
    expect(t.meshEdges).toBe(45);
    expect(t.videoTierLabel).toBe("180p@15fps");
    expect(t.observerOverflow).toBe(0);
  });

  it("R20-02: caps meshPeerCount at 10 and reports exact observerOverflow for 15 peers", () => {
    const fifteenPeers: CommsHubPeer[] = Array.from({ length: 15 }, (_, i) => ({
      id: `p${i}`,
      displayName: `Peer ${i}`,
      status: "in_call",
      speaking: false,
      muted: false,
      zoneId: "open",
    }));
    const t = computeCommsHubTelemetry(fifteenPeers);
    expect(t.meshPeerCount).toBe(10);
    expect(t.observerOverflow).toBe(5);
  });

  it("R20-03: computes 720p@30fps tier for 1-on-1 (2 peers)", () => {
    const t = computeCommsHubTelemetry(samplePeers.slice(0, 2));
    expect(t.videoTierLabel).toBe("720p@30fps");
  });

  it("R20-04: computes 360p@24fps tier for 5 peers", () => {
    const fivePeers: CommsHubPeer[] = Array.from({ length: 5 }, (_, i) => ({
      id: `p${i}`,
      displayName: `Peer ${i}`,
      status: "in_call",
      speaking: false,
      muted: false,
      zoneId: "open",
    }));
    const t = computeCommsHubTelemetry(fivePeers);
    expect(t.videoTierLabel).toBe("360p@24fps");
  });

  it("R20-05: searches 2,000 Yjs messages in < 50ms", () => {
    const bulk: CommsHubMessage[] = Array.from({ length: 2000 }, (_, i) => ({
      id: `m-${i}`,
      authorName: `User${i % 10}`,
      body: i === 1888 ? "关键里程碑：WebRTC 零服务器直连验收通过" : `Routine update #${i}`,
      createdAtLabel: "12:00",
      threadReplyCount: 0,
      unread: false,
    }));
    const start = performance.now();
    const hits = filterCommsMessages(bulk, "零服务器直连");
    const elapsed = performance.now() - start;
    expect(hits).toHaveLength(1);
    expect(hits[0]!.id).toBe("m-1888");
    expect(elapsed).toBeLessThan(50);
  });

  it("R20-06: returns all messages when search query is empty", () => {
    expect(filterCommsMessages(sampleMessages, "   ")).toHaveLength(3);
  });

  it("R20-07: computes telemetry cleanly for 50 concurrent organizations in < 20ms", () => {
    const start = performance.now();
    for (let org = 0; org < 50; org++) {
      const peers: CommsHubPeer[] = Array.from({ length: (org % 10) + 1 }, (_, i) => ({
        id: `org${org}-u${i}`,
        displayName: `U${i}`,
        status: "in_call",
        speaking: i === 0,
        muted: false,
        zoneId: null,
      }));
      const t = computeCommsHubTelemetry(peers);
      expect(t.meshPeerCount).toBeLessThanOrEqual(10);
    }
    expect(performance.now() - start).toBeLessThan(20);
  });

  it("R20-08: renders hub with role='tablist' for keyboard accessibility", () => {
    render(<MultiplayerCommsHub channelId="general" peers={samplePeers} messages={sampleMessages} notifications={sampleNotifications} />);
    expect(screen.getByRole("tablist")).toBeTruthy();
  });

  it("R20-09: computes activeSpeakerCount accurately", () => {
    const t = computeCommsHubTelemetry(samplePeers);
    expect(t.activeSpeakerCount).toBe(1);
  });

  it("R20-10: handles zero peers in computeCommsHubTelemetry without NaN", () => {
    const t = computeCommsHubTelemetry([]);
    expect(t.meshEdges).toBe(0);
    expect(t.activeSpeakerCount).toBe(0);
  });

  it("R20-11: does not mutate input peers or messages arrays", () => {
    const peersCopy = [...samplePeers];
    const msgsCopy = [...sampleMessages];
    computeCommsHubTelemetry(peersCopy);
    filterCommsMessages(msgsCopy, "WebRTC");
    expect(peersCopy).toHaveLength(3);
    expect(msgsCopy).toHaveLength(3);
  });
});
