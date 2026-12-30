"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarClock, X } from "lucide-react";
import { z } from "zod";
import { operations as subscriptions, subscriptionEligibility } from "@repo/contracts/billing-subscription";
import { operations as pricing, type PricingSubscriptionInfo } from "@repo/contracts/billing-pricing";
import { usePersonalPricingRead } from "@/components/billing/personal-pricing-read";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { isLocalOrg } from "@/lib/identity";
import { isLocalAccountToken } from "@/lib/local-account";
import { PERSONAL_BILLING_ENTRY } from "@/lib/navigation";

const legacy = subscriptions.getSubscriptionInfo;
const current = pricing.getPricingEntitlement;
type Info = ReturnType<typeof legacy.out.parse> | PricingSubscriptionInfo;
const parseLegacy = (raw: unknown) => legacy.out.parse(raw);
const parseCurrent = (raw: unknown) => current.out.parse(raw);
const week = 7 * 24 * 60 * 60 * 1000;
const timestamp = z.string().datetime({ offset: true });

type Reminder = {
  kind: "review" | "pending" | "payment" | "manual" | "ending" | "automatic" | "period";
  end: number | null;
};

function reminderFor(info: Info, now: number): Reminder | null {
  // A payment term and a monthly grant can end on different dates, especially for annual plans.
  if (info.currentPeriodEnd !== null && !timestamp.safeParse(info.currentPeriodEnd).success) return null;
  const end = info.currentPeriodEnd === null ? null : Date.parse(info.currentPeriodEnd);
  if (end !== null && !Number.isFinite(end)) return null;
  // Only the service can establish an outstanding order. Never suggest another purchase.
  if (info.paymentReviewRequired) return { kind: "review", end };
  if (info.checkoutPending) return { kind: "pending", end };
  if (end !== null && end < now - week) return null;
  if (["past_due", "unpaid", "incomplete"].includes(info.status)) return { kind: "payment", end };
  if (end === null || end <= now || end - now > week) return null;
  if ("plan" in info) {
    // A canceled Stripe renewal can still have a valid paid term.
    if (info.plan !== "pro") return null;
    if (info.status === "canceled" && info.renewalMode === "automatic") return { kind: "ending", end };
    if (info.status !== "active") return null;
    if (info.renewalMode === "manual") return { kind: "manual", end };
    return { kind: info.cancelAtPeriodEnd ? "ending" : "automatic", end };
  }
  if (!subscriptionEligibility(info.status).hasEffectivePro || info.status === "trialing") return null;
  // Legacy monthly passes also set cancelAtPeriodEnd. They never renew automatically.
  if (info.purchaseMode === "manual_monthly") return { kind: "manual", end };
  return { kind: info.cancelAtPeriodEnd ? "ending" : "period", end };
}

function reminderText({ kind, end }: Reminder, locale: "zh-CN" | "en") {
  const zh = locale === "zh-CN";
  const date =
    end === null ? null : (
      <time className="whitespace-nowrap" dateTime={new Date(end).toISOString()}>
        {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(end)}
      </time>
    );
  switch (kind) {
    case "review":
      return zh
        ? "个人订阅付款需要核实，请勿重复付款。"
        : "Your subscription payment needs review. Please don’t pay again.";
    case "pending":
      return zh
        ? "个人订阅有一笔付款待确认，请勿重复付款。"
        : "A subscription payment is pending. Please don’t pay again.";
    case "payment":
      return zh
        ? "个人订阅付款待处理，请查看账单。"
        : "Your subscription payment needs attention. Check your billing details.";
    case "manual":
      return zh ? (
        <>个人订阅将于 {date} 到期，需手动续费。</>
      ) : (
        <>Your subscription ends on {date}. Renewal is manual.</>
      );
    case "ending":
      return zh ? (
        <>个人订阅已停止自动续费，有效至 {date}。</>
      ) : (
        <>Auto-renewal is off. Your subscription runs through {date}.</>
      );
    case "automatic":
      return zh ? <>个人订阅将于 {date} 自动续费。</> : <>Your subscription is set to renew automatically on {date}.</>;
    case "period":
      return zh ? (
        <>个人订阅本期至 {date}，可查看续费设置。</>
      ) : (
        <>Your current subscription period ends on {date}. Check your renewal settings.</>
      );
  }
}

function Notice({ reminder, userId, refresh }: { reminder: Reminder; userId: string; refresh: () => void }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  // One marker per account and event kind. Undated pending orders have no stable ID,
  // so they are muted only for the tab session to avoid hiding a future order forever.
  const key = `wsx.home.subscription.v1.${userId}.${reminder.kind}`;
  const marker = String(reminder.end ?? "session");
  const storage = () => (reminder.end === null ? window.sessionStorage : window.localStorage);
  const [hidden, hide] = useState(() => {
    try {
      return storage().getItem(key) === marker;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (hidden) return;
    const dismissElsewhere = (event: StorageEvent) => {
      if (event.key === key && event.newValue === marker) hide(true);
    };
    window.addEventListener("storage", dismissElsewhere);
    // Open payment cases can outlive a term. Only expire date-based reminders on the clock.
    const dated =
      reminder.kind === "manual" ||
      reminder.kind === "automatic" ||
      reminder.kind === "period" ||
      reminder.kind === "ending";
    const timer =
      dated && reminder.end !== null
        ? window.setTimeout(() => hide(true), Math.max(0, reminder.end - Date.now()))
        : undefined;
    return () => {
      window.removeEventListener("storage", dismissElsewhere);
      window.clearTimeout(timer);
    };
  }, [hidden, key, marker, reminder.end, reminder.kind]);
  // Only recheck after the user actually followed this billing link and returned.
  useEffect(() => () => window.removeEventListener("focus", refresh), [refresh, hidden]);
  if (hidden) return null;

  function dismiss() {
    hide(true);
    try {
      storage().setItem(key, marker);
    } catch {
      // A restricted browser can still dismiss this notice for the current page.
    }
  }

  return (
    <aside
      className="mx-auto my-2 w-full max-w-6xl px-4"
      aria-label={zh ? "个人订阅提醒" : "Personal subscription reminder"}
      data-testid="home-subscription-reminder"
    >
      <div className="flex items-center gap-2 rounded-card border border-border bg-muted/40 py-1 pl-3 pr-1 text-13 text-card-foreground">
        <CalendarClock aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-1">
          <span className="text-balance">{reminderText(reminder, locale)}</span>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="gap-1 text-primary transition-colors duration-fast hover:text-primary-hover"
          >
            <Link
              data-testid="home-subscription-billing"
              onClick={() => window.addEventListener("focus", refresh, { once: true })}
              href={PERSONAL_BILLING_ENTRY.href}
              target="_blank"
              rel="noopener noreferrer"
              prefetch={false}
            >
              {zh ? "查看订阅" : "View subscription"}
              <ArrowUpRight aria-hidden className="size-3.5" />
              <span className="sr-only">{zh ? "（在新标签页打开）" : " (opens in a new tab)"}</span>
            </Link>
          </Button>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="home-subscription-dismiss"
          aria-label={zh ? "关闭本次订阅提醒" : "Dismiss this subscription reminder"}
          onClick={dismiss}
          className="shrink-0 transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden className="size-4" />
        </Button>
      </div>
    </aside>
  );
}

function PersonalReminder({ userId, token, modern }: { userId: string; token: string; modern: boolean }) {
  const { state, retry } = usePersonalPricingRead<Info>(
    modern ? current.path : legacy.path,
    modern ? parseCurrent : parseLegacy,
    userId,
    token,
  );
  if (state.status !== "ready" || state.refreshError) return null;
  const reminder = reminderFor(state.data, Date.now());
  return reminder && <Notice key={JSON.stringify(reminder)} userId={userId} reminder={reminder} refresh={retry} />;
}

/** Always personal. Never query a team wallet or infer subscription status from an organization role. */
export function SubscriptionReminder({ personalPricingEnabled }: { personalPricingEnabled: boolean }) {
  const context = useOptionalSession();
  const account = context?.session;
  const org = context?.identity?.org;
  if (
    context?.status !== "authenticated" ||
    !account?.userId ||
    !account.sessionToken?.trim() ||
    isLocalAccountToken(account.sessionToken) ||
    !org?.id ||
    org.id !== account.currentOrgId ||
    isLocalOrg(org)
  ) {
    return null;
  }
  return (
    <PersonalReminder
      key={JSON.stringify([account.userId, org.id, personalPricingEnabled])}
      userId={account.userId}
      token={account.sessionToken}
      modern={personalPricingEnabled}
    />
  );
}
