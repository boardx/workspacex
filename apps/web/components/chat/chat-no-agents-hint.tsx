"use client";

import { useOptionalSession } from "@/components/session/session-provider";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";

export function ChatNoAgentsHint({ className, testId }: { className?: string; testId: string }) {
  const session = useOptionalSession();
  const { t } = useI18n();
  const canManageAgents = session?.identity?.orgRole === "admin";

  return (
    <p className={cn("text-11 text-muted-foreground", className)} data-testid={testId}>
      {t("chatComposer.noAgents")}
      {canManageAgents ? (
        <a href="/org-admin/agent?screen=manage" className="ms-1 text-primary underline">
          {t("chatComposer.manageOrgAgents")}
        </a>
      ) : (
        <> {t("chatComposer.askOrgAdminForAgent")}</>
      )}
    </p>
  );
}
