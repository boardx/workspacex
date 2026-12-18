"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useI18n } from "@/lib/i18n/provider";
import type { AiCatalogKind } from "@/lib/ai-catalog-admin";
import { AiCatalogWorkspace } from "./ai-catalog-workspace";

export function PlatformAiCatalog({ kind }: { kind: AiCatalogKind }) {
  const revision = useAuthenticatedSessionScope();
  const [attempt, setAttempt] = useState(0);
  if (revision === null) return null;
  return (
    <Suspense fallback={null}>
      <PlatformAccess key={`${revision}:${attempt}`} kind={kind} retry={() => setAttempt(n => n + 1)} />
    </Suspense>
  );
}

function PlatformAccess({ kind, retry }: { kind: AiCatalogKind; retry: () => void }) {
  const { session } = useSession();
  const access = usePlatformAccess(session?.userId ?? null, session?.sessionToken);
  const screen = useSearchParams().get("screen");
  const { t } = useI18n();
  if (!access?.platformOperator) {
    return (
      <div className="flex items-center gap-3 p-6" role="status">
        {t(access ? "aiCatalog.platformDenied" : "aiCatalog.accessUnknown")}
        {!access && <Button size="sm" variant="outline" onClick={retry}>{t("adminCommon.retry")}</Button>}
      </div>
    );
  }
  return (
    <AiCatalogWorkspace
      key={kind}
      kind={kind}
      scope="platform"
      initialScreen={screen ?? undefined}
    />
  );
}
