"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { research as C } from "@repo/contracts";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import { researchReferenceUrl } from "@/lib/research-report-document";
import { Check, ChevronDown, Copy, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { GuidedResearchRuntime as Runtime } from "@/lib/guided-research-api";
import type { MessageKey } from "@/lib/i18n/messages";

const prompts: Record<Runtime["currentNode"], MessageKey[]> = {
  brief: ["research.prompt.brief.0", "research.prompt.brief.1"],
  directions: ["research.prompt.directions.0", "research.prompt.directions.1"],
  outline: ["research.prompt.outline.0", "research.prompt.outline.1"],
  research: ["research.prompt.research.0", "research.prompt.research.1", "research.prompt.research.2"],
  report: ["research.prompt.report.0", "research.prompt.report.1"],
};
const placeholders: Record<Runtime["currentNode"], MessageKey> = {
  brief: "research.conversation.placeholder.brief",
  directions: "research.conversation.placeholder.directions",
  outline: "research.conversation.placeholder.outline",
  research: "research.conversation.placeholder.research",
  report: "research.conversation.placeholder.report",
};
const actions: Record<string, MessageKey> = {
  save: "research.assistant.apply",
  generate: "research.conversation.action.generate",
  start: "research.conversation.action.start",
  retry: "research.conversation.action.retry",
  confirm: "research.conversation.action.confirm",
  complete: "research.conversation.action.complete",
};

const ResearchReply = React.memo(function ResearchReply({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = React.useState<"copied" | "failed" | null>(null);
  React.useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 3000);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("copied");
    } catch { setCopied("failed"); }
  }
  const label = t("research.conversation.copyReply");
  return <div className="min-w-0 break-words px-2 leading-7 [overflow-wrap:anywhere]" aria-label={t("research.assistant.name")}>
    <div className="research-reply">
      <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]} components={{
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ href, children }) => href && researchReferenceUrl(href)
          ? <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">{children}</a>
          : <span>{children}</span>,
        table: ({ children }) => <div className="overflow-x-auto rounded-xl border" tabIndex={0}>
          <table className="w-full text-left text-sm leading-6">{children}</table>
        </div>,
        pre: ({ children }) => <pre tabIndex={0} className="overflow-x-auto rounded-xl bg-muted p-3 text-sm">{children}</pre>,
      }}>{text}</ReactMarkdown>
    </div>
    <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
      <button type="button" title={label} aria-label={label} onClick={copy}
        className="grid size-10 shrink-0 place-items-center rounded-full transition-colors hover:bg-muted focus-visible:outline-ring">
        {copied === "copied" ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
      </button>
      {copied && <span role="status">{t(copied === "copied" ? "research.history.copied" : "research.history.failed")}</span>}
    </div>
  </div>;
});

function CompactMessage({ item }: { item: Runtime["messages"][number] }) {
  const { t } = useI18n();
  if (item.role !== "user") return <ResearchReply text={item.text} />;
  return <p aria-label={t("research.conversation.you")} className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-3xl bg-muted px-5 py-3 text-sm leading-6 [overflow-wrap:anywhere]">{item.text}</p>;
}

function EarlierQuestions({ items }: { items: Runtime["messages"] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const id = React.useId();
  return <div>
    <button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(open => !open)}
      className="ml-auto flex items-center gap-1 p-2 text-12 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {expanded ? t("research.conversation.hideEarlier") : t("research.conversation.showEarlier", { count: items.length })}
      <ChevronDown aria-hidden className={expanded ? "size-4 rotate-180" : "size-4"} />
    </button>
    <div id={id} hidden={!expanded} className="space-y-3">
      {expanded && items.map(item => <CompactMessage key={item.id} item={item} />)}
    </div>
  </div>;
}

export function GuidedResearchConversation({ node, messages, message, onMessageChange, busy, processing, synchronizing, onSend, proposal, proposalEdited, onApply, preview, pendingText, failed, finishedReport = false, compact = false, embedded = false }: {
  pendingText?: string;
  failed?: boolean;
  finishedReport?: boolean;
  compact?: boolean;
  embedded?: boolean;
  node: Runtime["currentNode"]; messages: Runtime["messages"]; message: string; onMessageChange: (value: string) => void;
  busy: boolean; processing: boolean; synchronizing?: boolean; onSend: (value: string) => void; proposal: Runtime["proposal"]; proposalEdited: boolean; onApply: () => void; preview: React.ReactNode;
}) {
  const { t } = useI18n();
  const messagesArea = React.useRef<HTMLDivElement>(null);
  const followLatest = React.useRef(true);
  const latestText = messages.at(-1)?.text;
  const composing = React.useRef(false);
  React.useLayoutEffect(() => {
    const area = messagesArea.current;
    if (area && followLatest.current) area.scrollTop = area.scrollHeight;
  }, [messages.length, latestText, proposal?.id, processing]);
  const composer = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const field = composer.current;
    if (!field || !compact) return;
    const resize = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      field.style.removeProperty("height");
    };
  }, [compact, message]);
  const positionedCaret = React.useRef(false);
  const returnToComposer = React.useRef(false);
  React.useEffect(() => {
    if (busy || !returnToComposer.current) return;
    returnToComposer.current = false;
    if (document.activeElement === document.body) composer.current?.focus();
  }, [busy]);
  const messageLimit = C.GuidedResearchMessageInput.maxLength!;
  const tooLong = message.trim().length > messageLimit;
  const limitId = React.useId();
  function insertPrompt(prompt: string) {
    const field = composer.current;
    if (field && (field.selectionStart !== field.selectionEnd || (positionedCaret.current && field.selectionStart < message.length))) {
      const start = field.selectionStart;
      onMessageChange(message.slice(0, start) + prompt + message.slice(field.selectionEnd));
      field.focus();
      requestAnimationFrame(() => field.setSelectionRange(start + prompt.length, start + prompt.length));
      return;
    }
    onMessageChange(message.trim() ? `${message}\n${prompt}` : prompt);
    composer.current?.focus();
  }
  const last = messages.at(-1);
  const suggestions: MessageKey[] = finishedReport
    ? ["research.canvas.keyPoints", "research.canvas.gaps", "research.canvas.shorten"]
    : prompts[node];

  function send() {
    if (busy || tooLong || !message.trim()) return;
    followLatest.current = true;
    returnToComposer.current = true;
    onSend(message);
  }
  return <section className={embedded ? "flex h-full min-h-0 flex-col" : "flex h-full min-h-0 flex-col rounded-xl border border-border bg-card p-5 shadow-sm"} data-testid="research-skill-assistant">
    {!embedded && <h2 className="font-semibold">{t("research.assistant.name")}</h2>}
    <p className="mt-2 text-12 text-muted-foreground">{t(finishedReport ? "research.canvas.askHint" : "research.conversation.hint")}</p>
    <div ref={messagesArea} role="log" aria-label={t("research.assistant.name")} aria-relevant="additions" onScroll={event => {
      const area = event.currentTarget;
      followLatest.current = area.scrollHeight - area.clientHeight - area.scrollTop <= 8;
    }} className="my-4 min-h-32 min-w-0 flex-1 space-y-3 overflow-y-auto break-words" data-testid="research-skill-messages">
      {!compact && !messages.length && <div className="rounded-md bg-muted p-3 text-12"><p className="font-medium">{t("research.conversation.welcome")}</p><p className="mt-2">{t("research.conversation.welcomeDescription")}</p></div>}
      {compact ? C.groupReportFollowUps(messages).map(group => {
        const latest = group.at(-1)!;
        return <React.Fragment key={latest.id}>
          {group.length > 1 && <EarlierQuestions items={group.slice(0, -1)} />}
          <CompactMessage item={latest} />
        </React.Fragment>;
      }) : messages.map(item => <div key={item.id} className="rounded-md bg-muted p-3 text-12"><span className="font-medium">{t(item.role === "user" ? "research.conversation.you" : "research.assistant.name")} · {t(`research.node.${item.node}`)}</span><p className="mt-1 whitespace-pre-wrap">{item.text}</p></div>)}
      {proposal && <div className="rounded-md border border-primary p-3 text-12" data-testid="research-skill-suggestion"><p>{t("research.conversation.proposal", { label: t(`research.node.${node}`) })}</p><details className="my-2"><summary className="cursor-pointer">{t(finishedReport ? "research.reader.compare" : "research.conversation.viewSuggestion")}</summary><div className="max-h-48 overflow-auto py-2">{preview}</div></details><Button variant="primary" disabled={busy || proposalEdited} onClick={onApply}>{t(actions[proposal.action ?? "save"]!)}</Button>{proposalEdited && <p className="mt-2 text-muted-foreground">{t("research.conversation.edited")}</p>}</div>}
      {compact && pendingText && <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-3xl bg-muted px-5 py-3 text-sm leading-6">{pendingText}</p>}
      {compact && failed && !busy && !message && last?.role === "user" && last.node === node &&
        <button type="button" className="text-sm underline" onClick={() => insertPrompt(last.text)}>{t("research.conversation.restore")}</button>}
      {processing && <p role="status" className="flex items-center gap-2 text-12 text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />{t(compact && node === "report" ? "research.conversation.answering" : "research.conversation.processing")}</p>}

    </div>
    {!finishedReport && <p className="mb-2 text-12 font-medium">{t("research.conversation.current", { label: t(`research.node.${node}`) })}</p>}
    <div className="research-prompts mb-3 flex flex-wrap gap-2">{suggestions.map((prompt) => <Button key={prompt} variant="outline" size="sm" disabled={busy} className="h-auto whitespace-normal text-left text-12" onClick={() => insertPrompt(t(prompt))}>{t(prompt)}</Button>)}</div>
    {compact && !tooLong && message.trim().length >= messageLimit * 0.9 &&
      <output className="mb-1 self-end text-12 tabular-nums text-muted-foreground">{message.trim().length} / {messageLimit}</output>}
    {finishedReport && !busy && message.trim() && <span className="mb-1 text-xs text-muted-foreground">{t("research.reader.scope")}</span>}
    <div className="flex items-end gap-2"><Textarea ref={composer} onFocus={() => { positionedCaret.current = true; }} aria-invalid={tooLong || undefined} aria-describedby={tooLong ? limitId : undefined} aria-label={t("research.conversation.label")} value={message} disabled={busy} onChange={(event) => onMessageChange(event.target.value)} onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !composing.current && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); if (!event.repeat) send(); } }}
      data-testid="research-skill-input" placeholder={t(compact && busy ? (processing ? "research.conversation.answering" : synchronizing ? "research.reader.syncing" : "research.reader.blocked")
        : compact && node === "report" ? "research.canvas.followUp" : placeholders[node])} rows={compact ? 1 : 3} /><Button variant="primary" disabled={busy || tooLong || !message.trim()} onClick={send} title={t("research.conversation.keyboard")} aria-label={t("research.conversation.send")}><Send className="size-4" aria-hidden /></Button></div>
    {tooLong && <p id={limitId} role="alert" className="mt-2 text-12 text-destructive">{t("research.conversation.limit", { count: messageLimit })}</p>}
    <p className="mt-2 text-12 text-muted-foreground">{t("research.conversation.keyboard")}</p>
  </section>;
}
