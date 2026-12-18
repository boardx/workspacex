"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, ShieldCheck, Sparkles, Users } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { useSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";

function OrganizationSettingsView(): React.ReactElement {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const { identity, session } = useSession();
  const isGuest = isGuestLocalSession(session?.sessionToken);
  const isAdmin = !isGuest && identity?.orgRole === "admin";
  const orgName = identity?.org.name ?? (isZh ? "本地访客空间" : "Local Workspace");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-6" data-testid="settings-organization-page">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Building2 aria-hidden className="h-5 w-5 text-primary" />
          <h1 className="text-20 font-semibold tracking-tight text-foreground">
            {isZh ? "组织与团队空间设置" : "Organization & Team Settings"}
          </h1>
        </div>
        <p className="text-13 text-muted-foreground">
          {isZh
            ? "管理当前工作空间、团队成员协作权限以及组织知识大脑同步。"
            : "Manage your current workspace, team collaboration permissions, and Organization Brain sync."}
        </p>
      </header>

      <section className="rounded-container border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-0.5 text-11 font-medium text-primary">
              <ShieldCheck aria-hidden className="h-3.5 w-3.5" />
              {isGuest
                ? (isZh ? "本地离线体验空间" : "Local Guest Workspace")
                : (isZh ? "已登录团队空间" : "Authenticated Organization")}
            </span>
            <h2 className="pt-1 text-16 font-semibold text-foreground">{orgName}</h2>
            <p className="text-12 leading-relaxed text-muted-foreground">
              {isGuest
                ? (isZh
                  ? "当前所有对话、知识图谱与文档均加密存储在您的本机设备。免费注册或登录账号后，可一键创建团队组织、获赠 1,000 初始积分并邀请同事共享组织大脑。"
                  : "All chats, knowledge graph entries, and files are stored locally on your device. Sign up or sign in to create a team organization with 1,000 free credits and invite teammates.")
                : (isZh
                  ? "您可以在组织大脑中查阅跨项目沉淀的共享知识，或前往管理后台配置成员与模型权限。"
                  : "Browse shared organization knowledge in Organization Brain, or open admin settings to manage members and capabilities.")}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-border-subtle pt-4">
          {isGuest ? (
            <>
              <Button asChild size="sm" variant="primary" data-testid="settings-org-register">
                <Link href="/register?claim=1">
                  <Sparkles aria-hidden className="mr-1.5 h-3.5 w-3.5" />
                  {isZh ? "免费注册并创建团队（赠 1,000 积分）" : "Sign Up & Create Team (1,000 Credits)"}
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" data-testid="settings-org-login">
                <Link href="/login">{isZh ? "登录已有账号" : "Sign In"}</Link>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href="/brain?tab=organization">{isZh ? "查看本机组织大脑镜像" : "View Local Org Brain"}</Link>
              </Button>
            </>
          ) : (
            <>
              {isAdmin ? (
                <Button asChild size="sm" variant="primary" data-testid="settings-org-members">
                  <Link href="/org-admin/members">
                    <Users aria-hidden className="mr-1.5 h-3.5 w-3.5" />
                    {isZh ? "管理成员与邀请" : "Manage Members & Invites"}
                  </Link>
                </Button>
              ) : null}
              <Button asChild size="sm" variant="outline">
                <Link href="/brain?tab=organization">{isZh ? "打开组织大脑" : "Open Organization Brain"}</Link>
              </Button>
              <Button asChild size="sm" variant="ghost">
                <Link href="/settings/models">{isZh ? "模型与路由设置" : "Model & Routing Settings"}</Link>
              </Button>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

export default function OrganizationSettingsPage(): React.ReactElement {
  return (
    <AppShell previewRole={null}>
      <OrganizationSettingsView />
    </AppShell>
  );
}
