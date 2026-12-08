"use client";

import * as React from "react";
import { useI18n } from "@/lib/i18n/provider";
import { Badge } from "@/components/ui/badge";
import type { Locale } from "@/lib/i18n/locale";
import { KG_CALENDAR_OFFSET_MINUTES, type KgClaim, type KgTodoStatus } from "@repo/contracts/chat-knowledge-graph";

/** 待办状态 → Badge tone（颜色只是辅助，状态一律带文字，E6）。 */
const TODO_TONE: Record<KgTodoStatus, React.ComponentProps<typeof Badge>["tone"]> = {
  open: "primary",
  done: "success",
  dropped: "neutral",
};

/** Render in the calendar that produced the stored interval. A midnight end is exclusive. */
export function formatClaimDate(value: string, locale: Locale, exclusive = false): string | null {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  const offset = KG_CALENDAR_OFFSET_MINUTES * 60_000;
  const shifted = time + offset;
  const midnight = shifted % 86_400_000 === 0;
  const date = new Date(shifted - (exclusive && midnight ? 1 : 0));
  const currentYear = new Date(Date.now() + offset).getUTCFullYear();
  const year = date.getUTCFullYear() === currentYear ? undefined : "numeric";
  const display = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC", year, month: "numeric", day: "numeric",
    ...(midnight ? {} : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  }).format(date);
  return midnight ? display : `${display} (UTC${KG_CALENDAR_OFFSET_MINUTES >= 0 ? "+" : ""}${KG_CALENDAR_OFFSET_MINUTES / 60})`;
}

/**
 * issue #4363（S6）：一条记忆的时间维度——待办状态与截止、有效期与「已过期」。面板与大脑页共用。
 * 服务端算好 `expired`（同召回同一个判定）；这里只负责把它说出来。没有时间维度的记忆什么都不渲染。
 */
export function ClaimTimeBadges({ claim }: { claim: Pick<KgClaim, "validFrom" | "notYetEffective" | "validUntil" | "expired" | "todoStatus" | "dueAt"> }) {
  const { t, locale } = useI18n();
  const due = claim.dueAt ? formatClaimDate(claim.dueAt, locale, true) : null;
  const until = claim.validUntil ? formatClaimDate(claim.validUntil, locale, true) : null;
  const starts = claim.validFrom && claim.notYetEffective ? formatClaimDate(claim.validFrom, locale) : null;
  const parts: React.ReactNode[] = [];
  if (claim.todoStatus) {
    parts.push(
      <Badge key="todo" tone={TODO_TONE[claim.todoStatus]} data-testid={`kg-todo-status-${claim.todoStatus}`}>
        {t(`chatKnowledge.time.${claim.todoStatus}`)}
      </Badge>,
    );
    if (due !== null && claim.todoStatus === "open") {
      parts.push(<time key="due" dateTime={claim.dueAt ?? undefined} className="text-10 text-muted-foreground" data-testid="kg-todo-due">{t("chatKnowledge.time.due", { date: due })}</time>);
    }
  }
  if (starts !== null) {
    parts.push(<Badge key="starts" tone="outline" data-testid="kg-claim-start">
      {t("chatKnowledge.time.starts", { date: starts })}
    </Badge>);
  }
  if (claim.expired) {
    parts.push(
      <Badge key="expired" tone="outline" data-testid="kg-claim-expired">
        {t("chatKnowledge.time.expired")}
        {until !== null ? <time dateTime={claim.validUntil ?? undefined}>{t("chatKnowledge.time.expiredUntil", { date: until })}</time> : null}
      </Badge>,
    );
  } else if (until !== null) {
    parts.push(<time key="until" dateTime={claim.validUntil ?? undefined} className="text-10 text-muted-foreground" data-testid="kg-claim-valid-until">{t("chatKnowledge.time.until", { date: until })}</time>);
  }
  if (parts.length === 0) return null;
  return <span className="inline-flex flex-wrap items-center gap-1" data-testid="kg-claim-time">{parts}</span>;
}
