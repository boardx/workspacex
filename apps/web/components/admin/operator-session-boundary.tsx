"use client";

import { Fragment, type ReactNode } from "react";
import { useOptionalSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { useI18n } from "@/lib/i18n/provider";

/** The app supplies a session. Standalone previews may render without a provider.
 * This resets local state only. Server guards authorize every read and write.
 */
export function OperatorSessionBoundary({ children }: { children: ReactNode }) {
  return useOptionalSession() ? <SessionContent>{children}</SessionContent> : children;
}

function SessionContent({ children }: { children: ReactNode }) {
  const scope = useAuthenticatedSessionScope();
  const { t } = useI18n();
  return scope === null
    ? <p role="status">{t("platformMembers.activeSession")}</p>
    : <Fragment key={scope}>{children}</Fragment>;
}
