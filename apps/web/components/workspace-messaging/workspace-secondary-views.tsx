"use client";

import * as React from "react";
import {
  Bookmark,
  Building2,
  MessageSquarePlus,
  Plus,
  Search,
  UsersRound,
  Video,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import dynamic from "next/dynamic";
import type { WorkspaceColleague, WorkspaceFriend, WorkspaceFriendDecision } from "@/lib/live-workspace-friends";
import type { WorkspaceMessage } from "@/lib/workspace-messaging/api";
import type { AvatarConfig, SpatialOfficeConfig } from "@/lib/workspace-messaging/spatial-3d-api";
import { workspaceSpatial3d as S } from "@repo/contracts";
import { SpaceConfiguratorDrawer } from "./space-configurator";
import { UserPresenceAvatar } from "./presence-badge";
import { AiCopilotPanel, type AiPanelTab } from "./ai-copilot-panel";
import { ThreadAndDetailsDrawer, type RightDrawerView } from "./thread-and-details-drawer";
import { CreateChannelDialog, QuickSwitcherDialog } from "./quick-switcher-dialog";
import { AvatarCustomizerDialog } from "./avatar-customizer";
import type {
  ChannelMember,
  ChannelSummary,
  DirectRoomSummary,
  RoomNotificationMode,
} from "@/lib/workspace-messaging/api";
import type {
  WorkspaceActionItem,
  WorkspaceAiDigest,
  WorkspacePoll,
} from "@/lib/workspace-messaging/ai-api";

const SpatialOfficeView = dynamic(
  () => import("./spatial-office-view").then((m) => m.SpatialOfficeView),
  {
    ssr: false,
    loading: () => (
      <div role="status" className="grid h-full place-items-center text-sm text-muted-foreground">
        Loading 3D Spatial Office…
      </div>
    ),
  },
);

export function WorkspaceSpatialStage({
  spaceConfig,
  myAvatar,
  selfUserId,
  selfDisplayName,
  selfSpeaking,
  catalog,
  presenceFor,
  boardObjects,
  telemetry,
  yjsClient,
  roomId,
  spaceConfigOpen,
  onToggleSpaceConfigurator,
  onOpenAvatarStudio,
  onSelfPositionChange,
  onSaveConfig,
  onAiDesign,
}: {
  readonly spaceConfig: SpatialOfficeConfig;
  readonly myAvatar: AvatarConfig;
  readonly selfUserId: string;
  readonly selfDisplayName: string;
  readonly selfSpeaking?: boolean;
  readonly catalog: readonly WorkspaceColleague[];
  readonly presenceFor: (userId: string) => WorkspacePresence;
  readonly boardObjects: React.ComponentProps<typeof SpatialOfficeView>["boardObjects"];
  readonly telemetry: {
    onlineCount: number;
    activeChannels: number;
    openActions: number;
    completedActions: number;
    unreadTotal: number;
    aiSummaryText?: string;
  };
  readonly yjsClient: React.ComponentProps<typeof SpatialOfficeView>["yjsClient"];
  readonly roomId: string;
  readonly spaceConfigOpen: boolean;
  readonly onToggleSpaceConfigurator: (open: boolean) => void;
  readonly onOpenAvatarStudio: () => void;
  readonly onSelfPositionChange?: React.ComponentProps<typeof SpatialOfficeView>["onSelfPositionChange"];
  readonly onSaveConfig: (next: SpatialOfficeConfig) => Promise<void>;
  readonly onAiDesign: (prompt: string) => Promise<{ config: SpatialOfficeConfig; rationale: string }>;
}) {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-w-0 flex-1">
        <SpatialOfficeView
          spaceConfig={spaceConfig}
          myAvatar={myAvatar}
          selfUserId={selfUserId}
          selfDisplayName={selfDisplayName}
          selfSpeaking={selfSpeaking}
          onSelfPositionChange={onSelfPositionChange}
          peers={catalog.slice(0, 6).map((col, idx) => ({
            userId: col.userId,
            displayName: col.displayName,
            x: Math.cos(idx * 1.1) * 2.4,
            z: Math.sin(idx * 1.1) * 1.8,
            yaw: -idx * 1.1,
            avatar: S.AvatarConfig.parse({
              outfitColor: ["#2563eb", "#0f766e", "#b45309", "#4f46e5", "#be123c", "#3b6e66"][idx % 6],
            }),
            speaking: presenceFor(col.userId) === "in_huddle",
          }))}
          boardObjects={boardObjects}
          telemetry={telemetry}
          yjsClient={yjsClient}
          roomId={roomId}
          onOpenSpaceConfigurator={() => onToggleSpaceConfigurator(!spaceConfigOpen)}
          onOpenAvatarStudio={onOpenAvatarStudio}
        />
      </div>
      {spaceConfigOpen && (
        <SpaceConfiguratorDrawer
          config={spaceConfig}
          onSave={onSaveConfig}
          onAiDesign={onAiDesign}
          onClose={() => onToggleSpaceConfigurator(false)}
        />
      )}
    </div>
  );
}

export function WorkspaceColleagueProfileView({
  peer,
  presence,
  friends,
  friendsError,
  selectedRelation,
  incoming,
  outgoing,
  busy,
  failure,
  onOpenDm,
  onVisit3dOffice,
  onStart3dMeeting,
  onChangeFriendship,
}: {
  readonly peer: WorkspaceColleague;
  readonly presence: WorkspacePresence;
  readonly friends: readonly WorkspaceFriend[] | null;
  readonly friendsError: boolean;
  readonly selectedRelation: WorkspaceFriend | undefined;
  readonly incoming: boolean;
  readonly outgoing: boolean;
  readonly busy: boolean;
  readonly failure: "stale" | "failed" | null;
  readonly onOpenDm: () => void;
  readonly onVisit3dOffice: (title: string) => void;
  readonly onStart3dMeeting: () => void;
  readonly onChangeFriendship: (decision?: WorkspaceFriendDecision) => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";

  return (
    <section className="flex-1 p-6" data-testid="messaging-colleague-view">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-center gap-3">
          <UserPresenceAvatar
            userId={peer.userId}
            displayName={peer.displayName}
            avatarUrl={peer.avatarUrl}
            presence={presence}
            size="lg"
          />
          <div>
            <h2 className="break-words text-xl font-semibold">{peer.displayName}</h2>
            <p className="text-xs text-muted-foreground">
              {isZh
                ? "可直接开启私聊、发起 3D 协作讨论或管理好友关系"
                : "Start a direct chat, launch a 3D huddle, or manage colleague connection"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={onOpenDm}>
            <MessageSquarePlus className="mr-1.5 h-4 w-4" />
            {isZh ? "发私聊" : "Direct Message"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              onVisit3dOffice(
                isZh ? `${peer.displayName} 的 3D 办公室` : `${peer.displayName}'s 3D Office`,
              )
            }
          >
            <Building2 className="mr-1.5 h-4 w-4" />
            {isZh ? "拜访 3D 办公室" : "Visit 3D Office"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={onStart3dMeeting}>
            <Video className="mr-1.5 h-4 w-4" />
            {isZh ? "3D 会议" : "3D Huddle"}
          </Button>
          {!friends ? (
            <Button disabled>
              {t(friendsError ? "workspaceFriends.actionUnavailable" : "workspaceFriends.loading")}
            </Button>
          ) : selectedRelation?.state === "accepted" ? (
            <p className="text-sm text-muted-foreground" role="status">
              {t("workspaceFriends.accepted")}
            </p>
          ) : incoming ? (
            <>
              <Button disabled={busy} onClick={() => onChangeFriendship("accept")}>
                {t("workspaceFriends.accept")}
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => onChangeFriendship("decline")}>
                {t("workspaceFriends.decline")}
              </Button>
            </>
          ) : outgoing ? (
            <>
              <p className="text-sm text-muted-foreground" role="status">
                {t("workspaceFriends.sent")}
              </p>
              <Button variant="ghost" disabled={busy} onClick={() => onChangeFriendship("withdraw")}>
                {t("workspaceFriends.withdraw")}
              </Button>
            </>
          ) : (
            <Button disabled={busy} onClick={() => onChangeFriendship()}>
              {t("workspaceFriends.add")}
            </Button>
          )}
        </div>
      </div>
      {failure ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t(failure === "stale" ? "workspaceFriends.stale" : "workspaceFriends.actionFailed")}
        </p>
      ) : null}
    </section>
  );
}

export function WorkspaceSavedMessagesView({
  savedMessages,
}: {
  readonly savedMessages: readonly WorkspaceMessage[];
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";

  return (
    <section className="flex-1 overflow-y-auto p-6" data-testid="messaging-saved-view">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold">
        <Bookmark className="h-5 w-5 text-warning" />
        {isZh ? `已收藏的消息 (${savedMessages.length})` : `Saved Messages (${savedMessages.length})`}
      </h2>
      {savedMessages.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {isZh
            ? "暂无收藏消息。悬停任意消息点击书签图标即可收藏。"
            : "No saved messages yet. Hover any message and click the bookmark icon to save it."}
        </p>
      ) : (
        <div className="space-y-2.5">
          {savedMessages.map((msg) => (
            <div key={msg.messageId} className="rounded-xl border border-border bg-card p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-semibold text-card-foreground">
                  {msg.authorDisplayName ?? msg.authorUserId}
                </span>
                <span>{new Date(msg.createdAt).toLocaleString(locale)}</span>
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm">{msg.text}</p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function WorkspaceMessagingEmptyView({
  onOpenCreateChannel,
  onOpenQuickSwitcher,
}: {
  readonly onOpenCreateChannel: () => void;
  readonly onOpenQuickSwitcher: () => void;
}) {
  const { t, locale } = useI18n();
  const isZh = locale === "zh-CN";

  return (
    <section className="flex flex-1 flex-col items-center justify-center p-8 text-center" data-testid="messaging-welcome-empty">
      <div className="max-w-md space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <UsersRound className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-lg font-semibold text-card-foreground">
          {isZh ? "WorkspaceX 实时协作消息中心" : "WorkspaceX Realtime Collaboration Hub"}
        </h2>
        <p className="text-sm text-muted-foreground">{t("workspaceFriends.choose")}</p>
        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
          <Button
            type="button"
            variant="outline"
            className="justify-start gap-2"
            onClick={onOpenCreateChannel}
          >
            <Plus className="h-4 w-4" />
            {isZh ? "新建团队频道" : "New Team Channel"}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="justify-start gap-2"
            onClick={onOpenQuickSwitcher}
          >
            <Search className="h-4 w-4" />
            {isZh ? "快速跳转 (Cmd+K)" : "Quick Jump (Cmd+K)"}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function WorkspaceMessagingDrawersAndDialogs({
  aiPanelTab,
  onAiTabChange,
  activeRoomId,
  drawer,
  onCloseDrawer,
  aiDigest,
  aiDigestLoading,
  actionItems,
  roomPolls,
  selfUserId,
  onGenerateDigest,
  onExtractActions,
  onCreateAction,
  onToggleAction,
  onJumpToMessageInRoom,
  onCreatePoll,
  onVotePoll,
  onCloseAiPanel,
  activeChannel,
  channelMembers,
  pinnedMessages,
  threadReplies,
  catalog,
  presenceFor,
  onSendThreadReply,
  onUnpin,
  onUpdateChannel,
  onInviteMember,
  onChangeNotificationMode,
  onLeaveChannel,
  onStartDm,
  onStartHuddle,
  quickSwitcherOpen,
  onQuickSwitcherOpenChange,
  channels,
  directRooms,
  onSelectChannel,
  onSelectDirectRoom,
  onSelectColleague,
  onSearchMessages,
  onJumpToMessageAcrossRooms,
  createChannelOpen,
  onCreateChannelOpenChange,
  onCreateChannel,
  avatarDialogOpen,
  onAvatarDialogOpenChange,
  myAvatar,
  selfDisplayName,
  onSaveAvatar,
}: {
  readonly aiPanelTab: AiPanelTab | null;
  readonly onAiTabChange: (tab: AiPanelTab) => void;
  readonly activeRoomId: string | null;
  readonly drawer: RightDrawerView | null;
  readonly onCloseDrawer: () => void;
  readonly aiDigest: WorkspaceAiDigest | null;
  readonly aiDigestLoading: boolean;
  readonly actionItems: readonly WorkspaceActionItem[];
  readonly roomPolls: readonly WorkspacePoll[];
  readonly selfUserId: string;
  readonly onGenerateDigest: () => Promise<void>;
  readonly onExtractActions: () => Promise<void>;
  readonly onCreateAction: (title: string, dueDate?: string) => Promise<void>;
  readonly onToggleAction: (actionId: string, status: "open" | "done") => Promise<void>;
  readonly onJumpToMessageInRoom: (messageId: string) => void;
  readonly onCreatePoll: (question: string, options: string[]) => Promise<void>;
  readonly onVotePoll: (pollId: string, optionId: string) => Promise<void>;
  readonly onCloseAiPanel: () => void;
  readonly activeChannel: ChannelSummary | null;
  readonly channelMembers: readonly ChannelMember[];
  readonly pinnedMessages: readonly WorkspaceMessage[];
  readonly threadReplies: readonly WorkspaceMessage[];
  readonly catalog: readonly WorkspaceColleague[];
  readonly presenceFor: (userId: string) => WorkspacePresence;
  readonly onSendThreadReply: (parentId: string, text: string) => void;
  readonly onUnpin: (messageId: string) => void;
  readonly onUpdateChannel: (patch: { name?: string; topic?: string; archived?: boolean }) => Promise<void>;
  readonly onInviteMember: (userId: string) => Promise<void>;
  readonly onChangeNotificationMode: (mode: RoomNotificationMode) => Promise<void>;
  readonly onLeaveChannel: () => Promise<void>;
  readonly onStartDm: (userId: string) => void;
  readonly onStartHuddle: () => void;
  readonly quickSwitcherOpen: boolean;
  readonly onQuickSwitcherOpenChange: (open: boolean) => void;
  readonly channels: readonly ChannelSummary[];
  readonly directRooms: readonly DirectRoomSummary[];
  readonly onSelectChannel: (ch: ChannelSummary) => void;
  readonly onSelectDirectRoom: (dm: DirectRoomSummary) => void;
  readonly onSelectColleague: (col: WorkspaceColleague) => void;
  readonly onSearchMessages: React.ComponentProps<typeof QuickSwitcherDialog>["onSearchMessages"];
  readonly onJumpToMessageAcrossRooms: (roomId: string, messageId: string) => void;
  readonly createChannelOpen: boolean;
  readonly onCreateChannelOpenChange: (open: boolean) => void;
  readonly onCreateChannel: (input: Parameters<React.ComponentProps<typeof CreateChannelDialog>["onCreate"]>[0]) => Promise<void>;
  readonly avatarDialogOpen: boolean;
  readonly onAvatarDialogOpenChange: (open: boolean) => void;
  readonly myAvatar: AvatarConfig;
  readonly selfDisplayName?: string;
  readonly onSaveAvatar: (next: Omit<AvatarConfig, "userId" | "updatedAt">) => Promise<void>;
}) {
  return (
    <>
      {aiPanelTab && activeRoomId && !drawer && (
        <AiCopilotPanel
          activeTab={aiPanelTab}
          onTabChange={onAiTabChange}
          digest={aiDigest}
          digestLoading={aiDigestLoading}
          actionItems={actionItems}
          polls={roomPolls}
          selfUserId={selfUserId}
          onGenerateDigest={onGenerateDigest}
          onExtractActions={onExtractActions}
          onCreateAction={onCreateAction}
          onToggleAction={onToggleAction}
          onJumpToMessage={onJumpToMessageInRoom}
          onCreatePoll={onCreatePoll}
          onVotePoll={onVotePoll}
          onClose={onCloseAiPanel}
        />
      )}

      {drawer && (
        <ThreadAndDetailsDrawer
          view={drawer}
          channel={activeChannel}
          members={channelMembers}
          pinnedMessages={pinnedMessages}
          threadReplies={threadReplies}
          allColleagues={catalog}
          presenceFor={presenceFor}
          onClose={onCloseDrawer}
          onSendThreadReply={onSendThreadReply}
          onUnpin={onUnpin}
          onUpdateChannel={onUpdateChannel}
          onInviteMember={onInviteMember}
          onChangeNotificationMode={onChangeNotificationMode}
          onLeaveChannel={onLeaveChannel}
          onStartDm={onStartDm}
          onStartHuddle={onStartHuddle}
        />
      )}

      <QuickSwitcherDialog
        open={quickSwitcherOpen}
        onOpenChange={onQuickSwitcherOpenChange}
        channels={channels}
        directRooms={directRooms}
        colleagues={catalog}
        onSelectChannel={onSelectChannel}
        onSelectDirectRoom={onSelectDirectRoom}
        onSelectColleague={onSelectColleague}
        onSearchMessages={onSearchMessages}
        onJumpToMessage={onJumpToMessageAcrossRooms}
      />

      <CreateChannelDialog
        open={createChannelOpen}
        onOpenChange={onCreateChannelOpenChange}
        onCreate={onCreateChannel}
      />

      <AvatarCustomizerDialog
        open={avatarDialogOpen}
        onOpenChange={onAvatarDialogOpenChange}
        avatar={myAvatar}
        displayName={selfDisplayName}
        onSave={onSaveAvatar}
      />
    </>
  );
}
