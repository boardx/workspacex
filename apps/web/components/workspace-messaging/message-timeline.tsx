"use client";

import * as React from "react";
import {
  ArrowDown,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Languages,
  ListTodo,
  MessageSquareText,
  Pencil,
  Pin,
  Presentation,
  Quote,
  RotateCcw,
  SmilePlus,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/provider";
import type { WorkspaceMessage } from "@/lib/workspace-messaging/api";
import {
  isDigitalExpertUser,
  type DigitalExpertProfile,
} from "@/lib/workspace-messaging/digital-experts";
import { UserPresenceAvatar } from "./presence-badge";

export interface OutboxMessage {
  clientMessageId: string;
  roomId: string;
  text: string;
  createdAt: string;
  failed?: boolean;
}

const QUICK_EMOJIS = ["👍", "❤️", "🎉", "🚀", "👀", "😄"] as const;

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDayLabel(iso: string, isZh = true): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, today)) return isZh ? "今天" : "Today";
  if (sameDay(date, yesterday)) return isZh ? "昨天" : "Yesterday";
  return date.toLocaleDateString(isZh ? "zh-CN" : "en-US", { year: "numeric", month: "short", day: "numeric" });
}

/**
 * Safe inline Markdown renderer (bold, italic, inline code, @mentions, safe http/https links).
 * Never uses dangerouslySetInnerHTML to prevent XSS.
 */
function renderSafeRichText(text: string): React.ReactNode {
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const isQuote = line.startsWith("> ");
    const content = isQuote ? line.slice(2) : line;
    const tokens = content.split(/(`[^`]+`|\*{2}[^*]+\*{2}|\*[^*]+\*|https?:\/\/[^\s]+|@[\p{L}\p{N}_-]+)/gu);
    const boldMarker = "*".repeat(2);
    const rendered = tokens.map((tok, i) => {
      if (!tok) return null;
      if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
        return (
          <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[12px] text-card-foreground">
            {tok.slice(1, -1)}
          </code>
        );
      }
      if (tok.startsWith(boldMarker) && tok.endsWith(boldMarker) && tok.length > 4) {
        return <strong key={i} className="font-semibold">{tok.slice(2, -2)}</strong>;
      }
      if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
        return <em key={i}>{tok.slice(1, -1)}</em>;
      }
      if (/^https?:\/\//i.test(tok)) {
        return (
          <a
            key={i}
            href={tok}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:decoration-primary"
          >
            {tok}
          </a>
        );
      }
      if (tok.startsWith("@") && tok.length > 1) {
        return (
          <span key={i} className="rounded bg-primary/10 px-1 py-0.5 font-medium text-primary">
            {tok}
          </span>
        );
      }
      return <React.Fragment key={i}>{tok}</React.Fragment>;
    });

    if (isQuote) {
      return (
        <blockquote key={lineIdx} className="my-1 border-l-2 border-primary/50 pl-2.5 text-muted-foreground">
          {rendered}
        </blockquote>
      );
    }
    return (
      <React.Fragment key={lineIdx}>
        {rendered}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export const MessageTimeline = React.memo(function MessageTimeline({
  messages,
  outbox = [],
  selfUserId,
  presenceFor,
  hasMore,
  loadingMore,
  onLoadMore,
  onOpenThread,
  onToggleReaction,
  onEditMessage,
  onDeleteMessage,
  onPinMessage,
  onToggleSave,
  onRetryOutbox,
  onSelectAuthor,
  onQuoteMessage,
  onTranslateMessage,
  onConvertToAction,
  highlightedMessageId,
  externalEditMessageId,
  activeExpert = null,
  aiThinking = false,
  onSelectStarterPrompt,
}: {
  messages: readonly WorkspaceMessage[];
  outbox?: readonly OutboxMessage[];
  selfUserId: string;
  presenceFor: (userId: string) => WorkspacePresence;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onOpenThread: (message: WorkspaceMessage) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onEditMessage: (messageId: string, nextText: string) => Promise<void>;
  onDeleteMessage: (messageId: string) => void;
  onPinMessage: (messageId: string, pinned: boolean) => void;
  onToggleSave: (messageId: string, saved: boolean) => void;
  onRetryOutbox?: (item: OutboxMessage) => void;
  onSelectAuthor?: (userId: string, displayName: string) => void;
  onQuoteMessage?: (message: WorkspaceMessage) => void;
  onTranslateMessage?: (text: string) => Promise<string>;
  onConvertToAction?: (message: WorkspaceMessage) => void;
  highlightedMessageId?: string | null;
  externalEditMessageId?: string | null;
  activeExpert?: DigitalExpertProfile | null;
  aiThinking?: boolean;
  onSelectStarterPrompt?: (prompt: string) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const scrollerRef = React.useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = React.useState(true);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editDraft, setEditDraft] = React.useState("");
  const [emojiPickerFor, setEmojiPickerFor] = React.useState<string | null>(null);
  const [translations, setTranslations] = React.useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!externalEditMessageId) return;
    const target = messages.find((m) => m.messageId === externalEditMessageId);
    if (target && !target.deletedAt) {
      setEditingId(target.messageId);
      setEditDraft(target.text);
    }
  }, [externalEditMessageId, messages]);

  const scrollToBottom = React.useCallback((smooth = false) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  React.useEffect(() => {
    if (atBottom) scrollToBottom(false);
  }, [messages.length, outbox.length, atBottom, scrollToBottom]);

  const handleScroll = React.useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAtBottom(distance < 80);
  }, []);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label={isZh ? "消息时间线" : "Message timeline"}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
      >
        {hasMore && (
          <div className="mb-4 flex justify-center">
            <Button type="button" size="sm" variant="outline" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? (isZh ? "正在加载历史消息…" : "Loading history…") : (isZh ? "加载更早的消息" : "Load earlier messages")}
            </Button>
          </div>
        )}

        {messages.length === 0 && outbox.length === 0 ? (
          activeExpert ? (
            <div className="mx-auto flex h-full min-h-64 max-w-xl flex-col items-center justify-center px-4 text-center" data-testid="digital-expert-welcome">
              <UserPresenceAvatar
                userId={activeExpert.userId}
                displayName={activeExpert.displayName}
                presence="online"
                size="lg"
              />
              <div className="mt-3 flex items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-card-foreground">{activeExpert.displayName}</h3>
                <span className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  <Sparkles className="h-3 w-3" aria-hidden />{activeExpert.badgeLabel}
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-muted-foreground">{activeExpert.roleTitle}</p>
              <p className="mt-1 text-xs text-muted-foreground/80">{activeExpert.specialty}</p>
              {onSelectStarterPrompt && activeExpert.starterPrompts.length > 0 && (
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {activeExpert.starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => onSelectStarterPrompt(prompt)}
                      className="rounded-xl border border-border bg-card px-3 py-2 text-left text-xs text-card-foreground shadow-xs transition-all hover:border-primary/40 hover:bg-primary/[0.04]"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-full min-h-48 flex-col items-center justify-center text-center text-muted-foreground">
              <MessageSquareText className="mb-2 h-8 w-8 opacity-40" aria-hidden />
              <p className="text-sm font-medium text-card-foreground">还没有消息</p>
              <p className="mt-1 text-xs">发送第一条消息，或输入 /3d 发起协作空间。</p>
            </div>
          )
        ) : null}

        <div className="space-y-0.5">
          {messages.map((msg, idx) => {
            const prev = idx > 0 ? messages[idx - 1] : null;
            const dayChanged = !prev || formatDayLabel(prev.createdAt) !== formatDayLabel(msg.createdAt);
            const grouped =
              !dayChanged &&
              prev &&
              prev.authorUserId === msg.authorUserId &&
              Date.parse(msg.createdAt) - Date.parse(prev.createdAt) < 5 * 60_000;
            const isOwn = msg.authorUserId === selfUserId;
            const isDeleted = Boolean(msg.deletedAt);
            const isEditing = editingId === msg.messageId;
            const authorName = msg.authorDisplayName || msg.authorUserId;
            const isExpertMsg = isDigitalExpertUser(msg.authorUserId, authorName);

            return (
              <React.Fragment key={msg.messageId}>
                {dayChanged && (
                  <div className="my-4 flex items-center gap-3">
                    <div className="h-px flex-1 bg-border/70" />
                    <span className="rounded-full border border-border/80 bg-background px-3 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {formatDayLabel(msg.createdAt)}
                    </span>
                    <div className="h-px flex-1 bg-border/70" />
                  </div>
                )}

                <article
                  data-testid={`workspace-message-${msg.messageId}`}
                  data-sender-kind={isExpertMsg ? "digital-expert" : "human"}
                  className={cn(
                    "group relative flex gap-3 rounded-container px-3 py-2 transition-colors duration-fast ease-base animate-wsx-msg-enter motion-reduce:animate-none",
                    grouped ? "mt-0.5 py-1" : "mt-3",
                    isExpertMsg
                      ? "border border-primary/15 bg-primary/[0.03] hover:bg-primary/[0.06]"
                      : "hover:bg-muted/45",
                    msg.pinnedAt && "bg-warning/10 ring-1 ring-warning/30",
                    highlightedMessageId === msg.messageId && "bg-primary/10 ring-1 ring-primary/40",
                  )}
                >
                  <div className="w-8 shrink-0 pt-0.5">
                    {!grouped ? (
                      <button
                        type="button"
                        onClick={() => onSelectAuthor?.(msg.authorUserId, authorName)}
                        className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title={`查看 ${authorName} 资料`}
                      >
                        <UserPresenceAvatar
                          userId={msg.authorUserId}
                          displayName={authorName}
                          avatarUrl={msg.authorAvatarUrl}
                          presence={presenceFor(msg.authorUserId)}
                          size="md"
                        />
                      </button>
                    ) : (
                      <span className="hidden text-[10px] text-muted-foreground transition-opacity group-hover:inline">
                        {formatTime(msg.createdAt)}
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {!grouped && (
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectAuthor?.(msg.authorUserId, authorName)}
                          className="text-[13px] font-semibold text-card-foreground transition-colors hover:underline"
                        >
                          {authorName}
                        </button>
                        {isExpertMsg ? (
                          <span
                            data-testid="message-digital-expert-badge"
                            className="inline-flex items-center gap-0.5 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
                          >
                            <Sparkles className="h-2.5 w-2.5" aria-hidden />数字专家
                          </span>
                        ) : (
                          <span
                            data-testid="message-human-badge"
                            className="inline-flex items-center rounded-full border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                          >
                            {isOwn ? "我" : "员工"}
                          </span>
                        )}
                        <time className="text-[11px] text-muted-foreground/80" dateTime={msg.createdAt}>
                          {formatTime(msg.createdAt)}
                        </time>
                        {msg.pinnedAt && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-warning">
                            <Pin className="h-3 w-3" aria-hidden />已置顶
                          </span>
                        )}
                      </div>
                    )}

                    {isEditing ? (
                      <form
                        className="mt-1 flex items-center gap-1.5"
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = editDraft.trim();
                          if (!trimmed) return;
                          void onEditMessage(msg.messageId, trimmed).then(() => setEditingId(null));
                        }}
                      >
                        <Input
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          className="h-8 flex-1 text-sm"
                          autoFocus
                        />
                        <Button type="submit" size="sm" className="h-8 text-xs">保存</Button>
                        <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setEditingId(null)}>取消</Button>
                      </form>
                    ) : (
                      <div className={cn("break-words text-sm leading-relaxed", isDeleted && "italic text-muted-foreground")}>
                        {renderSafeRichText(msg.text)}
                        {msg.editedAt && !isDeleted && (
                          <span className="ml-1.5 text-[11px] text-muted-foreground">(已编辑)</span>
                        )}
                        {translations[msg.messageId] && (
                          <p className="mt-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                            {translations[msg.messageId]}
                          </p>
                        )}
                      </div>
                    )}

                    {msg.attachments && msg.attachments.length > 0 && !isDeleted && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {msg.attachments.map((att, aIdx) => (
                          <div
                            key={`${att.title}-${aIdx}`}
                            className="flex max-w-sm items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-xs"
                          >
                            {att.kind === "whiteboard" ? (
                              <Presentation className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                            ) : (
                              <ExternalLink className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-medium text-card-foreground">{att.title}</div>
                              {att.subtitle && <div className="truncate text-[11px] text-muted-foreground">{att.subtitle}</div>}
                            </div>
                            {att.url && /^https?:\/\//i.test(att.url) && (
                              <a
                                href={att.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 text-primary transition-colors hover:underline"
                              >
                                打开
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.reactions && msg.reactions.length > 0 && !isDeleted && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {msg.reactions.map((r) => {
                          const reacted = r.userIds.includes(selfUserId);
                          return (
                            <button
                              key={r.emoji}
                              type="button"
                              onClick={() => onToggleReaction(msg.messageId, r.emoji)}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors",
                                reacted
                                  ? "border-primary/50 bg-primary/10 font-medium text-primary"
                                  : "border-border bg-background text-muted-foreground hover:bg-muted",
                              )}
                            >
                              <span>{r.emoji}</span>
                              <span>{r.count}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {(msg.replyCount ?? 0) > 0 && !isDeleted && (
                      <button
                        type="button"
                        onClick={() => onOpenThread(msg)}
                        className="mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" aria-hidden />
                        <span>{msg.replyCount} 条话题回复</span>
                      </button>
                    )}
                  </div>

                  {/* Hover Action Bar */}
                  {!isDeleted && !isEditing && (
                    <div className="invisible absolute -top-3 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 shadow-sm transition-all group-hover:visible">
                      <button
                        type="button"
                        aria-label="添加表情回应"
                        title="表情回应"
                        onClick={() => setEmojiPickerFor((cur) => (cur === msg.messageId ? null : msg.messageId))}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                      >
                        <SmilePlus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="在话题中回复"
                        title="话题回复"
                        onClick={() => onOpenThread(msg)}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" />
                      </button>
                      {onQuoteMessage && (
                        <button
                          type="button"
                          aria-label="引用回复"
                          title="引用回复"
                          onClick={() => onQuoteMessage(msg)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                        >
                          <Quote className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onTranslateMessage && (
                        <button
                          type="button"
                          aria-label="AI 翻译"
                          title="AI 翻译"
                          onClick={() => {
                            if (translations[msg.messageId]) {
                              setTranslations((prev) => {
                                const next = { ...prev };
                                delete next[msg.messageId];
                                return next;
                              });
                              return;
                            }
                            void onTranslateMessage(msg.text).then((tr) =>
                              setTranslations((prev) => ({ ...prev, [msg.messageId]: tr })),
                            );
                          }}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                        >
                          <Languages className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onConvertToAction && (
                        <button
                          type="button"
                          aria-label="转为待办"
                          title="转为待办"
                          onClick={() => onConvertToAction(msg)}
                          className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                        >
                          <ListTodo className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="复制文本"
                        title="复制文本"
                        onClick={() => {
                          void navigator.clipboard?.writeText(msg.text).catch(() => {});
                          setCopiedId(msg.messageId);
                          setTimeout(() => setCopiedId((cur) => (cur === msg.messageId ? null : cur)), 1500);
                        }}
                        className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                      >
                        {copiedId === msg.messageId ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        aria-label={msg.saved ? "取消收藏" : "收藏消息"}
                        title={msg.saved ? "取消收藏" : "收藏"}
                        onClick={() => onToggleSave(msg.messageId, !msg.saved)}
                        className={cn(
                          "rounded p-1 transition-colors hover:bg-muted",
                          msg.saved ? "text-warning" : "text-muted-foreground hover:text-card-foreground",
                        )}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={msg.pinnedAt ? "取消置顶" : "置顶消息"}
                        title={msg.pinnedAt ? "取消置顶" : "置顶"}
                        onClick={() => onPinMessage(msg.messageId, !msg.pinnedAt)}
                        className={cn(
                          "rounded p-1 transition-colors hover:bg-muted",
                          msg.pinnedAt ? "text-warning" : "text-muted-foreground hover:text-card-foreground",
                        )}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                      {isOwn && (
                        <>
                          <button
                            type="button"
                            aria-label="编辑消息"
                            title="编辑"
                            onClick={() => {
                              setEditingId(msg.messageId);
                              setEditDraft(msg.text);
                            }}
                            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-card-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="撤回消息"
                            title="撤回"
                            onClick={() => onDeleteMessage(msg.messageId)}
                            className="rounded p-1 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  {emojiPickerFor === msg.messageId && (
                    <div className="absolute right-2 top-5 z-20 flex items-center gap-1 rounded-full border border-border bg-popover px-2 py-1 shadow-md">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            onToggleReaction(msg.messageId, em);
                            setEmojiPickerFor(null);
                          }}
                          className="rounded-full p-1 text-sm transition-transform hover:scale-125 hover:bg-muted"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              </React.Fragment>
            );
          })}

          {aiThinking && (
            <div
              role="status"
              data-testid="workspace-ai-thinking-bubble"
              className="mt-3 flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/[0.04] px-3 py-2.5"
            >
              <UserPresenceAvatar
                userId={activeExpert?.userId ?? "local-ai-strategist"}
                displayName={activeExpert?.displayName ?? "AI 数字专家"}
                presence="online"
                size="md"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-card-foreground">
                    {activeExpert?.displayName ?? "WorkspaceX AI"}
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    <Sparkles className="h-2.5 w-2.5" aria-hidden />数字专家
                  </span>
                </div>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="inline-flex gap-1" aria-hidden>
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.2s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary [animation-delay:-0.1s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" />
                  </span>
                  <span>正在思考并组织专业回复…</span>
                </p>
              </div>
            </div>
          )}

          {outbox.map((item) => (
            <div
              key={item.clientMessageId}
              className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-sm opacity-80"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate">{item.text}</p>
                <p className="text-[11px] text-muted-foreground">
                  {item.failed ? "发送失败（已保存在离线队列）" : "正在发送…"}
                </p>
              </div>
              {item.failed && onRetryOutbox && (
                <Button type="button" size="sm" variant="outline" onClick={() => onRetryOutbox(item)}>
                  <RotateCcw className="mr-1 h-3 w-3" />重试
                </Button>
              )}
            </div>
          ))}
        </div>
      </div>

      {!atBottom && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-3 right-4 z-10 rounded-full shadow-md"
        >
          <ArrowDown className="mr-1 h-3.5 w-3.5" />回到底部
        </Button>
      )}
    </div>
  );
});
