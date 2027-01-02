"use client";

import * as React from "react";
import { AlertCircle, Quote, ChevronDown, Route, Clock } from "lucide-react";
import { useChatEntryLayout } from "@/components/chat/chat-entry-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CITATION_CORRECTABLE_SCOPES, type KgRecalledMemory, type KgTurnMemory } from "@repo/contracts/chat-knowledge-graph";
import {
  retrievalChannelLabel,
  graphPathText,
  personalOriginLabel,
  projectOriginLabel,
  retrievalReasonLabels,
  truncateStatement,
} from "@/lib/knowledge-graph-recall";
import { organizationClaimHref } from "@/lib/brain-view";
import { requestOpenClaimSources } from "@/lib/knowledge-graph-events";
import { graphClaimKindLabel, graphTriStateLabel } from "@/lib/knowledge-graph-copy";
import { useI18n } from "@/lib/i18n/provider";
import { citationBasisPrefix, citedMemories } from "@/lib/knowledge-graph-citation";
import { CitationDetail, type CitationCorrect } from "./citation-detail";

/**
 * Show verified citations separately from the full retrieval trace.
 * Older responses without citation reconciliation can still open their source details.
 */
export function AnswerKnowledgeFooter({
  recalled,
  cited,
  recallDegraded = false,
  degradedChannels,
  onOpenSource = requestOpenClaimSources,
  canCorrect = false,
  onJump,
  onCorrect,
}: {
  recalled: readonly KgRecalledMemory[];
  /** S7：服务端对账后的引用 id（按召回名次）；省略 ⇒ 全部 `recalled` */
  cited?: readonly string[];
  recallDegraded?: boolean;
  degradedChannels?: KgTurnMemory["degradedChannels"];
  /** 点引用 chip：打开这一条的来源抽屉 */
  onOpenSource?: (claimId: string) => void;
  /** S7：是否给「这条不对」/「已过时」（只给所有者） */
  canCorrect?: boolean;
  /** S7：展开行里的「跳到原消息」；不给 ⇒ 不画这个展开行 */
  onJump?: (claimId: string) => Promise<boolean>;
  /** S7：纠正一条引用 */
  onCorrect?: (claimId: string, ...args: Parameters<CitationCorrect>) => ReturnType<CitationCorrect>;
}) {
  const { t, locale } = useI18n();
  const mainChat = useChatEntryLayout() !== null;
  const [expanded, setExpanded] = React.useState(false);
  const [open, setOpen] = React.useState<string | null>(null);
  const whyButton = React.useRef<HTMLButtonElement>(null);
  const whyId = React.useId();
  const detailId = React.useId();
  if (recalled.length === 0 && !recallDegraded) return null;
  const chips = citedMemories(recalled, cited);
  const compact = mainChat && !expanded;
  const chipStyle = compact
    ? "h-6 max-w-full gap-1 border-transparent bg-muted px-1.5 text-12 text-muted-foreground shadow-none"
    : "h-auto max-w-full flex-wrap justify-start gap-1 py-0.5 text-11";
  const citedIds = cited === undefined ? null : new Set(cited);
  const rankById = new Map(recalled.map((memory, index) => [memory.claimId, index + 1] as const));
  const originOf = (memory: KgRecalledMemory) => memory.scope === "org" ? t("chatKnowledge.recall.organization") : personalOriginLabel(memory, locale)
    ?? projectOriginLabel(memory, locale)
    ?? t("chatKnowledge.recall.currentConversation");
  const openMemory = open === null ? undefined : chips.find((m) => m.claimId === open);

  return (
    <div className={mainChat
      ? "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
      : "mt-2 flex flex-col gap-2 border-t border-border-subtle pt-2"} data-testid="kg-answer-footer"
      onKeyDown={(event) => {
        if (!expanded || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
        const target = event.target;
        if (!(target instanceof HTMLElement) || (target !== whyButton.current &&
            !document.getElementById(whyId)?.contains(target))) return;
        // Let the source drawer and inline correction editor handle their own Escape.
        event.stopPropagation();
        event.preventDefault();
        setExpanded(false);
        whyButton.current?.focus();
      }}
    >
      {recallDegraded && (!compact || recalled.length > 0) ? (
        <p role="status" className={mainChat ? "inline-flex items-center gap-1 text-12 text-warning" : "text-11 text-muted-foreground"} data-testid="kg-recall-degraded">
          {mainChat ? <AlertCircle aria-hidden className="h-3.5 w-3.5 shrink-0" /> : null}
          {degradedChannels?.length
            ? t("chatKnowledge.recall.degradedChannels", { channels: new Intl.ListFormat(locale).format(
                degradedChannels.map((channel) => retrievalChannelLabel(channel, locale)),
              ) })
            : compact
              ? t("chatInteractions.memoryImpact")
              : t("chatKnowledge.recall.degraded")}
        </p>
      ) : null}
      {recalled.length > 0 || (mainChat && recallDegraded) ? (
        <>
          {/* 引用 chips */}
          {chips.length > 0 ? (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="kg-citation-chips">
              <span className="inline-flex items-center gap-1 text-11 text-muted-foreground">
                <Quote aria-hidden className="h-3.5 w-3.5" />
                {t(citedIds === null ? "chatKnowledge.recall.legacyMatches" : "chatKnowledge.recall.cited")}
              </span>
              {chips.map((m) => {
                // Keep the original rank and the direct source target available when compact.
                const origin = personalOriginLabel(m, locale);
                const chipProps = {
                  title: m.statement,
                  "data-testid": `kg-citation-${m.claimId}`,
                  "aria-label": compact ? `[${rankById.get(m.claimId)}] ${originOf(m)} · ${graphTriStateLabel(m.triState, locale)} · ${m.statement}` : undefined,
                };
                const label = (
                  <>
                    <span className="text-muted-foreground">[{rankById.get(m.claimId)}]</span>
                    {!compact ? (
                      <>
                        <span className="shrink-0 text-muted-foreground" data-testid={`kg-cite-basis-${m.claimId}`}>
                          {citedIds === null ? null : citationBasisPrefix(m, locale)}
                          <span data-testid={`kg-cite-kind-${m.claimId}`}>{graphClaimKindLabel(m.kind, locale)}</span>
                        </span>
                        <span className="min-w-0 truncate">{truncateStatement(m.statement)}</span>
                      </>
                    ) : null}
                    {m.triState === "pending" ? (
                      <Badge tone="warning" data-testid={`kg-citation-pending-${m.claimId}`}>{graphTriStateLabel("pending", locale)}</Badge>
                    ) : null}
                    {m.triState === "conflict" ? (
                      <Badge tone="danger" data-testid={`kg-citation-conflict-${m.claimId}`}>{graphTriStateLabel("conflict", locale)}</Badge>
                    ) : null}
                  </>
                );
                if (m.scope === "org") return (
                  <Button key={m.claimId} asChild size="xs" variant="outline" className={chipStyle}>
                    <a {...chipProps} href={organizationClaimHref(m.claimId)}>
                      {label}
                      {!compact ? <Badge tone="neutral">{originOf(m)}</Badge> : null}
                    </a>
                  </Button>
                );
                return (
                  <Button
                    key={m.claimId}
                    type="button"
                    size="xs"
                    variant="outline"
                    {...chipProps}
                    aria-expanded={onJump === undefined ? undefined : open === m.claimId}
                    aria-controls={onJump === undefined ? undefined : detailId}
                    onClick={() => {
                      if (onJump !== undefined && open === m.claimId) {
                        setOpen(null);
                        return;
                      }
                      onOpenSource(m.claimId);
                      setOpen(m.claimId);
                    }}
                    className={chipStyle}
                  >
                    {label}
                    {!compact && origin !== null ? (
                      <Badge tone="ai" data-testid={`kg-from-personal-${m.claimId}`}>
                        <Clock aria-hidden className="h-2.5 w-2.5" />
                        {origin}
                      </Badge>
                    ) : null}
                    {!compact && m.scope === "project" ? (
                      <Badge tone="neutral" data-testid={`kg-from-project-${m.claimId}`}>{originOf(m)}</Badge>
                    ) : null}
                    {!compact && m.scope === "chat_session" ? <Badge tone="outline">{originOf(m)}</Badge> : null}
                  </Button>
                );
              })}
            </div>
          ) : null}

          {/* S7：点开的那一条——完整原话、跳到原消息、纠正 */}
          <div id={detailId} className={mainChat ? "w-full" : undefined} hidden={openMemory === undefined || onJump === undefined}>
            {openMemory !== undefined && onJump !== undefined ? (
              <CitationDetail
                key={openMemory.claimId}
                memory={openMemory}
                canCorrect={canCorrect && (CITATION_CORRECTABLE_SCOPES as readonly string[]).includes(openMemory.scope)}
                onJump={() => onJump(openMemory.claimId)}
                {...(onCorrect !== undefined
                  ? { onCorrect: (kind: Parameters<CitationCorrect>[0], replacement?: string) => onCorrect(openMemory.claimId, kind, replacement) }
                  : {})}
              />
            ) : null}
          </div>
          {recalled.length > 0 && citedIds !== null && chips.length === 0 && !compact ? (
            <p className="text-11 text-muted-foreground">{t("chatKnowledge.recall.noneCited")}</p>
          ) : null}

          <Button
            variant="ghost"
            size="xs"
            className={mainChat ? "gap-1 px-1 text-12 text-muted-foreground" : "self-start"}
            title={t("chatKnowledge.recall.why")}
            aria-expanded={expanded}
            ref={whyButton}
            aria-controls={whyId}
            data-testid="kg-why-recall-toggle"
            onClick={() => setExpanded((v) => !v)}
          >
            {compact ? t(chips.length || recallDegraded ? "chatKnowledge.recall.details" : "chatKnowledge.recall.noneCitedShort") : t("chatKnowledge.recall.why")}
            <ChevronDown aria-hidden className={`ml-1 h-3 w-3 transition-transform duration-base ${expanded ? "rotate-180" : ""}`} />
          </Button>

          <div id={whyId} className={mainChat ? "w-full" : undefined} hidden={!expanded}>
            {expanded ? (
              <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-background p-2" data-testid="kg-why-recall-body">
                {recalled.map((m, i) => {
                  const path = graphPathText(m.graphPath, locale);
                  return (
                    <div key={m.claimId} className="flex flex-col gap-1" data-testid={`kg-recall-reason-${m.claimId}`}>
                      <div className="flex flex-wrap items-start justify-between gap-1.5">
                        <p className="min-w-0 grow [overflow-wrap:anywhere] text-11 text-background-foreground">
                          [{i + 1}] {m.statement}
                        </p>
                        {m.scope === "org" ? (
                          <Button asChild size="xs" variant="ghost"><a href={organizationClaimHref(m.claimId)}>{t("chatKnowledge.recall.openOrganization")}</a></Button>
                        ) : (
                          <Button size="xs" variant="ghost" onClick={() => onOpenSource(m.claimId)}>
                            {t("chatKnowledge.recall.openSource")}
                          </Button>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone="outline">{originOf(m)}</Badge>
                        {citedIds !== null ? (
                          <Badge tone="outline">
                            {t(citedIds.has(m.claimId) ? "chatKnowledge.recall.citedThis" : "chatKnowledge.recall.notCited")}
                          </Badge>
                        ) : null}
                        {m.channels.map((ch) => (
                          <Badge key={ch} tone={ch === "graph" ? "ai" : "neutral"} data-testid={`kg-recall-channel-${m.claimId}-${ch}`}>
                            {retrievalChannelLabel(ch, locale)}
                          </Badge>
                        ))}
                        {retrievalReasonLabels(m.retrievalReasons, locale).map((r, j) => (
                          <span key={`${m.retrievalReasons[j] ?? j}:${j}`} className="text-10 text-muted-foreground" data-testid={`kg-recall-why-${m.claimId}-${m.retrievalReasons[j] ?? r}`}>
                            · {r}
                          </span>
                        ))}
                      </div>
                      {path !== null ? (
                        <p className="flex items-center gap-1 text-10 text-ai-tint-foreground" data-testid={`kg-graph-path-${m.claimId}`}>
                          <Route aria-hidden className="h-3 w-3 shrink-0" />
                          {path}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
