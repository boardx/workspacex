"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session/session-provider";
import { WorkspaceXButterflyLoader } from "@/components/shell/workspacex-butterfly-loader";
import { useI18n } from "@/lib/i18n/provider";
import { sanitizeReturnTo } from "@/lib/return-to";

export function LoginSessionGate({ children, next }: { children: React.ReactNode; next?: string }) {
  const router = useRouter();
  const { status } = useSession();
  const { t } = useI18n();
  // ⚠ 已带有效会话直接访问 `/login?next=…`（例如深链跳转过来又恰好还登录着）
  // 时也要回到 `next`，而不是一律落到默认落点 `/home`——同一份净化规则见 `lib/return-to.ts`。
  const target = sanitizeReturnTo(next);

  React.useEffect(() => {
    if (status === "authenticated") router.replace(target);
  }, [router, status, target]);

  if (status === "authenticated") {
    return (
      <div
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-background p-6 text-13 text-muted-foreground"
        data-testid="login-session-loading"
      >
        <div className="flex w-full max-w-sm flex-col items-center gap-4 rounded-container border border-border-subtle bg-card/85 px-8 py-8 shadow-md backdrop-blur">
          <WorkspaceXButterflyLoader variant="loading" size="lg" showProgressTrack />
          <p className="text-14 font-medium text-card-foreground">{t("ui.checkingYourSession")}</p>
        </div>
      </div>
    );
  }

  return children;
}
