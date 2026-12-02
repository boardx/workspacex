"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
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

export type AidtSheetTemplateState =
  | { status: "loading" }
  | { status: "error"; retry: () => void; template?: AidtSheetTemplate }
  | { status: "ready"; template: AidtSheetTemplate; refreshing?: boolean };

type CatalogResult = { scope: string; status: "loading" | "error" | "ready"; rows?: CanvasTemplate[] };

/** Only a successful catalog read can establish that the packaged layout is the active default. */
export function useAidtSheetTemplate(code: AidtSheetCode): AidtSheetTemplateState {
  const session = useOptionalSession()?.session;
  const orgId = session?.currentOrgId;
  const scope = JSON.stringify([orgId, session?.userId, session?.sessionToken]);
  const fallback = useMemo(() => defaultAidtSheetTemplate(code), [code]);
  const [loaded, setLoaded] = useState<CatalogResult>();
  const [attempt, retry] = useReducer(n => n + 1, 0);
  useEffect(() => {
    if (!orgId) return;
    let current = true;
    // Keep a verified same-org snapshot across a focus refresh so an open editor keeps its draft.
    const pending = (status: "loading" | "error") =>
      setLoaded(last => last?.scope === scope ? { ...last, status } : { scope, status });
    const refresh = () => {
      pending("loading");
      void publishedSheets(orgId, scope).then(rows => {
        if (current) setLoaded({ scope, status: "ready", rows });
      }).catch(() => {
        if (current) pending("error");
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [orgId, scope, attempt]);
  if (!orgId) return { status: "error", retry };
  if (loaded?.scope !== scope) return { status: "loading" };
  const template = loaded.rows && (publishedAidtSheetTemplate(fallback.key, loaded.rows) ?? fallback);
  if (loaded.status === "error") return { status: "error", retry, ...(template && { template }) };
  if (!template) return { status: "loading" };
  return { status: "ready", template, ...(loaded.status === "loading" && { refreshing: true }) };
}
