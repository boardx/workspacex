"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  Bookmark,
  Box,
  Building2,
  Compass,
  Hash,
  Headphones,
  Info,
  ListTodo,
  Lock,
  MessageSquare,
  MessageSquarePlus,
  Pin,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  UserCheck,
  UsersRound,
  Video,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { SelfPresencePicker, UserPresenceAvatar, YjsConnectionBadge } from "./presence-badge";
import { MessageTimeline, type OutboxMessage } from "./message-timeline";
import { MessageComposer } from "./message-composer";
import { ThreadAndDetailsDrawer, type RightDrawerView } from "./thread-and-details-drawer";
import { HuddleStage } from "./huddle-stage";
import { CreateChannelDialog, QuickSwitcherDialog } from "./quick-switcher-dialog";
import { AiCopilotPanel, type AiPanelTab } from "./ai-copilot-panel";
import { AvatarCustomizerDialog } from "./avatar-customizer";
import { SpaceConfiguratorDrawer } from "./space-configurator";
import { RoomVoicePill } from "./room-voice-pill";
import { LocalFirstBoardStage } from "./local-first-board-stage";
import {
  appendLocalMessage,
  buildFallbackLocalSpaceConfig,
  readLocalAvatar,
  readLocalBoard,
  readLocalChannels,
  readLocalMessages,
  readLocalSpaceConfig,
  writeLocalAvatar,
  writeLocalBoard,
  writeLocalChannels,
  writeLocalMessages,
  writeLocalSpaceConfig,
  type LocalSyncState,
} from "@/lib/workspace-messaging/local-first-store";
import { WebRtcVoiceMesh, type VoiceMeshState } from "@/lib/workspace-messaging/webrtc-voice-mesh";
import {
  aiDesignSpatialOffice,
  readMyAvatar,
  readSpaceConfig,
  saveMyAvatar,
  saveSpaceConfig,
  type AvatarConfig,
  type SpatialOfficeConfig,
} from "@/lib/workspace-messaging/spatial-3d-api";
import { workspaceSpatial3d as S } from "@repo/contracts";
import { useYjsHuddleWhiteboard } from "@/lib/workspace-messaging/use-workspace-yjs";

const SpatialOfficeView = dynamic(
  () => import("./spatial-office-view").then((m) => m.SpatialOfficeView),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">
        正在载入 3D 智能办公空间…
      </div>
    ),
  },
);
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
  const edition = useEdition();
  const sessionCtx = useOptionalSession();
  const session = sessionCtx?.session;
  const identity = sessionCtx?.identity;
  const isLocalOnly =
    edition === "local" || !session || session.sessionToken === "guest-local-offline";
  const resolvedDisplayName = (() => {
    const fromIdentity = identity?.displayName?.trim();
    if (fromIdentity && fromIdentity !== "guest-local-user") return fromIdentity;
    if (
      session?.userId &&
      session.userId !== "guest-local-user" &&
      !/^u-[0-9a-f]{8,}/i.test(session.userId)
    ) {
      return session.userId;
    }
    return "本地用户";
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
  const { t } = useI18n();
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
        title: "3D 智能会议与办公空间",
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

  // Huddle / 3D Room state
  const [joinedHuddle, setJoinedHuddle] = React.useState<HuddleSession | null>(null);
  const [huddleExpanded, setHuddleExpanded] = React.useState(false);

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
    void readLocalAvatar(selfUserId).then((localAv) => {
      if (localAv) setMyAvatar(localAv);
    });
    if (!localOnly) {
      void readMyAvatar(sessionToken).then((remoteAv) => {
        setMyAvatar(remoteAv);
        void writeLocalAvatar(selfUserId, remoteAv);
      }).catch(() => {});
    }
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
      if (userId === selfUserId) return joinedHuddle ? "in_huddle" : selfStatus.presence;
      return presenceMap.get(userId)?.presence ?? "offline";
    },
    [presenceMap, selfUserId, joinedHuddle, selfStatus.presence],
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

  // Deep-link support (?room=...&huddle=1)
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    const huddleParam = params.get("huddle");
    if (roomParam) {
      setTarget({ kind: "channel", roomId: roomParam });
      if (huddleParam === "1") {
        void startOrJoinHuddle(sessionToken, roomParam, { mode: "3d" })
          .then((h) => {
            setJoinedHuddle(h);
            setHuddleExpanded(true);
          })
          .catch(() => {});
      }
    }
  }, [sessionToken]);

  // Subscribe active room in Yjs client
  React.useEffect(() => {
    if (!yjsClient || !activeRoomId) return;
    return yjsClient.subscribeRoom(activeRoomId);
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
  }, [refreshRooms, revision]);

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
        setJoinedHuddle(event.huddle);
        if (!event.huddle) setHuddleExpanded(false);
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
    try {
      const session = await startOrJoinHuddle(sessionToken, roomId, { mode });
      setJoinedHuddle(session);
      setHuddleExpanded(true);
    } catch {
      // ignore if room unavailable
    }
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
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-background" data-testid="workspace-messaging-hub">
      {/* Left Slack-Style Navigation Sidebar */}
      <aside
        className={cn(
          "flex h-full w-full shrink-0 flex-col border-r border-border bg-panel md:w-72 lg:w-80",
          target && "hidden md:flex",
        )}
      >
        <div className="shrink-0 space-y-2 border-b border-border px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-base font-semibold tracking-tight">{t("navigation.workspace-messaging")}</h1>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                title="快速跳转与搜索 (Cmd+K)"
                aria-label="快速跳转与搜索"
                onClick={() => setQuickSwitcherOpen(true)}
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={busy}
                onClick={reload}
              >
                <RefreshCw className="mr-1 h-3 w-3" aria-hidden />
                {t("workspaceFriends.refresh")}
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <YjsConnectionBadge state={connectionState} onReconnect={() => yjsClient?.reconnectNow()} />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
              onClick={() => {
                setTarget({ kind: "saved" });
                setHuddleExpanded(false);
              }}
            >
              <Bookmark className="h-3 w-3" aria-hidden />已收藏
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={target?.kind === "spatial_office" && target.scopeKind === "personal" && target.scopeId === selfUserId ? "primary" : "outline"}
              className="h-7 gap-1 px-2 text-[11px]"
              data-testid="open-my-3d-office-btn"
              onClick={() => {
                setHuddleExpanded(false);
                setDrawer(null);
                setAiPanelTab(null);
                setTarget({ kind: "spatial_office", scopeKind: "personal", scopeId: selfUserId, title: "我的 3D 办公空间" });
              }}
            >
              <Building2 className="h-3.5 w-3.5" aria-hidden />我的 3D 空间
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-[11px]"
              onClick={() => setAvatarDialogOpen(true)}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden />定制 Avatar
            </Button>
          </div>

          <Input
            aria-label={t("workspaceFriends.search")}
            placeholder={t("workspaceFriends.search")}
            value={query}
            maxLength={160}
            className="h-8 text-xs"
            onChange={(event) => {
              setQuery(event.target.value);
              setDirectoryCursor(undefined);
            }}
          />
        </div>

        {/* Scrollable Sidebar Lists */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          {/* Active Huddles / 3D Rooms */}
          {activeHuddles.length > 0 && (
            <section>
              <h2 className="mb-1.5 flex items-center gap-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                <Headphones className="h-3.5 w-3.5" aria-hidden />进行中的 3D / Huddle ({activeHuddles.length})
              </h2>
              <div className="space-y-1">
                {activeHuddles.map((h) => (
                  <button
                    key={h.huddleId}
                    type="button"
                    onClick={() => void handleStartOrJoinHuddle(h.roomId, h.mode)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-primary/15"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground">{h.title}</div>
                      <div className="text-[10px] text-muted-foreground">{h.participants.length} 人在房间内</div>
                    </div>
                    <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">加入</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Channels Section */}
          <section>
            <div className="mb-1 flex items-center justify-between px-1.5">
              <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">频道</h2>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setShowPublicDirectory((v) => !v)}
                  title={showPublicDirectory ? "仅显示已加入频道" : "浏览所有公开频道"}
                  aria-label="浏览公开频道"
                  className={cn(
                    "rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground",
                    showPublicDirectory && "bg-muted text-foreground",
                  )}
                >
                  <Compass className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCreateChannelOpen(true)}
                  title="新建频道"
                  aria-label="新建频道"
                  data-testid="create-channel-button"
                  className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            {channels.length === 0 ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setCreateChannelOpen(true)}
                  className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" />创建第一个团队频道
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void bootstrapStarterChannels()}
                  className="flex w-full items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                >
                  <Sparkles className="h-3.5 w-3.5" />一键初始化 Slack 常用频道
                </button>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {[...channels].sort((a, b) => Number(starredRoomIds.includes(b.roomId)) - Number(starredRoomIds.includes(a.roomId))).map((ch) => {
                  const selected = target?.kind === "channel" && target.roomId === ch.roomId;
                  const starred = starredRoomIds.includes(ch.roomId);
                  return (
                    <li key={ch.roomId}>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setTarget({ kind: "channel", roomId: ch.roomId });
                            setHuddleExpanded(false);
                            setDrawer(null);
                          }}
                          className={cn(
                            "flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                            selected ? "bg-secondary font-semibold text-foreground" : "text-foreground/85 hover:bg-muted",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            {starred ? (
                              <Star className="h-3 w-3 shrink-0 fill-warning text-warning" />
                            ) : ch.kind === "private_channel" ? (
                              <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            ) : (
                              <Hash className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            )}
                            <span className="truncate">{ch.name}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {ch.activeHuddleCount > 0 && <Headphones className="h-3 w-3 text-primary" />}
                            {ch.unreadCount > 0 && (
                              <span className="min-w-4 rounded-full bg-destructive px-1.5 text-center text-[10px] font-semibold text-destructive-foreground">
                                {ch.unreadCount > 99 ? "99+" : ch.unreadCount}
                              </span>
                            )}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={starred ? "取消星标" : "置顶星标"}
                          onClick={() => toggleStarRoom(ch.roomId)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-warning"
                        >
                          <Star className={cn("h-3 w-3", starred && "fill-warning text-warning")} />
                        </button>
                        {!ch.isMember && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 px-2 text-[10px]"
                            onClick={() => void joinChannel(sessionToken, ch.roomId).then(() => refreshRooms())}
                          >
                            加入
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Direct Messages Section */}
          {directRooms.length > 0 && (
            <section>
              <h2 className="mb-1 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">私聊</h2>
              <ul className="space-y-0.5">
                {directRooms.map((dm) => {
                  const selected = target?.kind === "direct" && target.roomId === dm.roomId;
                  return (
                    <li key={dm.roomId}>
                      <button
                        type="button"
                        onClick={() => {
                          setTarget({ kind: "direct", roomId: dm.roomId, peer: dm.peer });
                          setHuddleExpanded(false);
                          setDrawer(null);
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors",
                          selected ? "bg-secondary" : "hover:bg-muted",
                        )}
                      >
                        <UserPresenceAvatar
                          userId={dm.peer.userId}
                          displayName={dm.peer.displayName}
                          avatarUrl={dm.peer.avatarUrl}
                          presence={presenceFor(dm.peer.userId)}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs font-medium">{dm.peer.displayName}</span>
                            {dm.unreadCount > 0 && (
                              <span className="min-w-4 rounded-full bg-destructive px-1.5 text-center text-[10px] font-semibold text-destructive-foreground">
                                {dm.unreadCount}
                              </span>
                            )}
                          </div>
                          {dm.lastMessage && (
                            <p className="truncate text-[11px] text-muted-foreground">{dm.lastMessage.text}</p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Digital Experts Section (explicitly separated from human employees) */}
          {(() => {
            const digitalExperts = catalog.filter((peer) => isDigitalExpertUser(peer.userId, peer.displayName));
            const humanColleagues = catalog.filter((peer) => !isDigitalExpertUser(peer.userId, peer.displayName));
            return (
              <>
                {digitalExperts.length > 0 && (
                  <section
                    data-testid="workspace-digital-experts-section"
                    className="rounded-xl border border-primary/20 bg-primary/[0.03] p-2"
                  >
                    <div className="mb-1.5 flex items-center justify-between px-1">
                      <h2 className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-primary">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden />
                        <span>数字专家 ({digitalExperts.length})</span>
                      </h2>
                      <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary">
                        AI
                      </span>
                    </div>
                    <ul className="space-y-1">
                      {digitalExperts.map((peer) => {
                        const selected = activeColleague?.userId === peer.userId && target?.kind !== "channel";
                        const profile = getDigitalExpertProfile(peer.userId, peer.displayName);
                        return (
                          <li key={peer.userId}>
                            <button
                              type="button"
                              disabled={busy}
                              data-testid={`workspace-colleague-${peer.userId}`}
                              onClick={() => {
                                setFailure(null);
                                void handleOpenDm(peer);
                              }}
                              className={cn(
                                "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors",
                                selected
                                  ? "bg-primary/15 text-foreground shadow-xs ring-1 ring-primary/30"
                                  : "hover:bg-primary/10",
                              )}
                            >
                              <UserPresenceAvatar
                                userId={peer.userId}
                                displayName={peer.displayName}
                                avatarUrl={peer.avatarUrl}
                                presence="online"
                                size="sm"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold text-foreground">{peer.displayName}</span>
                                  <span className="shrink-0 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.2 text-[9px] font-medium text-primary">
                                    AI
                                  </span>
                                </div>
                                {profile && (
                                  <p className="truncate text-[10px] text-muted-foreground">{profile.specialty}</p>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* Human Colleagues / Team Employees Directory (preserves existing data-testid contracts) */}
                <section data-testid="workspace-human-colleagues-section">
                  <div className="mb-1 flex items-center justify-between px-1.5">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t("workspaceFriends.colleagues")} · 员工 ({humanColleagues.length})
                    </h2>
                  </div>
                  {searchError ? <p role="alert" className="px-1.5 text-xs text-destructive">{t("workspaceFriends.directoryFailed")}</p> : null}
                  {humanColleagues.length === 0 ? (
                    <div
                      data-testid="workspace-friends-local-hint"
                      className="mx-1 rounded-xl border border-dashed border-border bg-muted/30 p-2.5 text-11 text-muted-foreground"
                    >
                      <p>
                        {localOnly
                          ? "当前为本地独立空间，暂未接入真实团队员工；上方数字专家可随时本地对话。"
                          : "暂无可显示的团队员工。"}
                      </p>
                      {localOnly && (
                        <a
                          href="/login?next=/workspace/messages"
                          className="mt-1.5 inline-flex items-center font-medium text-primary transition-colors duration-fast hover:text-primary/80"
                        >
                          登录云端邀请真实同事 →
                        </a>
                      )}
                    </div>
                  ) : (
                    <ul className="space-y-0.5">
                      {humanColleagues.map((peer) => {
                        const selected = activeColleague?.userId === peer.userId && target?.kind !== "channel";
                        return (
                          <li key={peer.userId}>
                            <Button
                              type="button"
                              variant={selected ? "secondary" : "ghost"}
                              disabled={busy}
                              className="h-9 w-full justify-between gap-2 px-2"
                              data-testid={`workspace-colleague-${peer.userId}`}
                              onClick={() => {
                                setTarget({ kind: "colleague", peer });
                                setFailure(null);
                                setHuddleExpanded(false);
                              }}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <UserPresenceAvatar
                                  userId={peer.userId}
                                  displayName={peer.displayName}
                                  avatarUrl={peer.avatarUrl}
                                  presence={presenceFor(peer.userId)}
                                  size="xs"
                                />
                                <span className="truncate text-xs">{peer.displayName}</span>
                              </span>
                              <span className="shrink-0 rounded-full border border-border bg-muted/60 px-1.5 py-0.5 text-[9px] text-muted-foreground">
                                员工
                              </span>
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {nextDirectoryCursor ? (
                    <Button size="sm" variant="ghost" className="mt-1 h-7 text-xs" onClick={() => setDirectoryCursor(nextDirectoryCursor)}>
                      {t("workspaceFriends.moreColleagues")}
                    </Button>
                  ) : null}
                </section>
              </>
            );
          })()}

          {/* Friends & Pending Requests (preserves existing data-testid contracts) */}
          {(!localOnly || visibleFriends.length > 0 || friendsError) && (
          <section className="border-t border-border pt-3">
            <h2 className="mb-1 flex items-center justify-between px-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>{t("workspaceFriends.relations")}</span>
              {pendingIncomingCount > 0 && (
                <span className="rounded-full bg-warning/20 px-1.5 text-[10px] font-semibold text-warning">
                  {pendingIncomingCount} 待处理
                </span>
              )}
            </h2>
            {friendsError ? <p role="alert" className="px-1.5 text-xs text-destructive">{t("workspaceFriends.relationsFailed")}</p> : null}
            <ul className="space-y-0.5">
              {visibleFriends.map((friend) => (
                <li key={friend.relationId}>
                  <Button
                    type="button"
                    variant={activeColleague?.userId === friend.peer.userId ? "secondary" : "ghost"}
                    disabled={busy}
                    className="h-9 w-full justify-between gap-2 px-2"
                    data-testid={`workspace-friend-${friend.peer.userId}`}
                    onClick={() => {
                      setTarget({ kind: "colleague", peer: friend.peer });
                      setFailure(null);
                      setHuddleExpanded(false);
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <UserPresenceAvatar
                        userId={friend.peer.userId}
                        displayName={friend.peer.displayName}
                        avatarUrl={friend.peer.avatarUrl}
                        presence={presenceFor(friend.peer.userId)}
                        size="xs"
                      />
                      <span className="truncate text-xs">{friend.peer.displayName}</span>
                    </span>
                    {friend.state === "pending" ? (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {t(friend.direction === "incoming" ? "workspaceFriends.received" : "workspaceFriends.sentShort")}
                      </span>
                    ) : null}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
          )}
        </div>

        {/* Mini Picture-in-Picture Huddle Bar when minimized */}
        {joinedHuddle && !huddleExpanded && (
          <div className="shrink-0 border-t border-primary/30 bg-primary/10 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground">{joinedHuddle.title}</p>
                <p className="text-[10px] text-muted-foreground">{joinedHuddle.participants.length} 人在 3D 会议中</p>
              </div>
              <div className="flex items-center gap-1">
                <Button type="button" size="sm" className="h-6 px-2 text-[11px]" onClick={() => setHuddleExpanded(true)}>
                  展开
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => void leaveHuddle(sessionToken, joinedHuddle.roomId).then(() => setJoinedHuddle(null))}
                >
                  退出
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Self Presence Footer */}
        <div className="shrink-0 border-t border-border p-2">
          <SelfPresencePicker
            userId={selfUserId}
            displayName={selfDisplayName}
            presence={joinedHuddle ? "in_huddle" : selfStatus.presence}
            statusEmoji={selfStatus.statusEmoji}
            statusText={selfStatus.statusText}
            onChange={(next) => {
              setSelfStatus(next);
              yjsClient?.updatePresence(next.presence, {
                statusEmoji: next.statusEmoji,
                statusText: next.statusText,
                activeRoomId,
              });
            }}
          />
        </div>
      </aside>

      {/* Main Stage */}
      <main className={cn("flex min-w-0 flex-1 flex-col", !target && "hidden md:flex")}>
        {joinedHuddle && huddleExpanded ? (
          <HuddleStage
            session={joinedHuddle}
            selfUserId={selfUserId}
            yjsClient={yjsClient}
            onUpdateMe={async (patch) => {
              const updated = await updateHuddleParticipant(sessionToken, joinedHuddle.roomId, patch);
              setJoinedHuddle(updated);
            }}
            onLeave={async () => {
              await leaveHuddle(sessionToken, joinedHuddle.roomId);
              setJoinedHuddle(null);
              setHuddleExpanded(false);
            }}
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
                  aria-label="返回列表"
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
                      {target.kind === "direct" ? target.peer.displayName : activeChannel?.name ?? "频道"}
                    </h2>
                    {target.kind === "direct" &&
                      (isDigitalExpertUser(target.peer.userId, target.peer.displayName) ? (
                        <span
                          data-testid="header-digital-expert-badge"
                          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary"
                        >
                          <Sparkles className="h-2.5 w-2.5" aria-hidden />数字专家
                        </span>
                      ) : (
                        <span
                          data-testid="header-human-employee-badge"
                          className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                        >
                          团队员工
                        </span>
                      ))}
                  </div>
                  {target.kind === "direct" ? (
                    (() => {
                      const expertProfile = getDigitalExpertProfile(target.peer.userId, target.peer.displayName);
                      return expertProfile ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {expertProfile.roleTitle} · {expertProfile.engineLabel}
                        </p>
                      ) : (
                        <p className="truncate text-[11px] text-muted-foreground">真实团队同事 · 端到端协作</p>
                      );
                    })()
                  ) : activeChannel?.topic ? (
                    <p className="truncate text-[11px] text-muted-foreground">{activeChannel.topic}</p>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {/* Unified Room Stage Switcher: Chat | Local-First Board | 3D Steelcase Space */}
                <div className="flex items-center gap-0.5 rounded-full border border-border bg-muted/60 p-0.5" role="tablist" aria-label="房间模式切换">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "chat"}
                    onClick={() => setRoomViewMode("chat")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "chat" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" aria-hidden />聊天
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "board"}
                    onClick={() => setRoomViewMode("board")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "board" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Presentation className="h-3.5 w-3.5" aria-hidden />本地白板
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={roomViewMode === "3d"}
                    onClick={() => setRoomViewMode("3d")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                      roomViewMode === "3d" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Building2 className="h-3.5 w-3.5" aria-hidden />3D 空间
                  </button>
                </div>

                {/* Persistent Live WebRTC Voice Pill (works seamlessly across Chat | Board | 3D) */}
                <RoomVoicePill
                  roomName={target.kind === "direct" ? target.peer.displayName : activeChannel?.name ?? "房间语音"}
                  voiceState={voiceState}
                  onJoin={() => void voiceMeshRef.current?.join(catalog.map((c) => c.userId))}
                  onToggleMute={() => void voiceMeshRef.current?.setMuted(!voiceState.muted)}
                  onToggleSpatial={() => voiceMeshRef.current?.setSpatialAudioEnabled(!voiceState.spatialAudioEnabled)}
                  onSelectInput={(id) => void voiceMeshRef.current?.switchInputDevice(id)}
                  onLeave={() => voiceMeshRef.current?.leave()}
                />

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
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden />AI 副驾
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
                <Button
                  type="button"
                  size="sm"
                  variant={activeRoomHuddle ? "primary" : "outline"}
                  className="h-8 gap-1.5 text-xs"
                  data-testid="room-start-3d-huddle"
                  onClick={() => void handleStartOrJoinHuddle(target.roomId, "3d")}
                >
                  <Box className="h-3.5 w-3.5" aria-hidden />
                  <span>{activeRoomHuddle ? `加入 3D 会议 (${activeRoomHuddle.participants.length})` : "发起 3D 会议"}</span>
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant={drawer?.kind === "pins" ? "secondary" : "ghost"}
                  className="h-8 w-8"
                  title="置顶消息"
                  aria-label="置顶消息"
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
                    title="频道详情与成员"
                    aria-label="频道详情与成员"
                    onClick={() => setDrawer((cur) => (cur?.kind === "channel_info" ? null : { kind: "channel_info" }))}
                  >
                    <Info className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </header>

            {roomViewMode === "board" ? (
              <LocalFirstBoardStage
                roomName={target.kind === "direct" ? target.peer.displayName : activeChannel?.name ?? "本地白板"}
                objects={spatialBoardObjects}
                syncState={localSyncState}
                onObjectsChange={updateRoomBoardObjects}
              />
            ) : roomViewMode === "3d" && spaceConfig ? (
              <div className="flex min-h-0 flex-1">
                <div className="min-w-0 flex-1">
                  <SpatialOfficeView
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
                    peers={catalog.slice(0, 6).map((col, idx) => ({
                      userId: col.userId,
                      displayName: col.displayName,
                      x: Math.cos(idx * 1.1) * 2.4,
                      z: Math.sin(idx * 1.1) * 1.8,
                      yaw: -idx * 1.1,
                      avatar: S.AvatarConfig.parse({ outfitColor: ["#2563eb", "#0f766e", "#b45309", "#4f46e5", "#be123c", "#3b6e66"][idx % 6] }),
                      speaking: presenceFor(col.userId) === "in_huddle",
                    }))}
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
                    onOpenSpaceConfigurator={() => setSpaceConfigOpen((v) => !v)}
                    onOpenAvatarStudio={() => setAvatarDialogOpen(true)}
                  />
                </div>
                {spaceConfigOpen && (
                  <SpaceConfiguratorDrawer
                    config={spaceConfig}
                    onSave={async (next) => {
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
                        return { config: fallback, rationale: "Local-First 本地模式已为你切换空间模板。" };
                      }
                      const res = await aiDesignSpatialOffice(sessionToken, "room", target.roomId, prompt);
                      setSpaceConfig(res.config);
                      void writeLocalSpaceConfig(res.config);
                      return res;
                    }}
                    onClose={() => setSpaceConfigOpen(false)}
                  />
                )}
              </div>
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
                  ? getDigitalExpertProfile(target.peer.userId, target.peer.displayName)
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
                  ? `发消息给 ${target.peer.displayName}…`
                  : `发消息到 #${activeChannel?.name ?? "频道"}…`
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
            <div className="min-w-0 flex-1">
              <SpatialOfficeView
                spaceConfig={spaceConfig}
                myAvatar={myAvatar}
                selfUserId={selfUserId}
                selfDisplayName={selfDisplayName}
                peers={catalog.slice(0, 6).map((col, idx) => ({
                  userId: col.userId,
                  displayName: col.displayName,
                  x: Math.cos(idx * 1.1) * 2.4,
                  z: Math.sin(idx * 1.1) * 1.8,
                  yaw: -idx * 1.1,
                  avatar: S.AvatarConfig.parse({ outfitColor: ["#2563eb", "#0f766e", "#b45309", "#4f46e5", "#be123c", "#3b6e66"][idx % 6] }),
                  speaking: presenceFor(col.userId) === "in_huddle",
                }))}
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
                onOpenSpaceConfigurator={() => setSpaceConfigOpen((v) => !v)}
                onOpenAvatarStudio={() => setAvatarDialogOpen(true)}
              />
            </div>
            {spaceConfigOpen && (
              <SpaceConfiguratorDrawer
                config={spaceConfig}
                onSave={async (next) => {
                  const saved = await saveSpaceConfig(sessionToken, next);
                  setSpaceConfig(saved);
                }}
                onAiDesign={async (prompt) => {
                  const res = await aiDesignSpatialOffice(sessionToken, spatialScopeKind, spatialScopeId, prompt);
                  setSpaceConfig(res.config);
                  return res;
                }}
                onClose={() => setSpaceConfigOpen(false)}
              />
            )}
          </div>
        ) : target?.kind === "colleague" ? (
          <section className="flex-1 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div className="flex items-center gap-3">
                <UserPresenceAvatar
                  userId={target.peer.userId}
                  displayName={target.peer.displayName}
                  avatarUrl={target.peer.avatarUrl}
                  presence={presenceFor(target.peer.userId)}
                  size="lg"
                />
                <div>
                  <h2 className="break-words text-xl font-semibold">{target.peer.displayName}</h2>
                  <p className="text-xs text-muted-foreground">可直接开启私聊、发起 3D 协作讨论或管理好友关系</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" onClick={() => void handleOpenDm(target.peer)}>
                  <MessageSquarePlus className="mr-1.5 h-4 w-4" />发私聊
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setHuddleExpanded(false);
                    setTarget({
                      kind: "spatial_office",
                      scopeKind: "personal",
                      scopeId: target.peer.userId,
                      title: `${target.peer.displayName} 的 3D 办公室`,
                    });
                  }}
                >
                  <Building2 className="mr-1.5 h-4 w-4" />拜访 3D 办公室
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    void openDirectRoom(sessionToken, target.peer.userId)
                      .then((room) => handleStartOrJoinHuddle(room.roomId, "3d"))
                      .catch(() => {})
                  }
                >
                  <Video className="mr-1.5 h-4 w-4" />3D 会议
                </Button>
                {!friends ? (
                  <Button disabled>{t(friendsError ? "workspaceFriends.actionUnavailable" : "workspaceFriends.loading")}</Button>
                ) : selectedRelation?.state === "accepted" ? (
                  <p className="text-sm text-muted-foreground" role="status">{t("workspaceFriends.accepted")}</p>
                ) : incoming ? (
                  <>
                    <Button disabled={busy} onClick={() => void changeFriendship("accept")}>{t("workspaceFriends.accept")}</Button>
                    <Button variant="ghost" disabled={busy} onClick={() => void changeFriendship("decline")}>{t("workspaceFriends.decline")}</Button>
                  </>
                ) : outgoing ? (
                  <>
                    <p className="text-sm text-muted-foreground" role="status">{t("workspaceFriends.sent")}</p>
                    <Button variant="ghost" disabled={busy} onClick={() => void changeFriendship("withdraw")}>{t("workspaceFriends.withdraw")}</Button>
                  </>
                ) : (
                  <Button disabled={busy} onClick={() => void changeFriendship()}>{t("workspaceFriends.add")}</Button>
                )}
              </div>
            </div>
            {failure ? (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {t(failure === "stale" ? "workspaceFriends.stale" : "workspaceFriends.actionFailed")}
              </p>
            ) : null}
          </section>
        ) : target?.kind === "saved" ? (
          <section className="flex-1 overflow-y-auto p-6">
            <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
              <Bookmark className="h-5 w-5 text-warning" />已收藏的消息 ({savedMessages.length})
            </h2>
            {savedMessages.length === 0 ? (
              <p className="text-sm text-muted-foreground">暂无收藏消息。悬停任意消息点击书签图标即可收藏。</p>
            ) : (
              <div className="space-y-2.5">
                {savedMessages.map((msg) => (
                  <div key={msg.messageId} className="rounded-xl border border-border bg-card p-3.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">{msg.authorDisplayName ?? msg.authorUserId}</span>
                      <span>{new Date(msg.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm">{msg.text}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="max-w-md space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <UsersRound className="h-6 w-6" aria-hidden />
              </div>
              <h2 className="text-lg font-semibold text-foreground">WorkspaceX 实时协作消息中心</h2>
              <p className="text-sm text-muted-foreground">{t("workspaceFriends.choose")}</p>
              <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                <Button type="button" variant="outline" className="justify-start gap-2" onClick={() => setCreateChannelOpen(true)}>
                  <Plus className="h-4 w-4" />新建团队频道
                </Button>
                <Button type="button" variant="outline" className="justify-start gap-2" onClick={() => setQuickSwitcherOpen(true)}>
                  <Search className="h-4 w-4" />快速跳转 (Cmd+K)
                </Button>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Right AI Copilot / Action Items / Polls / Shortcuts Drawer */}
      {aiPanelTab && activeRoomId && !drawer && (
        <AiCopilotPanel
          activeTab={aiPanelTab}
          onTabChange={setAiPanelTab}
          digest={aiDigest}
          digestLoading={aiDigestLoading}
          actionItems={actionItems}
          polls={roomPolls}
          selfUserId={selfUserId}
          onGenerateDigest={async () => {
            setAiDigestLoading(true);
            try {
              const res = await summarizeRoomWithAi(sessionToken, activeRoomId, { kind: "catchup" });
              setAiDigest(res);
            } finally {
              setAiDigestLoading(false);
            }
          }}
          onExtractActions={async () => {
            const res = await extractRoomActionsWithAi(sessionToken, activeRoomId, { persist: true });
            setActionItems((prev) => [...res.items, ...prev]);
            setAiPanelTab("actions");
          }}
          onCreateAction={async (title, dueDate) => {
            const created = await createRoomActionItem(sessionToken, activeRoomId, { title, dueDate: dueDate ?? null });
            setActionItems((prev) => [created, ...prev]);
          }}
          onToggleAction={async (actionId, status) => {
            const updated = await updateRoomActionItem(sessionToken, activeRoomId, actionId, { status });
            setActionItems((prev) => prev.map((a) => (a.actionId === actionId ? updated : a)));
          }}
          onJumpToMessage={(messageId) => {
            setHighlightedMessageId(messageId);
            setTimeout(() => setHighlightedMessageId(null), 4_000);
          }}
          onCreatePoll={async (question, options) => {
            const created = await createRoomPoll(sessionToken, activeRoomId, question, options);
            setRoomPolls((prev) => [created, ...prev]);
          }}
          onVotePoll={async (pollId, optionId) => {
            const updated = await voteInRoomPoll(sessionToken, activeRoomId, pollId, optionId);
            setRoomPolls((prev) => prev.map((p) => (p.pollId === pollId ? updated : p)));
          }}
          onClose={() => setAiPanelTab(null)}
        />
      )}

      {/* Right Thread / Pins / Channel Governance / Profile Drawer */}
      {drawer && (
        <ThreadAndDetailsDrawer
          view={drawer}
          channel={activeChannel}
          members={channelMembers}
          pinnedMessages={pinnedMessages}
          threadReplies={threadReplies}
          allColleagues={catalog}
          presenceFor={presenceFor}
          onClose={() => setDrawer(null)}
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
        />
      )}

      {/* Dialogs */}
      <QuickSwitcherDialog
        open={quickSwitcherOpen}
        onOpenChange={setQuickSwitcherOpen}
        channels={channels}
        directRooms={directRooms}
        colleagues={catalog}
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
        onJumpToMessage={(roomId, messageId) => {
          setTarget({ kind: "channel", roomId });
          setHighlightedMessageId(messageId);
          setTimeout(() => setHighlightedMessageId(null), 4_000);
        }}
      />

      <CreateChannelDialog
        open={createChannelOpen}
        onOpenChange={setCreateChannelOpen}
        onCreate={async (input) => {
          const created = await createChannel(sessionToken, input);
          await refreshRooms();
          setTarget({ kind: "channel", roomId: created.roomId });
          setHuddleExpanded(false);
        }}
      />

      <AvatarCustomizerDialog
        open={avatarDialogOpen}
        onOpenChange={setAvatarDialogOpen}
        avatar={myAvatar}
        onSave={async (next) => {
          const saved = await saveMyAvatar(sessionToken, next);
          setMyAvatar(saved);
        }}
      />
    </div>
  );
}
