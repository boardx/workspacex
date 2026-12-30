"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session/session-provider";
import { WorkspaceXButterflyLoader } from "@/components/shell/workspacex-butterfly-loader";
import { useI18n } from "@/lib/i18n/provider";
import { sanitizeReturnTo } from "@/lib/return-to";

// The form commits the session, then navigates the document. A concurrent
// router.replace can remount a deep link and consume its one-shot login state.
export const LoginDocumentNavigation = React.createContext<{ current: boolean } | null>(null);

export function LoginSessionGate({ children, next }: { children: React.ReactNode; next?: string }) {
  const router = useRouter();
  const formNavigating = React.useRef(false);
  const { status } = useSession();
  const { t } = useI18n();
  // ⚠ 已带有效会话直接访问 `/login?next=…`（例如深链跳转过来又恰好还登录着）
  // 时也要回到 `next`，而不是一律落到默认落点 `/home`——同一份净化规则见 `lib/return-to.ts`。
  const target = sanitizeReturnTo(next);

  React.useEffect(() => {
    if (status === "authenticated" && !formNavigating.current) router.replace(target);
  }, [router, status, target]);

  if (status === "authenticated") {
    return (
      <div
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-background p-6 text-13 text-muted-foreground"
        data-testid="login-session-loading"
      >
        <div className="flex w-full max-w-xs flex-col items-center gap-3.5 rounded-container border border-border-subtle/80 bg-card/85 px-8 py-9 shadow-sm backdrop-blur-md">
          <WorkspaceXButterflyLoader variant="loading" size="lg" />
          <p className="text-14 font-medium tracking-tight text-card-foreground">{t("ui.checkingYourSession")}</p>
        </div>
      </div>
    );
  }

  return <LoginDocumentNavigation.Provider value={formNavigating}>{children}</LoginDocumentNavigation.Provider>;
}
