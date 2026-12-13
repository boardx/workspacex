import { describe, expect, it } from "vitest";
import {
  evaluateYjsUpdateBatch,
  reconcileYjsAwareness,
  reconcileOfflineYjsOutbox,
  planYjsSnapshotCompaction,
  queryYjsChannelThreadAndSearch,
  YJS_BATCH_WINDOW_MS,
  YJS_BATCH_MAX_BYTES,
  YJS_AWARENESS_TTL_MS,
  type YjsPendingUpdate,
  type YjsAwarenessEntry,
  type YjsOutboxMessage,
  type YjsChannelMessage,
} from "../../src/domain/workspace-messaging/yjs-realtime-sync";

describe("Round 6 (11 issues): Yjs CRDT Update Micro-Batcher & Coalescer", () => {
  const mkUpdate = (seq: number, byteLength: number, timestampMs: number, priority: "normal" | "urgent" = "normal"): YjsPendingUpdate => ({
    seq,
    origin: "local",
    byteLength,
    timestampMs,
    priority,
  });

  it("R06-01: defines default 32ms batch window and 64KB max batch payload", () => {
    expect(YJS_BATCH_WINDOW_MS).toBe(32);
    expect(YJS_BATCH_MAX_BYTES).toBe(65_536);
  });

  it("R06-02: holds updates in buffer when elapsed < 32ms and bytes < 64KB", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 512, 1000)], 1015);
    expect(res.shouldFlush).toBe(false);
    expect(res.reason).toBe("buffering");
  });

  it("R06-03: flushes batch once oldest update age reaches 32ms", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 512, 1000), mkUpdate(2, 256, 1020)], 1032);
    expect(res.shouldFlush).toBe(true);
    expect(res.reason).toBe("window_elapsed");
    expect(res.flushedCount).toBe(2);
  });

  it("R06-04: flushes immediately when accumulated byteLength reaches 64KB", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 40_000, 1000), mkUpdate(2, 30_000, 1005)], 1006);
    expect(res.shouldFlush).toBe(true);
    expect(res.reason).toBe("byte_limit_reached");
  });

  it("R06-05: flushes immediately on urgent control frame (e.g. WebRTC signaling/hand-raise)", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 128, 1000, "urgent")], 1001);
    expect(res.shouldFlush).toBe(true);
    expect(res.reason).toBe("urgent_frame");
  });

  it("R06-06: returns shouldFlush=false for empty queue without throwing", () => {
    const res = evaluateYjsUpdateBatch([], 2000);
    expect(res.shouldFlush).toBe(false);
    expect(res.totalBytes).toBe(0);
  });

  it("R06-07: preserves strict ascending sequence ordering in coalesced batch", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(3, 100, 1000), mkUpdate(1, 100, 1000), mkUpdate(2, 100, 1000)], 1040);
    expect(res.orderedSeqs).toEqual([1, 2, 3]);
  });

  it("R06-08: deduplicates identical seq entries cleanly", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 200, 1000), mkUpdate(1, 200, 1005)], 1040);
    expect(res.flushedCount).toBe(1);
    expect(res.totalBytes).toBe(200);
  });

  it("R06-09: computes coalescing compression ratio (frames saved)", () => {
    const batch = Array.from({ length: 10 }, (_, i) => mkUpdate(i + 1, 100, 1000 + i));
    const res = evaluateYjsUpdateBatch(batch, 1050);
    expect(res.framesSaved).toBe(9);
  });

  it("R06-10: supports custom windowMs and maxBytes overrides", () => {
    const res = evaluateYjsUpdateBatch([mkUpdate(1, 500, 1000)], 1010, { windowMs: 10, maxBytes: 1024 });
    expect(res.shouldFlush).toBe(true);
  });

  it("R06-11: does not mutate input array", () => {
    const input = [mkUpdate(2, 100, 1000), mkUpdate(1, 100, 1000)];
    evaluateYjsUpdateBatch(input, 1050);
    expect(input[0]!.seq).toBe(2);
  });
});

describe("Round 7 (11 issues): Yjs Awareness Heartbeat, TTL Pruning & Typing Debouncer", () => {
  const mkPeer = (clientId: number, lastHeartbeatMs: number, overrides: Partial<YjsAwarenessEntry> = {}): YjsAwarenessEntry => ({
    clientId,
    userId: `u-${clientId}`,
    displayName: `User ${clientId}`,
    status: "online",
    lastHeartbeatMs,
    typingInChannelId: null,
    typingUpdatedAtMs: null,
    ...overrides,
  });

  it("R07-01: defines default YJS_AWARENESS_TTL_MS = 15000", () => {
    expect(YJS_AWARENESS_TTL_MS).toBe(15_000);
  });

  it("R07-02: keeps active peers whose heartbeat is within 15s TTL", () => {
    const res = reconcileYjsAwareness([mkPeer(1, 10_000), mkPeer(2, 20_000)], 24_000);
    expect(res.activePeers.map((p) => p.clientId)).toEqual([1, 2]);
    expect(res.prunedClientIds).toEqual([]);
  });

  it("R07-03: prunes stale ghost peers whose heartbeat exceeded 15s TTL", () => {
    const res = reconcileYjsAwareness([mkPeer(1, 1_000), mkPeer(2, 20_000)], 25_000);
    expect(res.activePeers.map((p) => p.clientId)).toEqual([2]);
    expect(res.prunedClientIds).toEqual([1]);
  });

  it("R07-04: exposes active typing users for a channel within 3s typing TTL", () => {
    const res = reconcileYjsAwareness(
      [mkPeer(1, 10_000, { typingInChannelId: "ch-1", typingUpdatedAtMs: 9_500 })],
      11_000,
      { channelId: "ch-1" },
    );
    expect(res.typingDisplayNames).toEqual(["User 1"]);
  });

  it("R07-05: auto-expires stale typing indicators older than 3s even while peer is still online", () => {
    const res = reconcileYjsAwareness(
      [mkPeer(1, 14_000, { typingInChannelId: "ch-1", typingUpdatedAtMs: 10_000 })],
      14_500,
      { channelId: "ch-1" },
    );
    expect(res.typingDisplayNames).toEqual([]);
  });

  it("R07-06: isolates typing indicators per channelId", () => {
    const res = reconcileYjsAwareness(
      [mkPeer(1, 10_000, { typingInChannelId: "ch-other", typingUpdatedAtMs: 9_800 })],
      10_200,
      { channelId: "ch-1" },
    );
    expect(res.typingDisplayNames).toEqual([]);
  });

  it("R07-07: deduplicates multi-tab sessions for same userId keeping freshest heartbeat", () => {
    const res = reconcileYjsAwareness(
      [
        mkPeer(1, 10_000, { userId: "alice", status: "idle" }),
        mkPeer(2, 14_000, { userId: "alice", status: "online" }),
      ],
      15_000,
    );
    expect(res.uniqueUsers).toHaveLength(1);
    expect(res.uniqueUsers[0]!.status).toBe("online");
  });

  it("R07-08: counts in_call peers accurately for Huddle/3D presence pill", () => {
    const res = reconcileYjsAwareness(
      [mkPeer(1, 10_000, { status: "in_call" }), mkPeer(2, 10_000, { status: "online" })],
      12_000,
    );
    expect(res.inCallCount).toBe(1);
  });

  it("R07-09: caps typingDisplayNames preview to 3 and sets typingOverflowCount", () => {
    const peers = [1, 2, 3, 4, 5].map((id) =>
      mkPeer(id, 10_000, { typingInChannelId: "ch-1", typingUpdatedAtMs: 9_900 }),
    );
    const res = reconcileYjsAwareness(peers, 10_200, { channelId: "ch-1" });
    expect(res.typingDisplayNames).toHaveLength(3);
    expect(res.typingOverflowCount).toBe(2);
  });

  it("R07-10: handles empty awareness map cleanly", () => {
    const res = reconcileYjsAwareness([], 10_000);
    expect(res.activePeers).toEqual([]);
    expect(res.uniqueUsers).toEqual([]);
  });

  it("R07-11: supports custom ttlMs override", () => {
    const res = reconcileYjsAwareness([mkPeer(1, 10_000)], 15_000, { ttlMs: 4_000 });
    expect(res.prunedClientIds).toEqual([1]);
  });
});

describe("Round 8 (11 issues): Offline Outbox & State-Vector Reconnect Reconciler", () => {
  const mkOp = (clientOpId: string, lamportClock: number, createdAtMs: number): YjsOutboxMessage => ({
    clientOpId,
    channelId: "ch-1",
    body: `msg-${clientOpId}`,
    lamportClock,
    createdAtMs,
  });

  it("R08-01: replays all queued offline ops not yet in server acknowledgedOpIds", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 1, 100), mkOp("op-2", 2, 200)], []);
    expect(res.toSend.map((o) => o.clientOpId)).toEqual(["op-1", "op-2"]);
    expect(res.droppedDuplicates).toBe(0);
  });

  it("R08-02: strips already-acknowledged ops idempotently on reconnect", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 1, 100), mkOp("op-2", 2, 200)], ["op-1"]);
    expect(res.toSend.map((o) => o.clientOpId)).toEqual(["op-2"]);
    expect(res.droppedDuplicates).toBe(1);
  });

  it("R08-03: deduplicates duplicate clientOpIds inside local outbox itself", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 1, 100), mkOp("op-1", 1, 105)], []);
    expect(res.toSend).toHaveLength(1);
    expect(res.droppedDuplicates).toBe(1);
  });

  it("R08-04: orders replay strictly by ascending lamportClock then createdAtMs", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("b", 2, 100), mkOp("a", 1, 300), mkOp("c", 2, 50)], []);
    expect(res.toSend.map((o) => o.clientOpId)).toEqual(["a", "c", "b"]);
  });

  it("R08-05: caps outbox replay to maxOutboxSize (default 200) and reports overflowCount", () => {
    const ops = Array.from({ length: 210 }, (_, i) => mkOp(`op-${i}`, i, i));
    const res = reconcileOfflineYjsOutbox(ops, []);
    expect(res.toSend).toHaveLength(200);
    expect(res.overflowCount).toBe(10);
  });

  it("R08-06: drops empty-body messages fail-closed", () => {
    const bad: YjsOutboxMessage = { clientOpId: "op-empty", channelId: "ch-1", body: "   ", lamportClock: 1, createdAtMs: 1 };
    const res = reconcileOfflineYjsOutbox([bad], []);
    expect(res.toSend).toEqual([]);
    expect(res.droppedInvalid).toBe(1);
  });

  it("R08-07: computes nextLamportClock = max(local, serverClock) + 1", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 5, 100)], [], { serverClock: 12 });
    expect(res.nextLamportClock).toBe(13);
  });

  it("R08-08: marks syncState='caught_up' when toSend is empty", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 1, 100)], ["op-1"]);
    expect(res.syncState).toBe("caught_up");
  });

  it("R08-09: marks syncState='replaying' when toSend is non-empty", () => {
    const res = reconcileOfflineYjsOutbox([mkOp("op-1", 1, 100)], []);
    expect(res.syncState).toBe("replaying");
  });

  it("R08-10: handles empty outbox cleanly", () => {
    const res = reconcileOfflineYjsOutbox([], []);
    expect(res.toSend).toEqual([]);
    expect(res.nextLamportClock).toBe(1);
  });

  it("R08-11: does not mutate input outbox array", () => {
    const ops = [mkOp("b", 2, 100), mkOp("a", 1, 50)];
    reconcileOfflineYjsOutbox(ops, []);
    expect(ops[0]!.clientOpId).toBe("b");
  });
});

describe("Round 9 (11 issues): Yjs Snapshot Compaction & Tombstone GC", () => {
  it("R09-01: triggers compaction when incrementalUpdateCount >= 200", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 250, totalDocBytes: 120_000, tombstoneRatio: 0.1, activePeers: 3 });
    expect(plan.shouldCompact).toBe(true);
    expect(plan.reason).toBe("update_count_threshold");
  });

  it("R09-02: triggers compaction when totalDocBytes >= 512KB", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 40, totalDocBytes: 600_000, tombstoneRatio: 0.05, activePeers: 2 });
    expect(plan.shouldCompact).toBe(true);
    expect(plan.reason).toBe("byte_size_threshold");
  });

  it("R09-03: triggers compaction when tombstoneRatio >= 0.35", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 50, totalDocBytes: 80_000, tombstoneRatio: 0.42, activePeers: 2 });
    expect(plan.shouldCompact).toBe(true);
    expect(plan.reason).toBe("tombstone_ratio_threshold");
  });

  it("R09-04: skips compaction when document is healthy and compact", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 20, totalDocBytes: 32_000, tombstoneRatio: 0.05, activePeers: 4 });
    expect(plan.shouldCompact).toBe(false);
    expect(plan.reason).toBe("healthy");
  });

  it("R09-05: estimates post-compaction bytes strictly smaller than totalDocBytes when compacting", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 300, totalDocBytes: 500_000, tombstoneRatio: 0.4, activePeers: 2 });
    expect(plan.estimatedCompactedBytes).toBeLessThan(500_000);
    expect(plan.estimatedBytesSaved).toBeGreaterThan(0);
  });

  it("R09-06: preserves active client state vectors (preserveStateVectors=true) to prevent CRDT divergence", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 250, totalDocBytes: 200_000, tombstoneRatio: 0.2, activePeers: 6 });
    expect(plan.preserveStateVectors).toBe(true);
  });

  it("R09-07: schedules compaction asynchronously in idle window when activePeers > 0", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 250, totalDocBytes: 200_000, tombstoneRatio: 0.2, activePeers: 5 });
    expect(plan.executionMode).toBe("idle_background");
  });

  it("R09-08: allows immediate compaction when activePeers === 0 (room empty)", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 250, totalDocBytes: 200_000, tombstoneRatio: 0.2, activePeers: 0 });
    expect(plan.executionMode).toBe("immediate");
  });

  it("R09-09: clamps tombstoneRatio safely to [0, 1]", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 10, totalDocBytes: 1000, tombstoneRatio: 5.2, activePeers: 0 });
    expect(plan.shouldCompact).toBe(true);
    expect(plan.estimatedCompactedBytes).toBeGreaterThanOrEqual(0);
  });

  it("R09-10: handles zero-byte empty doc cleanly", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 0, totalDocBytes: 0, tombstoneRatio: 0, activePeers: 0 });
    expect(plan.shouldCompact).toBe(false);
    expect(plan.estimatedBytesSaved).toBe(0);
  });

  it("R09-11: keeps latest 10 incremental deltas as rolling safety tail", () => {
    const plan = planYjsSnapshotCompaction({ incrementalUpdateCount: 300, totalDocBytes: 400_000, tombstoneRatio: 0.3, activePeers: 2 });
    expect(plan.retainedTailUpdates).toBe(10);
  });
});

describe("Round 10 (11 issues): Slack-Grade Threading, Reactions, Unread Watermark & CJK/EN Search", () => {
  const sampleMessages: YjsChannelMessage[] = [
    { id: "m1", channelId: "ch-1", authorId: "u1", authorName: "Alice", body: "启动 WebRTC 多人音视频评审", createdAtMs: 1000, threadRootId: null, reactions: { "👍": ["u1", "u2"] } },
    { id: "m2", channelId: "ch-1", authorId: "u2", authorName: "Bob", body: "收到，我来测 10 人 Mesh 延迟", createdAtMs: 2000, threadRootId: "m1", reactions: {} },
    { id: "m3", channelId: "ch-1", authorId: "u3", authorName: "Carol", body: "本地 AI 降噪已开启", createdAtMs: 3000, threadRootId: "m1", reactions: { "🔥": ["u1"] } },
    { id: "m4", channelId: "ch-1", authorId: "u1", authorName: "Alice", body: "@Bob 请同步 Yjs 离线重连方案", createdAtMs: 4000, threadRootId: null, reactions: {} },
    { id: "m5", channelId: "ch-2", authorId: "u4", authorName: "Dave", body: "其他频道消息", createdAtMs: 5000, threadRootId: null, reactions: {} },
  ];

  it("R10-01: filters messages strictly by channelId", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1" });
    expect(res.rootMessages.map((m) => m.id)).toEqual(["m1", "m4"]);
  });

  it("R10-02: attaches accurate threadReplyCount and threadParticipantIds to root messages", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1" });
    const m1 = res.rootMessages.find((m) => m.id === "m1")!;
    expect(m1.threadReplyCount).toBe(2);
    expect(m1.threadParticipantIds).toEqual(["u2", "u3"]);
  });

  it("R10-03: returns ordered threadReplies when threadRootId is requested", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1", threadRootId: "m1" });
    expect(res.threadReplies.map((m) => m.id)).toEqual(["m2", "m3"]);
  });

  it("R10-04: computes unreadCount strictly after lastReadAtMs watermark", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1", lastReadAtMs: 2500 });
    expect(res.unreadCount).toBe(2); // m3 (3000) and m4 (4000)
  });

  it("R10-05: excludes self-authored messages from unreadCount when viewerUserId is given", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1", lastReadAtMs: 2500, viewerUserId: "u1" });
    expect(res.unreadCount).toBe(1); // only m3 (u3), not m4 (u1)
  });

  it("R10-06: searches CJK keywords accurately across root and thread messages", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1", searchQuery: "降噪" });
    expect(res.searchMatches.map((m) => m.id)).toEqual(["m3"]);
  });

  it("R10-07: searches case-insensitive English keywords accurately", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1", searchQuery: "webrtc" });
    expect(res.searchMatches.map((m) => m.id)).toEqual(["m1"]);
  });

  it("R10-08: summarizes reaction totals per message cleanly", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, { channelId: "ch-1" });
    const m1 = res.rootMessages.find((m) => m.id === "m1")!;
    expect(m1.totalReactions).toBe(2);
  });

  it("R10-09: detects @mentions targeting viewerDisplayName inside unread messages", () => {
    const res = queryYjsChannelThreadAndSearch(sampleMessages, {
      channelId: "ch-1",
      lastReadAtMs: 1500,
      viewerUserId: "u2",
      viewerDisplayName: "Bob",
    });
    expect(res.unreadMentionIds).toEqual(["m4"]);
  });

  it("R10-10: handles empty channel without throwing", () => {
    const res = queryYjsChannelThreadAndSearch([], { channelId: "ch-empty" });
    expect(res.rootMessages).toEqual([]);
    expect(res.unreadCount).toBe(0);
  });

  it("R10-11: does not mutate input messages array", () => {
    const copy = [...sampleMessages];
    queryYjsChannelThreadAndSearch(copy, { channelId: "ch-1", searchQuery: "Yjs" });
    expect(copy).toHaveLength(5);
  });
});
