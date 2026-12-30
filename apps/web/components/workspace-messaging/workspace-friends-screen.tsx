"use client";

import * as React from "react";
import {
  ArrowLeft,
  Building2,
  Hash,
  Info,
  ListTodo,
  Lock,
  MessageSquare,
  Pin,
  Presentation,
  Sparkles,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { useEdition } from "@/lib/edition";
import { useI18n } from "@/lib/i18n/provider";
import {
  decideWorkspaceFriend,
  readWorkspaceColleagues,
  readWorkspaceFriends,
  requestWorkspaceFriend,
  type WorkspaceColleague,
  type WorkspaceFriend,
  type WorkspaceFriendDecision,
} from "@/lib/live-workspace-friends";
import {
  createChannel,
  deleteRoomMessage,
  editRoomMessage,
  inviteChannelMember,
  joinChannel,
  leaveChannel,
  leaveHuddle,
  listActiveHuddles,
  listChannelMembers,
  listChannels,
  listDirectRooms,
  listRoomMessages,
  listSavedMessages,
  markRoomRead,
  openDirectRoom,
  pinRoomMessage,
  searchWorkspaceMessages,
  sendRoomMessage,
  setRoomNotificationMode,
  startOrJoinHuddle,
  toggleMessageReaction,
  toggleSaveRoomMessage,
  updateChannel,
  updateHuddleParticipant,
  type ChannelMember,
  type ChannelSummary,
  type DirectRoomSummary,
  type HuddleSession,
  type MessageAttachmentCard,
  type WorkspaceMessage,
} from "@/lib/workspace-messaging/api";
import { useRoomTypingIndicators, useWorkspaceYjs, useWorkspaceYjsEvent } from "@/lib/workspace-messaging/use-workspace-yjs";
import { cn } from "@/lib/utils";
import { UserPresenceAvatar } from "./presence-badge";
import { MessageTimeline, type OutboxMessage } from "./message-timeline";
import { MessageComposer } from "./message-composer";
import type { RightDrawerView } from "./thread-and-details-drawer";
import { useMeetingSession } from "./meeting/meeting-session";
import { Meetings, MeetingMenu, type MeetingControls } from "./meeting/meetings";
import { HuddleStage } from "./huddle-stage";
import { useHuddleSession } from "./use-huddle-session";
import type { AiPanelTab } from "./ai-copilot-panel";
import { RoomVoicePill } from "./room-voice-pill";
import { LocalFirstBoardStage } from "./local-first-board-stage";
import { WorkspaceLeftDirectory } from "./workspace-left-directory";
import {
  WorkspaceColleagueProfileView,
  WorkspaceMessagingDrawersAndDialogs,
  WorkspaceMessagingEmptyView,
  WorkspaceSavedMessagesView,
  WorkspaceSpatialStage,
} from "./workspace-secondary-views";
import {
  appendLocalMessage,
  buildFallbackLocalSpaceConfig,
  readLocalBoard,
  readLocalChannels,
  readLocalMessages,
  readLocalSpaceConfig,
  writeLocalBoard,
  writeLocalChannels,
  writeLocalMessages,
  writeLocalSpaceConfig,
  type LocalSyncState,
} from "@/lib/workspace-messaging/local-first-store";
import { WebRtcVoiceMesh, type VoiceMeshState } from "@/lib/workspace-messaging/webrtc-voice-mesh";
import {
  aiDesignSpatialOffice,
  readSpaceConfig,
  saveSpaceConfig,
  type AvatarConfig,
  type SpatialOfficeConfig,
} from "@/lib/workspace-messaging/spatial-3d-api";
import {
  loadMyAvatarProfile,
  saveMyAvatarProfile,
  subscribeAvatar3dUpdated,
} from "@/lib/workspace-messaging/avatar-3d-catalog";
import { workspaceSpatial3d as S } from "@repo/contracts";
import { useYjsHuddleWhiteboard } from "@/lib/workspace-messaging/use-workspace-yjs";
import {
  getDigitalExpertProfile,
  isDigitalExpertUser,
  LOCAL_DIGITAL_EXPERTS,
} from "@/lib/workspace-messaging/digital-experts";
import {
  askRoomAiAgent,
  cancelScheduledRoomMessage,
  createRoomActionItem,
  createRoomPoll,
  extractRoomActionsWithAi,
  listRoomActionItems,
  listRoomPolls,
  listScheduledMessages,
  readStarredRooms,
  rewriteDraftWithAi,
  scheduleRoomMessage,
  STARTER_CHANNEL_TEMPLATES,
  suggestSmartReplies,
  summarizeRoomWithAi,
  translateMessageWithAi,
  updateRoomActionItem,
  voteInRoomPoll,
  writeStarredRooms,
  type SmartReplyOption,
  type WorkspaceActionItem,
  type WorkspaceAiDigest,
  type WorkspacePoll,
  type WorkspaceScheduledMessage,
} from "@/lib/workspace-messaging/ai-api";

type ActiveTarget =
  | { kind: "channel"; roomId: string }
  | { kind: "direct"; roomId: string; peer: WorkspaceColleague }
  | { kind: "colleague"; peer: WorkspaceColleague }
  | { kind: "spatial_office"; scopeKind: "personal" | "room"; scopeId: string; title: string }
  | { kind: "saved" };

const LOCAL_AI_COLLEAGUES: readonly WorkspaceColleague[] = LOCAL_DIGITAL_EXPERTS.map((expert) => ({
  userId: expert.userId,
  displayName: expert.displayName,
  avatarUrl: null,
  presence: "online",
}));

export function WorkspaceFriendsScreen() {
  const { locale } = useI18n();
  const edition = useEdition();
  const sessionCtx = useOptionalSession();
  const session = sessionCtx?.session;
  const identity = sessionCtx?.identity;
  const isLocalOnly =
    edition === "local" || !session || session.sessionToken === "guest-local-offline";
  const resolvedDisplayName = (() => {
    const fromIdentity = identity?.displayName?.trim();
    if (fromIdentity && fromIdentity !== "guest-local-user") {
      if (locale === "en" && fromIdentity === "本地用户") return "Local User";
      return fromIdentity;
    }
    if (
      session?.userId &&
      session.userId !== "guest-local-user" &&
      !/^u-[0-9a-f]{8,}/i.test(session.userId)
    ) {
      return session.userId;
    }
    return locale === "en" ? "Local User" : "本地用户";
  })();
  return (
    <WorkspaceMessagingHub
      key={session ? `${session.currentOrgId}:${session.userId}` : "local-first:workspace"}
      sessionToken={session?.sessionToken ?? ""}
      selfUserId={session?.userId ?? "local-user"}
      selfDisplayName={resolvedDisplayName}
      localOnly={isLocalOnly}
    />
  );
}

function WorkspaceMessagingHub({
  sessionToken,
  selfUserId,
  selfDisplayName,
  localOnly = false,
}: {
  sessionToken: string;
  selfUserId: string;
  selfDisplayName: string;
  localOnly?: boolean;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const { client: yjsClient, connectionState, presenceMap } = useWorkspaceYjs(localOnly ? null : sessionToken);
  const [roomViewMode, setRoomViewMode] = React.useState<"chat" | "board" | "3d">(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "3d") {
      return "3d";
    }
    return "chat";
  });
  const [localSyncState, setLocalSyncState] = React.useState<LocalSyncState>(localOnly ? "local_only" : "synced");
  const voiceMeshRef = React.useRef<WebRtcVoiceMesh | null>(null);
  const [voiceState, setVoiceState] = React.useState<VoiceMeshState>({
    joined: false,
    muted: true,
    speaking: false,
    audioLevel: 0,
    spatialAudioEnabled: true,
    pushToTalkActive: false,
    inputDeviceId: null,
    availableInputs: [],
    quality: "offline",
    rttMs: 0,
    peerCount: 0,
    errorMessage: null,
  });

  // Sidebar & Directory State
  const [query, setQuery] = React.useState("");
  const [catalog, setCatalog] = React.useState<WorkspaceColleague[]>([]);
  const [directoryCursor, setDirectoryCursor] = React.useState<string>();
  const [nextDirectoryCursor, setNextDirectoryCursor] = React.useState<string | null>(null);
  const [friends, setFriends] = React.useState<WorkspaceFriend[] | null>(null);
  const [channels, setChannels] = React.useState<ChannelSummary[]>([]);
  const [showPublicDirectory, setShowPublicDirectory] = React.useState(false);
  const [directRooms, setDirectRooms] = React.useState<DirectRoomSummary[]>([]);
  const [activeHuddles, setActiveHuddles] = React.useState<HuddleSession[]>([]);
  const [searchError, setSearchError] = React.useState(false);
  const [friendsError, setFriendsError] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<"failed" | "stale" | null>(null);

  // Self status
  const [selfStatus, setSelfStatus] = React.useState<{
    presence: "online" | "away" | "busy" | "dnd" | "in_huddle";
    statusEmoji: string | null;
    statusText: string | null;
  }>({ presence: "online", statusEmoji: null, statusText: null });

  // Active conversation & message timeline (auto-open real 3D Meeting Space when ?view=3d or guest local-only)
  const [target, setTarget] = React.useState<ActiveTarget | null>(() => {
    if (
      typeof window !== "undefined" &&
      (new URLSearchParams(window.location.search).get("view") === "3d" || localOnly)
    ) {
      return {
        kind: "spatial_office",
        scopeKind: "personal",
        scopeId: selfUserId,
        title: isZh ? "3D 智能会议与办公空间" : "3D Intelligent Meeting & Office Space",
      };
    }
    return null;
  });
  const [messages, setMessages] = React.useState<WorkspaceMessage[]>([]);
  const [hasMoreMessages, setHasMoreMessages] = React.useState(false);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [savedMessages, setSavedMessages] = React.useState<WorkspaceMessage[]>([]);
  const [outbox, setOutbox] = React.useState<OutboxMessage[]>([]);
  const [highlightedMessageId, setHighlightedMessageId] = React.useState<string | null>(null);

  // Right drawer & dialogs
  const [drawer, setDrawer] = React.useState<RightDrawerView | null>(null);
  const [aiPanelTab, setAiPanelTab] = React.useState<AiPanelTab | null>(null);
  const [aiDigest, setAiDigest] = React.useState<WorkspaceAiDigest | null>(null);
  const [aiDigestLoading, setAiDigestLoading] = React.useState(false);
  const [aiThinking, setAiThinking] = React.useState(false);
  const [actionItems, setActionItems] = React.useState<WorkspaceActionItem[]>([]);
  const [roomPolls, setRoomPolls] = React.useState<WorkspacePoll[]>([]);
  const [scheduledMsgs, setScheduledMsgs] = React.useState<WorkspaceScheduledMessage[]>([]);
  const [smartReplies, setSmartReplies] = React.useState<SmartReplyOption[]>([]);
  const [quotedMessage, setQuotedMessage] = React.useState<WorkspaceMessage | null>(null);
  const [externalEditMessageId, setExternalEditMessageId] = React.useState<string | null>(null);
  const [starredRoomIds, setStarredRoomIds] = React.useState<string[]>(() => readStarredRooms());
  const roomMessageCacheRef = React.useRef<Map<string, WorkspaceMessage[]>>(new Map());
  const [threadReplies, setThreadReplies] = React.useState<WorkspaceMessage[]>([]);
  const [pinnedMessages, setPinnedMessages] = React.useState<WorkspaceMessage[]>([]);
  const [channelMembers, setChannelMembers] = React.useState<ChannelMember[]>([]);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = React.useState(false);
  const [createChannelOpen, setCreateChannelOpen] = React.useState(false);

  const meetingRef = React.useRef<MeetingControls>(null);
  const meetingRoom = useMeetingSession()?.roomId ?? null;

  // Huddle / 3D Room state
  const {
    joinedHuddle, setJoinedHuddle, huddleExpanded, setHuddleExpanded,
    joinHuddle, exitHuddle, huddleNotice, setHuddleNotice,
  } = useHuddleSession(yjsClient, (roomId) => leaveHuddle(sessionToken, roomId));

  // 3D Steelcase Spatial Office & Personal Avatar state
  const activeRoomId = target && (target.kind === "channel" || target.kind === "direct") ? target.roomId : null;
  const [myAvatar, setMyAvatar] = React.useState<AvatarConfig>(() => S.AvatarConfig.parse({}));
  const [avatarDialogOpen, setAvatarDialogOpen] = React.useState(false);
  const [spaceConfig, setSpaceConfig] = React.useState<SpatialOfficeConfig | null>(null);
  const [spaceConfigOpen, setSpaceConfigOpen] = React.useState(false);
  const spatialScopeId = target?.kind === "spatial_office" ? target.scopeId : activeRoomId ?? selfUserId;
  const spatialScopeKind = target?.kind === "spatial_office" ? target.scopeKind : activeRoomId ? "room" : "personal";
  const { objects: yjsBoardObjects, setBoardObjects: setYjsBoardObjects } = useYjsHuddleWhiteboard(yjsClient, spatialScopeId);
  const [localBoardObjects, setLocalBoardObjects] = React.useState(yjsBoardObjects);

  // Local-First board hydration & dual-write (IndexedDB + Yjs Y.Map)
  React.useEffect(() => {
    void readLocalBoard(spatialScopeId).then((saved) => {
      if (saved.length > 0) setLocalBoardObjects(saved);
    });
  }, [spatialScopeId]);

  const spatialBoardObjects = localOnly ? localBoardObjects : yjsBoardObjects;
  const updateRoomBoardObjects = React.useCallback(
    (next: typeof yjsBoardObjects) => {
      setLocalBoardObjects(next);
      void writeLocalBoard(spatialScopeId, next);
      if (!localOnly) setYjsBoardObjects(next);
    },
    [spatialScopeId, localOnly, setYjsBoardObjects],
  );

  // WebRTC Voice Mesh lifecycle per active room (stays alive across Chat | Board | 3D!)
  React.useEffect(() => {
    const roomKey = activeRoomId ?? spatialScopeId;
    const mesh = new WebRtcVoiceMesh(roomKey, selfUserId, yjsClient);
    voiceMeshRef.current = mesh;
    const unsub = mesh.subscribe(setVoiceState);
    return () => {
      unsub();
      mesh.leave();
      if (voiceMeshRef.current === mesh) voiceMeshRef.current = null;
    };
  }, [activeRoomId, spatialScopeId, selfUserId, yjsClient]);

  React.useEffect(() => {
    let cancelled = false;
    void loadMyAvatarProfile({
      sessionToken: localOnly ? null : sessionToken,
      userId: selfUserId,
    }).then((loaded) => {
      if (!cancelled) setMyAvatar(loaded);
    });
    const unsubscribe = subscribeAvatar3dUpdated((updated) => {
      if (!cancelled) setMyAvatar(updated);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionToken, selfUserId, localOnly]);

  React.useEffect(() => {
    const needsSpace = target?.kind === "spatial_office" || (activeRoomId && roomViewMode === "3d");
    if (!needsSpace) return;
    void readLocalSpaceConfig(spatialScopeKind, spatialScopeId).then((localCfg) => {
      if (localCfg) setSpaceConfig(localCfg);
      else setSpaceConfig(buildFallbackLocalSpaceConfig(spatialScopeKind, spatialScopeId));
    });
    if (!localOnly) {
      void readSpaceConfig(sessionToken, spatialScopeKind, spatialScopeId)
        .then((remoteCfg) => {
          setSpaceConfig(remoteCfg);
          void writeLocalSpaceConfig(remoteCfg);
        })
        .catch(() => {});
    }
  }, [sessionToken, target, activeRoomId, roomViewMode, spatialScopeKind, spatialScopeId, localOnly]);

  const typingNames = useRoomTypingIndicators(yjsClient, activeRoomId, selfUserId);

  const presenceFor = React.useCallback(
    (userId: string): WorkspacePresence => {
      if (userId === selfUserId) return joinedHuddle || meetingRoom ? "in_huddle" : selfStatus.presence;
      return presenceMap.get(userId)?.presence ?? "offline";
    },
    [presenceMap, selfUserId, joinedHuddle, meetingRoom, selfStatus.presence],
  );

  // Global Cmd+K / Ctrl+K shortcut for Quick Switcher
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSwitcherOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // A room link alone (including legacy ?huddle=1) is never authority to create a meeting.
  const selectLinkedRoom = React.useCallback((roomId: string) => {
    setTarget({ kind: "channel", roomId });
  }, []);
  // The direct-room directory may arrive after the invitation.
  React.useEffect(() => {
    if (target?.kind !== "channel") return;
    const direct = directRooms.find((room) => room.roomId === target.roomId);
    if (direct) setTarget({ kind: "direct", roomId: direct.roomId, peer: direct.peer });
  }, [target, directRooms]);

  // Subscribe active room in Yjs client
  React.useEffect(() => {
    if (activeRoomId) return yjsClient?.subscribeRoom(activeRoomId);
  }, [yjsClient, activeRoomId]);

  // Load colleagues
  React.useEffect(() => {
    if (localOnly) {
      const q = query.trim().toLowerCase();
      const filtered = q
        ? LOCAL_AI_COLLEAGUES.filter((c) => c.displayName.toLowerCase().includes(q))
        : [...LOCAL_AI_COLLEAGUES];
      setCatalog(filtered);
      setNextDirectoryCursor(null);
      setSearchError(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void readWorkspaceColleagues(sessionToken, query.trim(), directoryCursor, controller.signal)
        .then((directory) => {
          if (controller.signal.aborted) return;
          setCatalog(directory.items);
          setNextDirectoryCursor(directory.nextCursor);
          setSearchError(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchError(true);
        });
    }, query ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, directoryCursor, sessionToken, revision, localOnly]);

  // Load friends
  React.useEffect(() => {
    if (localOnly) {
      setFriends([]);
      setFriendsError(false);
      return;
    }
    const controller = new AbortController();
    void readWorkspaceFriends(sessionToken, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setFriends(result);
        setFriendsError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFriendsError(true);
      });
    return () => controller.abort();
  }, [revision, sessionToken, localOnly]);

  // Load channels, direct rooms, active huddles (Local-First: immediate local hydration + cloud sync)
  const refreshRooms = React.useCallback(async () => {
    if (localOnly) {
      const localChs = await readLocalChannels();
      setChannels(localChs);
      setLocalSyncState("local_only");
      if (!target && localChs[0]) {
        setTarget({ kind: "channel", roomId: localChs[0].roomId });
      }
      return;
    }
    const [chRes, dmRes, hudRes] = await Promise.allSettled([
      listChannels(sessionToken, { includeAllPublic: showPublicDirectory }),
      listDirectRooms(sessionToken),
      listActiveHuddles(sessionToken),
    ]);
    if (chRes.status === "fulfilled") {
      setChannels(chRes.value.items);
      void writeLocalChannels(chRes.value.items);
      setLocalSyncState("synced");
    } else {
      const fallback = await readLocalChannels();
      setChannels(fallback);
      setLocalSyncState("offline_queued");
    }
    if (dmRes.status === "fulfilled") setDirectRooms(dmRes.value.items);
    if (hudRes.status === "fulfilled") setActiveHuddles(hudRes.value.items);
  }, [sessionToken, showPublicDirectory, localOnly, target]);

  React.useEffect(() => {
    void refreshRooms();
  }, [refreshRooms, revision, meetingRoom]);

  // Load messages for active room (Local-First: 0ms paint from cache/IndexedDB + cloud SWR)
  const refreshActiveMessages = React.useCallback(async (roomId: string) => {
    if (localOnly) {
      const localMsgs = await readLocalMessages(roomId);
      roomMessageCacheRef.current.set(roomId, localMsgs);
      setMessages(localMsgs);
      setHasMoreMessages(false);
      return;
    }
    try {
      const page = await listRoomMessages(sessionToken, roomId, { limit: 50 });
      roomMessageCacheRef.current.set(roomId, page.items);
      void writeLocalMessages(roomId, page.items);
      setMessages(page.items);
      setHasMoreMessages(page.hasMore);
      const last = page.items.at(-1);
      if (last) {
        void markRoomRead(sessionToken, roomId, last.sequence).catch(() => {});
        if (last.authorUserId !== selfUserId) {
          void suggestSmartReplies(sessionToken, roomId, last.text)
            .then((res) => setSmartReplies(res.suggestions))
            .catch(() => {});
        } else {
          setSmartReplies([]);
        }
      } else {
        setSmartReplies([]);
      }
    } catch {
      const localMsgs = await readLocalMessages(roomId);
      if (localMsgs.length > 0) setMessages(localMsgs);
    }
  }, [sessionToken, selfUserId, localOnly]);

  React.useEffect(() => {
    if (!activeRoomId) {
      setMessages([]);
      setHasMoreMessages(false);
      setActionItems([]);
      setRoomPolls([]);
      setScheduledMsgs([]);
      setAiDigest(null);
      setSmartReplies([]);
      setQuotedMessage(null);
      return;
    }
    const cached = roomMessageCacheRef.current.get(activeRoomId);
    if (cached) setMessages(cached);
    setQuotedMessage(null);
    setExternalEditMessageId(null);
    void refreshActiveMessages(activeRoomId);
    void Promise.allSettled([
      listRoomActionItems(sessionToken, activeRoomId),
      listRoomPolls(sessionToken, activeRoomId),
      listScheduledMessages(sessionToken, activeRoomId),
    ]).then(([actRes, pollRes, schRes]) => {
      if (actRes.status === "fulfilled") setActionItems(actRes.value.items);
      if (pollRes.status === "fulfilled") setRoomPolls(pollRes.value.items);
      if (schRes.status === "fulfilled") setScheduledMsgs(schRes.value.items);
    });
  }, [activeRoomId, refreshActiveMessages, sessionToken]);

  const toggleStarRoom = React.useCallback((roomId: string) => {
    setStarredRoomIds((prev) => {
      const next = prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId];
      writeStarredRooms(next);
      return next;
    });
  }, []);

  const bootstrapStarterChannels = React.useCallback(async () => {
    setBusy(true);
    try {
      for (const tpl of STARTER_CHANNEL_TEMPLATES) {
        await createChannel(sessionToken, tpl).catch(() => {});
      }
      await refreshRooms();
    } finally {
      setBusy(false);
    }
  }, [sessionToken, refreshRooms]);

  // Load saved messages when viewing saved tab
  React.useEffect(() => {
    if (target?.kind !== "saved") return;
    void listSavedMessages(sessionToken)
      .then((res) => setSavedMessages(res.items))
      .catch(() => {});
  }, [target, sessionToken]);

  // Load right drawer data (thread / pins / channel members)
  React.useEffect(() => {
    if (!drawer || !activeRoomId) return;
    if (drawer.kind === "thread") {
      void listRoomMessages(sessionToken, activeRoomId, { parentMessageId: drawer.parent.messageId, limit: 100 })
        .then((res) => setThreadReplies(res.items))
        .catch(() => {});
    } else if (drawer.kind === "pins") {
      void listRoomMessages(sessionToken, activeRoomId, { pinnedOnly: true, limit: 50 })
        .then((res) => setPinnedMessages(res.items))
        .catch(() => {});
    } else if (drawer.kind === "channel_info") {
      void listChannelMembers(sessionToken, activeRoomId)
        .then((res) => setChannelMembers(res.items))
        .catch(() => {});
    }
  }, [drawer, activeRoomId, sessionToken]);

  // Flush offline outbox automatically when Yjs reconnects
  React.useEffect(() => {
    if (connectionState !== "connected" || outbox.length === 0) return;
    const pending = [...outbox];
    for (const item of pending) {
      void sendRoomMessage(sessionToken, item.roomId, {
        clientMessageId: item.clientMessageId,
        text: item.text,
      })
        .then(() => {
          setOutbox((prev) => prev.filter((o) => o.clientMessageId !== item.clientMessageId));
          if (item.roomId === activeRoomId) void refreshActiveMessages(item.roomId);
        })
        .catch(() => {});
    }
  }, [connectionState, outbox, sessionToken, activeRoomId, refreshActiveMessages]);

  // Real-time Yjs event reactions
  useWorkspaceYjsEvent(yjsClient, (event) => {
    if (event.type === "message-committed" || event.type === "message-updated") {
      void refreshRooms();
      if (event.roomId === activeRoomId) {
        void refreshActiveMessages(event.roomId);
        if (drawer?.kind === "thread") {
          void listRoomMessages(sessionToken, event.roomId, { parentMessageId: drawer.parent.messageId, limit: 100 })
            .then((res) => setThreadReplies(res.items))
            .catch(() => {});
        }
      }
    } else if (event.type === "friendship-updated") {
      setRevision((v) => v + 1);
    } else if (event.type === "huddle-updated") {
      setActiveHuddles((prev) => {
        const without = prev.filter((h) => h.roomId !== event.roomId);
        return event.huddle ? [...without, event.huddle] : without;
      });
      if (joinedHuddle?.roomId === event.roomId) {
        const current = event.huddle?.huddleId === joinedHuddle.huddleId &&
          event.huddle.participants.some((p) => p.userId === selfUserId) ? event.huddle : null;
        setJoinedHuddle((prev) => prev?.huddleId === joinedHuddle.huddleId ? current : prev);
        if (!current) setHuddleExpanded(false);
      }
    }
  });

  // Friend actions
  const activeColleague = target?.kind === "colleague" ? target.peer : target?.kind === "direct" ? target.peer : null;
  const selectedRelation = friends?.find((f) => f.peer.userId === activeColleague?.userId);
  const incoming = selectedRelation?.state === "pending" && selectedRelation.direction === "incoming";
  const outgoing = selectedRelation?.state === "pending" && selectedRelation.direction === "outgoing";

  async function changeFriendship(decision?: WorkspaceFriendDecision) {
    if (!activeColleague || !friends || busy || (decision && !selectedRelation)) return;
    setBusy(true);
    setFailure(null);
    try {
      const updated =
        decision && selectedRelation
          ? await decideWorkspaceFriend(sessionToken, selectedRelation, decision)
          : await requestWorkspaceFriend(sessionToken, activeColleague.userId);
      setFriends((previous) => [...(previous ?? []).filter((f) => f.relationId !== updated.relationId), updated]);
      setFriendsError(false);
    } catch (error) {
      const stale = error instanceof ApiError && error.reasonCode === "VERSION_CHANGED";
      setFailure(stale ? "stale" : "failed");
      if (stale) reload();
    } finally {
      setBusy(false);
    }
  }

  function reload() {
    setFriends(null);
    setFriendsError(false);
    setRevision((value) => value + 1);
  }

  const handleOpenDm = async (peer: WorkspaceColleague) => {
    if (localOnly) {
      setTarget({ kind: "direct", roomId: `local-dm-${peer.userId}`, peer });
      setHuddleExpanded(false);
      setDrawer(null);
      return;
    }
    try {
      const room = await openDirectRoom(sessionToken, peer.userId);
      setTarget({ kind: "direct", roomId: room.roomId, peer });
      setHuddleExpanded(false);
      setDrawer(null);
      void refreshRooms();
    } catch {
      setTarget({ kind: "colleague", peer });
    }
  };

  const handleSendMessage = async (payload: { text: string; mentionedUserIds: string[]; attachments: MessageAttachmentCard[] }) => {
    if (!activeRoomId) return;
    const clientMessageId = crypto.randomUUID();
    if (localOnly) {
      const localMsg: WorkspaceMessage = {
        messageId: clientMessageId,
        roomId: activeRoomId,
        authorUserId: selfUserId,
        authorDisplayName: selfDisplayName,
        authorAvatarUrl: null,
        sequence: messages.length + 1,
        text: payload.text,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        parentMessageId: null,
        replyCount: 0,
        lastReplyAt: null,
        pinnedAt: null,
        pinnedByUserId: null,
        mentionedUserIds: payload.mentionedUserIds,
        reactions: [],
        attachments: payload.attachments,
        saved: false,
      };
      const updated = await appendLocalMessage(activeRoomId, localMsg);
      setMessages(updated);
      // Local AI Digital Colleague auto-reply via local Ollama (`POST /_core/models/chat`)
      if (target?.kind === "direct" && target.peer.userId.startsWith("local-ai-")) {
        const peer = target.peer;
        void fetch("/_core/models/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "qwen3.5:4b",
            think: false,
            stream: false,
            messages: [
              {
                role: "system",
                content: `你是 WorkspaceX 本地团队中的「${peer.displayName}」。请用简洁、专业、直接可落地的中文回复同事消息。`,
              },
              { role: "user", content: payload.text },
            ],
          }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(async (data: { message?: { content?: string }; text?: string; reply?: string } | null) => {
            const raw = (data?.message?.content ?? data?.text ?? data?.reply ?? "")
              .replace(/<think>[\s\S]*?<\/think>/gi, "")
              .trim();
            if (!raw) return;
            const replyMsg: WorkspaceMessage = {
              messageId: crypto.randomUUID(),
              roomId: activeRoomId,
              authorUserId: peer.userId,
              authorDisplayName: peer.displayName,
              authorAvatarUrl: null,
              sequence: updated.length + 1,
              text: raw,
              createdAt: new Date().toISOString(),
              editedAt: null,
              deletedAt: null,
              parentMessageId: null,
              replyCount: 0,
              lastReplyAt: null,
              pinnedAt: null,
              pinnedByUserId: null,
              mentionedUserIds: [],
              reactions: [],
              attachments: [],
              saved: false,
            };
            const nextMsgs = await appendLocalMessage(activeRoomId, replyMsg);
            setMessages(nextMsgs);
          })
          .catch(() => undefined);
      }
      return;
    }
    const outboxItem: OutboxMessage = {
      clientMessageId,
      roomId: activeRoomId,
      text: payload.text,
      createdAt: new Date().toISOString(),
    };
    setOutbox((prev) => [...prev, outboxItem]);
    try {
      const sent = await sendRoomMessage(sessionToken, activeRoomId, {
        clientMessageId,
        text: payload.text,
        mentionedUserIds: payload.mentionedUserIds,
        attachments: payload.attachments,
      });
      setOutbox((prev) => prev.filter((o) => o.clientMessageId !== clientMessageId));
      void appendLocalMessage(activeRoomId, sent);
      setMessages((prev) => (prev.some((m) => m.messageId === sent.messageId) ? prev : [...prev, sent]));
      void refreshRooms();
    } catch {
      setOutbox((prev) =>
        prev.map((o) => (o.clientMessageId === clientMessageId ? { ...o, failed: true } : o)),
      );
    }
  };

  const handleStartOrJoinHuddle = async (roomId: string, mode: "audio" | "video" | "3d" = "3d") => {
    if (meetingRoom) {
      meetingRef.current?.resume();
      return;
    }
    const ongoing = activeHuddles.find((h) => h.roomId === roomId);
    if (mode !== "3d" || ongoing?.meeting) {
      const name = channels.find((ch) => ch.roomId === roomId)?.name
        ?? (target?.kind === "direct" && target.roomId === roomId ? target.peer.displayName : selfDisplayName);
      meetingRef.current?.open({
        roomId: ongoing ? roomId : "",
        ...(!ongoing && !roomId.startsWith("local-") && { inviteRoomId: roomId }),
        mode: (ongoing?.mode ?? mode) === "audio" ? "audio" : "video",
        name: ongoing?.title ?? name,
        expectedId: ongoing?.huddleId,
        codeId: ongoing?.planId,
        passwordRequired: ongoing?.passwordRequired,
        count: ongoing?.participants.length,
      });
      return;
    }
    await joinHuddle(startOrJoinHuddle(sessionToken, roomId, { mode }));
  };

  const activeChannel = target?.kind === "channel" ? channels.find((c) => c.roomId === target.roomId) ?? null : null;
  const activeRoomHuddle = activeRoomId ? activeHuddles.find((h) => h.roomId === activeRoomId) ?? null : null;
  const visibleFriends = (friends ?? []).filter((f) => f.state === "accepted" || f.state === "pending");
  const pendingIncomingCount = visibleFriends.filter((f) => f.state === "pending" && f.direction === "incoming").length;
  const roomOutbox = outbox.filter((o) => o.roomId === activeRoomId);

  const mentionCandidates = React.useMemo(
    () =>
      catalog.map((c) => ({
        userId: c.userId,
        displayName: c.displayName,
        avatarUrl: c.avatarUrl,
        presence: presenceFor(c.userId),
      })),
    [catalog, presenceFor],
  );

  return (
    <div className="wsx-messaging-hub flex h-full min-h-0 w-full overflow-hidden bg-background" data-testid="workspace-messaging-hub">
      <Meetings
        ref={meetingRef}
        token={sessionToken}
        selfId={selfUserId}
        name={selfDisplayName}
        client={yjsClient}
        connected={connectionState === "connected"}
        local={localOnly}
        blocked={!!joinedHuddle}
        selectLinkedRoom={selectLinkedRoom}
        joinSpatial={async (invitation) => {
          const options = { mode: invitation.mode, expectedId: invitation.huddleId };
          await joinHuddle(startOrJoinHuddle(sessionToken, invitation.roomId, options));
        }}
        beforeJoin={() => voiceMeshRef.current?.leave()}
        onShared={(roomId) => {
          if (roomId === activeRoomId) void refreshActiveMessages(roomId);
        }}
      />
      <WorkspaceLeftDirectory
        target={target}
        onSelectTarget={(next) => {
          setTarget(next);
          setHuddleExpanded(false);
          if (next.kind === "channel" || next.kind === "direct" || next.kind === "spatial_office") {
            setDrawer(null);
          }
          if (next.kind === "spatial_office") {
            setAiPanelTab(null);
          }
        }}
        busy={busy}
        onReload={reload}
        onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
        connectionState={connectionState}
        onReconnectYjs={() => yjsClient?.reconnectNow()}
        selfUserId={selfUserId}
        selfDisplayName={selfDisplayName}
        onOpenAvatarDialog={() => setAvatarDialogOpen(true)}
        query={query}
        onQueryChange={(nextQ) => {
          setQuery(nextQ);
          setDirectoryCursor(undefined);
        }}
        activeHuddles={activeHuddles}
        meetingRoom={meetingRoom}
        onStartOrJoinHuddle={(roomId, mode) => void handleStartOrJoinHuddle(roomId, mode)}
        channels={channels}
        showPublicDirectory={showPublicDirectory}
        onTogglePublicDirectory={() => setShowPublicDirectory((v) => !v)}
        onOpenCreateChannel={() => setCreateChannelOpen(true)}
        onBootstrapStarterChannels={() => void bootstrapStarterChannels()}
        starredRoomIds={starredRoomIds}
        onToggleStarRoom={toggleStarRoom}
        onJoinChannel={(roomId) => void joinChannel(sessionToken, roomId).then(() => refreshRooms())}
        directRooms={directRooms}
        catalog={catalog}
        activeColleagueId={activeColleague?.userId ?? null}
        onOpenDm={(peer) => {
          setFailure(null);
          void handleOpenDm(peer);
        }}
        onSelectHumanColleague={(peer) => {
          setTarget({ kind: "colleague", peer });
          setFailure(null);
          setHuddleExpanded(false);
        }}
        searchError={searchError}
        localOnly={localOnly}
        nextDirectoryCursor={nextDirectoryCursor ?? undefined}
        onLoadMoreColleagues={(cursor) => setDirectoryCursor(cursor)}
        visibleFriends={visibleFriends}
        friendsError={friendsError}
        pendingIncomingCount={pendingIncomingCount}
        presenceFor={presenceFor}
        joinedHuddle={joinedHuddle}
        huddleExpanded={huddleExpanded}
        onExpandHuddle={() => setHuddleExpanded(true)}
        onLeaveHuddle={exitHuddle}
        selfStatus={{
          presence: selfStatus.presence === "in_huddle" ? "online" : selfStatus.presence,
          statusEmoji: selfStatus.statusEmoji,
          statusText: selfStatus.statusText,
        }}
        onChangeSelfStatus={(next) => {
          setSelfStatus(next);
          yjsClient?.updatePresence(next.presence, {
            statusEmoji: next.statusEmoji,
            statusText: next.statusText,
            activeRoomId,
          });
        }}
      />

      {/* Main Stage */}
      <main className={cn("flex min-w-0 flex-1 flex-col", !target && "hidden md:flex")}>
        {huddleNotice && (
          <div role="status" className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm">
            {huddleNotice}
            <Button variant="ghost" size="sm" onClick={() => setHuddleNotice("")}>知道了</Button>
          </div>
        )}
        {joinedHuddle && huddleExpanded ? (
          <HuddleStage
            key={joinedHuddle.huddleId}
            session={joinedHuddle}
            selfUserId={selfUserId}
            yjsClient={yjsClient}
            onUpdateMe={async (patch) => {
              const updated = await updateHuddleParticipant(sessionToken, joinedHuddle.roomId, patch);
              setJoinedHuddle((current) =>
                current?.huddleId === joinedHuddle.huddleId && updated.huddleId === current.huddleId
                  ? updated : current,
              );
            }}
            onLeave={() => exitHuddle(joinedHuddle.roomId)}
            onMinimize={() => setHuddleExpanded(false)}
            onGenerateMeetingRecap={async (notesText) => {
              const digest = await summarizeRoomWithAi(sessionToken, joinedHuddle.roomId, {
                kind: "meeting_recap",
                notesText,
              });
              setAiDigest(digest);
              await sendRoomMessage(sessionToken, joinedHuddle.roomId, {
                clientMessageId: crypto.randomUUID(),
                text: `✨ AI 会议纪要（${joinedHuddle.title}）\n${digest.summary}`,
                attachments: [
                  {
                    kind: "huddle_note",
                    title: `${joinedHuddle.title} · AI 纪要`,
                    subtitle: `${digest.decisions.length} 项决策 · ${digest.suggestedActions.length} 项待办`,
                  },
                ],
              });
              await extractRoomActionsWithAi(sessionToken, joinedHuddle.roomId, { notesText, persist: true });
              const refreshed = await listRoomActionItems(sessionToken, joinedHuddle.roomId);
              setActionItems(refreshed.items);
            }}
          />
        ) : target?.kind === "channel" || target?.kind === "direct" ? (
          <>
            {/* Conversation Header */}
            <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 md:hidden"
                  aria-label={isZh ? "返回列表" : "Back to directory"}
                  onClick={() => setTarget(null)}
                >
                  <ArrowLeft className="h-4 w-4" />
                </Button>
                {target.kind === "direct" ? (
                  <UserPresenceAvatar
                    userId={target.peer.userId}
                    displayName={target.peer.displayName}
                    avatarUrl={target.peer.avatarUrl}
                    presence={presenceFor(target.peer.userId)}
                    size="sm"
                  />
                ) : activeChannel?.kind === "private_channel" ? (
                  <Lock className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Hash className="h-4 w-4 text-muted-foreground" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-sm font-semibold">
                      {target.kind === "direct"
                        ? getDigitalExpertProfile(target.peer.userId, target.peer.displayName, locale)?.displayName ?? target.peer.displayName
                        : activeChannel?.name ?? (isZh ? "频道" : "Channel")}
                    </h2>
                    {target.kind === "direct" &&
                      (isDigitalExpertUser(target.peer.userId, target.peer.displayName) ? (
                        <span
                          data-testid="header-digital-expert-badge"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
                        >
                          <Sparkles className="h-2.5 w-2.5" aria-hidden />
                          {isZh ? "数字专家" : "Digital Expert"}
                        </span>
                      ) : (
                        <span
                          data-testid="header-human-employee-badge"
                          className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                        >
                          {isZh ? "团队员工" : "Staff"}
                        </span>
                      ))}
                  </div>
                  {target.kind === "direct" ? (
                    (() => {
                      const expertProfile = getDigitalExpertProfile(target.peer.userId, target.peer.displayName, locale);
                      return expertProfile ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {expertProfile.roleTitle} · {expertProfile.engineLabel}
                        </p>
                      ) : (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {isZh ? "真实团队同事 · 端到端协作" : "Team member · End-to-end collaboration"}
                        </p>
                      );
                    })()
                  ) : activeChannel?.topic ? (
                    <p className="truncate text-[11px] text-muted-foreground">{activeChannel.topic}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Unified Room Stage Switcher: Chat | Local-First Board | 3D Steelcase Space */}
                <div className="flex items-center gap-0.5 rounded-full border border-border bg-muted/60 p-0.5" role="tablist" aria-label={isZh ? "房间模式切换" : "Room mode"}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "chat"}
                    onClick={() => setRoomViewMode("chat")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "chat" ? "bg-background text-card-foreground shadow-xs" : "text-muted-foreground hover:text-card-foreground",
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden />{isZh ? "聊天" : "Chat"}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "board"}
                    onClick={() => setRoomViewMode("board")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "board" ? "bg-background text-card-foreground shadow-xs" : "text-muted-foreground hover:text-card-foreground",
                    )}
                  >
                    <Presentation className="h-3.5 w-3.5" aria-hidden />{isZh ? "本地白板" : "Board"}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "3d"}
                    onClick={() => setRoomViewMode("3d")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "3d" ? "bg-background text-card-foreground shadow-xs" : "text-muted-foreground hover:text-card-foreground",
                    )}
                  >
                    <Building2 className="h-3.5 w-3.5" aria-hidden />{isZh ? "3D 空间" : "3D Space"}
                  </button>
                </div>

                {/* Persistent Live WebRTC Voice Pill (works seamlessly across Chat | Board | 3D) */}
                {!meetingRoom && <RoomVoicePill
                  roomName={target.kind === "direct" ? target.peer.displayName : activeChannel?.name ?? (isZh ? "房间语音" : "Room Voice")}
                  voiceState={voiceState}
                  onJoin={() => void voiceMeshRef.current?.join(catalog.map((c) => c.userId))}
                  onToggleMute={() => void voiceMeshRef.current?.setMuted(!voiceState.muted)}
                  onToggleSpatial={() => voiceMeshRef.current?.setSpatialAudioEnabled(!voiceState.spatialAudioEnabled)}
                  onSelectInput={(id) => void voiceMeshRef.current?.switchInputDevice(id)}
                  onLeave={() => voiceMeshRef.current?.leave()}
                />}

                <Button
                  type="button"
                  size="sm"
                  variant={aiPanelTab === "digest" ? "secondary" : "outline"}
                  className="h-8 gap-1 text-xs"
                  onClick={() => {
                    setDrawer(null);
                    setAiPanelTab((cur) => (cur === "digest" ? null : "digest"));
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />{isZh ? "AI 副驾" : "AI Copilot"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={aiPanelTab === "actions" ? "secondary" : "ghost"}
                  className="h-8 gap-1 text-xs"
                  onClick={() => {
                    setDrawer(null);
                    setAiPanelTab((cur) => (cur === "actions" ? null : "actions"));
                  }}
                >
                  <ListTodo className="h-3.5 w-3.5" aria-hidden />
                  <span>{actionItems.filter((a) => a.status === "open").length}</span>
                </Button>
                <MeetingMenu
                  active={activeRoomHuddle}
                  zh={isZh}
                  inCall={!!meetingRoom}
                  start={(mode) => void handleStartOrJoinHuddle(target.roomId, mode)}
                  history={() => meetingRef.current?.history(target.roomId)}
                />
                <Button
                  type="button"
                  size="icon"
                  variant={drawer?.kind === "pins" ? "secondary" : "ghost"}
                  className="h-8 w-8"
                  title={isZh ? "置顶消息" : "Pinned messages"}
                  aria-label={isZh ? "置顶消息" : "Pinned messages"}
                  onClick={() => setDrawer((cur) => (cur?.kind === "pins" ? null : { kind: "pins" }))}
                >
                  <Pin className="h-4 w-4" />
                </Button>
                {target.kind === "channel" && (
                  <Button
                    type="button"
                    size="icon"
                    variant={drawer?.kind === "channel_info" ? "secondary" : "ghost"}
                    className="h-8 w-8"
                    title={isZh ? "频道详情与成员" : "Channel details"}
                    aria-label={isZh ? "频道详情与成员" : "Channel details"}
                    onClick={() => setDrawer((cur) => (cur?.kind === "channel_info" ? null : { kind: "channel_info" }))}
                  >
                    <Info className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </header>

            {roomViewMode === "board" ? (
              <LocalFirstBoardStage
                roomName={target.kind === "direct" ? target.peer.displayName : activeChannel?.name ?? (isZh ? "本地白板" : "Local Board")}
                objects={spatialBoardObjects}
                syncState={localSyncState}
                onObjectsChange={updateRoomBoardObjects}
              />
            ) : roomViewMode === "3d" && spaceConfig ? (
              <WorkspaceSpatialStage
                spaceConfig={spaceConfig}
                myAvatar={myAvatar}
                selfUserId={selfUserId}
                selfDisplayName={selfDisplayName}
                selfSpeaking={voiceState.speaking}
                onSelfPositionChange={(pos) => {
                  const peerPosMap = new Map(
                    catalog.slice(0, 6).map((c, idx) => [c.userId, { x: Math.cos(idx * 1.1) * 2.4, z: Math.sin(idx * 1.1) * 1.8 }]),
                  );
                  voiceMeshRef.current?.updateSpatialPositions(pos, peerPosMap, spaceConfig.socialRadiusMeters);
                }}
                catalog={catalog}
                presenceFor={presenceFor}
                boardObjects={spatialBoardObjects}
                telemetry={{
                  onlineCount: Math.max(1, [...presenceMap.values()].filter((p) => p.presence !== "offline").length),
                  activeChannels: channels.length,
                  openActions: actionItems.filter((a) => a.status === "open").length,
                  completedActions: actionItems.filter((a) => a.status === "done").length,
                  unreadTotal: channels.reduce((s, c) => s + c.unreadCount, 0) + directRooms.reduce((s, d) => s + d.unreadCount, 0),
                  aiSummaryText: aiDigest?.summary,
                }}
                yjsClient={yjsClient}
                roomId={target.roomId}
                spaceConfigOpen={spaceConfigOpen}
                onToggleSpaceConfigurator={setSpaceConfigOpen}
                onOpenAvatarStudio={() => setAvatarDialogOpen(true)}
                onSaveConfig={async (next) => {
                  const full: SpatialOfficeConfig = { ...next };
                  setSpaceConfig(full);
                  void writeLocalSpaceConfig(full);
                  if (!localOnly) {
                    const saved = await saveSpaceConfig(sessionToken, next);
                    setSpaceConfig(saved);
                  }
                }}
                onAiDesign={async (prompt) => {
                  if (localOnly) {
                    const fallback = buildFallbackLocalSpaceConfig("room", target.roomId);
                    setSpaceConfig(fallback);
                    void writeLocalSpaceConfig(fallback);
                    return { config: fallback, rationale: isZh ? "Local-First 本地模式已为你切换空间模板。" : "Switched spatial template in Local-First mode." };
                  }
                  const res = await aiDesignSpatialOffice(sessionToken, "room", target.roomId, prompt);
                  setSpaceConfig(res.config);
                  void writeLocalSpaceConfig(res.config);
                  return res;
                }}
              />
            ) : (
            <>
            <MessageTimeline
              messages={messages}
              outbox={roomOutbox}
              selfUserId={selfUserId}
              presenceFor={presenceFor}
              hasMore={hasMoreMessages}
              loadingMore={loadingMore}
              highlightedMessageId={highlightedMessageId}
              onLoadMore={() => {
                const firstSeq = messages[0]?.sequence;
                if (!firstSeq || !activeRoomId || loadingMore) return;
                setLoadingMore(true);
                void listRoomMessages(sessionToken, activeRoomId, { beforeSequence: firstSeq, limit: 50 })
                  .then((page) => {
                    setMessages((prev) => [...page.items, ...prev]);
                    setHasMoreMessages(page.hasMore);
                  })
                  .finally(() => setLoadingMore(false));
              }}
              onOpenThread={(msg) => setDrawer({ kind: "thread", parent: msg })}
              onToggleReaction={(messageId, emoji) => {
                if (!activeRoomId) return;
                void toggleMessageReaction(sessionToken, activeRoomId, messageId, emoji)
                  .then((res) => {
                    setMessages((prev) =>
                      prev.map((m) => (m.messageId === messageId ? { ...m, reactions: res.reactions } : m)),
                    );
                  })
                  .catch(() => {});
              }}
              onEditMessage={async (messageId, nextText) => {
                if (!activeRoomId) return;
                const updated = await editRoomMessage(sessionToken, activeRoomId, messageId, nextText);
                setMessages((prev) => prev.map((m) => (m.messageId === messageId ? updated : m)));
              }}
              onDeleteMessage={(messageId) => {
                if (!activeRoomId) return;
                void deleteRoomMessage(sessionToken, activeRoomId, messageId)
                  .then((updated) => setMessages((prev) => prev.map((m) => (m.messageId === messageId ? updated : m))))
                  .catch(() => {});
              }}
              onPinMessage={(messageId, pinned) => {
                if (!activeRoomId) return;
                void pinRoomMessage(sessionToken, activeRoomId, messageId, pinned)
                  .then((updated) => setMessages((prev) => prev.map((m) => (m.messageId === messageId ? updated : m))))
                  .catch(() => {});
              }}
              onToggleSave={(messageId, saved) => {
                if (!activeRoomId) return;
                void toggleSaveRoomMessage(sessionToken, activeRoomId, messageId, saved)
                  .then(() => setMessages((prev) => prev.map((m) => (m.messageId === messageId ? { ...m, saved } : m))))
                  .catch(() => {});
              }}
              onRetryOutbox={(item) => {
                setOutbox((prev) => prev.filter((o) => o.clientMessageId !== item.clientMessageId));
                void handleSendMessage({ text: item.text, mentionedUserIds: [], attachments: [] });
              }}
              onSelectAuthor={(userId, displayName) => {
                setAiPanelTab(null);
                setDrawer({ kind: "profile", userId, displayName });
              }}
              onQuoteMessage={(msg) => setQuotedMessage(msg)}
              onTranslateMessage={async (text) => {
                const hasCjk = /[\u4e00-\u9fff]/.test(text);
                const res = await translateMessageWithAi(sessionToken, text, hasCjk ? "en" : "zh");
                return res.translated;
              }}
              onConvertToAction={(msg) => {
                if (!activeRoomId) return;
                void createRoomActionItem(sessionToken, activeRoomId, {
                  title: msg.text.slice(0, 200),
                  sourceMessageId: msg.messageId,
                }).then((created) => {
                  setActionItems((prev) => [created, ...prev]);
                  setDrawer(null);
                  setAiPanelTab("actions");
                });
              }}
              externalEditMessageId={externalEditMessageId}
              activeExpert={
                target.kind === "direct"
                  ? getDigitalExpertProfile(target.peer.userId, target.peer.displayName, locale)
                  : null
              }
              aiThinking={aiThinking}
              onSelectStarterPrompt={(prompt) =>
                void handleSendMessage({ text: prompt, mentionedUserIds: [], attachments: [] })
              }
            />

            <MessageComposer
              roomId={activeRoomId ?? undefined}
              placeholder={
                target.kind === "direct"
                  ? (isZh ? `发消息给 ${target.peer.displayName}…` : `Message ${target.peer.displayName}…`)
                  : (isZh ? `发消息到 #${activeChannel?.name ?? "频道"}…` : `Message #${activeChannel?.name ?? "channel"}…`)
              }
              candidates={mentionCandidates}
              typingNames={typingNames}
              aiThinking={aiThinking}
              smartReplies={smartReplies}
              quotedMessage={quotedMessage}
              scheduledMessages={scheduledMsgs}
              onClearQuote={() => setQuotedMessage(null)}
              onTyping={(isTyping) => {
                if (activeRoomId) yjsClient?.sendTyping(activeRoomId, isTyping);
              }}
              onSend={(payload) => void handleSendMessage(payload)}
              onScheduleSend={async (text, sendAt) => {
                if (!activeRoomId) return;
                const created = await scheduleRoomMessage(sessionToken, activeRoomId, text, sendAt);
                setScheduledMsgs((prev) => [...prev, created]);
              }}
              onCancelScheduled={async (scheduledId) => {
                if (!activeRoomId) return;
                await cancelScheduledRoomMessage(sessionToken, activeRoomId, scheduledId);
                setScheduledMsgs((prev) => prev.filter((s) => s.scheduledId !== scheduledId));
              }}
              onRewriteDraft={async (text, tone) => {
                const res = await rewriteDraftWithAi(sessionToken, text, tone);
                return res.rewritten;
              }}
              onEditLastOwnMessage={() => {
                const lastMine = [...messages].reverse().find((m) => m.authorUserId === selfUserId && !m.deletedAt);
                if (lastMine) setExternalEditMessageId(lastMine.messageId);
              }}
              onSlashCommand={{
                onStartHuddle: (mode) => {
                  if (activeRoomId) void handleStartOrJoinHuddle(activeRoomId, mode);
                },
                onSetStatus: (statusText) => {
                  setSelfStatus((prev) => ({ ...prev, statusText }));
                  yjsClient?.updatePresence(selfStatus.presence === "in_huddle" ? "online" : selfStatus.presence, {
                    statusText,
                    activeRoomId,
                  });
                },
                onToggleDnd: () => {
                  const next = selfStatus.presence === "dnd" ? "online" : "dnd";
                  setSelfStatus((prev) => ({ ...prev, presence: next }));
                  yjsClient?.updatePresence(next, { activeRoomId });
                },
                onMuteRoom: () => {
                  if (activeRoomId) void setRoomNotificationMode(sessionToken, activeRoomId, "muted").then(() => refreshRooms());
                },
                onAskAi: (prompt) => {
                  if (!activeRoomId) return;
                  setAiThinking(true);
                  void askRoomAiAgent(sessionToken, activeRoomId, prompt)
                    .then(() => refreshActiveMessages(activeRoomId))
                    .finally(() => setAiThinking(false));
                },
                onSummarize: () => {
                  if (!activeRoomId) return;
                  setDrawer(null);
                  setAiPanelTab("digest");
                  setAiDigestLoading(true);
                  void summarizeRoomWithAi(sessionToken, activeRoomId, { kind: "catchup" })
                    .then(setAiDigest)
                    .finally(() => setAiDigestLoading(false));
                },
                onExtractActions: () => {
                  if (!activeRoomId) return;
                  setDrawer(null);
                  setAiPanelTab("actions");
                  void extractRoomActionsWithAi(sessionToken, activeRoomId, { persist: true })
                    .then((res) => setActionItems((prev) => [...res.items, ...prev]));
                },
                onCreatePoll: (question, options) => {
                  if (!activeRoomId) return;
                  setDrawer(null);
                  setAiPanelTab("polls");
                  void createRoomPoll(sessionToken, activeRoomId, question, options)
                    .then((poll) => setRoomPolls((prev) => [poll, ...prev]));
                },
                onRemind: (title) => {
                  if (!activeRoomId) return;
                  setDrawer(null);
                  setAiPanelTab("actions");
                  void createRoomActionItem(sessionToken, activeRoomId, { title })
                    .then((item) => setActionItems((prev) => [item, ...prev]));
                },
              }}
            />
            </>
            )}
          </>
        ) : target?.kind === "spatial_office" && spaceConfig ? (
          <div className="flex h-full min-h-0 flex-1">
            <WorkspaceSpatialStage
              spaceConfig={spaceConfig}
              myAvatar={myAvatar}
              selfUserId={selfUserId}
              selfDisplayName={selfDisplayName}
              catalog={catalog}
              presenceFor={presenceFor}
              boardObjects={spatialBoardObjects}
              telemetry={{
                onlineCount: Math.max(1, [...presenceMap.values()].filter((p) => p.presence !== "offline").length),
                activeChannels: channels.length,
                openActions: actionItems.filter((a) => a.status === "open").length,
                completedActions: actionItems.filter((a) => a.status === "done").length,
                unreadTotal: channels.reduce((s, c) => s + c.unreadCount, 0) + directRooms.reduce((s, d) => s + d.unreadCount, 0),
                aiSummaryText: aiDigest?.summary,
              }}
              yjsClient={yjsClient}
              roomId={target.scopeId}
              spaceConfigOpen={spaceConfigOpen}
              onToggleSpaceConfigurator={setSpaceConfigOpen}
              onOpenAvatarStudio={() => setAvatarDialogOpen(true)}
              onSaveConfig={async (next) => {
                const saved = await saveSpaceConfig(sessionToken, next);
                setSpaceConfig(saved);
              }}
              onAiDesign={async (prompt) => {
                const res = await aiDesignSpatialOffice(sessionToken, spatialScopeKind, spatialScopeId, prompt);
                setSpaceConfig(res.config);
                return res;
              }}
            />
          </div>
        ) : target?.kind === "colleague" ? (
          <WorkspaceColleagueProfileView
            peer={target.peer}
            presence={presenceFor(target.peer.userId)}
            friends={friends}
            friendsError={friendsError}
            selectedRelation={selectedRelation}
            incoming={Boolean(incoming)}
            outgoing={Boolean(outgoing)}
            busy={busy}
            failure={failure}
            onOpenDm={() => void handleOpenDm(target.peer)}
            onVisit3dOffice={(title) => {
              setHuddleExpanded(false);
              setTarget({
                kind: "spatial_office",
                scopeKind: "personal",
                scopeId: target.peer.userId,
                title,
              });
            }}
            onStart3dMeeting={() =>
              void openDirectRoom(sessionToken, target.peer.userId)
                .then((room) => handleStartOrJoinHuddle(room.roomId, "3d"))
                .catch(() => {})
            }
            onChangeFriendship={(decision) => void changeFriendship(decision)}
          />
        ) : target?.kind === "saved" ? (
          <WorkspaceSavedMessagesView savedMessages={savedMessages} />
        ) : (
          <WorkspaceMessagingEmptyView
            onOpenCreateChannel={() => setCreateChannelOpen(true)}
            onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
          />
        )}
      </main>

      <WorkspaceMessagingDrawersAndDialogs
        aiPanelTab={aiPanelTab}
        onAiTabChange={setAiPanelTab}
        activeRoomId={activeRoomId}
        drawer={drawer}
        onCloseDrawer={() => setDrawer(null)}
        aiDigest={aiDigest}
        aiDigestLoading={aiDigestLoading}
        actionItems={actionItems}
        roomPolls={roomPolls}
        selfUserId={selfUserId}
        onGenerateDigest={async () => {
          if (!activeRoomId) return;
          setAiDigestLoading(true);
          try {
            const res = await summarizeRoomWithAi(sessionToken, activeRoomId, { kind: "catchup" });
            setAiDigest(res);
          } finally {
            setAiDigestLoading(false);
          }
        }}
        onExtractActions={async () => {
          if (!activeRoomId) return;
          const res = await extractRoomActionsWithAi(sessionToken, activeRoomId, { persist: true });
          setActionItems((prev) => [...res.items, ...prev]);
          setAiPanelTab("actions");
        }}
        onCreateAction={async (title, dueDate) => {
          if (!activeRoomId) return;
          const created = await createRoomActionItem(sessionToken, activeRoomId, { title, dueDate: dueDate ?? null });
          setActionItems((prev) => [created, ...prev]);
        }}
        onToggleAction={async (actionId, status) => {
          if (!activeRoomId) return;
          const updated = await updateRoomActionItem(sessionToken, activeRoomId, actionId, { status });
          setActionItems((prev) => prev.map((a) => (a.actionId === actionId ? updated : a)));
        }}
        onJumpToMessageInRoom={(messageId) => {
          setHighlightedMessageId(messageId);
          setTimeout(() => setHighlightedMessageId(null), 4_000);
        }}
        onCreatePoll={async (question, options) => {
          if (!activeRoomId) return;
          const created = await createRoomPoll(sessionToken, activeRoomId, question, options);
          setRoomPolls((prev) => [created, ...prev]);
        }}
        onVotePoll={async (pollId, optionId) => {
          if (!activeRoomId) return;
          const updated = await voteInRoomPoll(sessionToken, activeRoomId, pollId, optionId);
          setRoomPolls((prev) => prev.map((p) => (p.pollId === pollId ? updated : p)));
        }}
        onCloseAiPanel={() => setAiPanelTab(null)}
        activeChannel={activeChannel}
        channelMembers={channelMembers}
        pinnedMessages={pinnedMessages}
        threadReplies={threadReplies}
        catalog={catalog}
        presenceFor={presenceFor}
        onSendThreadReply={(parentId, text) => {
          if (!activeRoomId) return;
          void sendRoomMessage(sessionToken, activeRoomId, {
            clientMessageId: crypto.randomUUID(),
            text,
            parentMessageId: parentId,
          }).then((sent) => {
            setThreadReplies((prev) => [...prev, sent]);
            void refreshActiveMessages(activeRoomId);
          });
        }}
        onUnpin={(messageId) => {
          if (!activeRoomId) return;
          void pinRoomMessage(sessionToken, activeRoomId, messageId, false).then(() => {
            setPinnedMessages((prev) => prev.filter((m) => m.messageId !== messageId));
            void refreshActiveMessages(activeRoomId);
          });
        }}
        onUpdateChannel={async (patch) => {
          if (!activeRoomId) return;
          await updateChannel(sessionToken, activeRoomId, patch);
          await refreshRooms();
        }}
        onInviteMember={async (userId) => {
          if (!activeRoomId) return;
          const added = await inviteChannelMember(sessionToken, activeRoomId, userId);
          setChannelMembers((prev) => [...prev.filter((m) => m.userId !== added.userId), added]);
        }}
        onChangeNotificationMode={async (mode) => {
          if (!activeRoomId) return;
          await setRoomNotificationMode(sessionToken, activeRoomId, mode);
          await refreshRooms();
        }}
        onLeaveChannel={async () => {
          if (!activeRoomId) return;
          await leaveChannel(sessionToken, activeRoomId);
          setDrawer(null);
          setTarget(null);
          await refreshRooms();
        }}
        onStartDm={(userId) => {
          const peer = catalog.find((c) => c.userId === userId) ?? {
            userId,
            displayName: userId,
            avatarUrl: null,
            presence: presenceFor(userId),
          };
          void handleOpenDm(peer);
        }}
        onStartHuddle={() => {
          if (activeRoomId) void handleStartOrJoinHuddle(activeRoomId, "3d");
        }}
        quickSwitcherOpen={quickSwitcherOpen}
        onQuickSwitcherOpenChange={setQuickSwitcherOpen}
        channels={channels}
        directRooms={directRooms}
        onSelectChannel={(ch) => {
          setTarget({ kind: "channel", roomId: ch.roomId });
          setHuddleExpanded(false);
        }}
        onSelectDirectRoom={(dm) => {
          setTarget({ kind: "direct", roomId: dm.roomId, peer: dm.peer });
          setHuddleExpanded(false);
        }}
        onSelectColleague={(col) => void handleOpenDm(col)}
        onSearchMessages={async (q) => (await searchWorkspaceMessages(sessionToken, q)).items}
        onJumpToMessageAcrossRooms={(roomId, messageId) => {
          setTarget({ kind: "channel", roomId });
          setHighlightedMessageId(messageId);
          setTimeout(() => setHighlightedMessageId(null), 4_000);
        }}
        createChannelOpen={createChannelOpen}
        onCreateChannelOpenChange={setCreateChannelOpen}
        onCreateChannel={async (input) => {
          const created = await createChannel(sessionToken, input);
          await refreshRooms();
          setTarget({ kind: "channel", roomId: created.roomId });
          setHuddleExpanded(false);
        }}
        avatarDialogOpen={avatarDialogOpen}
        onAvatarDialogOpenChange={setAvatarDialogOpen}
        myAvatar={myAvatar}
        selfDisplayName={selfDisplayName}
        onSaveAvatar={async (next) => {
          const saved = await saveMyAvatarProfile(
            { sessionToken: localOnly ? null : sessionToken, userId: selfUserId },
            next,
          );
          setMyAvatar(saved);
        }}
      />
    </div>
  );
}
