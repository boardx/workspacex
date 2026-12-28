"use client";
import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import Link from "next/link";
import { createPortal } from "react-dom";
import * as Dialog from "@radix-ui/react-dialog";
import { CornerDownRight, History, MessageSquare, Quote, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { chatMemoryHref } from "@/lib/chat-memory-link";
import {
  fetchSessionBriefing, recordSessionBriefingEvent, setSessionBriefingDismissed, type BriefingItem, type SessionBriefing as Briefing,
} from "@/lib/knowledge-graph-api";
import { briefingCitationText, briefingKindLabel, briefingOriginLabel, briefingSections } from "@/lib/session-briefing-view";

/** 简报读取的上限：超过就不等了（这次不显示），输入框从头到尾都不受它影响。 */
export const SESSION_BRIEFING_TIMEOUT_MS = 8000;

type State =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly briefing: Briefing }
  | { readonly status: "failed" };

/**
 * issue #4362 —— 新个人对话空状态里的开场简报：「上次在做的事 / 没做完的待办 / 还没定下来的」。
 *
 *   - 服务端生成（`getSessionBriefing`），只基于本人个人空间；没有可说的 ⇒ 整块不出现（不占位、不打扰）；
 *   - 每条「续上」：把服务端写好的首问填进输入框（不发送），并在这里留一行「引用：〈类型〉原文」——预填的问题依据的是哪一条记忆；
 *     发出去之后，回答下方的引用 chip 指回的也是这一条（首问逐字引用原文）；
 *   - 「关闭」：偏好记在服务端（换个设备也不再出现），/brain「关于我」里可以重新打开；
 *   - 埋点：展示（有内容时一次）/ 采纳（续上）/ 关闭，供北极星指标用；埋点失败不影响界面；
 *   - 不阻塞输入框：独立取数、有超时；读不到只留一行说明。
 */
export function SessionBriefing({ onResume, sidebar, draft }: {
  onResume: (prompt: string) => void;
  sidebar?: HTMLDivElement | null;
  draft?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const inSidebar = sidebar !== undefined;
  const { t, locale } = useI18n();
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [hidden, setHidden] = React.useState(false);
  const [cited, setCited] = React.useState<BriefingItem | null>(null);
  const [dismissError, setDismissError] = React.useState(false);
  const shownRef = React.useRef(false);

  React.useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), SESSION_BRIEFING_TIMEOUT_MS);
    fetchSessionBriefing(ctl.signal).then(
      (briefing) => { if (!ctl.signal.aborted) setState({ status: "ready", briefing }); },
      () => { setState({ status: "failed" }); },
    ).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); ctl.abort(); };
  }, []);

  const items = React.useMemo(
    () => (state.status === "ready" && !state.briefing.dismissed ? state.briefing.items : []),
    [state],
  );
  React.useEffect(() => {
    if ((inSidebar && !open) || items.length === 0 || shownRef.current) return;
    shownRef.current = true;
    void recordSessionBriefingEvent("shown", items.map((i) => i.itemId)).catch(() => undefined);
  }, [items, open, inSidebar]);

  if (inSidebar && (state.status !== "ready" || !sidebar)) return null;
  if (state.status === "loading") {
    return (
      <div className="flex w-full max-w-lg animate-pulse flex-col gap-2" data-testid="session-briefing-loading" aria-hidden>
        <div className="h-4 w-1/3 rounded-md bg-muted" />
        <div className="h-10 rounded-md bg-muted" />
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <p role="status" className="text-11 text-muted-foreground" data-testid="err-session-briefing">
        {t("chatKnowledge.briefing.failed")}
      </p>
    );
  }
  if (hidden || items.length === 0) return null;

  const resume = (item: BriefingItem) => {
    setOpen(false);
    onResume(item.resumePrompt);
    setCited(item);
    void recordSessionBriefingEvent("accepted", [item.itemId]).catch(() => undefined);
  };
  const dismiss = () => {
    setOpen(false);
    setHidden(true);
    setDismissError(false);
    void recordSessionBriefingEvent("dismissed", items.map((i) => i.itemId)).catch(() => undefined);
    setSessionBriefingDismissed(true).catch(() => { setHidden(false); setDismissError(true); });
  };

  const citation = cited !== null && (draft === undefined || draft.includes(cited.resumePrompt)) ? (
        <p className="flex items-start gap-1.5 text-11 text-muted-foreground" data-testid="session-briefing-cited" data-claim-id={cited.cite.claimId}>
          <Quote aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{t("chatKnowledge.briefing.prefilled", { citation: briefingCitationText(cited, locale) })}</span>
        </p>
      ) : null;
  const content = (
    <section
      className="flex w-full max-w-lg flex-col gap-3 rounded-card border border-border-subtle bg-card p-4 text-left shadow-sm"
      aria-labelledby="session-briefing-title"
      data-testid="session-briefing"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 id="session-briefing-title" className="text-16 font-semibold text-card-foreground">{t("chatKnowledge.briefing.title")}</h2>
        {inSidebar ? <Dialog.Close aria-label={t("common.close")} className="flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-fast hover:bg-muted">
          <X aria-hidden className="h-4 w-4" />
        </Dialog.Close> : (
        <Button size="icon" variant="ghost" className="h-6 w-6" aria-label={t("chatKnowledge.briefing.dismiss")} onClick={dismiss} data-testid="session-briefing-dismiss">
          <X aria-hidden className="h-3.5 w-3.5" />
        </Button>)}
      </header>
      {briefingSections(items, locale).map((s) => (
        <div key={s.section} className="flex flex-col gap-1.5" data-testid={`session-briefing-section-${s.section}`}>
          <h3 className="text-11 font-semibold text-muted-foreground">{s.label}</h3>
          <ul className="flex flex-col gap-1.5">
            {s.items.map((item) => (
              <li key={item.itemId} className="flex items-center gap-2 border-b border-border-subtle py-2 last:border-none" data-testid="session-briefing-item" data-item-id={item.itemId}>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-start gap-1.5">
                    <Badge tone="outline">{briefingKindLabel(item, locale)}</Badge>
                    <p className="min-w-0 flex-1 break-words text-14 text-card-foreground" data-testid="session-briefing-statement">{item.statement}</p>
                  </div>
                  {item.counterpart !== null ? (
                    <p className="text-11 text-muted-foreground" data-testid="session-briefing-counterpart">{t("chatKnowledge.briefing.counterpart", { statement: item.counterpart.statement })}</p>
                  ) : null}
                  {item.goal !== null ? (
                    <p className="text-11 text-muted-foreground" data-testid="session-briefing-goal">{t("chatKnowledge.briefing.goal", { statement: item.goal.statement })}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-1.5 text-12 text-muted-foreground">
                    <span>{briefingOriginLabel(item, locale)}</span>
                    {item.cite.threadId !== null ? (
                      <Link
                        href={chatMemoryHref({ threadId: item.cite.threadId, projectId: null, claimId: item.cite.scope === "chat_session" ? item.cite.claimId : null })}
                        className="inline-flex items-center gap-0.5 rounded px-0.5 text-primary underline-offset-2 transition-colors hover:underline"
                        data-testid="session-briefing-source"
                      >
                        <MessageSquare aria-hidden className="h-3 w-3" />
                        {t("chatKnowledge.briefing.source")}
                      </Link>
                    ) : null}
                  </div>
                </div>
                <Button size="xs" variant="outline" onClick={() => resume(item)} data-testid="session-briefing-resume">
                  <CornerDownRight aria-hidden className="h-3 w-3" />
                  {t("chatKnowledge.briefing.resume")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {inSidebar ? (
        <button type="button" onClick={dismiss} data-testid="session-briefing-dismiss"
          className="self-start rounded-md text-12 text-muted-foreground transition-colors duration-fast hover:underline">
          {t("chatKnowledge.briefing.dismiss")}
        </button>
      ) : citation}
      {dismissError ? <p role="alert" className="text-11 text-destructive" data-testid="err-session-briefing-dismiss">{t("chatKnowledge.briefing.dismissFailed")}</p> : null}
    </section>
  );
  if (!sidebar) return content;
  return <>
    {createPortal(
      <Dialog.Root modal={false} open={open} onOpenChange={setOpen}>
        <div className="relative">
          <Dialog.Trigger data-testid="session-briefing-trigger"
            className="flex h-10 w-full items-center gap-3 rounded-lg px-3 text-14 transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted">
            <History aria-hidden className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("chatKnowledge.briefing.title")}</span>
            <span className="ml-auto rounded-md border border-border-subtle bg-card px-1.5 text-12 text-muted-foreground">{items.length}</span>
          </Dialog.Trigger>
          <Dialog.Content aria-describedby={undefined}
            className="fixed inset-x-3 top-24 z-50 max-h-[65dvh] overflow-y-auto rounded-card shadow-lg md:absolute md:inset-x-auto md:-top-1 md:left-full md:ml-4 md:w-96">
            <Dialog.Title className="sr-only">{t("chatKnowledge.briefing.title")}</Dialog.Title>
            {content}
          </Dialog.Content>
        </div>
      </Dialog.Root>, sidebar)}
    {citation}
  </>;
}
