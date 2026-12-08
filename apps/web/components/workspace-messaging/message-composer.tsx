"use client";

import * as React from "react";
import { AtSign, Bold, Code, Italic, Link2, Presentation, Quote, SendHorizontal, Video, X } from "lucide-react";
import type { WorkspacePresence } from "@repo/contracts/workspace-messaging";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { MessageAttachmentCard } from "@/lib/workspace-messaging/api";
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
    case "/shrug":
      return { handled: false, transformedText: `${arg ? `${arg} ` : ""}¯\\_(ツ)_/¯` };
    default:
      return { handled: false };
  }
}

export function MessageComposer({
  placeholder,
  candidates,
  typingNames,
  disabled,
  onTyping,
  onSend,
  onSlashCommand,
}: {
  placeholder: string;
  candidates: readonly MentionCandidate[];
  typingNames: readonly string[];
  disabled?: boolean;
  onTyping: (isTyping: boolean) => void;
  onSend: (payload: { text: string; mentionedUserIds: string[]; attachments: MessageAttachmentCard[] }) => void;
  onSlashCommand: {
    onStartHuddle: (mode: "audio" | "3d") => void;
    onSetStatus: (text: string) => void;
    onToggleDnd: () => void;
    onMuteRoom: () => void;
  };
}) {
  const [text, setText] = React.useState("");
  const [mentionedIds, setMentionedIds] = React.useState<Set<string>>(() => new Set());
  const [mentionQuery, setMentionQuery] = React.useState<string | null>(null);
  const [attachments, setAttachments] = React.useState<MessageAttachmentCard[]>([]);
  const [addingLink, setAddingLink] = React.useState(false);
  const [linkTitle, setLinkTitle] = React.useState("");
  const [linkUrl, setLinkUrl] = React.useState("");
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  const typingTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;

    const slash = parseSlashCommand(trimmed, onSlashCommand);
    if (slash.handled) {
      setText("");
      setMentionQuery(null);
      onTyping(false);
      return;
    }

    const finalText = slash.transformedText ?? trimmed;
    onSend({
      text: finalText,
      mentionedUserIds: [...mentionedIds],
      attachments,
    });
    setText("");
    setMentionedIds(new Set());
    setAttachments([]);
    setMentionQuery(null);
    onTyping(false);
  };

  const handleChange = (value: string) => {
    setText(value);
    emitTyping();
    const match = value.match(/(?:^|\s)@([\p{L}\p{N}_-]*)$/u);
    setMentionQuery(match ? match[1]! : null);
  };

  return (
    <div className="shrink-0 border-t border-border bg-background px-4 pb-3 pt-2">
      {/* Mention Autocomplete Popover */}
      {mentionQuery !== null && filteredCandidates.length > 0 && (
        <div
          role="listbox"
          aria-label="选择要提及的同事"
          className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-md"
        >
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

      {/* Pending Attachments */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((att, idx) => (
            <span
              key={`${att.title}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2 py-1 text-xs"
            >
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
          <Input
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
            placeholder="卡片标题（如：评审白板 / 设计文档）"
            className="h-7 min-w-36 flex-1 text-xs"
          />
          <Input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://..."
            className="h-7 min-w-44 flex-1 text-xs"
          />
          <Button
            type="button"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              if (!linkTitle.trim()) return;
              setAttachments((prev) => [
                ...prev,
                { kind: "link", title: linkTitle.trim(), url: linkUrl.trim() || undefined },
              ]);
              setLinkTitle("");
              setLinkUrl("");
              setAddingLink(false);
            }}
          >
            添加
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAddingLink(false)}>
            取消
          </Button>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/30">
        {/* Formatting Toolbar */}
        <div className="flex items-center gap-0.5 border-b border-border/60 px-2 py-1">
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="加粗" aria-label="加粗" onClick={() => wrapSelection("**")}>
            <Bold className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="斜体" aria-label="斜体" onClick={() => wrapSelection("*")}>
            <Italic className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="行内代码" aria-label="行内代码" onClick={() => wrapSelection("`")}>
            <Code className="h-3.5 w-3.5" />
          </Button>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="引用" aria-label="引用" onClick={() => wrapSelection("> ", "")}>
            <Quote className="h-3.5 w-3.5" />
          </Button>
          <div className="mx-1 h-4 w-px bg-border" />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            title="提及同事 (@)"
            aria-label="提及同事"
            onClick={() => handleChange(`${text}${text.endsWith(" ") || !text ? "" : " "}@`)}
          >
            <AtSign className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            title="插入链接卡片"
            aria-label="插入链接卡片"
            onClick={() => setAddingLink((v) => !v)}
          >
            <Link2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            title="附加协作白板卡片"
            aria-label="附加协作白板卡片"
            onClick={() =>
              setAttachments((prev) => [
                ...prev,
                { kind: "whiteboard", title: "3D 讨论室共享白板", subtitle: "点击右侧 Huddle / 3D 空间实时协同" },
              ])
            }
          >
            <Presentation className="h-3.5 w-3.5" />
          </Button>
          <div className="flex-1" />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-2 text-xs text-primary transition-colors hover:text-primary/80"
            onClick={() => onSlashCommand.onStartHuddle("3d")}
          >
            <Video className="h-3.5 w-3.5" aria-hidden />3D 会议
          </Button>
        </div>

        <div className="flex items-end gap-2 p-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={text}
            disabled={disabled}
            onChange={(e) => handleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            data-testid="workspace-message-input"
            className={cn(
              "max-h-36 min-h-[2.5rem] flex-1 resize-none rounded-md bg-transparent px-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground",
            )}
          />
          <Button
            type="button"
            size="sm"
            disabled={disabled || !text.trim()}
            onClick={submit}
            data-testid="workspace-message-send"
            aria-label="发送消息"
            className="h-8 shrink-0 gap-1"
          >
            <SendHorizontal className="h-3.5 w-3.5" aria-hidden />发送
          </Button>
        </div>
      </div>

      {/* Typing Indicator & Slash Hint */}
      <div className="mt-1 flex min-h-4 items-center justify-between px-1 text-[11px] text-muted-foreground">
        <span aria-live="polite">
          {typingNames.length > 0 ? `${typingNames.slice(0, 3).join("、")} 正在输入…` : "Enter 发送 · Shift+Enter 换行 · 支持 /3d /huddle /status /dnd"}
        </span>
        {text.length > 8000 && <span>{text.length}/10000</span>}
      </div>
    </div>
  );
}
