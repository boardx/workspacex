"use client";
import * as React from "react";
import { Activity, BarChart3, ArrowUpRight, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { useUsageRead } from "./ai-usage-read";
import { matchesPeople } from "@/components/org-admin/people-controls";
import { Input } from "@/components/ui/input";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { OrganizationSection, OrganizationStatCard } from "@/components/org-admin/organization-content";
import { ActivityScrollViewport } from "./activity-scroll-viewport";
import { OverviewUsageDistribution } from "./overview-usage-distribution";
import { useOptionalSession } from "@/components/session/session-provider";
import { describeFailure } from "@/lib/design-failure";
import { memberRoleLabel } from "@/lib/admin-member-copy";
import { useI18n } from "@/lib/i18n/provider";
import { getUsageReport, listOrgMembers, listLimitEvents, type UsageWindowKey } from "@/lib/live-org-admin";
import { queryProvenance } from "@/lib/live-provenance";
import { provenanceEventLabel } from "@/lib/provenance-labels";

/**
 * #1182 起总览屏三格接真后端；2026-08-30 起「异常待处理」也接上（F162 `listLimitEvents`
 * 落地之后）——整屏因此**不再是混合态**，见本文件与 `overview-screen.tsx` 的改动。
 *
 * 人类 2026-08-14 对 Q-12 的裁决：归属选 A（屏内容留给 phase-03），
 * **但**已经有真后端的格子现在就接，不等 phase-03；且落地时要显式标注
 * 哪几格是真、哪几格还是演示——别让界面看起来「整屏已完成」。
 *
 *   本月 token 消耗  `GET /organizations/:orgId/usage`.totalTokens        （F159+F161）
 *   活跃成员        同上 `.activeMemberCount`                            （F161）
 *   活动流          `GET /provenance`                                    （F03/F08）
 *   限额事件        `GET /organizations/:orgId/limit-events`             （F162）
 *
 * ## 「限额事件」不是「异常检测」
 *
 * phase-03 F15（越权调用识别、额度异常的模式识别）仍未落地——这里读到的是**已经存在**
 * 的限额规则触发记录（F162），是「组织自己设的阈值被越过」，不是「系统主动判定出一条
 * 反常行为」。两者是不同的能力，命名上不该混为一谈，所以这块的标题就叫「限额事件」，
 * 不叫「异常待处理」——那个名字要留给 F15 真正落地的那一天。
 *
 * ## 「活跃成员」不是「成员总数」
 *
 * 契约逐字：「窗口内**有过调用**的人数——不是组织成员总数」。所以这里绝不能顺手换成
 * `listOrgMembers().length`——那个数永远更大、永远更好看，且没有任何东西会发现它错了。
 *
 * ## 活动流的两个折衷（是折衷，不是遗漏）
 *
 * ① `ProvenanceEvent` 没有自由文本的「做了什么」，只有闭集 `type` + `target` 二元组。
 *    文案由 `type` 推导（`provenance-labels.ts`），那份表对枚举穷尽且有断言守着——
 *    漏一个类型会渲染空白，而空白在审计流里读作「这条没事发生」。
 * ② `actorId` 不是显示名，要靠 `listOrgMembers` 映射。**映射不到就显示 id**，
 *    不隐藏该行：隐藏会让审计流少掉记录，那比显示一个丑 id 严重得多
 *    （已离开组织的人、系统身份，都会映射不到）。
 *
 * ## 为什么整个组件用 `key={orgId}` 包一层，而不是在 effect 里清空 state（PR #2425 二轮独立审查）
 *
 * 第一版修法是「`orgId` 一变，两个 effect 里各自同步清空自己的 state」。独立审查指出这
 * 仍然太晚：`orgId` 变化触发的那次渲染，`useEffect` 是**提交之后**才跑的被动效果——
 * 这中间存在一次「新组织身份 + 旧组织数据（用量/活动流/限额事件，都是审计级别的敏感
 * 信息）」被真实提交到屏幕的渲染，只是测试里的 `act()` 会把它和后续的 effect 更新
 * 一起 flush 掉，看不出来，不代表真实浏览器不会画出这一帧。
 *
 * 真正的堵法是让「这份数据属于哪个组织」变成渲染时的结构性事实，而不是靠事后清空。
 * 做法是把真正持有 state 的部分整体挪进 `OverviewLiveInner`，由外层 `OverviewLive`
 * 用 `key={orgId}` 挂载它——`orgId` 一变，旧实例连同它的全部 state 被 React 直接丢弃，
 * 换一个从初始 state（全部是 `null`，即「还没有任何数据」）开始的全新实例，这个替换
 * 发生在同一次协调里，不存在中间态可以被提交。
 */

const ACTIVITY_LIMIT = 20;
const getActivity = (orgId: string) => queryProvenance(orgId, ACTIVITY_LIMIT);

export function OverviewLive() {
  const orgId = useOptionalSession()?.session?.currentOrgId ?? null;
  // `key={orgId}` 是这里的重点：见上方文件头注「为什么用 key 而不是 effect 清空」。
  return <OverviewLiveInner key={orgId ?? "__no_org__"} orgId={orgId} />;
}

/**
 * 只持有「这一个 orgId 的数据」——`orgId` 变化时整个实例被外层的 `key` 换掉重新挂载，
 * 初始 state 永远是全 `null`（「还没有任何数据」），不存在跨组织残留的可能。
 */
function OverviewLiveInner({ orgId }: { orgId: string | null }) {
  const { t, locale } = useI18n();
  const fmt = new Intl.NumberFormat(locale);
  const [usageWindow, setUsageWindow] = React.useState<UsageWindowKey>("month");

  const period = t(usageWindow === "today" ? "aiUsage.today" : usageWindow === "week" ? "aiUsage.thisWeek" : "aiUsage.thisMonth");
  const ACTION_LABEL: Record<string, string> = {
    warn: t("aiUsage.warning"), degrade: t("aiUsage.degraded"),
    block: t("aiUsage.blocked"), require_approval: t("aiUsage.awaitingApproval"),
  };
  const readUsage = React.useCallback((id: string) => getUsageReport(id, usageWindow), [usageWindow]);
  const usage = useUsageRead(orgId, readUsage);
  const members = useUsageRead(orgId, listOrgMembers);
  const activity = useUsageRead(orgId, getActivity);
  const limits = useUsageRead(orgId, listLimitEvents);
  const limitEvents = limits.data?.events;
  const limitError = limits.error;
  const [expanded, setExpanded] = React.useState(false);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const userId = useOptionalSession()?.session?.userId;
  const [mine, setMine] = React.useState(false);
  const [role, setRole] = React.useState("");
  const [query, setQuery] = React.useState("");
  const names = React.useMemo(() => new Map(members.data?.members.map(m => [m.userId, m])), [members.data]);
  const blockingCount = limitEvents?.filter((e) => e.actionTaken === "block" || e.actionTaken === "degrade").length ?? null;

  const usageHref = "/admin/members?tab=usage&window=" + usageWindow;
  const roles: string[] = members.data ? Array.from(new Set(activity.data?.events.map(event => names.get(event.actorId)?.orgRole ?? "left"))) : [];
  const selectedRole = roles.includes(role) ? role : "";
  const roleLabel = (key: string) => key === "left" ? t("adminOverview.leftOrg") : memberRoleLabel(key,t);
  const matches = matchesPeople(query);
  const events = activity.data?.events.filter(event => {
    const who = names.get(event.actorId);
    return (!mine || event.actorId === userId) && (!selectedRole || (who?.orgRole ?? "left") === selectedRole)
      && matches(who?.displayName ?? "", event.actorId, provenanceEventLabel(event.type, locale),
        members.data ? roleLabel(who?.orgRole ?? "left") : t("orgPeople.unknownRole"),
        new Date(event.at).toLocaleString(locale));
  }) ?? [];
  return (
    <>
      {/* ── 三块真指标 ── */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="admin-overview-live-metrics">
        <MetricCard href="/org-admin/members" testid="admin-overview-metric-total-members" label={t("orgOverviewRedesign.members")} value={members.data ? fmt.format(names.size) : null} foot={members.data ? t("orgOverviewRedesign.adminCount", { count: [...names.values()].filter(m => m.orgRole === "admin").length }) : null} error={members.error !== null} icon={Users}/>
        <MetricCard
          href={usageHref} testid="admin-overview-metric-tokens"
          label={usageWindow === "month" ? t("adminOverview.tokens") : t("orgOverviewRedesign.tokens",{period})}
          icon={BarChart3}
          value={usage.data ? fmt.format(usage.data.totalTokens) : null}
          foot={usage.data ? t("adminOverview.calls", { calls: fmt.format(usage.data.callCount), failed: fmt.format(usage.data.failedCallCount) }) : null}
          error={usage.error !== null}
        />
        <MetricCard
          href={usageHref} testid="admin-overview-metric-members"
          label={t("aiUsage.activeMembers")}
          icon={Activity}
          value={usage.data ? t("adminOverview.people", { count: fmt.format(usage.data.activeMemberCount) }) : null}
          // 说清楚它是什么，否则「活跃成员 3 人」会被读成「组织只有 3 个人」。
          foot={usageWindow === "month" ? t("adminOverview.activeFoot") : t("orgOverviewRedesign.activeHint",{period})}
          error={usage.error !== null}
        />
        <MetricCard
          href="/admin/members?tab=policy" testid="admin-overview-metric-anomaly"
          label={t("adminOverview.limitEvents")}
          icon={ShieldAlert}
          value={limitEvents ? t("adminOverview.items", { count: fmt.format(limitEvents.length) }) : null}
          foot={
            limitEvents
              ? blockingCount !== null && blockingCount > 0
                ? t("adminOverview.blocked", { count: fmt.format(blockingCount) })
                : t("adminOverview.noBlocked")
              : null
          }
          error={limitError !== null}
        />
      </section>

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(20rem,1fr)]">
      <OverviewUsageDistribution usage={usage.data} error={usage.error !== null} window={usageWindow} onWindowChange={setUsageWindow} onRefresh={usage.refresh}/>

      {/* ── 限额事件（F162 真数据；不是 phase-03 F15 的异常检测） ── */}
      <OrganizationSection testId="admin-overview-anomalies" title={t("adminOverview.limitEvents")}
        actions={<>
          <Button size="xs" variant="ghost" disabled={!limitEvents && !limitError} onClick={limits.refresh}>{t("orgPeople.reloadLimits")}</Button>
          <Link className="text-12 font-medium text-accent-foreground transition-colors duration-fast hover:underline" href="/admin/members?tab=policy">{t("adminMemberQuotas.policy")} ↗</Link></>}>
          <div className="flex max-h-64 flex-col gap-2 overflow-auto px-5 py-3">
            {!limitEvents && !limitError && <div className="h-24 animate-pulse rounded-lg bg-muted" />}
            {limitError && (
              <p className="text-12 text-muted-foreground" data-testid="admin-overview-anomalies-load-failed">
                {t("adminOverview.limitFailure", { error: describeFailure(limitError.cause, locale) })}
              </p>
            )}
            {limitEvents?.length === 0 && (
              <p className="text-12 text-muted-foreground" data-testid="admin-overview-anomalies-empty">
                {t("aiUsage.noLimitRulesTriggeredRecently")}
              </p>
            )}
            {(limitEvents ?? []).slice(0, 5).map((ev, i) => (
              <div key={ev.eventId} data-testid={`admin-overview-anomaly-${ev.eventId}`}>
                <div className="flex items-start gap-2 py-1.5">
                  <Badge tone={ev.actionTaken === "block" ? "danger" : ev.actionTaken === "warn" ? "warning" : "primary"}>
                    <ShieldAlert aria-hidden className="mr-1 h-3 w-3" />
                    {ACTION_LABEL[ev.actionTaken] ?? ev.actionTaken}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-12 leading-relaxed">
                      {t("aiUsage.limitReached", { subject: ev.subjectRef, observed: fmt.format(ev.observedTokens), threshold: fmt.format(ev.thresholdTokens) })}
                    </p>
                    <p className="font-mono text-10 text-muted-foreground">
                      {new Date(ev.occurredAt).toLocaleString(locale)}
                      {ev.ruleId === "" ? t("aiUsage.ruleDeleted") : t("aiUsage.ruleRef", { id: ev.ruleId.slice(0, 8) })}
                    </p>
                  </div>
                </div>
                {i < Math.min(5, limitEvents?.length ?? 0) - 1 && <Separator />}
              </div>
            ))}
            {limitEvents && limitEvents.length > 5 && (
              <a
                href="/admin/members?tab=policy"
                className="self-start text-11 text-primary transition-colors duration-base hover:underline"
                data-testid="admin-overview-anomalies-more"
              >
                {t("adminOverview.moreLimits", { count: fmt.format(limitEvents.length) })}
              </a>
            )}
          </div>
      </OrganizationSection>
      </div>

      <OrganizationSection title={t("orgOverviewRedesign.recentActivity")} testId="admin-overview-activity"
        description={activity.data && <span role="status" className="tabular-nums">
          {t("adminOverview.recentScope", { limit: ACTIVITY_LIMIT, count: events.length, total: activity.data.events.length })}
        </span>}
        actions={<>
        {!!activity.data?.events.length && <Input ref={searchRef} type="search" className="h-8 min-w-0 w-60 max-w-full" aria-label={t("orgPeople.auditSearch")}
          placeholder={t("adminOverview.searchHint")} value={query} onChange={e => { setQuery(e.currentTarget.value); setExpanded(false); }} />}
        {roles.length > 0 && <select className="rounded-control border border-border bg-card px-2 py-1.5 text-12"
          aria-label={t("orgOverviewRedesign.identity")} value={selectedRole}
          onChange={e => { setRole(e.target.value); setExpanded(false); }}>
          <option value="">{t("orgPeople.allRoles")}</option>
          {roles.map(key => <option key={key} value={key}>{roleLabel(key)}</option>)}
        </select>}
        {!!activity.data?.events.length && userId && <label className="flex items-center gap-1.5 text-12">
          <input type="checkbox" checked={mine} onChange={e => { setMine(e.target.checked); setExpanded(false); }} />
          {t("orgPeople.myChanges")}
        </label>}
        {!!activity.data?.events.length && (query || selectedRole || mine) && <Button size="xs" variant="ghost"
          onClick={() => { setQuery(""); setRole(""); setMine(false); setExpanded(false); searchRef.current?.focus(); }}>
          {t("orgPeople.reset")}
        </Button>}
        <Button size="xs" variant="ghost" disabled={!activity.data && !activity.error} onClick={activity.refresh}>{t("orgPeople.reloadActivity")}</Button>
        </>}>
        {members.error && <div role="alert" className="flex flex-wrap items-center gap-2 px-5 py-2 text-12 text-muted-foreground">
          {t("orgPeople.lookupFailed")}<Button size="xs" variant="outline" onClick={members.refresh}>{t("orgPeople.refreshMembers")}</Button>
        </div>}
        {activity.error && <p role="alert" className="p-5 text-12 text-muted-foreground" data-testid="admin-overview-audit-failed">{t("adminOverview.auditFailure",{error:describeFailure(activity.error.cause,locale)})}</p>}
        {!activity.data && !activity.error && <div className="h-32 animate-pulse bg-muted/30" data-testid="admin-overview-activity-loading"/>}
        {!!activity.data?.events.length && !events.length && <p role="status" className="p-5 text-13 text-muted-foreground">{t("orgPeople.noMatches")}</p>}
        {activity.data?.events.length === 0 && <p className="p-5 text-13 text-muted-foreground" data-testid="admin-overview-activity-empty">{t("adminOverview.auditEmpty")}</p>}
        {events.length > 0 && <ActivityScrollViewport label={t("orgOverviewRedesign.recentActivity")}>
          <table className="w-full text-left text-13">
            <thead className="border-b border-border bg-muted/40 text-12 text-muted-foreground">
              <tr>{(["operator","identity","operation","time"] as const).map(key =>
                <th key={key} scope="col" className="whitespace-nowrap px-5 py-3 font-medium last:text-right">{t(`orgOverviewRedesign.${key}`)}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">{events.slice(0,expanded ? events.length : 3).map(event => {
              const who = names.get(event.actorId);
              const name = who?.displayName || event.actorId;
              return <tr key={event.id} data-testid={`admin-activity-${event.id}`} className="transition-colors hover:bg-muted/20">
                <td className="max-w-xs break-words px-5 py-3 font-medium" title={event.actorId}>
                  <div className="flex min-w-28 items-center gap-2"><Avatar initials={name.slice(0,1)} size="sm"/><span className="min-w-0 break-all">{name}</span></div>
                </td>
                <td className="whitespace-nowrap px-5 py-3"><Badge tone={who?.orgRole === "admin" ? "primary" : "neutral"}>{members.data ? roleLabel(who?.orgRole ?? "left") : t("orgPeople.unknownRole")}</Badge></td>
                <td className="min-w-36 px-5 py-3">{provenanceEventLabel(event.type,locale)}</td>
                <td className="whitespace-nowrap px-5 py-3 text-right text-12 text-muted-foreground">{new Date(event.at).toLocaleString(locale)}</td>
              </tr>;
            })}</tbody>
          </table>
        </ActivityScrollViewport>}
        {events.length > 3 && <Button className="w-full border-t border-border text-accent-foreground" variant="ghost"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t("orgOverviewRedesign.collapse") : t("orgOverviewRedesign.showAll",{count:events.length})}
        </Button>}
      </OrganizationSection>
    </>
  );
}

function MetricCard(props: {href:string;testid:string;label:string;value:string|null;foot:string|null;error:boolean;icon?:typeof Users}) {
 return <Link href={props.href} className="group relative grid min-w-0 rounded-xl transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
  <OrganizationStatCard testId={props.testid} label={props.label} value={props.error?"—":(props.value??"…")} description={props.foot} icon={props.icon}/>
  <ArrowUpRight aria-hidden className="absolute right-3 top-3 h-4 w-4 text-muted-foreground transition-colors duration-fast group-hover:text-accent-foreground"/>
 </Link>;
}
