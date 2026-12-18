"use client";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrganizationSection } from "@/components/org-admin/organization-content";
import { useI18n } from "@/lib/i18n/provider";
import type { GetUsageReportOut, UsageWindowKey } from "@/lib/live-org-admin";

const COLORS = ["brand-ink", "success", "ai", "warning", "muted-foreground", "brand-warm"];

/** A single model can be smaller than the display precision. Never present its usage as zero. */
function ModelBreakdown({ usage }: { usage: GetUsageReportOut }) {
  const { t, locale } = useI18n();
  const number = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  let previous = 0;
  const rows = usage.distribution.map((model, index) => {
    const color = "hsl(var(--" + COLORS[index % COLORS.length] + "))";
    const from = previous;
    const share = usage.totalTokens ? Math.min(1, Math.max(0, model.tokens / usage.totalTokens)) : 0;
    previous = Math.min(100, previous + share * 100);
    const amount = share > 0 && share < 0.001 ? "<" + percent.format(0.001)
      : share > 0.999 && share < 1 ? ">" + percent.format(0.999) : percent.format(share);
    return { ...model, color, amount, segment: color + " " + from + "% " + previous + "%" };
  });
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-center gap-6 p-5">
      <div className="grid aspect-square w-44 shrink-0 place-items-center rounded-full p-4"
        data-testid="admin-usage-ring" aria-hidden="true"
        style={{ background: "conic-gradient(" + [...rows.map(row => row.segment), "hsl(var(--muted)) 0"].join(",") + ")" }}>
        <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-card">
          <strong className="text-center text-16 tabular-nums">{number.format(usage.totalTokens)}</strong>
          <span className="text-11 text-muted-foreground">{t("orgOverviewRedesign.tokenCount")}</span>
        </div>
      </div>
      <div className="min-w-0 flex-1 basis-64 overflow-auto">
        <table className="w-full text-left text-12 tabular-nums">
          <thead className="text-muted-foreground">
            <tr>{(["model", "tokenCount", "share"] as const).map(key => <th key={key} scope="col" className="pb-2 text-right font-medium first:text-left">{t(`orgOverviewRedesign.${key}`)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(row => (
              <tr key={row.modelId}>
                <th scope="row" className="py-2.5 text-left font-medium">
                  <span className="flex items-center gap-2 break-all"><i className="h-2 w-2 shrink-0 rounded-sm" style={{background: row.color}} />{row.modelId}</span>
                </th>
                <td className="pl-3 text-right">{number.format(row.tokens)}</td>
                <td className="pl-3 text-right text-muted-foreground">{row.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OverviewUsageDistribution({ usage, error, window: usageWindow, onWindowChange, onRefresh }: {
  usage: GetUsageReportOut | null; error: boolean; window: UsageWindowKey;
  onWindowChange: (window: UsageWindowKey) => void; onRefresh: () => void;
}) {
  const { t } = useI18n();
  return <OrganizationSection testId="admin-overview-model-usage" title={t("orgOverviewRedesign.modelUsage")} actions={<>
    <div role="group" aria-label={t("orgOverviewRedesign.usagePeriod")} className="flex flex-wrap gap-1 rounded-lg bg-muted/40 p-1">
      {(["today","week","month"] as const).map(window => <Button key={window} size="xs"
        variant={usageWindow === window ? "primary" : "ghost"} aria-pressed={usageWindow === window}
        onClick={() => onWindowChange(window)}>{t(window === "today" ? "aiUsage.today" : window === "week" ? "aiUsage.thisWeek" : "aiUsage.thisMonth")}</Button>)}
    </div>
    <Button size="icon" variant="ghost" aria-label={t("orgOverviewRedesign.refresh")} disabled={!usage && !error}
      onClick={onRefresh}><RefreshCw aria-hidden className="h-4 w-4" /></Button>
  </>}>
    {error ? <p role="alert" className="p-5 text-13 text-muted-foreground">{t("adminOverview.dependencyFailure")}</p>
      : !usage ? <div data-testid="admin-overview-usage-loading" className="m-5 h-44 animate-pulse rounded-lg bg-muted/50" />
      : usage.distribution.length === 0 ? <p className="px-5 py-10 text-center text-13 text-muted-foreground" data-testid="admin-overview-model-usage-empty">{t("orgOverviewRedesign.noModels")}</p>
      : <ModelBreakdown usage={usage} />}
  </OrganizationSection>;
}
