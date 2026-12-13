/**
 * Yjs CRDT Real-Time Communication Sync Engine
 *
 * Implements:
 * - Round 6: 32ms / 64KB micro-batcher & coalescer with urgent frame bypass
 * - Round 7: Awareness heartbeat, 15s TTL stale-peer pruning & 3s typing debouncer
 * - Round 8: Offline outbox & state-vector reconnect reconciler with idempotent replay
 * - Round 9: Snapshot compaction & tombstone GC planner preserving active state vectors
 * - Round 10: Slack-grade channel threading, reactions, unread watermark & CJK/EN search
 */

export const YJS_BATCH_WINDOW_MS = 32;
export const YJS_BATCH_MAX_BYTES = 65_536;
export const YJS_AWARENESS_TTL_MS = 15_000;
export const YJS_TYPING_TTL_MS = 3_000;
export const YJS_DEFAULT_MAX_OUTBOX_SIZE = 200;

export interface YjsPendingUpdate {
  seq: number;
  origin: "local" | "remote";
  byteLength: number;
  timestampMs: number;
  priority: "normal" | "urgent";
}

export interface YjsBatchOptions {
  windowMs?: number;
  maxBytes?: number;
}

export interface YjsBatchDecision {
  shouldFlush: boolean;
  reason: "empty" | "buffering" | "window_elapsed" | "byte_limit_reached" | "urgent_frame";
  flushedCount: number;
  totalBytes: number;
  orderedSeqs: number[];
  framesSaved: number;
}

export function evaluateYjsUpdateBatch(
  updates: readonly YjsPendingUpdate[],
  nowMs: number,
  options: YjsBatchOptions = {},
): YjsBatchDecision {
  if (updates.length === 0) {
    return {
      shouldFlush: false,
      reason: "empty",
      flushedCount: 0,
      totalBytes: 0,
      orderedSeqs: [],
      framesSaved: 0,
    };
  }

  const windowMs = Math.max(1, options.windowMs ?? YJS_BATCH_WINDOW_MS);
  const maxBytes = Math.max(1, options.maxBytes ?? YJS_BATCH_MAX_BYTES);

  // Deduplicate by seq and sort ascending without mutating input
  const bySeq = new Map<number, YjsPendingUpdate>();
  for (const item of updates) {
    if (!bySeq.has(item.seq)) {
      bySeq.set(item.seq, item);
    }
  }
  const deduped = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);

  let totalBytes = 0;
  let oldestTs = Infinity;
  let hasUrgent = false;

  for (const u of deduped) {
    totalBytes += Math.max(0, u.byteLength);
    if (u.timestampMs < oldestTs) {
      oldestTs = u.timestampMs;
    }
    if (u.priority === "urgent") {
      hasUrgent = true;
    }
  }

  const orderedSeqs = deduped.map((u) => u.seq);
  const framesSaved = Math.max(0, deduped.length - 1);

  if (hasUrgent) {
    return {
      shouldFlush: true,
      reason: "urgent_frame",
      flushedCount: deduped.length,
      totalBytes,
      orderedSeqs,
      framesSaved,
    };
  }

  if (totalBytes >= maxBytes) {
    return {
      shouldFlush: true,
      reason: "byte_limit_reached",
      flushedCount: deduped.length,
      totalBytes,
      orderedSeqs,
      framesSaved,
    };
  }

  if (nowMs - oldestTs >= windowMs) {
    return {
      shouldFlush: true,
      reason: "window_elapsed",
      flushedCount: deduped.length,
      totalBytes,
      orderedSeqs,
      framesSaved,
    };
  }

  return {
    shouldFlush: false,
    reason: "buffering",
    flushedCount: 0,
    totalBytes,
    orderedSeqs,
    framesSaved: 0,
  };
}

export type YjsPeerPresenceStatus = "online" | "idle" | "dnd" | "in_call";

export interface YjsAwarenessEntry {
  clientId: number;
  userId: string;
  displayName: string;
  status: YjsPeerPresenceStatus;
  lastHeartbeatMs: number;
  typingInChannelId: string | null;
  typingUpdatedAtMs: number | null;
}

export interface YjsAwarenessOptions {
  ttlMs?: number;
  typingTtlMs?: number;
  channelId?: string;
}

export interface YjsAwarenessReconcileResult {
  activePeers: YjsAwarenessEntry[];
  prunedClientIds: number[];
  uniqueUsers: YjsAwarenessEntry[];
  inCallCount: number;
  typingDisplayNames: string[];
  typingOverflowCount: number;
}

export function reconcileYjsAwareness(
  entries: readonly YjsAwarenessEntry[],
  nowMs: number,
  options: YjsAwarenessOptions = {},
): YjsAwarenessReconcileResult {
  const ttlMs = Math.max(1, options.ttlMs ?? YJS_AWARENESS_TTL_MS);
  const typingTtlMs = Math.max(1, options.typingTtlMs ?? YJS_TYPING_TTL_MS);

  const activePeers: YjsAwarenessEntry[] = [];
  const prunedClientIds: number[] = [];

  for (const entry of entries) {
    if (nowMs - entry.lastHeartbeatMs > ttlMs) {
      prunedClientIds.push(entry.clientId);
    } else {
      activePeers.push(entry);
    }
  }

  // Deduplicate multi-tab sessions per userId keeping the freshest heartbeat
  const userMap = new Map<string, YjsAwarenessEntry>();
  for (const peer of activePeers) {
    const existing = userMap.get(peer.userId);
    if (!existing || peer.lastHeartbeatMs > existing.lastHeartbeatMs) {
      userMap.set(peer.userId, peer);
    }
  }
  const uniqueUsers = Array.from(userMap.values());
  const inCallCount = uniqueUsers.filter((u) => u.status === "in_call").length;

  const typingNames: string[] = [];
  if (options.channelId) {
    for (const user of uniqueUsers) {
      if (
        user.typingInChannelId === options.channelId &&
        user.typingUpdatedAtMs !== null &&
        nowMs - user.typingUpdatedAtMs <= typingTtlMs
      ) {
        typingNames.push(user.displayName);
      }
    }
  }

  const typingDisplayNames = typingNames.slice(0, 3);
  const typingOverflowCount = Math.max(0, typingNames.length - 3);

  return {
    activePeers,
    prunedClientIds,
    uniqueUsers,
    inCallCount,
    typingDisplayNames,
    typingOverflowCount,
  };
}

export interface YjsOutboxMessage {
  clientOpId: string;
  channelId: string;
  body: string;
  lamportClock: number;
  createdAtMs: number;
}

export interface YjsOutboxReconcileOptions {
  maxOutboxSize?: number;
  serverClock?: number;
}

export interface YjsOutboxReconcileResult {
  toSend: YjsOutboxMessage[];
  droppedDuplicates: number;
  droppedInvalid: number;
  overflowCount: number;
  nextLamportClock: number;
  syncState: "caught_up" | "replaying";
}

export function reconcileOfflineYjsOutbox(
  outbox: readonly YjsOutboxMessage[],
  acknowledgedOpIds: readonly string[],
  options: YjsOutboxReconcileOptions = {},
): YjsOutboxReconcileResult {
  const maxOutboxSize = Math.max(1, options.maxOutboxSize ?? YJS_DEFAULT_MAX_OUTBOX_SIZE);
  const ackSet = new Set(acknowledgedOpIds);
  const seen = new Set<string>();

  let droppedDuplicates = 0;
  let droppedInvalid = 0;
  let maxClock = Math.max(0, options.serverClock ?? 0);
  const validOps: YjsOutboxMessage[] = [];

  for (const op of outbox) {
    if (op.lamportClock > maxClock) {
      maxClock = op.lamportClock;
    }
    if (!op.clientOpId.trim() || !op.body.trim()) {
      droppedInvalid += 1;
      continue;
    }
    if (ackSet.has(op.clientOpId) || seen.has(op.clientOpId)) {
      droppedDuplicates += 1;
      continue;
    }
    seen.add(op.clientOpId);
    validOps.push(op);
  }

  validOps.sort((a, b) => {
    if (a.lamportClock !== b.lamportClock) {
      return a.lamportClock - b.lamportClock;
    }
    return a.createdAtMs - b.createdAtMs;
  });

  const overflowCount = Math.max(0, validOps.length - maxOutboxSize);
  const toSend = validOps.slice(0, maxOutboxSize);

  return {
    toSend,
    droppedDuplicates,
    droppedInvalid,
    overflowCount,
    nextLamportClock: maxClock + 1,
    syncState: toSend.length === 0 ? "caught_up" : "replaying",
  };
}

export interface YjsCompactionInput {
  incrementalUpdateCount: number;
  totalDocBytes: number;
  tombstoneRatio: number;
  activePeers: number;
}

export interface YjsCompactionPlan {
  shouldCompact: boolean;
  reason: "healthy" | "update_count_threshold" | "byte_size_threshold" | "tombstone_ratio_threshold";
  estimatedCompactedBytes: number;
  estimatedBytesSaved: number;
  preserveStateVectors: boolean;
  executionMode: "immediate" | "idle_background";
  retainedTailUpdates: number;
}

export function planYjsSnapshotCompaction(input: YjsCompactionInput): YjsCompactionPlan {
  const totalBytes = Math.max(0, input.totalDocBytes);
  const updateCount = Math.max(0, Math.floor(input.incrementalUpdateCount));
  const tombstoneRatio = Math.max(0, Math.min(1, input.tombstoneRatio));
  const executionMode: "immediate" | "idle_background" =
    input.activePeers > 0 ? "idle_background" : "immediate";

  let reason: YjsCompactionPlan["reason"] = "healthy";
  if (updateCount >= 200) {
    reason = "update_count_threshold";
  } else if (totalBytes >= 524_288) {
    reason = "byte_size_threshold";
  } else if (tombstoneRatio >= 0.35) {
    reason = "tombstone_ratio_threshold";
  }

  const shouldCompact = reason !== "healthy" && totalBytes > 0;
  if (!shouldCompact) {
    return {
      shouldCompact: false,
      reason: "healthy",
      estimatedCompactedBytes: totalBytes,
      estimatedBytesSaved: 0,
      preserveStateVectors: true,
      executionMode,
      retainedTailUpdates: Math.min(10, updateCount),
    };
  }

  const reductionFactor = Math.min(0.8, Math.max(0.2, tombstoneRatio * 0.8 + 0.15));
  const estimatedCompactedBytes = Math.max(1, Math.round(totalBytes * (1 - reductionFactor)));
  const estimatedBytesSaved = Math.max(0, totalBytes - estimatedCompactedBytes);

  return {
    shouldCompact: true,
    reason,
    estimatedCompactedBytes,
    estimatedBytesSaved,
    preserveStateVectors: true,
    executionMode,
    retainedTailUpdates: 10,
  };
}

export interface YjsChannelMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAtMs: number;
  threadRootId: string | null;
  reactions: Record<string, string[]>;
}

export interface YjsEnrichedRootMessage extends YjsChannelMessage {
  threadReplyCount: number;
  threadParticipantIds: string[];
  totalReactions: number;
}

export interface YjsChannelQueryOptions {
  channelId: string;
  threadRootId?: string;
  lastReadAtMs?: number;
  viewerUserId?: string;
  viewerDisplayName?: string;
  searchQuery?: string;
}

export interface YjsChannelQueryResult {
  rootMessages: YjsEnrichedRootMessage[];
  threadReplies: YjsChannelMessage[];
  unreadCount: number;
  unreadMentionIds: string[];
  searchMatches: YjsChannelMessage[];
}

export function queryYjsChannelThreadAndSearch(
  messages: readonly YjsChannelMessage[],
  options: YjsChannelQueryOptions,
): YjsChannelQueryResult {
  const inChannel = messages
    .filter((m) => m.channelId === options.channelId)
    .sort((a, b) => a.createdAtMs - b.createdAtMs);

  const repliesByRoot = new Map<string, YjsChannelMessage[]>();
  const roots: YjsChannelMessage[] = [];

  for (const msg of inChannel) {
    if (msg.threadRootId) {
      const list = repliesByRoot.get(msg.threadRootId) ?? [];
      list.push(msg);
      repliesByRoot.set(msg.threadRootId, list);
    } else {
      roots.push(msg);
    }
  }

  const rootMessages: YjsEnrichedRootMessage[] = roots.map((root) => {
    const replies = repliesByRoot.get(root.id) ?? [];
    const participantIds = Array.from(new Set(replies.map((r) => r.authorId)));
    const totalReactions = Object.values(root.reactions).reduce((sum, users) => sum + users.length, 0);
    return {
      ...root,
      threadReplyCount: replies.length,
      threadParticipantIds: participantIds,
      totalReactions,
    };
  });

  const threadReplies = options.threadRootId ? [...(repliesByRoot.get(options.threadRootId) ?? [])] : [];

  const lastRead = options.lastReadAtMs ?? Infinity;
  const unreadMessages = inChannel.filter(
    (m) => m.createdAtMs > lastRead && (!options.viewerUserId || m.authorId !== options.viewerUserId),
  );

  const unreadMentionIds: string[] = [];
  if (options.viewerDisplayName) {
    const mentionNeedle = `@${options.viewerDisplayName.toLowerCase()}`;
    for (const msg of unreadMessages) {
      if (msg.body.toLowerCase().includes(mentionNeedle)) {
        unreadMentionIds.push(msg.id);
      }
    }
  }

  const needle = (options.searchQuery ?? "").trim().toLowerCase();
  const searchMatches = needle
    ? inChannel.filter(
        (m) => m.body.toLowerCase().includes(needle) || m.authorName.toLowerCase().includes(needle),
      )
    : [];

  return {
    rootMessages,
    threadReplies,
    unreadCount: unreadMessages.length,
    unreadMentionIds,
    searchMatches,
  };
}
