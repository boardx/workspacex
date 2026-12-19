"use client";

import * as React from "react";

/** Scope results to the exact read (organization and reporting window). */
export function useUsageRead<T>(orgId: string | null, read: (orgId: string) => Promise<T>) {
  const [revision, refresh] = React.useReducer((n: number) => n + 1, 0);
  const [result, setResult] = React.useState<{
    orgId: string;
    read: typeof read;
    revision: number;
    data: T | null;
    error: { cause: unknown } | null;
  } | null>(null);
  React.useEffect(() => {
    if (!orgId) return;
    let active = true;
    void (async () => {
      try {
        const data = await read(orgId);
        if (active) setResult({ orgId, read, revision, data, error: null });
      } catch (cause) {
        if (active) setResult({ orgId, read, revision, data: null, error: { cause } });
      }
    })();
    return () => { active = false; };
  }, [orgId, read, revision]);
  const current = result && result.orgId === orgId && result.read === read && result.revision === revision ? result : null;
  return { data: current?.data ?? null, error: current?.error ?? null, refresh };
}

export function usageShareLabel(share: number, locale: string) {
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  if (share > 0 && share < 0.001) return "<" + percent.format(0.001);
  if (share > 0.999 && share < 1) return ">" + percent.format(0.999);
  return percent.format(share);
}
