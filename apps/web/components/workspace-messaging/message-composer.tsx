"use client";

import * as React from "react";
import {
  AtSign,
  Bold,
  Clock,
  Code,
  Italic,
  Link2,
  Mic,
  MicOff,
  Presentation,
  Quote,
  SendHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/provider";
import type { MessageAttachmentCard, WorkspaceMessage } from "@/lib/workspace-messaging/api";
import {
  readRoomDraft,
  writeRoomDraft,
  type AiRewriteTone,
  type SmartReplyOption,
  type WorkspaceScheduledMessage,
} from "@/lib/workspace-messaging/ai-api";
import { UserPresenceAvatar } from "./presence-badge";

export interface MentionCandidate {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  presence: WorkspacePresence;
}

export type SlashCommandResult =
  | { handled: true }
  | { handled: false; transformedText?: string };

export function parseSlashCommand(
  raw: string,
  handlers: {
    onStartHuddle: (mode: "audio" | "3d") => void;
    onSetStatus: (text: string) => void;
    onToggleDnd: () => void;
    onMuteRoom: () => void;
    onAskAi?: (prompt: string) => void;
    onSummarize?: () => void;
    onExtractActions?: () => void;
    onCreatePoll?: (question: string, options: string[]) => void;
    onRemind?: (title: string) => void;
  },
): SlashCommandResult {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return { handled: false };
  const [cmd, ...rest] = trimmed.split(/\s+/);
  const arg = rest.join(" ").trim();
  switch (cmd?.toLowerCase()) {
    case "/huddle":
      handlers.onStartHuddle("audio");
      return { handled: true };
    case "/3d":
      handlers.onStartHuddle("3d");
      return { handled: true };
    case "/status":
      if (arg) handlers.onSetStatus(arg);
      return { handled: true };
    case "/dnd":
      handlers.onToggleDnd();
      return { handled: true };
    case "/mute":
      handlers.onMuteRoom();
      return { handled: true };
    case "/ai":
      if (arg && handlers.onAskAi) {
        handlers.onAskAi(arg);
        return { handled: true };
      }
      return { handled: false };
    case "/summary":
      if (handlers.onSummarize) {
        handlers.onSummarize();
        return { handled: true };
      }
      return { handled: false };
    case "/actions":
      if (handlers.onExtractActions) {
        handlers.onExtractActions();
        return { handled: true };
      }
      return { handled: false };
    case "/poll": {
      const parts = arg.split("|").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 3 && handlers.onCreatePoll) {
        handlers.onCreatePoll(parts[0]!, parts.slice(1));
        return { handled: true };
      }
      return { handled: false };
    }
    case "/remind":
      if (arg && handlers.onRemind) {
        handlers.onRemind(arg);
        return { handled: true };
      }
      return { handled: false };
    case "/shrug":
      return { handled: false, transformedText: `${arg ? `${arg} ` : ""}¯\\_(ツ)_/¯` };
    default:
      return { handled: false };
  }
}

const TONE_OPTIONS: readonly { id: AiRewriteTone; label: string; labelEn: string }[] = [
  { id: "professional", label: "更专业", labelEn: "Professional" },
  { id: "concise", label: "更简洁", labelEn: "Concise" },
  { id: "friendly", label: "更亲和", labelEn: "Friendly" },
  { id: "bilingual", label: "中英双语", labelEn: "Bilingual" },
  { id: "bullets", label: "结构化要点", labelEn: "Bullet Points" },
];

export const MessageComposer = React.memo(function MessageComposer({
  roomId,
  placeholder,
  candidates,
  typingNames,
  aiThinking,
  smartReplies = [],
  quotedMessage,
  scheduledMessages = [],
  disabled,
  onClearQuote,
  onTyping,
  onSend,
  onScheduleSend,
  onCancelScheduled,
  onRewriteDraft,
  onEditLastOwnMessage,
  onSlashCommand,
}: {
  roomId?: string;
  placeholder: string;
  candidates: readonly MentionCandidate[];
  typingNames: readonly string[];
  aiThinking?: boolean;
  smartReplies?: readonly SmartReplyOption[];
  quotedMessage?: WorkspaceMessage | null;
  scheduledMessages?: readonly WorkspaceScheduledMessage[];
  disabled?: boolean;
  onClearQuote?: () => void;
  onTyping: (isTyping: boolean) => void;
  onSend: (payload: { text: string; mentionedUserIds: string[]; attachments: MessageAttachmentCard[] }) => void;
  onScheduleSend?: (text: string, sendAtIso: string) => Promise<void>;
  onCancelScheduled?: (scheduledId: string) => Promise<void>;
  onRewriteDraft?: (text: string, tone: AiRewriteTone) => Promise<string>;
  onEditLastOwnMessage?: () => void;
  onSlashCommand: {
    onStartHuddle: (mode: "audio" | "3d") => void;
    onSetStatus: (text: string) => void;
    onToggleDnd: () => void;
    onMuteRoom: () => void;
    onAskAi?: (prompt: string) => void;
    onSummarize?: () => void;
    onExtractActions?: () => void;
    onCreatePoll?: (question: string, options: string[]) => void;
    onRemind?: (title: string) => void;
  };
}) {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [text, setText] = React.useState(() => (roomId ? readRoomDraft(roomId) : ""));
  const [mentionedIds, setMentionedIds] = React.useState<Set<string>>(() => new Set());
  const [mentionQuery, setMentionQuery] = React.useState<string | null>(null);
  const [attachments, setAttachments] = React.useState<MessageAttachmentCard[]>([]);
  const [addingLink, setAddingLink] = React.useState(false);
  const [linkTitle, setLinkTitle] = React.useState("");
  const [linkUrl, setLinkUrl] = React.useState("");
  const [showRewrite, setShowRewrite] = React.useState(false);
  const [rewriting, setRewriting] = React.useState(false);
  const [showSchedule, setShowSchedule] = React.useState(false);
  const [dictating, setDictating] = React.useState(false);
  const recognitionRef = React.useRef<{ stop: () => void } | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const typingTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Restore saved draft when switching rooms
  React.useEffect(() => {
    setText(roomId ? readRoomDraft(roomId) : "");
    setMentionQuery(null);
    setShowRewrite(false);
    setShowSchedule(false);
  }, [roomId]);

  // Persist draft per room
  React.useEffect(() => {
    if (roomId) writeRoomDraft(roomId, text);
  }, [roomId, text]);

  const filteredCandidates = React.useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return candidates
      .filter((c) => !q || c.displayName.toLowerCase().includes(q))
      .slice(0, 6);
  }, [candidates, mentionQuery]);

  const emitTyping = React.useCallback(() => {
    onTyping(true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => onTyping(false), 2_500);
  }, [onTyping]);

  React.useEffect(() => () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    recognitionRef.current?.stop();
  }, []);

  const wrapSelection = (prefix: string, suffix = prefix) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.slice(start, end) || "文本";
    const next = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  };

  const insertMention = (candidate: MentionCandidate) => {
    const replaced = text.replace(/@[\p{L}\p{N}_-]*$/u, `@${candidate.displayName} `);
    setText(replaced);
    setMentionedIds((prev) => new Set(prev).add(candidate.userId));
    setMentionQuery(null);
    textareaRef.current?.focus();
  };

  const toggleVoiceDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setDictating(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = "zh-CN";
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results[event.results.length - 1]?.[0]?.transcript ?? "";
      if (transcript) setText((prev) => `${prev}${prev ? " " : ""}${transcript}`);
    };
    rec.onerror = () => setDictating(false);
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    setDictating(true);
    rec.start();
  };

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;

    // @AI invocation directly from composer
    if (/^@ai\s+/i.test(trimmed) && onSlashCommand.onAskAi) {
      onSlashCommand.onAskAi(trimmed.replace(/^@ai\s+/i, "").trim());
      setText("");
      if (roomId) writeRoomDraft(roomId, "");
      onTyping(false);
      return;
    }

    const slash = parseSlashCommand(trimmed, onSlashCommand);
    if (slash.handled) {
      setText("");
      if (roomId) writeRoomDraft(roomId, "");
      setMentionQuery(null);
      onTyping(false);
      return;
    }

    const quotePrefix = quotedMessage
      ? `> ${quotedMessage.authorDisplayName ?? quotedMessage.authorUserId}：${quotedMessage.text.slice(0, 100)}\n`
      : "";
    const finalText = `${quotePrefix}${slash.transformedText ?? trimmed}`;
    onSend({
      text: finalText,
      mentionedUserIds: [...mentionedIds],
      attachments,
    });
    setText("");
    if (roomId) writeRoomDraft(roomId, "");
    setMentionedIds(new Set());
    setAttachments([]);
    setMentionQuery(null);
    onClearQuote?.();
    onTyping(false);
  };

  const handleChange = (value: string) => {
    setText(value);
    emitTyping();
    const match = value.match(/(?:^|\s)@([\p{L}\p{N}_-]*)$/u);
    setMentionQuery(match ? match[1]! : null);
  };

  const scheduleAt = async (offsetMinutes: number) => {
    if (!text.trim() || !onScheduleSend) return;
    const sendAt = new Date(Date.now() + offsetMinutes * 60_000).toISOString();
    await onScheduleSend(text.trim(), sendAt);
    setText("");
    if (roomId) writeRoomDraft(roomId, "");
    setShowSchedule(false);
  };

  return (
    <div className="shrink-0 border-t border-border bg-background px-4 pb-3 pt-2">
      {/* Scheduled Messages Strip */}
      {scheduledMessages.length > 0 && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs">
          <Clock className="h-3.5 w-3.5 text-primary" aria-hidden />
          <span className="font-medium">已排期 {scheduledMessages.length} 条消息</span>
          {scheduledMessages.slice(0, 2).map((s) => (
            <span key={s.scheduledId} className="inline-flex items-center gap-1 rounded bg-background px-2 py-0.5 text-[11px]">
              <span className="max-w-36 truncate">{s.text}</span>
              <span className="text-muted-foreground">({new Date(s.sendAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})</span>
              {onCancelScheduled && (
                <button
                  type="button"
                  aria-label="取消定时发送"
                  onClick={() => void onCancelScheduled(s.scheduledId)}
                  className="text-muted-foreground transition-colors hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {/* AI Smart Reply Suggestions */}
      {smartReplies.length > 0 && !text && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5" data-testid="ai-smart-replies">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
            <Sparkles className="h-3 w-3" aria-hidden />AI 建议回复：
          </span>
          {smartReplies.map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={() => {
                if (opt.intent === "huddle") {
                  onSlashCommand.onStartHuddle("3d");
                } else {
                  setText(opt.text);
                  textareaRef.current?.focus();
                }
              }}
              className="rounded-full border border-primary/30 bg-primary/5 px-2.5 py-0.5 text-[11px] text-foreground transition-colors hover:bg-primary/15"
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Quote-Reply Banner */}
      {quotedMessage && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg border-l-2 border-primary bg-muted/50 px-3 py-1.5 text-xs">
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-foreground">引用 {quotedMessage.authorDisplayName ?? quotedMessage.authorUserId}：</span>
            <span className="ml-1 truncate text-muted-foreground">{quotedMessage.text.slice(0, 120)}</span>
          </div>
          <button type="button" aria-label="取消引用" onClick={onClearQuote} className="text-muted-foreground transition-colors hover:text-foreground">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Mention Autocomplete Popover */}
      {mentionQuery !== null && filteredCandidates.length > 0 && (
        <div role="listbox" aria-label="选择要提及的同事" className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md">
          {filteredCandidates.map((c) => (
            <button
              key={c.userId}
              type="button"
              onClick={() => insertMention(c)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted"
            >
              <UserPresenceAvatar userId={c.userId} displayName={c.displayName} avatarUrl={c.avatarUrl} presence={c.presence} size="xs" />
              <span className="font-medium text-foreground">{c.displayName}</span>
            </button>
          ))}
        </div>
      )}

      {/* AI Rewrite Popover */}
      {showRewrite && onRewriteDraft && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-primary/30 bg-popover p-2 text-xs shadow-sm">
          <span className="font-medium text-primary">{isZh ? "AI 润色：" : "AI Rewrite:"}</span>
          {TONE_OPTIONS.map((opt) => (
            <Button
              key={opt.id}
              type="button"
              size="sm"
              variant="outline"
              disabled={rewriting || !text.trim()}
              className="h-6 px-2 text-[11px]"
              onClick={() => {
                setRewriting(true);
                void onRewriteDraft(text, opt.id)
                  .then((next) => {
                    setText(next);
                    setShowRewrite(false);
                  })
                  .finally(() => setRewriting(false));
              }}
            >
              {isZh ? opt.label : opt.labelEn}
            </Button>
          ))}
        </div>
      )}

      {/* Schedule Popover */}
      {showSchedule && onScheduleSend && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-popover p-2 text-xs shadow-sm">
          <span className="font-medium">{isZh ? "定时发送：" : "Schedule:"}</span>
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={!text.trim()} onClick={() => void scheduleAt(30)}>
            {isZh ? "30 分钟后" : "In 30m"}
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={!text.trim()} onClick={() => void scheduleAt(60)}>
            {isZh ? "1 小时后" : "In 1h"}
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-[11px]" disabled={!text.trim()} onClick={() => void scheduleAt(60 * 12)}>
            {isZh ? "明天上午" : "Tomorrow AM"}
          </Button>
        </div>
      )}

      {/* Pending Attachments */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((att, idx) => (
            <span key={`${att.title}-${idx}`} className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-1 text-xs">
              <span>{att.title}</span>
              <button
                type="button"
                aria-label="移除附件"
                onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                className="text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {addingLink && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-2">
          <Input value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="卡片标题" className="h-7 min-w-36 flex-1 text-xs" />
          <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." className="h-7 min-w-44 flex-1 text-xs" />
          <Button
            type="button"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              if (!linkTitle.trim()) return;
              setAttachments((prev) => [...prev, { kind: "link", title: linkTitle.trim(), url: linkUrl.trim() || undefined }]);
              setLinkTitle("");
              setLinkUrl("");
              setAddingLink(false);
            }}
          >
            添加
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAddingLink(false)}>取消</Button>
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card shadow-xs transition-all focus-within:border-primary/45 focus-within:shadow-sm">
        <div className="px-3.5 pb-1 pt-2.5">
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            disabled={disabled}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowUp" && !text && onEditLastOwnMessage) {
                e.preventDefault();
                onEditLastOwnMessage();
                return;
              }
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            data-testid="workspace-message-input"
            className="max-h-40 min-h-[2.75rem] w-full resize-none rounded-lg bg-transparent text-sm leading-relaxed text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/25 placeholder:text-muted-foreground/75"
          />
        </div>

        {/* Sleek Single-Row Action Bar */}
        <div className="flex flex-wrap items-center gap-0.5 border-t border-border/50 px-2.5 py-1.5">
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="加粗" aria-label="加粗" onClick={() => wrapSelection("*".repeat(2))}>
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="斜体" aria-label="斜体" onClick={() => wrapSelection("*")}>
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="行内代码" aria-label="行内代码" onClick={() => wrapSelection("`")}>
            <Code className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="引用" aria-label="引用" onClick={() => wrapSelection("> ", "")}>
            <Quote className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-3.5 w-px bg-border/80" />
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="提及同事或数字专家 (@)" aria-label="提及同事" onClick={() => handleChange(`${text}${text.endsWith(" ") || !text ? "" : " "}@`)}>
            <AtSign className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground" title="插入链接卡片" aria-label="插入链接卡片" onClick={() => setAddingLink((v) => !v)}>
            <Link2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground"
            title="附加协作白板卡片"
            aria-label="附加协作白板卡片"
            onClick={() =>
              setAttachments((prev) => [...prev, { kind: "whiteboard", title: "协作白板", subtitle: "点击顶部白板模式实时协同" }])
            }
          >
            <Presentation className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant={dictating ? "primary" : "ghost"}
            className="h-7 w-7 text-muted-foreground transition-colors hover:text-foreground"
            title="语音听写转文字"
            aria-label="语音听写转文字"
            onClick={toggleVoiceDictation}
          >
            {dictating ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </Button>
          {onRewriteDraft && (
            <Button
              type="button"
              size="sm"
              variant={showRewrite ? "secondary" : "ghost"}
              className="h-7 gap-1 rounded-lg px-2 text-xs text-primary transition-colors hover:bg-primary/10 hover:text-primary/80"
              onClick={() => setShowRewrite((v) => !v)}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />AI 润色
            </Button>
          )}
          <div className="flex-1" />
          {onScheduleSend && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-7 w-7 shrink-0 text-muted-foreground transition-colors duration-fast ease-base hover:text-card-foreground"
              disabled={disabled || !text.trim()}
              title="定时发送"
              aria-label="定时发送"
              onClick={() => setShowSchedule((v) => !v)}
            >
              <Clock className="h-3.5 w-3.5" />
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="primary"
            disabled={disabled || !text.trim()}
            onClick={submit}
            data-testid="workspace-message-send"
            aria-label="发送消息"
            className="h-7 shrink-0 gap-1 rounded-lg px-3 text-xs"
          >
            <SendHorizontal className="h-3.5 w-3.5" aria-hidden />发送
          </Button>
        </div>
      </div>

      {/* Typing & AI Thinking Indicator */}
      <div className="mt-1 flex min-h-4 items-center justify-between px-1 text-[11px] text-muted-foreground">
        <span aria-live="polite" className="inline-flex items-center gap-1.5">
          {(aiThinking || typingNames.length > 0) && (
            <span aria-hidden="true" className="inline-flex items-center gap-0.5">
              <span className="h-1 w-1 rounded-full bg-brand animate-wsx-typing-dot motion-reduce:animate-none" />
              <span className="h-1 w-1 rounded-full bg-brand-warm animate-wsx-typing-dot [animation-delay:160ms] motion-reduce:animate-none" />
              <span className="h-1 w-1 rounded-full bg-brand animate-wsx-typing-dot [animation-delay:320ms] motion-reduce:animate-none" />
            </span>
          )}
          {aiThinking
            ? "✨ WorkspaceX AI 正在分析上下文并生成回复…"
            : typingNames.length > 0
              ? `${typingNames.slice(0, 3).join("、")} 正在输入…`
              : "支持 @AI 提问 · /summary /actions /poll /3d · 空输入框按 ↑ 编辑上一条"}
        </span>
        {text.length > 8000 && <span>{text.length}/10000</span>}
      </div>
    </div>
  );
});
