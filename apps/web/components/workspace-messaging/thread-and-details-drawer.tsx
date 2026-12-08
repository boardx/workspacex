"use client";

import * as React from "react";
import { Bell, BellOff, MessageSquareText, Pin, SendHorizontal, Settings2, UserPlus, Users, Video, X } from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  ChannelMember,
  ChannelSummary,
  RoomNotificationMode,
  WorkspaceMessage,
} from "@/lib/workspace-messaging/api";
import type { WorkspaceColleague } from "@/lib/live-workspace-friends";
import { PRESENCE_META, UserPresenceAvatar } from "./presence-badge";

export type RightDrawerView =
  | { kind: "thread"; parent: WorkspaceMessage }
  | { kind: "pins" }
  | { kind: "channel_info" }
  | { kind: "profile"; userId: string; displayName: string; avatarUrl?: string | null };

export function ThreadAndDetailsDrawer({
  view,
  channel,
  members,
  pinnedMessages,
  threadReplies,
  allColleagues,
  presenceFor,
  onClose,
  onSendThreadReply,
  onUnpin,
  onUpdateChannel,
  onInviteMember,
  onChangeNotificationMode,
  onLeaveChannel,
  onStartDm,
  onStartHuddle,
}: {
  view: RightDrawerView;
  channel: ChannelSummary | null;
  members: readonly ChannelMember[];
  pinnedMessages: readonly WorkspaceMessage[];
  threadReplies: readonly WorkspaceMessage[];
  allColleagues: readonly WorkspaceColleague[];
  presenceFor: (userId: string) => WorkspacePresence;
  onClose: () => void;
  onSendThreadReply: (parentId: string, text: string) => void;
  onUnpin: (messageId: string) => void;
  onUpdateChannel: (patch: { name?: string; topic?: string; archived?: boolean }) => Promise<void>;
  onInviteMember: (userId: string) => Promise<void>;
  onChangeNotificationMode: (mode: RoomNotificationMode) => Promise<void>;
  onLeaveChannel: () => Promise<void>;
  onStartDm: (userId: string) => void;
  onStartHuddle: () => void;
}) {
  const [replyDraft, setReplyDraft] = React.useState("");
  const [topicDraft, setTopicDraft] = React.useState(channel?.topic ?? "");
  const [inviteQuery, setInviteQuery] = React.useState("");

  React.useEffect(() => {
    setTopicDraft(channel?.topic ?? "");
  }, [channel?.roomId, channel?.topic]);

  const memberIds = React.useMemo(() => new Set(members.map((m) => m.userId)), [members]);
  const invitable = React.useMemo(() => {
    const q = inviteQuery.trim().toLowerCase();
    return allColleagues
      .filter((c) => !memberIds.has(c.userId) && (!q || c.displayName.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [allColleagues, memberIds, inviteQuery]);

  return (
    <aside
      aria-label="详情侧栏"
      data-testid="messaging-right-drawer"
      className="flex h-full w-full flex-col border-l border-border bg-panel md:w-80 lg:w-96"
    >
      <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {view.kind === "thread" && <><MessageSquareText className="h-4 w-4" aria-hidden />话题回复</>}
          {view.kind === "pins" && <><Pin className="h-4 w-4" aria-hidden />置顶消息 ({pinnedMessages.length})</>}
          {view.kind === "channel_info" && <><Settings2 className="h-4 w-4" aria-hidden />频道详情与治理</>}
          {view.kind === "profile" && <><Users className="h-4 w-4" aria-hidden />同事资料</>}
        </div>
        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" onClick={onClose} aria-label="关闭侧栏">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {view.kind === "thread" && (
          <div className="flex h-full flex-col">
            <div className="rounded-lg border border-border bg-card p-3">
              <div className="flex items-center gap-2">
                <UserPresenceAvatar
                  userId={view.parent.authorUserId}
                  displayName={view.parent.authorDisplayName ?? view.parent.authorUserId}
                  presence={presenceFor(view.parent.authorUserId)}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{view.parent.authorDisplayName ?? view.parent.authorUserId}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {new Date(view.parent.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{view.parent.text}</p>
            </div>

            <div className="my-3 flex items-center gap-2 text-[11px] text-muted-foreground">
              <span>{threadReplies.length} 条回复</span>
              <div className="h-px flex-1 bg-border" />
            </div>

            <div className="flex-1 space-y-3">
              {threadReplies.map((rep) => (
                <div key={rep.messageId} className="flex gap-2">
                  <UserPresenceAvatar
                    userId={rep.authorUserId}
                    displayName={rep.authorDisplayName ?? rep.authorUserId}
                    presence={presenceFor(rep.authorUserId)}
                    size="xs"
                  />
                  <div className="min-w-0 flex-1 rounded-lg bg-muted/40 px-2.5 py-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-semibold">{rep.authorDisplayName ?? rep.authorUserId}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(rep.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed">{rep.text}</p>
                  </div>
                </div>
              ))}
            </div>

            <form
              className="mt-3 flex gap-1.5 border-t border-border pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                const t = replyDraft.trim();
                if (!t) return;
                onSendThreadReply(view.parent.messageId, t);
                setReplyDraft("");
              }}
            >
              <Input
                value={replyDraft}
                onChange={(e) => setReplyDraft(e.target.value)}
                placeholder="回复该话题…"
                className="h-8 flex-1 text-xs"
              />
              <Button type="submit" size="sm" className="h-8" disabled={!replyDraft.trim()}>
                <SendHorizontal className="h-3.5 w-3.5" />
              </Button>
            </form>
          </div>
        )}

        {view.kind === "pins" && (
          <div className="space-y-2.5">
            {pinnedMessages.length === 0 ? (
              <p className="text-xs text-muted-foreground">暂无置顶消息。悬停任意消息点击图钉即可置顶。</p>
            ) : (
              pinnedMessages.map((msg) => (
                <div key={msg.messageId} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">{msg.authorDisplayName ?? msg.authorUserId}</span>
                    <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => onUnpin(msg.messageId)}>
                      取消置顶
                    </Button>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-xs text-foreground">{msg.text}</p>
                </div>
              ))
            )}
          </div>
        )}

        {view.kind === "channel_info" && channel && (
          <div className="space-y-5">
            <div>
              <h3 className="text-xs font-semibold text-muted-foreground">频道主题</h3>
              <form
                className="mt-1.5 flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  void onUpdateChannel({ topic: topicDraft.trim() });
                }}
              >
                <Input
                  value={topicDraft}
                  onChange={(e) => setTopicDraft(e.target.value)}
                  placeholder="设置本频道讨论主题…"
                  className="h-8 flex-1 text-xs"
                />
                <Button type="submit" size="sm" className="h-8 text-xs">保存</Button>
              </form>
            </div>

            <div>
              <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">本频道通知策略</h3>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { id: "all", label: "全部消息", icon: Bell },
                  { id: "mentions", label: "仅 @提及", icon: Bell },
                  { id: "muted", label: "免打扰", icon: BellOff },
                ] as const).map((opt) => (
                  <Button
                    key={opt.id}
                    type="button"
                    size="sm"
                    variant={channel.notificationMode === opt.id ? "primary" : "outline"}
                    className="h-8 text-xs"
                    onClick={() => void onChangeNotificationMode(opt.id)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-xs font-semibold text-muted-foreground">成员 ({members.length})</h3>
              <div className="space-y-1.5">
                {members.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-muted/50">
                    <div className="flex min-w-0 items-center gap-2">
                      <UserPresenceAvatar userId={m.userId} displayName={m.displayName} avatarUrl={m.avatarUrl} presence={presenceFor(m.userId)} size="xs" />
                      <span className="truncate text-xs font-medium">{m.displayName}</span>
                    </div>
                    {m.role === "owner" && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">创建者</span>}
                  </div>
                ))}
              </div>

              <div className="mt-3 border-t border-border pt-3">
                <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <UserPlus className="h-3.5 w-3.5" aria-hidden />邀请同事加入
                </p>
                <Input
                  value={inviteQuery}
                  onChange={(e) => setInviteQuery(e.target.value)}
                  placeholder="搜索同事姓名…"
                  className="h-8 text-xs"
                />
                {invitable.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {invitable.map((c) => (
                      <li key={c.userId} className="flex items-center justify-between rounded-md px-1.5 py-1 text-xs transition-colors hover:bg-muted">
                        <span className="truncate">{c.displayName}</span>
                        <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => void onInviteMember(c.userId)}>
                          邀请
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex gap-2 border-t border-border pt-3">
              <Button type="button" size="sm" variant="outline" className="flex-1 text-xs" onClick={() => void onUpdateChannel({ archived: !channel.archived })}>
                {channel.archived ? "取消归档" : "归档频道"}
              </Button>
              <Button type="button" size="sm" variant="destructive" className="flex-1 text-xs" onClick={() => void onLeaveChannel()}>
                退出频道
              </Button>
            </div>
          </div>
        )}

        {view.kind === "profile" && (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-xl border border-border bg-card p-5 text-center">
              <UserPresenceAvatar
                userId={view.userId}
                displayName={view.displayName}
                avatarUrl={view.avatarUrl}
                presence={presenceFor(view.userId)}
                size="lg"
              />
              <h3 className="mt-3 text-base font-semibold">{view.displayName}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {PRESENCE_META[presenceFor(view.userId)].label}
              </p>
              <div className="mt-4 flex w-full gap-2">
                <Button type="button" size="sm" className="flex-1 text-xs" onClick={() => onStartDm(view.userId)}>
                  发私聊
                </Button>
                <Button type="button" size="sm" variant="outline" className="flex-1 gap-1 text-xs" onClick={onStartHuddle}>
                  <Video className="h-3.5 w-3.5" aria-hidden />3D 讨论
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
