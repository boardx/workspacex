"use client";

import * as React from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useDesktopAccountService } from "@/lib/desktop-account-service";
import { isGuestLocalSession } from "@/lib/guest-chat-store";
import { useI18n } from "@/lib/i18n/provider";

export function DesktopCreditSource({ compact = false }: { compact?: boolean }) {
  const { service } = useDesktopAccountService();
  const session = useOptionalSession();
  const { t } = useI18n();
  const [confirm, setConfirm] = React.useState(false);
  if (!service) return null;
  const host = new URL(service.origin).host;
  if (compact) {
    return (
      <p className="text-12 text-muted-foreground">
        {t("shell.cloudAccount.source", { host })}{" "}
        <a className="underline" href="/settings/models">{t("shell.cloudAccount.check")}</a>
      </p>
    );
  }
  return (
    <div data-testid="desktop-credit-source" className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-muted/40 p-3 text-12">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{t("shell.cloudAccount.source", { host })}</p>
        <p className="text-muted-foreground">{t(confirm ? "shell.cloudAccount.confirm" : "shell.cloudAccount.hint")}</p>
      </div>
      {session?.status === "authenticated" && !isGuestLocalSession(session.session?.sessionToken) && (confirm ? (
        <>
          <button type="button" className="underline" onClick={() => setConfirm(false)}>{t("common.cancel")}</button>
          <button type="button" className="font-medium underline" onClick={async () => {
            await session.logout();
            window.location.replace("/login?next=%2Fsettings%2Fmodels");
          }}>{t("shell.cloudAccount.signOut")}</button>
        </>
      ) : (
        <>
          <a className="underline" href="/billing">{t("shell.cloudAccount.billing")}</a>
          <button type="button" className="underline" onClick={() => setConfirm(true)}>{t("shell.cloudAccount.change")}</button>
        </>
      ))}
    </div>
  );
}
