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
        <h1 className="text-20 font-semibold text-foreground">WorkspaceX 成长方案对比</h1>
        <p className="mt-1 text-13 text-muted-foreground">
          先免登录在本地自由体验，随时免费注册同步上云，团队协作时按需升级专业版或团队版。
        </p>
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="text-12 font-medium text-muted-foreground">阶段 1 · 免登录</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">本地访客版（免费）</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 2D 无限白板 &amp; 3D 个人办公空间</li>
              <li>• 飞机/离线模式 Yjs 本地持久化</li>
              <li>• 本机 Ollama 与本地语音模型推理</li>
            </ul>
            <Link
              href="/workspace/messages?guest=1"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control border border-border px-3 py-2 text-12 font-medium text-foreground transition-colors hover:bg-muted"
            >
              继续本地免费体验
            </Link>
          </div>
          <div className="rounded-xl border border-primary/50 bg-card p-5">
            <p className="text-12 font-medium text-primary">阶段 2 · 个人上云</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">注册个人版（免费起步）</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 一键认领全部本地离线创作上云</li>
              <li>• 桌面端 + 浏览器端跨设备实时同步</li>
              <li>• 云端大模型、研究/访谈/问卷工作流</li>
            </ul>
            <Link
              href="/register?claim=1"
              data-testid="billing-guest-register-cta"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control bg-primary px-3 py-2 text-12 font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
            >
              免费注册并认领上云
            </Link>
          </div>
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="text-12 font-medium text-muted-foreground">阶段 3 · 专业与团队</p>
            <h2 className="mt-1 text-16 font-semibold text-foreground">Pro / Team 专业团队版</h2>
            <ul className="mt-3 space-y-1.5 text-12 text-muted-foreground">
              <li>• 多人 2D/3D 实时协作与高清语音会议</li>
              <li>• 旗舰 AI 模型高额度与组织知识库</li>
              <li>• 团队成员权限、点数配额与合规审计</li>
            </ul>
            <Link
              href="/login?next=%2Fbilling"
              data-testid="billing-guest-login-cta"
              className="mt-4 inline-flex w-full items-center justify-center rounded-control border border-primary/40 bg-primary/10 px-3 py-2 text-12 font-medium text-primary transition-colors hover:bg-primary/20"
            >
              登录升级专业/团队版
            </Link>
          </div>
        </div>
      </section>
    ) : session && teamRequested && !teamId ? <p role="alert">缺少组织信息，请联系管理员打开组织充值入口。</p> : session && teamId ? <TeamBillingOverview key={`${session.sessionToken}:${teamId}`} ownerId={teamId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"}/> : session && personalPricingEnabled ? <PersonalPricingPage key={`${session.currentOrgId}:${session.userId}:${session.sessionToken}`} userId={session.userId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"} onPurchaseOpened={consumed}/> : session && <BillingOverview key={`${session.currentOrgId}:${session.userId}:${session.sessionToken}`} userId={session.userId} sessionToken={session.sessionToken} openOnReady={search.get("purchase") === "1"} onPurchaseOpened={consumed} />}
  </AppShell>;
}
