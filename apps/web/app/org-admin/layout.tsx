"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";
import { useSession } from "@/components/session/session-provider";

export default function OrgAdminLayout({ children }: { children: ReactNode }) {
  const { status, identity, session } = useSession();
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const pathname = usePathname();
  const router = useRouter();
  const isGuestLocal = isGuestLocalSession(session?.sessionToken);
  const canAccess = status === "authenticated" && identity?.orgRole === "admin" && !isGuestLocal;

  useEffect(() => {
    if (status !== "authenticated" || !identity || canAccess || isGuestLocal) return;
    if (pathname === "/org-admin/agent" || pathname === "/org-admin/skill") {
      router.replace(pathname.slice("/org-admin".length) + window.location.search);
    } else {
      router.replace("/home");
    }
  }, [status, identity, canAccess, isGuestLocal, pathname, router]);

  if (isGuestLocal) {
    return (
      <main
        className="flex min-h-screen w-full items-center justify-center bg-background p-6"
        data-testid="org-admin-guest-denied"
      >
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-border bg-card p-8 text-center shadow-sm">
          <h1 className="text-16 font-semibold text-foreground">
            {isZh ? "需要组织管理员权限" : "Organization Administrator Required"}
          </h1>
          <p className="text-12 leading-relaxed text-muted-foreground">
            {isZh
              ? "当前处于本机访客体验态，无法访问组织管理后台。请登录具有组织管理员权限的账号后继续。"
              : "You are currently in local guest mode. Sign in with an organization administrator account to access organization settings."}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <Link
              href="/login"
              className="inline-flex h-8 items-center rounded-control bg-primary px-3.5 text-12 font-medium text-primary-foreground transition-colors duration-fast hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isZh ? "前往登录" : "Sign In"}
            </Link>
            <Link
              href="/home"
              className="inline-flex h-8 items-center rounded-control border border-border bg-panel px-3.5 text-12 font-medium text-foreground transition-colors duration-fast hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isZh ? "返回工作台" : "Back to Workspace"}
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (status === "dependency-failed" || status === "anonymous") {
    return <AppShell management previewRole={null}>{null}</AppShell>;
  }

  return canAccess ? children : null;
}
