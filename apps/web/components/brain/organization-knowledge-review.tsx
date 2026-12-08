"use client";

import type { KgClaim } from "@repo/contracts/chat-knowledge-graph";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatClaimDate } from "@/components/chat/knowledge/claim-time-badges";
import { canUseOrganizationDecision, organizationClaimHref, organizationDecisionHref } from "@/lib/brain-view";
import { useI18n } from "@/lib/i18n/provider";

export type KnowledgePeriod = "all" | "current" | "future" | "expired" | "review";

export function knowledgePeriod(claim: KgClaim): Exclude<KnowledgePeriod, "all"> {
  if (claim.expired) return "expired";
  if (claim.notYetEffective) return "future";
  if (claim.triState !== "confirmed" || claim.todoStatus === "dropped") return "review";
  return "current";
}

export function OrganizationKnowledgeReview({
  period, order, onPeriod, onOrder,
}: {
  period: KnowledgePeriod;
  order: "newest" | "oldest";
  onPeriod: (period: KnowledgePeriod) => void;
  onOrder: (order: "newest" | "oldest") => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      <label className="flex flex-wrap items-center gap-2 text-12">
        {t("brain.review.period")}
        <select className="rounded-md border border-border bg-background p-2" value={period}
          onChange={(event) => onPeriod(event.target.value as KnowledgePeriod)}>
          {(["all", "current", "future", "expired", "review"] as const).map((item) =>
            <option key={item} value={item}>{t(`brain.review.period.${item}`)}</option>)}
        </select>
      </label>
      <label className="flex flex-wrap items-center gap-2 text-12">
        {t("brain.review.order")}
        <select className="rounded-md border border-border bg-background p-2" value={order}
          onChange={(event) => onOrder(event.target.value as "newest" | "oldest")}>
          <option value="newest">{t("brain.review.newest")}</option>
          <option value="oldest">{t("brain.review.oldest")}</option>
        </select>
      </label>
    </div>
  );
}

export function OrganizationKnowledgeRecord({ claim, focused }: { claim: KgClaim; focused: boolean }) {
  const { t, locale } = useI18n();
  const published = formatClaimDate(claim.createdAt, locale);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-12 text-muted-foreground">
      <div className="space-y-1">
        {published ? <p>{t("brain.review.published")} <time dateTime={claim.createdAt}>{published}</time></p> : null}
        {focused ? <p>{t("brain.review.visibility")}</p> : null}
      </div>
      {focused && canUseOrganizationDecision(claim) ? (
        <Button asChild size="sm" variant="outline"><Link href={organizationDecisionHref(claim.id)}>{t("chatDecision.start")}</Link></Button>
      ) : null}
      {focused ? null : (
        <Button asChild size="xs" variant="ghost">
          <Link href={organizationClaimHref(claim.id)} aria-label={t("brain.review.openNamed", { statement: claim.statement })}>
            {t("brain.review.open")}
          </Link>
        </Button>
      )}
    </div>
  );
}
