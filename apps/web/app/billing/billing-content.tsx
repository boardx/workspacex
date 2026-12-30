"use client";
import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PERSONAL_BILLING_ENTRY } from "@/lib/navigation";
import { TeamBillingOverview } from "@/components/billing/team-billing-overview";
import { PersonalPricingPage } from "@/components/billing/personal-pricing-page";
import { BillingOverview } from "@/components/billing/billing-overview";
import { useSession } from "@/components/session/session-provider";
import Link from "next/link";
import { AppShell } from "@/components/shell/app-shell";

export function BillingContent({personalPricingEnabled=false}:{personalPricingEnabled?:boolean}) {
  const router = useRouter();
  const search = useSearchParams();
  const consumed = React.useCallback(() => router.replace(PERSONAL_BILLING_ENTRY.href, { scroll: false }), [router]);
  const { session } = useSession();
  const teamRequested = search.get("ownerType") === "team";
  const teamId = teamRequested ? search.get("ownerId") : null;
  return <AppShell previewRole={null}>
    {!session ? (
      <section data-testid="billing-guest-plan-preview" className="mx-auto max-w-4xl px-6 py-8">
        <h1 className="text-20 font-semibold text-foreground">WorkSpaceX 账户与订阅</h1>
        <p className="mt-1 text-13 text-muted-foreground">
          可以先在本地体验，或登录查看个人额度与可用方案。查看方案不会产生费用。
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="text-12 font-medium text-muted-foreground">免登录体验</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">继续使用本地空间</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 从白板或个人对话开始</li>
              <li>• 访客草稿保留在当前设备上</li>
              <li>• 本地 AI 需要先配置设备和模型</li>
            </ul>
            <Link
              href="/home?guest=1"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control border border-border px-3 py-2 text-12 font-medium text-foreground transition-colors hover:bg-muted"
            >
              返回首页
            </Link>
          </div>
          <div className="rounded-xl border border-primary/50 bg-card p-5">
            <p className="text-12 font-medium text-primary">首次使用</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">注册并创建组织</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 注册不会自动上传。登录后如有待同步记录，请核对当前组织，再确认上传。</li>
              <li>• 验证邮箱后登录，即可创建第一个项目</li>
              <li>• 按组织配置使用 AI、研究与访谈工具</li>
            </ul>
            <Link
              href="/register?claim=1"
              data-testid="billing-guest-register-cta"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control bg-primary px-3 py-2 text-12 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              免费注册
            </Link>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="text-12 font-medium text-muted-foreground">已有账户</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">查看个人额度与订阅</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 查看剩余额度和当前订阅状态</li>
              <li>• 购买前核对价格、有效期和续费方式</li>
              <li>• 个人订阅与团队额度分开管理</li>
            </ul>
            <Link
              href={`/login?next=${encodeURIComponent(PERSONAL_BILLING_ENTRY.href)}`}
              data-testid="billing-guest-login-cta"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control border border-primary/40 bg-primary/10 px-3 py-2 text-12 font-medium text-primary transition-colors hover:bg-primary/20"
            >
              登录查看订阅
            </Link>
          </div>
        </div>
      </section>
    ) : session && teamRequested && !teamId ? <p role="alert">缺少组织信息，请联系管理员打开组织充值入口。</p> : session && teamId ? <TeamBillingOverview key={`${session.sessionToken}:${teamId}`} ownerId={teamId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"}/> : session && personalPricingEnabled ? <PersonalPricingPage key={`${session.currentOrgId}:${session.userId}:${session.sessionToken}`} userId={session.userId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"} onPurchaseOpened={consumed}/> : session && <BillingOverview key={`${session.currentOrgId}:${session.userId}:${session.sessionToken}`} userId={session.userId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"} onPurchaseOpened={consumed} />}
  </AppShell>;
}
