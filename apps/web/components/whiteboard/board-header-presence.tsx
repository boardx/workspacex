"use client";

import { Check, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WhiteboardConnectionState } from "@/lib/whiteboard-provider";
import { BoardToolPopover } from "./board-tool-popover";

type Peer = WhiteboardConnectionState["peers"][number];

export interface BoardHeaderPresenceProps {
  peers: readonly Peer[];
  currentActorId?: string;
  followingActorId?: string | null;
  onToggleFollow: (actorId: string) => void;
}

function Avatar({ member }: { member: Peer }) {
  return <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full border-2 border-background bg-cover text-11 font-semibold text-white"
    style={{ backgroundColor: member.contributorColor, backgroundImage: member.avatarUrl ? `url(${member.avatarUrl})` : undefined }}>
    {member.avatarUrl ? null : member.principalKind === "agent" ? "AI" : member.displayName.slice(0, 1).toUpperCase()}
  </span>;
}

export function BoardHeaderPresence({ compact, peers, currentActorId, followingActorId, onToggleFollow }: BoardHeaderPresenceProps & { compact: boolean }) {
  // Presence messages list live connections. Multiple tabs may represent the same member.
  const byActor = new Map<string, Peer>();
  for (const peer of peers) {
    if (!byActor.has(peer.actorId)) byActor.set(peer.actorId, peer);
  }
  const members = [...byActor.values()];
  const onlineLabel = `在线成员 ${members.length}`;
  const actionLabel = (member: Peer) =>
    `${member.actorId === followingActorId ? "停止跟随" : "跟随"}${member.displayName}（${member.principalKind === "agent" ? "AI Agent" : "成员"}）`;
  const cannotFollow = (member: Peer) => member.actorId === currentActorId || !member.viewport;

  if (!compact && members.length > 0 && members.length <= 4) {
    return <div role="group" aria-label={onlineLabel} className="flex shrink-0 items-center -space-x-2">
      {members.map(member => <button type="button" key={member.actorId} aria-label={actionLabel(member)}
        aria-pressed={member.actorId === followingActorId} disabled={cannotFollow(member)}
        title={member.presenting ? `${member.displayName} · 正在演示` : member.displayName} onClick={() => onToggleFollow(member.actorId)}
        className="shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-ring">
        <Avatar member={member} />
      </button>)}
    </div>;
  }

  return <BoardToolPopover label="在线成员" showChevron={false} placement="left"
    trigger={<Button data-testid="board-presence-open" type="button" variant="ghost"
      className="min-h-11 min-w-11 gap-1 rounded-xl px-1.5 tabular-nums"
      title={onlineLabel} aria-label={onlineLabel}>
      <UserRound aria-hidden className="size-4 shrink-0" />
      <span>{members.length}</span>
    </Button>}>
    <section aria-label="在线成员">
      {members.length ? <ul className="space-y-1">
        {members.map(member => <li key={member.actorId}>
          <Button type="button" variant="ghost" className="w-full justify-start gap-2 px-2"
            disabled={cannotFollow(member)} aria-label={actionLabel(member)}
            aria-pressed={member.actorId === followingActorId} onClick={() => onToggleFollow(member.actorId)}>
            <Avatar member={member} />
            <span className="min-w-0 flex-1 truncate text-left">{member.displayName}</span>
            {member.actorId === currentActorId && <span className="text-11 text-muted-foreground">你</span>}
            {member.presenting && <span className="text-11 text-muted-foreground">演示中</span>}
            {member.actorId === followingActorId && <Check aria-hidden className="size-4 shrink-0" />}
          </Button>
        </li>)}
      </ul> : <p className="px-2 text-13 text-muted-foreground">暂无在线成员</p>}
    </section>
  </BoardToolPopover>;
}
