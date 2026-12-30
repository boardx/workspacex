"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bookmark,
  Building2,
  Compass,
  Hash,
  Headphones,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  UserCheck,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/provider";
import type { WorkspaceColleague, WorkspaceFriend } from "@/lib/live-workspace-friends";
import type { ChannelSummary, DirectRoomSummary, HuddleSession } from "@/lib/workspace-messaging/api";
import { getDigitalExpertProfile, isDigitalExpertUser } from "@/lib/workspace-messaging/digital-experts";
import type { YjsConnectionState } from "@/lib/workspace-messaging/yjs-client";
import { cn } from "@/lib/utils";
import { SelfPresencePicker, UserPresenceAvatar, YjsConnectionBadge } from "./presence-badge";

export type WorkspaceDirectoryTarget =
  | { kind: "channel"; roomId: string }
  | { kind: "direct"; roomId: string; peer: WorkspaceColleague }
  | { kind: "colleague"; peer: WorkspaceColleague }
  | { kind: "spatial_office"; scopeKind: "personal" | "room"; scopeId: string; title: string }
  | { kind: "saved" };

export const WorkspaceLeftDirectory = React.memo(function WorkspaceLeftDirectory({
  target,
  onSelectTarget,
  busy,
  onReload,
  onOpenQuickSwitcher,
  connectionState,
  onReconnectYjs,
  selfUserId,
  selfDisplayName,
  onOpenAvatarDialog: _onOpenAvatarDialog,
  query,
  onQueryChange,
  activeHuddles,
  meetingRoom,
  onStartOrJoinHuddle,
  channels,
  showPublicDirectory,
  onTogglePublicDirectory,
  onOpenCreateChannel,
  onBootstrapStarterChannels,
  starredRoomIds,
  onToggleStarRoom,
  onJoinChannel,
  directRooms,
  catalog,
  activeColleagueId,
  onOpenDm,
  onSelectHumanColleague,
  searchError,
  localOnly,
  nextDirectoryCursor,
  onLoadMoreColleagues,
  visibleFriends,
  friendsError,
  pendingIncomingCount,
  presenceFor,
  joinedHuddle,
  huddleExpanded,
  onExpandHuddle,
  onLeaveHuddle,
  selfStatus,
  onChangeSelfStatus,
}: {
  target: WorkspaceDirectoryTarget | null;
  onSelectTarget: (next: WorkspaceDirectoryTarget) => void;
  busy: boolean;
  onReload: () => void;
  onOpenQuickSwitcher: () => void;
  connectionState: YjsConnectionState;
  onReconnectYjs: () => void;
  selfUserId: string;
  selfDisplayName: string;
  onOpenAvatarDialog: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  activeHuddles: readonly HuddleSession[];
  meetingRoom?: string | null;
  onStartOrJoinHuddle: (roomId: string, mode: "audio" | "video" | "3d") => void;
  channels: readonly ChannelSummary[];
  showPublicDirectory: boolean;
  onTogglePublicDirectory: () => void;
  onOpenCreateChannel: () => void;
  onBootstrapStarterChannels: () => void;
  starredRoomIds: readonly string[];
  onToggleStarRoom: (roomId: string) => void;
  onJoinChannel: (roomId: string) => void;
  directRooms: readonly DirectRoomSummary[];
  catalog: readonly WorkspaceColleague[];
  activeColleagueId: string | null;
  onOpenDm: (peer: WorkspaceColleague) => void;
  onSelectHumanColleague: (peer: WorkspaceColleague) => void;
  searchError: boolean;
  localOnly: boolean;
  nextDirectoryCursor: string | undefined;
  onLoadMoreColleagues: (cursor: string) => void;
  visibleFriends: readonly WorkspaceFriend[];
  friendsError: boolean;
  pendingIncomingCount: number;
  presenceFor: (userId: string) => WorkspacePresence;
  joinedHuddle: HuddleSession | null;
  huddleExpanded: boolean;
  onExpandHuddle: () => void;
  onLeaveHuddle: (roomId: string) => void;
  selfStatus: {
    presence: "online" | "away" | "busy" | "dnd";
    statusEmoji: string | null;
    statusText: string | null;
  };
  onChangeSelfStatus: (next: {
    presence: "online" | "away" | "busy" | "dnd";
    statusEmoji: string | null;
    statusText: string | null;
  }) => void;
}) {
  const { t, locale } = useI18n();
  void _onOpenAvatarDialog;
  const isZh = locale === "zh-CN";

  const digitalExperts = React.useMemo(
    () => catalog.filter((peer) => isDigitalExpertUser(peer.userId, peer.displayName)),
    [catalog],
  );
  const humanColleagues = React.useMemo(
    () => catalog.filter((peer) => !isDigitalExpertUser(peer.userId, peer.displayName)),
    [catalog],
  );

  return (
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
              title={isZh ? "快速跳转与搜索 (Cmd+K)" : "Quick switcher & search (Cmd+K)"}
              aria-label={isZh ? "快速跳转与搜索" : "Quick switcher & search"}
              onClick={onOpenQuickSwitcher}
            >
              <Search className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              disabled={busy}
              onClick={onReload}
            >
              <RefreshCw className="mr-1 h-3 w-3" aria-hidden />
              {t("workspaceFriends.refresh")}
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <YjsConnectionBadge state={connectionState} onReconnect={onReconnectYjs} />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground"
            onClick={() => onSelectTarget({ kind: "saved" })}
          >
            <Bookmark className="h-3 w-3" aria-hidden />
            {isZh ? "已收藏" : "Saved"}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={
              target?.kind === "spatial_office" &&
              target.scopeKind === "personal" &&
              target.scopeId === selfUserId
                ? "primary"
                : "outline"
            }
            className="h-7 gap-1 px-2 text-[11px]"
            data-testid="open-my-3d-office-btn"
            onClick={() =>
              onSelectTarget({
                kind: "spatial_office",
                scopeKind: "personal",
                scopeId: selfUserId,
                title: isZh ? "我的 3D 办公空间" : "My 3D Office Space",
              })
            }
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden />
            {isZh ? "我的 3D 空间" : "My 3D Space"}
          </Button>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="h-7 gap-1 px-2 text-11"
          >
            <Link href="/profile#avatar-3d" data-testid="open-profile-avatar-3d-link">
              <UserCheck className="h-3.5 w-3.5" aria-hidden />
              {isZh ? "个人资料 · 化身" : "Profile · Avatar"}
            </Link>
          </Button>
        </div>

        <Input
          aria-label={t("workspaceFriends.search")}
          placeholder={t("workspaceFriends.search")}
          value={query}
          maxLength={160}
          className="h-8 text-xs"
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </div>

      {/* Scrollable Sidebar Lists */}
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
        {activeHuddles.length > 0 && (
          <section>
            <h2 className="mb-1.5 flex items-center gap-1.5 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
              <Headphones className="h-3.5 w-3.5" aria-hidden />
              {isZh ? `进行中的会议 (${activeHuddles.length})` : `Active meetings (${activeHuddles.length})`}
            </h2>
            <div className="space-y-1">
              {activeHuddles.map((h) => (
                <button
                  key={h.huddleId}
                  type="button"
                  onClick={() => onStartOrJoinHuddle(h.roomId, h.mode)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-primary/15"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-card-foreground">{h.title}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {isZh ? `${h.participants.length} 人在房间内` : `${h.participants.length} in room`}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                    {meetingRoom === h.roomId ? (isZh ? "返回会议" : "Resume") : (isZh ? "加入" : "Join")}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Channels Section */}
        <section>
          <div className="mb-1 flex items-center justify-between px-1.5">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {isZh ? "频道" : "Channels"}
            </h2>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={onTogglePublicDirectory}
                title={
                  showPublicDirectory
                    ? (isZh ? "仅显示已加入频道" : "Show joined channels only")
                    : (isZh ? "浏览所有公开频道" : "Browse public channels")
                }
                aria-label={isZh ? "浏览公开频道" : "Browse public channels"}
                className={cn(
                  "rounded p-1 text-muted-foreground hover:bg-muted hover:text-card-foreground",
                  showPublicDirectory && "bg-muted text-card-foreground",
                )}
              >
                <Compass className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onOpenCreateChannel}
                title={isZh ? "新建频道" : "New channel"}
                aria-label={isZh ? "新建频道" : "New channel"}
                data-testid="create-channel-button"
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {channels.length === 0 ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={onOpenCreateChannel}
                className="flex w-full items-center gap-2 rounded-lg border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-card-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
                {isZh ? "创建第一个团队频道" : "Create first team channel"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={onBootstrapStarterChannels}
                className="flex w-full items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {isZh ? "一键初始化常用频道" : "Bootstrap starter channels"}
              </button>
            </div>
          ) : (
            <ul className="space-y-0.5">
              {[...channels]
                .sort((a, b) => Number(starredRoomIds.includes(b.roomId)) - Number(starredRoomIds.includes(a.roomId)))
                .map((ch) => {
                  const selected = target?.kind === "channel" && target.roomId === ch.roomId;
                  const starred = starredRoomIds.includes(ch.roomId);
                  return (
                    <li key={ch.roomId}>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectTarget({ kind: "channel", roomId: ch.roomId })}
                          className={cn(
                            "flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors",
                            selected ? "bg-secondary font-semibold text-card-foreground" : "text-card-foreground/85 hover:bg-muted",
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
                          aria-label={starred ? (isZh ? "取消星标" : "Unstar channel") : (isZh ? "置顶星标" : "Star channel")}
                          onClick={() => onToggleStarRoom(ch.roomId)}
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
                            onClick={() => onJoinChannel(ch.roomId)}
                          >
                            {isZh ? "加入" : "Join"}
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
            <h2 className="mb-1 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {isZh ? "私聊" : "Direct Messages"}
            </h2>
            <ul className="space-y-0.5">
              {directRooms.map((dm) => {
                const selected = target?.kind === "direct" && target.roomId === dm.roomId;
                return (
                  <li key={dm.roomId}>
                    <button
                      type="button"
                      onClick={() => onSelectTarget({ kind: "direct", roomId: dm.roomId, peer: dm.peer })}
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

        {/* Digital Experts Section */}
        {digitalExperts.length > 0 && (
          <section
            data-testid="workspace-digital-experts-section"
            className="rounded-xl border border-primary/20 bg-primary/[0.03] p-2"
          >
            <div className="mb-1.5 flex items-center justify-between px-1">
              <h2 className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-primary">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                <span>
                  {isZh ? `数字专家 (${digitalExperts.length})` : `Digital Experts (${digitalExperts.length})`}
                </span>
              </h2>
              <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-primary">
                AI
              </span>
            </div>
            <ul className="space-y-1">
              {digitalExperts.map((peer) => {
                const selected = activeColleagueId === peer.userId && target?.kind !== "channel";
                const profile = getDigitalExpertProfile(peer.userId, peer.displayName, locale);
                const localizedName = profile?.displayName ?? peer.displayName;
                return (
                  <li key={peer.userId}>
                    <button
                      type="button"
                      disabled={busy}
                      data-testid={`workspace-colleague-${peer.userId}`}
                      onClick={() => onOpenDm({ ...peer, displayName: localizedName })}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors",
                        selected
                          ? "bg-primary/15 text-card-foreground shadow-xs ring-1 ring-primary/30"
                          : "hover:bg-primary/10",
                      )}
                    >
                      <UserPresenceAvatar
                        userId={peer.userId}
                        displayName={localizedName}
                        avatarUrl={peer.avatarUrl}
                        presence="online"
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-card-foreground">{localizedName}</span>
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

        {/* Human Colleagues / Team Employees Directory */}
        <section data-testid="workspace-human-colleagues-section">
          <div className="mb-1 flex items-center justify-between px-1.5">
            <h2 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t("workspaceFriends.colleagues")} · {isZh ? "员工" : "Staff"} ({humanColleagues.length})
            </h2>
          </div>
          {searchError ? (
            <p role="alert" className="px-1.5 text-xs text-destructive">
              {t("workspaceFriends.directoryFailed")}
            </p>
          ) : null}
          {humanColleagues.length === 0 ? (
            <div
              data-testid="workspace-friends-local-hint"
              className="mx-1 rounded-xl border border-dashed border-border bg-muted/30 p-2.5 text-11 text-muted-foreground"
            >
              <p>
                {localOnly
                  ? isZh
                    ? "当前为本地独立空间，暂未接入真实团队员工；上方数字专家可随时本地对话。"
                    : "Standalone local workspace — no cloud team members connected yet. Chat with Digital Experts above anytime."
                  : isZh
                    ? "暂无可显示的团队员工。"
                    : "No team members to display yet."}
              </p>
              {localOnly && (
                <a
                  href="/login?next=/workspace/messages"
                  className="mt-1.5 inline-flex items-center font-medium text-primary transition-colors duration-fast hover:text-primary/80"
                >
                  {isZh ? "登录云端邀请真实同事 →" : "Sign in to invite cloud teammates →"}
                </a>
              )}
            </div>
          ) : (
            <ul className="space-y-0.5">
              {humanColleagues.map((peer) => {
                const selected = activeColleagueId === peer.userId && target?.kind !== "channel";
                return (
                  <li key={peer.userId}>
                    <Button
                      type="button"
                      variant={selected ? "secondary" : "ghost"}
                      disabled={busy}
                      className="h-9 w-full justify-between gap-2 px-2"
                      data-testid={`workspace-colleague-${peer.userId}`}
                      onClick={() => onSelectHumanColleague(peer)}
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
                        {isZh ? "员工" : "Staff"}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
          {nextDirectoryCursor ? (
            <Button
              size="sm"
              variant="ghost"
              className="mt-1 h-7 text-xs"
              onClick={() => onLoadMoreColleagues(nextDirectoryCursor)}
            >
              {t("workspaceFriends.moreColleagues")}
            </Button>
          ) : null}
        </section>

        {/* Friends & Pending Requests */}
        {(!localOnly || visibleFriends.length > 0 || friendsError) && (
          <section className="border-t border-border pt-3">
            <h2 className="mb-1 flex items-center justify-between px-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              <span>{t("workspaceFriends.relations")}</span>
              {pendingIncomingCount > 0 && (
                <span className="rounded-full bg-warning/20 px-1.5 text-[10px] font-semibold text-warning">
                  {isZh ? `${pendingIncomingCount} 待处理` : `${pendingIncomingCount} pending`}
                </span>
              )}
            </h2>
            {friendsError ? (
              <p role="alert" className="px-1.5 text-xs text-destructive">
                {t("workspaceFriends.relationsFailed")}
              </p>
            ) : null}
            <ul className="space-y-0.5">
              {visibleFriends.map((friend) => (
                <li key={friend.relationId}>
                  <Button
                    type="button"
                    variant={activeColleagueId === friend.peer.userId ? "secondary" : "ghost"}
                    disabled={busy}
                    className="h-9 w-full justify-between gap-2 px-2"
                    data-testid={`workspace-friend-${friend.peer.userId}`}
                    onClick={() => onSelectHumanColleague(friend.peer)}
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
                        {t(
                          friend.direction === "incoming"
                            ? "workspaceFriends.received"
                            : "workspaceFriends.sentShort",
                        )}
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
              <p className="truncate text-xs font-semibold text-card-foreground">{joinedHuddle.title}</p>
              <p className="text-[10px] text-muted-foreground">
                {isZh
                  ? `${joinedHuddle.participants.length} 人在 3D 会议中`
                  : `${joinedHuddle.participants.length} in 3D huddle`}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" size="sm" className="h-6 px-2 text-[11px]" onClick={onExpandHuddle}>
                {isZh ? "展开" : "Expand"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-6 px-2 text-[11px]"
                onClick={() => onLeaveHuddle(joinedHuddle.roomId)}
              >
                {isZh ? "退出" : "Leave"}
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
          presence={joinedHuddle || meetingRoom ? "in_huddle" : selfStatus.presence}
          statusEmoji={selfStatus.statusEmoji}
          statusText={selfStatus.statusText}
          onChange={onChangeSelfStatus}
        />
      </div>
    </aside>
  );
});
