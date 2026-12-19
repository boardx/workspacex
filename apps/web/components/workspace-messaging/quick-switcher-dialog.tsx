"use client";

import * as React from "react";
import { Hash, Lock, Plus, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { ChannelSummary, DirectRoomSummary, WorkspaceMessage } from "@/lib/workspace-messaging/api";
import type { WorkspaceColleague } from "@/lib/live-workspace-friends";

export function QuickSwitcherDialog({
  open,
  onOpenChange,
  channels,
  directRooms,
  colleagues,
  onSelectChannel,
  onSelectDirectRoom,
  onSelectColleague,
  onSearchMessages,
  onJumpToMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: readonly ChannelSummary[];
  directRooms: readonly DirectRoomSummary[];
  colleagues: readonly WorkspaceColleague[];
  onSelectChannel: (ch: ChannelSummary) => void;
  onSelectDirectRoom: (dm: DirectRoomSummary) => void;
  onSelectColleague: (colleague: WorkspaceColleague) => void;
  onSearchMessages: (query: string) => Promise<(WorkspaceMessage & { roomName?: string })[]>;
  onJumpToMessage: (roomId: string, messageId: string) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [hits, setHits] = React.useState<(WorkspaceMessage & { roomName?: string })[]>([]);
  const [searching, setSearching] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setQuery("");
      setHits([]);
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearching(true);
      void onSearchMessages(q)
        .then((res) => {
          if (!cancelled) setHits(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, onSearchMessages]);

  const q = query.trim().toLowerCase();
  const matchedChannels = channels.filter((c) => !q || c.name.toLowerCase().includes(q) || c.topic.toLowerCase().includes(q)).slice(0, 5);
  const matchedDms = directRooms.filter((d) => !q || d.peer.displayName.toLowerCase().includes(q)).slice(0, 5);
  const matchedColleagues = colleagues.filter((c) => !q || c.displayName.toLowerCase().includes(q)).slice(0, 5);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0">
        <DialogHeader className="border-b border-border px-4 py-3">
          <DialogTitle className="flex items-center gap-2 text-sm">
            <Search className="h-4 w-4 text-muted-foreground" />快速跳转与全局消息搜索
          </DialogTitle>
          <DialogDescription className="sr-only">搜索频道、私聊、同事或历史消息</DialogDescription>
        </DialogHeader>
        <div className="p-3">
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="输入频道名、同事姓名或历史消息关键词… (Cmd+K)"
            className="h-9 text-sm"
          />
          <div className="mt-3 max-h-80 space-y-3 overflow-y-auto">
            {matchedChannels.length > 0 && (
              <div>
                <p className="mb-1 px-1 text-[11px] font-semibold uppercase text-muted-foreground">频道</p>
                {matchedChannels.map((c) => (
                  <button
                    key={c.roomId}
                    type="button"
                    onClick={() => {
                      onSelectChannel(c);
                      onOpenChange(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                  >
                    {c.kind === "private_channel" ? <Lock className="h-3.5 w-3.5 text-muted-foreground" /> : <Hash className="h-3.5 w-3.5 text-muted-foreground" />}
                    <span className="font-medium">{c.name}</span>
                    {c.topic && <span className="truncate text-muted-foreground">· {c.topic}</span>}
                  </button>
                ))}
              </div>
            )}

            {matchedDms.length > 0 && (
              <div>
                <p className="mb-1 px-1 text-[11px] font-semibold uppercase text-muted-foreground">私聊</p>
                {matchedDms.map((dm) => (
                  <button
                    key={dm.roomId}
                    type="button"
                    onClick={() => {
                      onSelectDirectRoom(dm);
                      onOpenChange(false);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                  >
                    <span className="font-medium">{dm.peer.displayName}</span>
                    {dm.unreadCount > 0 && (
                      <span className="rounded-full bg-destructive px-1.5 text-[10px] text-destructive-foreground">{dm.unreadCount}</span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {matchedColleagues.length > 0 && (
              <div>
                <p className="mb-1 px-1 text-[11px] font-semibold uppercase text-muted-foreground">同事目录</p>
                {matchedColleagues.map((col) => (
                  <button
                    key={col.userId}
                    type="button"
                    onClick={() => {
                      onSelectColleague(col);
                      onOpenChange(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                  >
                    <Users className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{col.displayName}</span>
                  </button>
                ))}
              </div>
            )}

            {q.length >= 2 && (
              <div>
                <p className="mb-1 px-1 text-[11px] font-semibold uppercase text-muted-foreground">
                  消息内容匹配 {searching ? "(搜索中…)" : `(${hits.length})`}
                </p>
                {hits.map((hit) => (
                  <button
                    key={hit.messageId}
                    type="button"
                    onClick={() => {
                      onJumpToMessage(hit.roomId, hit.messageId);
                      onOpenChange(false);
                    }}
                    className="block w-full rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
                  >
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>{hit.authorDisplayName ?? hit.authorUserId} {hit.roomName ? `· #${hit.roomName}` : ""}</span>
                      <span>{new Date(hit.createdAt).toLocaleDateString()}</span>
                    </div>
                    <p className="mt-0.5 truncate text-card-foreground">{hit.text}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CreateChannelDialog({
  open,
  onOpenChange,
  onCreate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: { name: string; kind: "public_channel" | "private_channel"; topic?: string }) => Promise<void>;
}) {
  const [name, setName] = React.useState("");
  const [kind, setKind] = React.useState<"public_channel" | "private_channel">("public_channel");
  const [topic, setTopic] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate({ name: name.trim(), kind, topic: topic.trim() || undefined });
      setName("");
      setTopic("");
      onOpenChange(false);
    } catch {
      setError("创建失败：频道名称可能已存在。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Plus className="h-4 w-4" />新建频道
          </DialogTitle>
          <DialogDescription>按项目、团队或主题组织实时讨论与 3D 协作会议。</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium">频道名称</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="例如：product-design" maxLength={80} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">可见性</label>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" size="sm" variant={kind === "public_channel" ? "primary" : "outline"} onClick={() => setKind("public_channel")}>
                <Hash className="mr-1 h-3.5 w-3.5" />公开频道
              </Button>
              <Button type="button" size="sm" variant={kind === "private_channel" ? "primary" : "outline"} onClick={() => setKind("private_channel")}>
                <Lock className="mr-1 h-3.5 w-3.5" />私密频道
              </Button>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">主题描述（可选）</label>
            <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="本频道用于同步进度与设计评审" maxLength={200} />
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>取消</Button>
            <Button type="submit" size="sm" disabled={busy || !name.trim()}>创建频道</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
