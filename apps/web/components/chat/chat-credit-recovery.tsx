"use client";

import * as React from "react";
import { ArrowUpRight, Wallet } from "lucide-react";
import { operations } from "@repo/contracts/billing-credits";
import { DesktopCreditSource } from "@/components/billing/desktop-credit-source";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/api-client";
import type { CreditGuidance } from "@/lib/credit-guidance";
import { useI18n } from "@/lib/i18n/provider";
import { isLocalOrg } from "@/lib/identity";
import { isLocalAccountToken } from "@/lib/local-account";
import { PERSONAL_BILLING_ENTRY } from "@/lib/navigation";

type Payer = {
  ownerType: "user" | "team";
  ownerId: string;
  rechargePath: string;
  sessionToken: string;
};

type Balance = "idle" | "checking" | "unknown" | { amount: number; available: boolean };

/** A return from billing can refresh this wallet once. It never confirms a payment or starts a run. */
function WalletActions({ ownerType, ownerId, rechargePath, sessionToken }: Payer) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const personal = ownerType === "user";
  const [balance, setBalance] = React.useState<Balance>("idle");
  const pending = React.useRef<AbortController | null>(null);
  const returning = React.useRef(false);
  const check = React.useCallback(async () => {
    returning.current = false;
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBalance("checking");
    try {
      const raw = await apiRequest<unknown>(operations.getWallet.path, {
        query: ownerType === "user" ? { ownerType } : { ownerType, ownerId },
        sessionToken, signal: controller.signal, notifyCredit: false,
      });
      const { wallet } = operations.getWallet.out.parse(raw);
      if (wallet.ownerType !== ownerType || wallet.ownerId !== ownerId) throw new Error("BILLING_WALLET_SCOPE_MISMATCH");
      if (!controller.signal.aborted) {
        setBalance({ amount: wallet.availableBalance ?? wallet.balance, available: wallet.availableBalance !== undefined });
      }
    } catch {
      if (!controller.signal.aborted) setBalance("unknown");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [ownerId, ownerType, sessionToken]);

  React.useEffect(() => {
    const onFocus = () => { if (returning.current) void check(); };
    const onVisible = () => { if (document.visibilityState === "visible") onFocus(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      pending.current?.abort();
      pending.current = null;
      returning.current = false;
    };
  }, [check]);

  const open = () => {
    pending.current?.abort();
    pending.current = null;
    setBalance("idle");
    returning.current = true;
  };
  return <>
    {personal && <DesktopCreditSource compact />}
    <div className="flex flex-wrap items-center gap-1">
      <Button asChild size="sm" variant="outline" className="min-h-10">
        <a href={rechargePath} target="_blank" rel="noopener noreferrer" onClick={open}>
          {personal ? (zh ? "前往充值" : "Top up") : (zh ? "为组织充值" : "Top up for organization")}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      </Button>
      {personal && <Button asChild size="sm" variant="ghost" className="min-h-10">
        <a href={PERSONAL_BILLING_ENTRY.href} target="_blank" rel="noopener noreferrer" onClick={open}>
          {zh ? "查看订阅" : "View plans"}<ArrowUpRight aria-hidden className="size-3.5" />
        </a>
      </Button>}
      <Button type="button" variant="ghost" size="sm" className="min-h-10" disabled={balance === "checking"} onClick={() => void check()}>
        {zh ? "核对额度" : "Check balance"}
      </Button>
    </div>
    <div role="status" className="text-12 text-muted-foreground empty:hidden">
      {balance === "checking" && (zh ? "正在核对额度…" : "Checking balance…")}
      {balance === "unknown" && (zh ? "暂时无法核对额度。如已付款，请稍后再查，避免重复支付。" : "Balance unavailable. If you paid, check again later before paying again.")}
      {typeof balance === "object" && <>
        {balance.available ? (zh ? "可用额度" : "Available") : (zh ? "账面余额" : "Total balance")}
        {" "}{balance.amount.toLocaleString(locale)} Credits · {zh ? "任务尚未重发" : "Task not resent"}
      </>}
    </div>
  </>;
}

interface RecoveryProps {
  notice: CreditGuidance;
  planRecovery: boolean;
  task: { text: string; hasAttachments: boolean } | null;
  draft: "empty" | "restored" | "occupied";
  onRestore?: () => void;
}

/** Preserve the current conversation. Never invite a member to pay from a different wallet. */
export function ChatCreditRecovery({ notice, planRecovery, task, draft, onRestore }: RecoveryProps) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const { status, session, identity } = useSession();
  const account = status === "authenticated" && session && identity && identity.org.id === session.currentOrgId
    && !isLocalOrg(identity.org) && !isLocalAccountToken(session.sessionToken)
    ? session : null;
  const { ownerId, ownerType, rechargePath } = notice;
  const offline = notice.code === "credit_accounting_unavailable";
  const limited = notice.reason === "member_monthly_limit";
  const verified = !offline && !limited && account && ownerId && rechargePath &&
    ((ownerType === "user" && ownerId === account.userId) || (ownerType === "team" && ownerId === account.currentOrgId));
  const payer = verified && (ownerType === "user" || identity?.orgRole === "admin")
    ? { ownerId, ownerType, rechargePath, sessionToken: account.sessionToken } : null;

  let title = zh ? "需要确认 AI 额度" : "Check your AI credits";
  let detail = zh ? "请先核对账户余额或向管理员确认成员额度。" : "Check your balance or ask an administrator about your monthly limit.";
  if (offline) {
    title = zh ? "计费服务暂不可用" : "Billing is temporarily unavailable";
    detail = zh ? "暂时无法核对额度，请等服务恢复后再继续。" : "Please wait for billing to recover before continuing.";
  } else if (limited) {
    title = zh ? "本月成员额度不足" : "Monthly member limit reached";
    detail = zh ? "请联系组织管理员调整额度，或等下月重置。个人充值不会提高成员上限。" : "Ask an administrator to adjust the limit or wait for next month. A personal top-up won’t change this limit.";
  } else if (verified && ownerType === "team") {
    title = zh ? "上次任务因组织额度不足未完成" : "Insufficient organization credits for the last task";
    detail = payer ? (zh ? "请在新页面核对组织额度，无需个人充值。" : "Review the organization’s balance in a new tab. No personal top-up is needed.")
      : (zh ? "请联系组织管理员核对额度，无需个人充值。" : "Ask an administrator to check the organization’s balance. No personal top-up is needed.");
  } else if (payer) {
    title = zh ? "上次任务因个人额度不足未完成" : "Insufficient personal credits for the last task";
    detail = zh ? "可在新页面按需充值，或查看订阅包含的额度和费用。" : "Top up as needed or review included credits and pricing in a new tab.";
  }

  return <section data-testid="copilotkit-v2-error" className="max-h-[40dvh] shrink-0 overflow-y-auto rounded-card border border-border bg-card px-3 py-2 text-13 text-foreground">
    <div data-testid="chat-credit-recovery" className="space-y-1.5">
      <div role="alert">
        <h3 className="flex items-center gap-2 font-medium"><Wallet aria-hidden className="size-4" />{title}</h3>
        <p className="mt-1 text-12 text-muted-foreground">{detail}</p>
      </div>
      {payer && <WalletActions key={JSON.stringify([payer.ownerType, payer.ownerId])} {...payer} />}
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border-subtle pt-1.5">
        <div className="min-w-0 flex-1 basis-48 text-12">
          {task && !planRecovery && <p className="line-clamp-1 break-words font-medium">{task.text}</p>}
          <p className="text-muted-foreground">
            {planRecovery
              ? (zh ? "确认后使用「重试该步」，无需重发整个任务。" : "After checking, use Retry step to avoid resending the entire task.")
              : draft === "occupied"
                ? (zh ? "已保留当前草稿，不会自动重发。" : "Your current draft is safe. Nothing will be resent automatically.")
                : draft === "restored"
                  ? (zh ? "原文已放回输入框，请核对后手动发送。" : "Review the restored text and send it when ready.")
                  : (zh ? "确认后手动发送，不会自动重发。" : "Send manually when ready. Nothing is resent automatically.")}
            {!planRecovery && task?.hasAttachments && (zh ? " 请重新添加附件。" : " Please reattach your files.")}
          </p>
        </div>
        {onRestore && !planRecovery && draft === "empty" && <Button type="button" className="min-h-10" variant="outline" size="sm" onClick={onRestore}>
          {zh ? "放回输入框" : "Restore text"}
        </Button>}
      </div>
    </div>
  </section>;
}
