"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Mail, Search, Send, UsersRound, Presentation } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { PreviewNavigationProvider } from "@/components/shell/preview-navigation";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Identity } from "@/lib/identity";
import { cn } from "@/lib/utils";

type Colleague = { id: string; name: string; status: "在线" | "离线" | "状态更新中" };
type Message = { id: string; fromMe: boolean; text: string; time: string };
type Room = { colleague: Colleague; messages: Message[]; unread: number };
type Friendship = "friend" | "incoming" | "requested";
type Friends = Partial<Record<string, Friendship>>;
export type PreviewState = "default" | "loading" | "empty" | "invalid" | "unavailable" | "forbidden" | "success";

const colleagues = [
  { id: "lin", name: "林安", status: "在线" },
  { id: "chen", name: "陈宁", status: "离线" },
  { id: "xu", name: "许舟", status: "状态更新中" },
  { id: "zhou", name: "周一诺", status: "在线" },
  { id: "zhao", name: "赵晨", status: "离线" },
] as const satisfies readonly Colleague[];

const initialRooms: Room[] = [
  {
    colleague: colleagues[0],
    messages: [
      { id: "lin-1", fromMe: true, text: "把明天评审需要确认的选项发我一下。", time: "14:12" },
      { id: "lin-2", fromMe: false, text: "好，我会把差异放到同一页。", time: "14:14" },
      { id: "lin-3", fromMe: false, text: "演示稿更新好了，方便时一起看一下？", time: "14:36" },
    ],
    unread: 1,
  },
  {
    colleague: colleagues[1],
    messages: [
      { id: "chen-1", fromMe: false, text: "我把访谈提纲放到项目里了，明天可以从这版开始。", time: "10:23" },
      { id: "chen-2", fromMe: true, text: "收到了。我先看前两节，明早再对一下会议安排。", time: "10:26" },
    ],
    unread: 0,
  },
  {
    colleague: colleagues[2],
    messages: [{ id: "xu-1", fromMe: true, text: "我们把反馈集中到周五的复盘。", time: "09:41" }],
    unread: 0,
  },
];

export const messagePreviewEntry = {
  key: "workspace-messaging",
  label: "消息",
  href: "/preview/workspace-messaging",
  icon: Mail,
  ucRefs: [],
};

function ContactAvatar({ colleague }: { colleague: Colleague }) {
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar size="lg" initials={colleague.name.slice(0, 1)} />
      {colleague.status === "在线" && (
        <span aria-hidden className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-card bg-primary" />
      )}
    </span>
  );
}

function ConversationList({
  rooms, query, selected, unread, onSearch, onOpen, friends, mobile = false,
}: {
  rooms: Room[];
  query: string;
  selected: string;
  unread: number;
  onSearch: (value: string) => void;
  onOpen: (colleague: Colleague) => void;
  friends?: Friends;
  mobile?: boolean;
}) {
  const suffix = mobile ? "-mobile" : "";
  const searching = Boolean(query.trim());
  const people: readonly Colleague[] = searching
    ? colleagues.filter((person) => person.name.includes(query.trim()))
    : rooms.map((room) => room.colleague);
  const searchId = `messaging-search${suffix}`;

  return (
    <section className="flex min-w-0 flex-col" aria-label="消息列表" data-testid={`messaging-list${suffix}`}>
      <div className="px-4 pb-3 pt-5">
        <h1 className="mb-4 text-lg font-semibold">消息</h1>
        <label className="sr-only" htmlFor={searchId}>找同事</label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input id={searchId} data-testid={searchId} className="bg-card pl-9" value={query} onChange={(event) => onSearch(event.target.value)} placeholder="找同事" />
        </div>
      </div>
      {!searching && friends && (
        <details className="mx-4 mb-3 rounded-control border border-border bg-card">
          <summary className="cursor-pointer px-3 py-2 text-sm font-medium" data-testid={`messaging-friend-requests${suffix}`}>
            好友和申请
            {Object.values(friends).includes("incoming") && <span className="ml-2 text-xs text-muted-foreground">有新申请</span>}
          </summary>
          <ul aria-label="好友和申请" className="px-2 pb-2" data-testid={`messaging-friends${suffix}`}>
            {colleagues.filter(({ id }) => friends[id]).map((person) => (
              <li key={person.id}>
                <Button type="button" variant="ghost" className="h-auto w-full justify-between gap-2 px-2 py-2"
                  data-testid={`messaging-friend-${person.id}${suffix}`} onClick={() => onOpen(person)}>
                  <span>{person.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {friends[person.id] === "friend" ? person.status : friends[person.id] === "incoming" ? "待确认" : "已申请"}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex items-center justify-between px-4 pb-2">
        <h2 className="text-xs font-medium text-muted-foreground">{searching ? "搜索结果" : "最近私聊"}</h2>
        {!searching && unread > 0 && <span className="text-xs text-muted-foreground" data-testid={`messaging-total-unread${suffix}`}>{unread} 条未读</span>}
      </div>
      {people.length === 0 && (
        <p className="px-4 py-6 text-sm text-muted-foreground" data-testid={`messaging-list-empty${suffix}`}>{searching ? "没有找到同事。" : "还没有私聊，先找一位同事。"}</p>
      )}
      <ul className="flex flex-col gap-1 px-2 pb-4">
        {people.map((person) => {
          const item = rooms.find((room) => room.colleague.id === person.id);
          const lastMessage = item?.messages.at(-1);
          const count = item?.unread ?? 0;
          return (
            <li key={person.id} className="min-w-0">
              <Button type="button" variant={selected === person.id ? "secondary" : "ghost"}
                aria-pressed={selected === person.id} className="h-auto w-full justify-start gap-3 px-2 py-2.5 text-left"
                data-testid={`messaging-colleague-${person.id}${suffix}`} onClick={() => onOpen(person)}>
                <ContactAvatar colleague={person} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate text-sm font-semibold text-foreground">{person.name}</span>
                      {!searching && <span className="shrink-0 text-xs font-normal text-muted-foreground">{person.status}</span>}
                    </span>
                    {lastMessage && <span className="text-xs font-normal text-muted-foreground">{lastMessage.time}</span>}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-normal text-muted-foreground">
                      {!searching && lastMessage ? lastMessage.text : person.status}
                    </span>
                    {count > 0 && <span aria-label={`${count} 条未读`} className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{count}</span>}
                  </span>
                </span>
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type MessagingSlots = { left?: ReactNode; content: ReactNode; unread: number };

export function ConversationPreview({ state, identity, renderShell, onEnterSpace, showFriends = false }: {
  state: PreviewState;
  identity: Identity;
  renderShell?: (slots: MessagingSlots) => ReactNode;
  onEnterSpace?: (colleagueName: string) => void;
  showFriends?: boolean;
}) {
  const startingRoom = state === "empty" ? "" : state === "success" || state === "invalid" ? "lin" : "chen";
  const [rooms, setRooms] = useState(() => state === "empty" ? [] : initialRooms.map((item) =>
    item.colleague.id === startingRoom ? { ...item, unread: 0 } : item));
  const [selected, setSelected] = useState(startingRoom);
  const [friends, setFriends] = useState<Friends>({ lin: "friend", chen: "incoming" });
  const [mobileConversation, setMobileConversation] = useState(state === "success" || state === "invalid");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(state === "invalid" ? "请输入消息内容。" : "");
  const room = rooms.find((item) => item.colleague.id === selected);
  const unavailable = state === "loading" || state === "unavailable" || state === "forbidden";
  const unread = unavailable ? 0 : rooms.reduce((sum, item) => sum + item.unread, 0);

  function openRoom(colleague: Colleague) {
    setRooms((current) => current.some((item) => item.colleague.id === colleague.id)
      ? current.map((item) => item.colleague.id === colleague.id ? { ...item, unread: 0 } : item)
      : [{ colleague, messages: [], unread: 0 }, ...current]);
    setSelected(colleague.id);
    setMobileConversation(true);
    setQuery("");
    setDraft("");
    setError("");
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!room) return;
    const text = draft.trim();
    if (!text) {
      setError("请输入消息内容。");
      return;
    }
    const message = {
      id: crypto.randomUUID(), fromMe: true, text,
      time: new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(new Date()),
    };
    setRooms((current) => current.map((item) => item.colleague.id === selected
      ? { ...item, messages: [...item.messages, message] }
      : item));
    setDraft("");
    setError("");
  }

  function setFriendship(before: Friendship | undefined, after: Friendship | undefined) {
    setFriends((current) => current[selected] === before ? { ...current, [selected]: after } : current);
  }

  const friendship = friends[selected];
  const listProps = {
    rooms, query, selected, unread, onSearch: setQuery, onOpen: openRoom, friends: showFriends ? friends : undefined,
  };

  const left = unavailable ? undefined : <ConversationList {...listProps} />;
  const content = (
        <div className="flex h-full min-h-0 flex-col" data-testid="messaging-workspace">
          {unavailable ? (
            <div className="grid flex-1 place-items-center p-6 text-sm text-muted-foreground">
              {state === "loading" && <p role="status" data-testid="messaging-loading">正在载入消息…</p>}
              {state === "unavailable" && <p role="alert" data-testid="messaging-unavailable">暂时无法连接消息服务。</p>}
              {state === "forbidden" && <p role="alert" data-testid="messaging-forbidden">你无权查看此组织的消息。</p>}
            </div>
          ) : <>
            <div className={cn("h-full overflow-y-auto md:hidden", mobileConversation && "hidden")}>
              <ConversationList {...listProps} mobile />
            </div>
            {room ? (
              <section className={cn("min-h-0 flex-1 flex-col", mobileConversation ? "flex" : "hidden md:flex")} aria-label="私聊" data-testid="messaging-conversation">
                <header className={cn("flex shrink-0 items-center gap-3 border-b border-border px-4 py-3 md:px-6", showFriends && "flex-wrap")}>
                  <Button variant="ghost" size="icon" className="md:hidden" aria-label="返回消息列表" data-testid="messaging-back" onClick={() => setMobileConversation(false)}>
                    <ArrowLeft aria-hidden className="h-4 w-4" />
                  </Button>
                  <ContactAvatar colleague={room.colleague} />
                  <div>
                    <h2 className="font-semibold">{room.colleague.name}</h2>
                    <p className="text-xs text-muted-foreground" data-testid="messaging-presence">{room.colleague.status}</p>
                  </div>
                  {showFriends && (
                    <div className="ml-auto flex flex-wrap items-center gap-1.5" aria-label="好友关系">
                      {friendship === "incoming" ? <>
                        <Button size="sm" data-testid="messaging-accept-friend" onClick={() => setFriendship("incoming", "friend")}>接受好友申请</Button>
                        <Button variant="ghost" size="sm" data-testid="messaging-decline-friend" onClick={() => setFriendship("incoming", undefined)}>拒绝</Button>
                      </> : friendship === "requested" ? <>
                        <span className="text-xs text-muted-foreground" role="status">已发送好友申请</span>
                        <Button variant="ghost" size="sm" data-testid="messaging-withdraw-friend" onClick={() => setFriendship("requested", undefined)}>撤回</Button>
                      </> : friendship === "friend" ? (
                        <span className="text-xs text-muted-foreground" data-testid="messaging-friend-status">已是好友</span>
                      ) : (
                        <Button variant="outline" size="sm" data-testid="messaging-add-friend" onClick={() => setFriendship(undefined, "requested")}>加好友</Button>
                      )}
                    </div>
                  )}
                  {onEnterSpace && (
                    <Button className={showFriends ? undefined : "ml-auto"} variant="outline" size="sm" data-testid="messaging-enter-space" onClick={() => onEnterSpace(room.colleague.name)}>
                      <Presentation aria-hidden className="h-4 w-4" />邀请进协作空间
                    </Button>
                  )}
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="消息记录" data-testid="messaging-timeline">
                  <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 md:px-6">
                    {room.messages.length === 0 && <p className="text-sm text-muted-foreground">发一条消息开始私聊。</p>}
                    {room.messages.map((message) => (
                      <div key={message.id} className={cn("flex max-w-[85%] items-start gap-2", message.fromMe && "self-end")}>
                        {!message.fromMe && <Avatar initials={room.colleague.name.slice(0, 1)} />}
                        <div className="min-w-0">
                          <p className={cn("mb-1 text-xs text-muted-foreground", message.fromMe && "text-right")}>
                            {message.fromMe ? "我" : room.colleague.name} · {message.time}
                          </p>
                          <p className={cn("whitespace-pre-wrap break-words rounded-control px-3 py-2 text-sm", message.fromMe ? "bg-accent text-accent-foreground" : "bg-muted text-foreground")}>{message.text}</p>
                          {message.fromMe && <p className="mt-1 text-right text-xs text-muted-foreground">已发送</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <form className="shrink-0 border-t border-border px-4 py-3 md:px-6" onSubmit={send}>
                  <div className="mx-auto max-w-3xl">
                    {error && <p className="mb-2 text-sm text-destructive" role="alert" data-testid="messaging-validation">{error}</p>}
                    <div className="flex gap-2">
                      <Input aria-label="消息正文" aria-invalid={Boolean(error)} data-testid="messaging-compose" value={draft}
                        onChange={(event) => { setDraft(event.target.value); setError(""); }}
                        placeholder={`给${room.colleague.name}发消息`} maxLength={4000} />
                      <Button data-testid="messaging-send" type="submit"><Send aria-hidden className="h-4 w-4" />发送</Button>
                    </div>
                  </div>
                </form>
              </section>
            ) : (
              <div className="hidden flex-1 place-content-center gap-3 text-center text-sm text-muted-foreground md:grid">
                <UsersRound aria-hidden className="mx-auto h-6 w-6" />
                <p>选一位同事开始聊天</p>
              </div>
            )}
          </>}
        </div>
  );
  if (renderShell) return renderShell({ left, content, unread });

  return (
    <PreviewNavigationProvider value={{ item: messagePreviewEntry, afterKey: "chat", unread, unreadLabel: `${unread} 条未读消息` }}>
      <AppShell identity={identity} previewRole={null} left={left}>{content}</AppShell>
    </PreviewNavigationProvider>
  );
}
