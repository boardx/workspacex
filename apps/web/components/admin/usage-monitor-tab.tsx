"use client";
import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { usageShareLabel, useUsageRead } from "./ai-usage-read";
import { matchesPeople } from "@/components/org-admin/people-controls";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AiUsagePanel } from "./ai-usage-panel";
import { BarChart3 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useOptionalSession } from "@/components/session/session-provider";
import { memberFailure } from "@/lib/admin-member-copy";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import {
  getUsageReport, listLimitEvents,
  type UsageWindowKey,
} from "@/lib/live-org-admin";

/**
 * 用量监控 tab —— **F161 起真栈**（token-quota-and-usage delta）。
 *
 * ## 这个文件此前自己承认过什么
 *
 * 它的旧文件头逐字写着：「窗口切换只影响本地展示态（无后端），不真正拉取不同窗口的
 * 数据——mock 定死一份「本周」快照」。四个窗口按钮点起来数字纹丝不动，而那正是
 * 管理员最需要相信的一块屏。F161 把每个窗口变成一次真实聚合请求。
 *
 * ## 三处刻意与原型不同
 *
 * ① **矩阵的列不再写死**（原型是五个固定模型名）。列 = 窗口内真实出现过的模型，
 *    按用量降序；组织换了模型不会留下五个空列，也不会漏掉真正在用的那个。
 * ② **去掉了「额度用量%」那一列**。额度是**月度**的，而窗口可以是「最近 5 小时」——
 *    把 5 小时的用量除以月度额度，得到的百分比没有任何含义，却看起来非常像有含义。
 *    要看额度用量请去「成员配额」tab（那里的分母与分子同为本月）。
 * ③ **「近期限额事件」F162 起也是真的**：数据源 `limit_events` 那时才建起来。
 *    在它存在之前，这块屏保留着「尚未接入真实后端」提示而不是渲染一块「暂无事件」的
 *    空区——那会让「还没做」和「真的没发生过」在界面上长得一模一样。现在它有真来源了，
 *    空数组才第一次真的表示「本周期没有任何规则被触发」。
 */

/** 窗口枚举 → 界面标签。取值来自契约（单一事实源），标签在这里映射一次。 */

function fmt(n: number, locale: "en" | "zh-CN"): string {
  if (locale === "en") return n.toLocaleString("en");
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)} 万`;
  return n.toLocaleString();
}

/** 触顶动作的中文标签。与 `limit-rules-live.tsx` 的同一份映射同源于契约枚举。 */


export function UsageMonitorTab({ initialWindow = "week", onWindowChange }: {
  initialWindow?: UsageWindowKey;
  onWindowChange?: (window: UsageWindowKey) => void;
} = {}) {
  const { locale, t } = useI18n();
const WINDOW_LABEL: Record<UsageWindowKey, string> = {
  "5h": t("aiUsage.last5Hours"),
  today: t("aiUsage.today2"),
  week: t("aiUsage.thisWeek"),
  month: t("aiUsage.thisMonth"),
};
const WINDOWS = Object.keys(WINDOW_LABEL) as UsageWindowKey[];

const ACTION_LABEL: Record<string, string> = {
  warn: t("aiUsage.warning"), degrade: t("aiUsage.degraded"), block: t("aiUsage.blocked"), require_approval: t("aiUsage.awaitingApproval"),
};
  const session = useOptionalSession()?.session ?? null;
  const orgId = session?.currentOrgId ?? null;

  const [windowKey, setWindowKey] = React.useState<UsageWindowKey>(initialWindow);
  const readUsage = React.useCallback((id: string) => getUsageReport(id, windowKey), [windowKey]);
  const { data, error, refresh } = useUsageRead(orgId, readUsage);
  const limits = useUsageRead(orgId, listLimitEvents);
  const events = limits.data?.events ?? null;
  const [query, setQuery] = React.useState("");
  const [byUsage, setByUsage] = React.useState(false);
  const matches = matchesPeople(query);
  const rows = data?.rows.filter(r => matches(r.displayName, r.userId)) ?? [];
  if (byUsage) rows.sort((a, b) => b.total - a.total);
  const empty = data !== null && data.callCount === 0;

  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="admin-usage-tab">
      {/* 统计窗口切换 */}
      <div className="flex flex-wrap items-center gap-2" data-testid="admin-usage-window">
        <span className="text-11 text-muted-foreground">{t("aiUsage.usageWindow")}</span>
        <div className="flex flex-wrap gap-0.5 rounded-lg border border-border bg-card p-0.5">
          {WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => { setWindowKey(w); onWindowChange?.(w); }}
              data-testid={`admin-usage-window-${w}`}
              aria-pressed={windowKey === w}
              className={
                "h-6 rounded-md px-2.5 text-11 transition-colors duration-200 " +
                (windowKey === w
                  ? "bg-inverse text-inverse-foreground"
                  : "text-muted-foreground hover:text-background-foreground")
              }
            >
              {WINDOW_LABEL[w]}
            </button>
          ))}
        </div>
        {orgId && <Button size="sm" variant="ghost" disabled={!data && !error} onClick={refresh}>{t("orgOverviewRedesign.refresh")}</Button>}
        <span className="ml-auto font-mono text-10 text-muted-foreground">
          {data ? t("aiUsage.windowUnit", { window: WINDOW_LABEL[data.window] }) : orgId && !error ? t("aiUsage.loading") : "—"}
        </span>
      </div>

      {orgId && <AiUsagePanel key={orgId} orgId={orgId}/>}
      {!orgId && <p className="text-12 text-muted-foreground">{t("aiUsage.noOrganizationSelected")}</p>}

      {error && (
        <Card data-testid="admin-usage-load-failed">
          <CardContent className="p-3 text-12 text-destructive">
            {t("aiUsage.couldNotLoadUsageData")}{memberFailure(error.cause, locale)}
          </CardContent>
        </Card>
      )}

      {data && (
        <>
          {/* 四张概览卡 —— 数值来自本次窗口的聚合 */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="admin-usage-stats">
            <Card data-testid="admin-usage-stat-total">
              <CardContent className="flex flex-col gap-1.5 pt-3">
                <span className="text-11 text-muted-foreground">{t("aiUsage.totalUsage")}</span>
                <span className="font-serif text-24 font-medium">{fmt(data.totalTokens, locale)}</span>
                <span className="font-mono text-10 text-muted-foreground">{WINDOW_LABEL[data.window]}</span>
              </CardContent>
            </Card>
            <Card data-testid="admin-usage-stat-calls">
              <CardContent className="flex flex-col gap-1.5 pt-3">
                <span className="text-11 text-muted-foreground">{t("aiUsage.calls")}</span>
                <span className="font-serif text-24 font-medium">{data.callCount.toLocaleString(locale)}</span>
                <span className="font-mono text-10 text-muted-foreground">{t("aiUsage.includesFailedCalls")}</span>
              </CardContent>
            </Card>
            <Card data-testid="admin-usage-stat-failed">
              <CardContent className="flex flex-col gap-1.5 pt-3">
                <span className="text-11 text-muted-foreground">{t("aiUsage.failedCalls")}</span>
                <span className={`font-serif text-24 font-medium ${data.failedCallCount > 0 ? "text-warning" : ""}`}>
                  {data.failedCallCount.toLocaleString(locale)}
                </span>
                <span className="font-mono text-10 text-muted-foreground">{t("aiUsage.failuresCountAsCallsButNot")}</span>
              </CardContent>
            </Card>
            <Card data-testid="admin-usage-stat-active">
              <CardContent className="flex flex-col gap-1.5 pt-3">
                <span className="text-11 text-muted-foreground">{t("aiUsage.activeMembers")}</span>
                <span className="font-serif text-24 font-medium">{data.activeMemberCount}</span>
                <span className="font-mono text-10 text-muted-foreground">{t("aiUsage.membersWithCallsInThisWindow")}</span>
              </CardContent>
            </Card>
          </div>

          {/* 按人 × 模型矩阵 */}
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <BarChart3 aria-hidden className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-14 font-semibold">{t("aiUsage.memberModel2")}</h2>
              <span className="ml-auto text-10 text-muted-foreground">
                {t("aiUsage.seeQuotaUsageInMemberQuotas")}
              </span>
            </div>
            {!empty && <div className="flex flex-wrap items-center gap-3">
              <Input type="search" className="min-w-0 flex-1 basis-48" aria-label={t("orgPeople.subjectSearch")}
                placeholder={t("orgPeople.subjectSearch")} value={query} onChange={e=>setQuery(e.currentTarget.value)} />
              <label className="flex items-center gap-1.5 text-12"><input type="checkbox" checked={byUsage} onChange={e=>setByUsage(e.currentTarget.checked)} />{t("orgPeople.actualMembers")}</label>
            </div>}
            <Card>
              <CardContent className="min-w-0 max-w-full overflow-x-auto p-0">
                {empty ? (
                  <p className="p-4 text-12 text-muted-foreground" data-testid="admin-usage-empty">
                    {t("aiUsage.emptyWindow", { window: WINDOW_LABEL[data.window] })}
                  </p>
                ) : (
                  <Table className="w-full min-w-[560px] border-collapse text-11" data-testid="admin-usage-matrix">
                    <TableHeader>
                      <TableRow className="border-b border-border bg-panel text-11 text-muted-foreground">
                        <TableHead className="px-3 py-2 text-left font-medium">{t("aiUsage.member")}</TableHead>
                        {data.models.map((m) => (
                          <TableHead key={m} className="px-2 py-2 text-right font-mono font-medium">{m}</TableHead>
                        ))}
                        <TableHead className="px-2 py-2 text-right font-medium">{t("aiUsage.total")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {!rows.length && <TableRow><TableCell colSpan={data.models.length+2} className="p-4 text-center"><span role="status">{t("orgPeople.noMatches")}</span></TableCell></TableRow>}
                      {rows.map((r) => (
                        <TableRow
                          key={r.userId}
                          className="border-b border-border-subtle"
                          data-testid={`admin-usage-matrix-row-${r.userId}`}
                        >
                          <TableCell className="px-3 py-2 font-medium">{r.displayName}</TableCell>
                          {r.perModel.map((v, i) => (
                            <TableCell key={data.models[i]} className="px-2 py-2 text-right font-mono text-muted-foreground">
                              {fmt(v, locale)}
                            </TableCell>
                          ))}
                          <TableCell className="px-2 py-2 text-right font-mono font-medium">{fmt(r.total, locale)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </section>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <Card data-testid="admin-usage-model-distribution">
              <CardContent className="flex flex-col gap-2.5 pt-4">
                <span className="text-12 font-medium">{t("aiUsage.byModel2")}</span>
                {data.distribution.length === 0 && (
                  <span className="text-11 text-muted-foreground">{t("aiUsage.noCallsInThisWindow")}</span>
                )}
                {data.distribution.map((m) => {
                  const pct = Math.min(100, Math.max(0, m.share * 100));
                  return (
                    <div key={m.modelId} data-testid={`admin-usage-distribution-${m.modelId}`}>
                      <div className="mb-1 flex items-center gap-2 text-11">
                        <span className="min-w-0 flex-1 break-all font-mono">{m.modelId}</span>
                        <span className="tabular-nums">{t("orgPeople.modelUsage", {count:m.tokens.toLocaleString(locale)})}</span>
                        <span className="font-mono text-10">{usageShareLabel(m.share,locale)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div className="h-full rounded-full bg-inverse" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card data-testid="admin-usage-recent-events">
              <CardContent className="flex flex-col gap-2.5 pt-4">
                <span className="text-12 font-medium">{t("aiUsage.recentLimitEvents")}</span>
                {limits.error && <div role="alert" className="flex flex-wrap items-center gap-2 text-12 text-muted-foreground" data-testid="admin-usage-events-failed">
                  {t("adminOverview.limitFailure", { error: memberFailure(limits.error.cause, locale) })}
                  <Button size="xs" variant="outline" onClick={limits.refresh}>{t("orgPeople.reloadLimits")}</Button>
                </div>}
                {events === null && !limits.error && <span className="text-11 text-muted-foreground">{t("aiUsage.loading")}</span>}
                {events !== null && events.length === 0 && (
                  <span className="text-11 text-muted-foreground" data-testid="admin-usage-events-empty">
                    {t("aiUsage.noLimitRulesTriggeredRecently")}
                  </span>
                )}
                {(events ?? []).map((ev) => (
                  <div key={ev.eventId} className="flex items-start gap-2"
                    data-testid={`admin-usage-event-${ev.eventId}`}>
                    <Badge tone={ev.actionTaken === "block" ? "danger" : ev.actionTaken === "warn" ? "warning" : "primary"}>
                      {Object.prototype.hasOwnProperty.call(ACTION_LABEL, ev.actionTaken) ? ACTION_LABEL[ev.actionTaken] : ev.actionTaken}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <p className="text-11 leading-relaxed">
                        {t("aiUsage.limitReached", { subject: ev.subjectRef, observed: fmt(ev.observedTokens, locale), threshold: fmt(ev.thresholdTokens, locale) })}
                      </p>
                      <p className="font-mono text-9 text-muted-foreground">
                        {ev.occurredAt}
                        {/* 规则已删时 ruleId 是空串——事件仍然是真的，如实说「规则已删除」 */}
                        {ev.ruleId === "" ? t("aiUsage.ruleDeleted") : t("aiUsage.ruleRef", { id: ev.ruleId.slice(0, 8) })}
                      </p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
