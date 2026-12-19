"use client";

import { useI18n } from "@/lib/i18n/provider";
import * as React from "react";
import { CheckCircle2, CircleAlert, History, LocateFixed, SearchX } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import { AdminNav } from "@/components/admin/admin-nav";
import { useSession } from "@/components/session/session-provider";
import { useAuthenticatedSessionScope } from "@/lib/authenticated-session-scope";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StateShell, type UiState } from "@/components/state/state-shell";
import { cn } from "@/lib/utils";
import {
  listWorkflowCapabilityGrants, revokeWorkflowCapabilityGrant, setWorkflowCapabilityGrant,
  type WorkflowCapabilityAuditEntry, type WorkflowCapabilityGrantsOut,
} from "@/lib/live-workflow-capability-grants";
import { capabilityLevelCopy, capabilityCopy, describeWorkflowGrantFailure } from "@/lib/workflow-capability-grant-copy";
import { memberLabel, useOrgMemberNames } from "@/lib/use-org-member-names";
import { findBuiltinWorkflow, workflowDisplayName } from "@/lib/workflow-display-copy";
import { matchesPeople, selectStyle } from "./people-controls";
import { Input } from "@/components/ui/input";
import { WorkflowGrantDialog } from "./workflow-grant-dialog";
import { capabilityRows, workflowRows, type CapabilityRow } from "./workflow-grant-model";

import { OrganizationContent, OrganizationPageHeader, OrganizationCount } from "./organization-content";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

type View = "capability" | "workflow" | "audit";

/**
 * `/org-admin/workflow-grants` —— 工作流权限授予（组织 admin）。
 *
 * 内置工作流默认只读（ADR-120 #2）：保存文档、发通知这类会改动组织数据的步骤，要管理员在这里
 * 授权后才会执行，否则运行会停在「权限阻断」。运行详情页的阻断横幅对管理员直接链接到这里
 * （`?workflow=<key>` 聚焦该工作流）。每次授予 / 撤销都由服务端写审计，列在页面底部。
 */
export function WorkflowGrantsScreen() {
  const { session, identity } = useSession();
  const scope = useAuthenticatedSessionScope();
  const me = session?.userId ?? null;
  const orgId = session?.currentOrgId ?? null;
  const isAdmin = identity?.orgRole === "admin" && !!orgId;
  return <GrantsForOrganization key={JSON.stringify([scope, orgId, me, isAdmin])} orgId={orgId} me={me} isAdmin={isAdmin} />;
}

function GrantsForOrganization({ orgId, me, isAdmin }: {
  orgId: string | null; me: string | null; isAdmin: boolean;
}) {
  const { locale, t } = useI18n();
  const memberNames = useOrgMemberNames(isAdmin ? orgId : null);

  const [state, setState] = React.useState<UiState>("loading");
  const [failure, setFailure] = React.useState<unknown>(null);
  const [data, setData] = React.useState<WorkflowCapabilityGrantsOut | null>(null);
  const [status, setStatus] = React.useState("all");
  const capInput = React.useRef<HTMLInputElement>(null);
  const workflowInput = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState("");
  const [details, setDetails] = React.useState<CapabilityRow | null>(null);
  const [view, setView] = React.useState<View>("capability");
  const [flowQuery, setFlowQuery] = React.useState("");
  const [blockedOnly, setBlockedOnly] = React.useState(false);
  const [focusWorkflow, setFocusWorkflow] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState<CapabilityRow | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dialogError, setDialogError] = React.useState<{ raw: unknown } | null>(null);
  const [notice, setNotice] = React.useState<{ category: string; level: "read" | "write" | "external_send" } | null>(null);

  React.useEffect(() => {
    const key = new URLSearchParams(window.location.search).get("workflow");
    if (key) { setFocusWorkflow(key); setView("workflow"); }
  }, []);

  const readVersion = React.useRef(0);
  const load = React.useCallback(async () => {
    const version = ++readVersion.current;
    setState("loading");
    setFailure(null);
    try {
      const result = await listWorkflowCapabilityGrants();
      if (readVersion.current !== version) return;
      setData(result);
      setState("default");
    } catch (err) {
      if (readVersion.current !== version) return;
      setFailure(() => err);
      setState("dep-failed");
    }
  }, []);

  React.useEffect(() => {
    if (isAdmin) void load();
    return () => { readVersion.current += 1; };
  }, [isAdmin, load]);

  // 深链落点：数据到位后把匹配的工作流卡片滚到视口并拿到焦点（横幅「去授权」进来的人一眼看到它）。
  const caps = React.useMemo(() => data ? capabilityRows(data) : [], [data]);
  const flows = React.useMemo(() => data ? workflowRows(data) : [], [data]);
  const focused = focusWorkflow ? resolveFocus(flows, focusWorkflow) : null;
  const focusedId = focused?.workflow.workflowId;
  const autoFocused = React.useRef(false);
  React.useEffect(() => {
    if (!focusedId || view !== "workflow" || autoFocused.current) return;
    autoFocused.current = true;
    const el = document.getElementById(`workflow-grants-card-${focusedId}`);
    el?.scrollIntoView?.({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    el?.focus({ preventScroll: true });
  }, [focusedId, view]);

  async function confirm(level: "read" | "write" | "external_send") {
    if (!editing || busy) return;
    const version = readVersion.current;
    setBusy(true);
    setDialogError(null);
    try {
      if (level === "read") await revokeWorkflowCapabilityGrant(editing.category);
      else await setWorkflowCapabilityGrant(editing.category, level);
      if (version !== readVersion.current) return;
      setEditing(null);
      setNotice({ category: editing.category, level });
      // 重新拉一次：另一位管理员可能同时改了别的项，本地推断会和服务端不一致。
      await load();
    } catch (err) {
      setDialogError({ raw: err });
    } finally {
      setBusy(false);
    }
  }

  if (!isAdmin) {
    return (
      <GrantsShell>
        <StateShell state="denied" denial={{ layer: "organization", reason: t("workflowGrants.denied") }}>
          {null}
        </StateShell>
      </GrantsShell>
    );
  }

  const capMatches = matchesPeople(query);
  const filteredCaps = caps.filter((row) => {
    if (status !== "all" && (status === "blocked") !== (row.blocked.length > 0)) return false;
    if (!query.trim()) return true;
    const copy = capabilityCopy(row.category, locale);
    return capMatches(row.category, copy.label, copy.allows, capabilityLevelCopy(row.current, locale).label,
      ...row.uses.flatMap((use) => [use.workflowId, use.workflowKey, workflowDisplayName(use.workflowKey, use.title, locale)]));
  });
  const blockedFlows = flows.filter((flow) => !flow.ready).length;

  const flowMatches = matchesPeople(flowQuery);
  const filteredFlows = flows.filter(({ workflow, ready, items }) =>
    (!blockedOnly || !ready) && flowMatches(
      workflow.workflowId, workflow.workflowKey, workflowDisplayName(workflow.workflowKey, workflow.title, locale),
      ...items.flatMap(item => [item.category, capabilityCopy(item.category, locale).label]),
    ),
  );

  function edit(row: CapabilityRow) {
    setDialogError(null);
    setNotice(null);
    setEditing(row);
  }

  return (
    <GrantsShell>
      {notice ? (
        <p role="status" data-testid="workflow-grants-notice" className="rounded-control border border-border bg-card px-3 py-2 text-12">{t(notice.level === "read" ? "workflowGrants.noticeRevoked" : "workflowGrants.noticeGranted", { label: capabilityCopy(notice.category, locale).label, level: capabilityLevelCopy(notice.level, locale).label })}</p>
      ) : null}

      <StateShell state={state} skeletonRows={4} depFailure={{ what: state === "dep-failed" ? describeWorkflowGrantFailure(failure, locale) : t("workflowGrants.unavailable"), retry: () => void load() }}>
        {data ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Button className="order-last ms-auto" variant="outline" size="sm" disabled={busy}
                onClick={() => { setNotice(null); void load(); }}>{t("adminCommon.refresh")}</Button>
              <OrganizationCount label={t("orgControlsRedesign.capabilities")} value={caps.length} /><OrganizationCount label={t("orgControlsRedesign.workflows")} value={flows.length} /><OrganizationCount label={t("workflowGrants.blocked")} value={blockedFlows} /></div>
            <div
              data-testid="workflow-grants-summary"
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-lg border p-4",
                blockedFlows > 0 ? "border-warning bg-warning-tint text-warning-tint-foreground" : "border-border bg-card",
              )}
            >
              {blockedFlows > 0
                ? <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                : <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-success" />}
              <div className="flex min-w-0 flex-1 basis-52 flex-col gap-0.5">
                <p className="text-13 font-medium">
                  {blockedFlows > 0
                    ? t("workflowGrants.summaryBlocked", { total: flows.length, count: blockedFlows })
                    : t("workflowGrants.summaryReady", { total: flows.length })}
                </p>
                <p className="text-12 opacity-80">{t("workflowGrants.summaryHint")}</p>
              </div>
              {blockedFlows > 0 && <Button size="sm" variant="outline" onClick={() => { setFlowQuery(""); setBlockedOnly(true); setView("workflow"); }}>{t("orgPeople.viewBlocked")}</Button>}
            </div>

            <Tabs value={view} onValueChange={(key) => setView(key === "audit" ? "audit" : key === "workflow" ? "workflow" : "capability")} className="min-w-0">
              <TabsList aria-label={t("workflowGrants.view")} className="flex flex-wrap gap-1">
                {([["capability", t("workflowGrants.byCapability")], ["workflow", t("workflowGrants.byWorkflow")], ["audit",t("workflowGrants.audit")]] as const).map(([key, label]) => (
                  <TabsTrigger key={key} value={key} onClick={() => setView(key)} data-testid={`workflow-grants-tab-${key}`} className="px-3 py-2">
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>

              {view === "workflow" && focusWorkflow && (!focused || filteredFlows.includes(focused)) ? (
                focused ? (
                  <p role="status" data-testid="workflow-grants-focus-chip" className="mt-3 inline-flex max-w-full items-center gap-1.5 break-all rounded-control border border-primary bg-card px-2 py-1 text-12">
                    <LocateFixed aria-hidden className="h-3.5 w-3.5 text-primary" />
                    {t("workflowGrants.located", { title: workflowDisplayName(focused.workflow.workflowKey, focused.workflow.title, locale) })}
                  </p>
                ) : (
                  <p role="alert" data-testid="workflow-grants-focus-missing" className="mt-3 inline-flex max-w-full items-center gap-1.5 break-all rounded-control border border-warning bg-warning-tint px-2 py-1 text-12 text-warning-tint-foreground">
                    <SearchX aria-hidden className="h-3.5 w-3.5" />
                    {t("workflowGrants.missing")}
                  </p>
                )
              ) : null}

              <TabsContent value="capability">
                {caps.length === 0 ? (
                  <p className="text-12 text-muted-foreground" data-testid="workflow-grants-empty">{t("workflowGrants.empty")}</p>
                ) : (
                  <div className="rounded-xl border border-border">
                    <div className="flex flex-wrap items-center gap-2 p-4">
                      <input
                        type="search"
                        ref={capInput}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        aria-label={t("orgControlsRedesign.searchCapabilities")}
                        placeholder={t("orgControlsRedesign.searchCapabilities")}
                        className="min-w-0 max-w-full flex-1 basis-48 rounded-md border border-input bg-background px-3 py-2 text-14"
                      />
                      <select
                        value={status}
                        onChange={(event) => setStatus(event.target.value)}
                        aria-label={t("orgControlsRedesign.status")}
                        className="min-w-0 max-w-full rounded-md border border-input bg-background px-3 py-2 text-14"
                      >
                        <option value="all">{t("orgControlsRedesign.all")}</option>
                        <option value="ready">{t("workflowGrants.ready")}</option>
                        <option value="blocked">{t("workflowGrants.blocked")}</option>
                      </select>
                      <span role="status" className="text-12 tabular-nums text-muted-foreground">
                        {t("workflowGrants.results", { count: filteredCaps.length, total: caps.length })}
                      </span>
                      {query || status !== "all" ? (
                        <Button type="button" variant="ghost" size="sm" onClick={() => { setQuery(""); setStatus("all"); capInput.current?.focus(); }}>
                          {t("workbenchHome.clearFilters")}
                        </Button>
                      ) : null}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-13 max-md:block md:min-w-[34rem]" aria-label={t("orgControlsRedesign.capabilities")}>
                        <thead className="bg-muted text-muted-foreground max-md:sr-only"><tr>
                          <th scope="col" className="px-4 py-3">{t("workflowGrants.capability")}</th>
                          <th scope="col" className="px-4 py-3">{t("orgControlsRedesign.status")}</th>
                          <th scope="col" className="px-4 py-3">{t("orgControlsRedesign.workflows")}</th>
                          <th scope="col" className="px-4 py-3">{t("orgControlsRedesign.actions")}</th>
                        </tr></thead>
                        <tbody className="max-md:block">
                          {filteredCaps.map((row) => {
                            const copy = capabilityCopy(row.category, locale);
                            const action = t(row.grant.configured ? "workflowGrants.adjust" : "workflowGrants.grant");
                            return (
                              <tr key={row.category} data-testid={`workflow-grant-row-${row.category}`} className="border-t border-border max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4">
                                <th scope="row" className="text-left max-md:col-span-2 md:px-4 md:py-4">
                                  <p className="font-medium">{copy.label}</p>
                                  <p className="mt-1 text-12 font-normal text-muted-foreground">{copy.allows}</p>
                                </th>
                                <td className="md:px-4 md:py-4">
                                  <Badge data-testid="workflow-grant-current">{t("workflowGrants.currentLevel", { level: capabilityLevelCopy(row.current, locale).label })}</Badge>
                                  {row.blocked.length > 0 && <p className="mt-1 text-12 text-warning-tint-foreground">{t("workflowGrants.blocked")}</p>}
                                </td>
                                <td className="max-md:text-right md:px-4 md:py-4"><span className="mr-2 text-muted-foreground md:hidden">{t("orgControlsRedesign.workflows")}</span>{row.uses.length}</td>
                                <td className="max-md:col-span-2 md:px-4 md:py-4">
                                  <div className="flex flex-wrap gap-2 max-md:justify-end">
                                    <Button size="sm" variant="outline" onClick={() => setDetails(row)}>{t("orgControlsRedesign.details")}</Button>
                                    <Button size="sm" aria-label={t("workflowGrants.editLabel", { action, label: copy.label })} data-testid="workflow-grant-edit" onClick={() => edit(row)}>{action}</Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {filteredCaps.length === 0 && (
                            <tr><td colSpan={4} className="px-4 py-8 text-center text-muted-foreground"><span role="status">{t("orgControlsRedesign.noMatches")}</span></td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="workflow">
                {flows.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-3">
                  <Input ref={workflowInput} type="search" className="min-w-0 flex-1 basis-56" aria-label={t("orgPeople.workflowSearch")}
                    placeholder={t("orgPeople.workflowSearch")} value={flowQuery} onChange={e => setFlowQuery(e.currentTarget.value)} />
                  <label className="flex items-center gap-2 text-13">
                    <input type="checkbox" checked={blockedOnly} onChange={e => setBlockedOnly(e.target.checked)} />
                    {t("workflowGrants.blocked")}
                  </label>
                  <span role="status" className="text-12 tabular-nums text-muted-foreground">
                    {t("workflowGrants.results", { count: filteredFlows.length, total: flows.length })}
                  </span>
                  {(flowQuery || blockedOnly) && <Button variant="ghost" size="sm" onClick={() => { setBlockedOnly(false); setFlowQuery(""); workflowInput.current?.focus(); }}>{t("orgPeople.reset")}</Button>}
                </div>}
                {flows.length > 0 && !filteredFlows.length && (
                  <p role="status" className="py-6 text-center text-13 text-muted-foreground">{t("orgControlsRedesign.noMatches")}</p>
                )}
                {flows.length === 0 && <p className="text-12 text-muted-foreground">{t("workflowGrants.empty")}</p>}
                <ul className="flex flex-col gap-3">
                  {filteredFlows.map((f) => {
                    const isFocused = focused === f;
                    return (
                    <li
                      key={f.workflow.workflowId}
                      id={`workflow-grants-card-${f.workflow.workflowId}`}
                      tabIndex={isFocused ? -1 : undefined}
                      data-testid={`workflow-grants-workflow-${f.workflow.workflowId}`}
                      data-focused={isFocused ? "true" : undefined}
                      aria-current={isFocused ? "location" : undefined}
                      className={cn("flex scroll-mt-6 flex-col gap-2 rounded-lg border bg-card p-4",
                        isFocused ? "border-primary ring-2 ring-ring ring-offset-2 ring-offset-background focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" : "border-border")}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="break-all text-13 font-semibold">{workflowDisplayName(f.workflow.workflowKey, f.workflow.title, locale)}</h3>
                        {f.ready ? <Badge tone="success">{t("workflowGrants.ready")}</Badge> : <Badge tone="warning">{t("workflowGrants.blocked")}</Badge>}
                      </div>
                      <ul className="flex flex-col gap-1.5">
                        {f.items.map((i) => {
                          const row = caps.find((c) => c.category === i.category);
                          return (
                            <li key={i.category} className="flex flex-wrap items-center justify-between gap-2 text-12">
                              <span className="flex flex-wrap items-center gap-2">
                                {i.ok ? <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-success" /> : <CircleAlert aria-hidden className="h-3.5 w-3.5 text-warning-tint-foreground" />}
                                <span>{capabilityCopy(i.category, locale).label}</span>
                                <span className="text-muted-foreground">{t("workflowGrants.requiredCurrent", { required: capabilityLevelCopy(i.requiredCap, locale).label, current: capabilityLevelCopy(i.current, locale).label })}</span>
                              </span>
                              {!i.ok && row ? (
                                <Button size="xs" variant="outline" onClick={() => edit(row)}
                                  aria-label={t("workflowGrants.editLabel", { action:t("workflowGrants.authorize"), label:capabilityCopy(i.category, locale).label })}>{t("workflowGrants.authorize")}</Button>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                    );
                  })}
                </ul>
              </TabsContent>
              <TabsContent forceMount value="audit" hidden={view !== "audit"}>
                <AuditTrail entries={data.audit} me={me} names={memberNames} />
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </StateShell>

      <Dialog open={details !== null} onOpenChange={(open) => { if (!open) setDetails(null); }}>
        <DialogContent className="inset-y-0 left-auto right-0 h-dvh max-h-dvh w-full max-w-xl translate-x-0 translate-y-0 overflow-y-auto rounded-none">
          <DialogTitle className="pr-8 text-24 font-semibold">{details ? capabilityCopy(details.category, locale).label : ""}</DialogTitle>
          {details && (
            <>
              <DialogDescription>{capabilityCopy(details.category, locale).allows}</DialogDescription>
              <dl className="flex flex-wrap gap-x-6 gap-y-3 rounded-control bg-muted p-3 text-13">
                <div>
                  <dt className="text-12 text-muted-foreground">{t("workflowGrants.detailCurrent")}</dt>
                  <dd className="font-medium">{capabilityLevelCopy(details.current, locale).label}</dd>
                </div>
                <div>
                  <dt className="text-12 text-muted-foreground">{t("workflowGrants.detailRequired")}</dt>
                  <dd className="font-medium">
                    {details.uses.length > 0 ? capabilityLevelCopy(details.requiredMax, locale).label : t("workflowGrants.noRequirement")}
                  </dd>
                </div>
                <div>
                  <dt className="text-12 text-muted-foreground">{t("workflowGrants.detailBlocked")}</dt>
                  <dd className="font-medium tabular-nums">{details.blocked.length}</dd>
                </div>
              </dl>
              <h3 className="text-16 font-semibold">{t("workflowGrants.uses")}</h3>
              {details.uses.length === 0 ? (
                <p className="text-13 text-muted-foreground">{t("workflowGrants.noUses")}</p>
              ) : <ul className="space-y-3">
                {details.uses.map((use) => (
                  <li key={use.workflowId} className="rounded-lg border border-border p-4">
                    <p className="break-words font-medium">{workflowDisplayName(use.workflowKey, use.title, locale)}</p>
                    <p className="mt-1 text-12 text-muted-foreground">
                      {t("workflowGrants.requires", { level: capabilityLevelCopy(use.requiredCap, locale).label })}
                      {t(details.blocked.includes(use) ? "workflowGrants.blockedSr" : "workflowGrants.readySr")}
                    </p>
                  </li>
                ))}
              </ul>}
              <AuditTrail entries={data?.audit.filter((event) => event.capabilityCategory === details.category) ?? []} me={me} names={memberNames} />
            </>
          )}
        </DialogContent>
      </Dialog>
      <WorkflowGrantDialog workflows={flows} row={editing} busy={busy} error={dialogError === null ? null : describeWorkflowGrantFailure(dialogError.raw, locale)} onCancel={() => setEditing(null)} onConfirm={(l) => void confirm(l)} />
    </GrantsShell>
  );
}

function AuditTrail({ entries, me, names }: { entries: readonly WorkflowCapabilityAuditEntry[]; me: string | null; names: ReadonlyMap<string, string> }) {
  const { locale, t } = useI18n();
  const titleId = React.useId();
  const [query, setQuery] = React.useState("");
  const [action, setAction] = React.useState("all");
  const [mine, setMine] = React.useState(false);
  const searchInput = React.useRef<HTMLInputElement>(null);
  const actionLabel = (value: WorkflowCapabilityAuditEntry["action"]) =>
    t(value === "revoked" ? "workflowGrants.revoked" : "workflowGrants.granted");
  const levelChange = (entry: WorkflowCapabilityAuditEntry) =>
    `${capabilityLevelCopy(entry.fromCap, locale).label} → ${capabilityLevelCopy(entry.toCap, locale).label}`;
  const matches = matchesPeople(query);
  const filtered = entries.filter(item =>
    (!mine || item.actorId === me) && (action === "all" || action === item.action) &&
    matches(item.capabilityCategory, capabilityCopy(item.capabilityCategory, locale).label,
      memberLabel(item.actorId, me, names, locale), actionLabel(item.action), levelChange(item)),
  );
  return (
    <section className="flex flex-col gap-2" aria-labelledby={titleId} data-testid="workflow-grants-audit">
      <div className="flex items-center gap-2">
        <History aria-hidden className="h-4 w-4 text-muted-foreground" />
        <h2 id={titleId} className="text-14 font-semibold">{t("workflowGrants.audit")}</h2>
      </div>
      {entries.length > 0 && <div className="flex flex-wrap items-center gap-2">
        <Input ref={searchInput} type="search" className="min-w-0 flex-1 basis-48" aria-label={t("orgPeople.grantHistory")}
          placeholder={t("orgPeople.grantHistory")} value={query} onChange={e=>setQuery(e.currentTarget.value)} />
        <select className={selectStyle} aria-label={t("workflowGrants.change")} value={action} onChange={e=>setAction(e.currentTarget.value)}>
          <option value="all">{t("orgPeople.allStatuses")}</option>
          <option value="granted">{t("workflowGrants.granted")}</option>
          <option value="revoked">{t("workflowGrants.revoked")}</option>
        </select>
        {me && <label className="flex items-center gap-2 text-13">
          <input type="checkbox" checked={mine} onChange={e=>setMine(e.currentTarget.checked)} />
          {t("orgPeople.myChanges")}
        </label>}
        <span role="status" className="text-12 tabular-nums text-muted-foreground">
          {t("workflowGrants.results", { count: filtered.length, total: entries.length })}
        </span>
        {(mine || query || action !== "all") && <Button size="sm" variant="ghost" onClick={() => {
          setMine(false);
          setAction("all");
          setQuery("");
          searchInput.current?.focus();
        }}>{t("orgPeople.reset")}</Button>}
      </div>}
      {entries.length === 0 ? (
        <p className="text-12 text-muted-foreground" data-testid="workflow-grants-audit-empty">{t("workflowGrants.auditEmpty")}</p>
      ) : filtered.length === 0 ? (
        <p role="status" className="py-6 text-center text-13 text-muted-foreground">{t("orgControlsRedesign.noMatches")}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-max text-left text-12">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">{t("workflowGrants.time")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("workflowGrants.actor")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("workflowGrants.capability")}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t("workflowGrants.change")}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((e) => (
                <tr key={e.eventId} className="border-t border-border" data-testid="workflow-grants-audit-row">
                  <td className="whitespace-nowrap px-3 py-2">{formatAuditTime(e.at, locale)}</td>
                  <td className="px-3 py-2" data-testid="workflow-grants-audit-actor">{memberLabel(e.actorId, me, names, locale)}</td>
                  <td className="px-3 py-2">{capabilityCopy(e.capabilityCategory, locale).label}</td>
                  <td className="px-3 py-2">
                    <Badge tone={e.action === "revoked" ? "outline" : "primary"}>{actionLabel(e.action)}</Badge>
                    <span className="ml-2 text-muted-foreground">{levelChange(e)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function GrantsShell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <AppShell management previewRole={null} left={<AdminNav active="workflow-grants" />}>
      <OrganizationContent testId="workflow-grants-screen">
        <OrganizationPageHeader title={t("workflowGrants.title")} description={t("workflowGrants.intro")} />
        {children}
      </OrganizationContent>
    </AppShell>
  );
}

/** `?workflow=` 同时接受 workflowId（W029）与 key（problem-to-prd），大小写不敏感。 */
function resolveFocus<T extends { workflow: { workflowId: string; workflowKey: string } }>(rows: readonly T[], raw: string): T | null {
  const q = raw.trim().toLowerCase();
  const builtin = findBuiltinWorkflow(q);
  return rows.find((r) => {
    const id = r.workflow.workflowId.toLowerCase();
    const key = r.workflow.workflowKey.toLowerCase();
    return id === q || key === q || (builtin !== null && (id === builtin.workflowId.toLowerCase() || key === builtin.key));
  }) ?? null;
}

const AUDIT_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
};
function formatAuditTime(iso: string, locale: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, AUDIT_TIME_OPTIONS).format(date);
}
