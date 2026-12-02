"use client";

import { useEffect, useMemo, useState } from "react";
import { defaultAidtSheetTemplate, type AidtSheetCode, type AidtSheetTemplate } from "@repo/contracts/aidt-sheet-templates";
import { useOptionalSession } from "@/components/session/session-provider";
import { listCanvasTemplates, type CanvasTemplate } from "@/lib/live-canvas";

export function publishedAidtSheetTemplate(key: string, rows: readonly CanvasTemplate[]) {
  // The catalog lists both a platform master and the organization's adopted versions.
  // Scope has priority over version: the two have independent version histories.
  return rows.filter(row => row.key === key && row.status === "published")
    .sort((a, b) => Number(a.platform) - Number(b.platform) || b.version - a.version)[0];
}

const requests = new Map<string, Promise<CanvasTemplate[]>>();

function publishedSheets(orgId: string, scope: string) {
  const pending = requests.get(scope);
  if (pending) return pending;
  const request = listCanvasTemplates({ orgId, filter: "published", forBinding: true })
    .then(response => response.templates)
    .finally(() => requests.delete(scope));
  requests.set(scope, request);
  return request;
}

/** The packaged blank sheet also works offline. Session-owned layouts are never
 * shown across orgs/accounts; revisiting the screen refreshes the published version. */
export function useAidtSheetTemplate(code: AidtSheetCode): AidtSheetTemplate {
  const session = useOptionalSession()?.session;
  const orgId = session?.currentOrgId;
  const scope = JSON.stringify([orgId, session?.userId, session?.sessionToken]);
  const fallback = useMemo(() => defaultAidtSheetTemplate(code), [code]);
  const [loaded, setLoaded] = useState<{ scope: string; rows: CanvasTemplate[] }>();
  useEffect(() => {
    if (!orgId) return;
    let current = true;
    const refresh = () => {
      void publishedSheets(orgId, scope).then(rows => {
        if (current) setLoaded({ scope, rows });
      }).catch(() => {
        if (current) setLoaded(undefined);
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [orgId, scope]);
  return (loaded?.scope === scope && publishedAidtSheetTemplate(fallback.key, loaded.rows)) || fallback;
}
