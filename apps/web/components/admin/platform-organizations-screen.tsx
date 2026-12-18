"use client";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as React from "react";
import { operations } from "@repo/contracts/platform-organizations";
import { useI18n } from "@/lib/i18n/provider";
import { EnterpriseManagementPanel } from "./enterprise-management-panel";
import { AiUsagePanel } from "./ai-usage-panel";
import { AdminScreen } from "./admin-screen";
import { AiPolicyPanel } from "./ai-policy-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ApiError } from "@/lib/api-client";
import {
  listPlatformOrganizations, getPlatformOrganization, setPlatformOrganizationPlan,
  type OrganizationList, type OrganizationDetail, type OrganizationRow, type PlanInput,
} from "@/lib/live-platform-organizations";
import type { UiState } from "@/lib/ui-state";

const reasonLimit = operations.setPlan.in.shape.reason.maxLength ?? undefined;
const queryLimit = operations.listOrganizations.in.shape.search.removeDefault().maxLength ?? undefined;

type Translate = ReturnType<typeof useI18n>["t"];
function explain(error: unknown) {
  if (error instanceof ApiError) {
    if (error.reasonCode === "NOT_PLATFORM_SUPERUSER" || error.status === 403 || error.status === 401) return "platformOrgs.denied";
    if (error.reasonCode === "PLATFORM_CATALOG_UNAVAILABLE" || error.status === 503) return "platformOrgs.catalogUnavailable";
    if (error.reasonCode === "PLAN_VERSION_CONFLICT") return "platformOrgs.conflict";
    if (error.status === 404) return "platformOrgs.missing";
  }
  return "platformOrgs.error";
}
type Failure = ReturnType<typeof explain> | "platformOrgs.stale";
function planLabel(t: Translate, plan: PlanInput["plan"] | null) {
  return t(`platformOrgs.${plan ?? "unconfigured"}`);
}
function planStatus(t: Translate, { plan, enforcement }: OrganizationRow["plan"]) {
  return planLabel(t, plan) + (plan === "enterprise" && enforcement !== "active" ? t("platformOrgs.pending") : "");
}

/** lint-no-backend-badge:backed-by-children — real catalog, detail and plan APIs in this screen. */
export function PlatformOrganizationsScreen(props: { state: UiState }) {
  return <OperatorSessionBoundary><OrganizationsBody {...props} /></OperatorSessionBoundary>;
}

function OrganizationsBody({ state }: { state: UiState }) {
  const { t, locale } = useI18n();
  const [search, setSearch] = React.useState("");
  const [query, setQuery] = React.useState("");
  // Only retain cursor history. Going back requires a fresh authorized read.
  const [history, setHistory] = React.useState<string[]>([]);
  const [data, setData] = React.useState<OrganizationList | null>(null);
  const [error, setError] = React.useState<Failure | null>(null);
  const [revision, setRevision] = React.useState(0);
  const detailTrigger = React.useRef<HTMLButtonElement | null>(null);
  const searchInput = React.useRef<HTMLInputElement | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const cursor = history.at(-1);
  const next = data?.nextCursor;
  const loading = !data && !error;
  const page = history.length + 1;

  React.useEffect(() => {
    let active = true;
    setData(null);
    setError(null);
    void listPlatformOrganizations(query, cursor).then(out => {
      if (active) setData(operations.listOrganizations.out.parse(out));
    }).catch(e => {
      if (!active) return;
      const failure = explain(e);
      setError(failure);
      if (failure === "platformOrgs.denied") setSelectedId(null);
    });
    return () => { active = false; };
  }, [query, cursor, revision]);

  function refresh() { setRevision(n => n + 1); }
  function applyQuery(value: string) {
    setHistory([]);
    setSearch(value);
    setQuery(value);
    refresh();
  }

  const title = t("adminNavigation.item.organizations");
  return <AdminScreen state={state} moduleLabel={title} title={title} hideOrgIdentity liveBacked
    intro={t("platformOrgs.intro")} emptyHint={t("platformOrgs.noMatch")}
    denialReason={t("platformOrgs.denied")} successMessage={t("platformOrgs.saved")}>
    <form role="search" aria-label={title} className="flex min-w-0 flex-wrap items-center gap-2"
      onSubmit={e => { e.preventDefault(); applyQuery(search.trim()); }}>
      <label className="sr-only" htmlFor="organization-search">{t("platformOrgs.searchName")}</label>
      <Input type="search" ref={searchInput} id="organization-search" className="basis-full sm:basis-60 sm:flex-1"
        value={search} maxLength={queryLimit} placeholder={t("platformOrgs.searchName")} onChange={e => setSearch(e.target.value)} />
      <Button variant="primary" type="submit" disabled={loading && search.trim() === query}>{t("platformOrgs.search")}</Button>
      <Button type="button" disabled={loading} variant="outline" onClick={refresh}>{t("adminCommon.refresh")}</Button>
      {(search || query) && <Button variant="ghost" type="button" onClick={() => { applyQuery(""); searchInput.current?.focus(); }}>
        {t("platformOrgs.clear")}
      </Button>}
    </form>
    {query && <p className="text-13 font-medium [overflow-wrap:anywhere]">{t("platformOrgs.applied", { query })}</p>}
    {error && <p role="alert" className="text-destructive">{t(error)}</p>}
    {loading && <p role="status">{t("platformOrgs.loading")}</p>}
    {data && <>
      <p role="status" className="text-12 tabular-nums text-muted-foreground">
        {t("platformOrgs.page", { page, count: data.organizations.length })}
      </p>
      {data.organizations.length ? <div className="min-w-0 overflow-x-auto rounded-lg border border-border">
        <Table aria-label={title}>
          <TableHeader><TableRow variant="header">
            <TableHead scope="col">{t("platformOrgs.org")}</TableHead>
            <TableHead scope="col" className="text-right">{t("platformOrgs.members")}</TableHead>
            <TableHead scope="col">{t("platformOrgs.plan")}</TableHead>
            <TableHead scope="col" className="text-right">{t("platformOrgs.actions")}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{data.organizations.map((org, index) => <TableRow key={org.orgId}>
            <TableHead scope="row" id={`platform-org-${index}`} className="min-w-24 [overflow-wrap:anywhere]">
              <div>{org.name}</div><div className="text-12 font-normal text-muted-foreground">{org.orgId}</div>
            </TableHead>
            <TableCell className="text-right tabular-nums">{org.memberCount.toLocaleString(locale)}</TableCell>
            <TableCell>{planStatus(t, org.plan)}</TableCell>
            <TableCell className="text-right">
              <Button variant="outline" size="sm" aria-describedby={`platform-org-${index}`} aria-haspopup="dialog"
                onClick={event => { detailTrigger.current = event.currentTarget; setSelectedId(org.orgId); }}>
                {t("platformOrgs.details")}
              </Button>
            </TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div> : <p role="status">{t(cursor ? "platformOrgs.emptyPage" : query ? "platformOrgs.noMatch" : "platformOrgs.empty")}</p>}
    </>}
    {(data || cursor) && <nav className="flex flex-wrap gap-2" aria-label={t("platformOrgs.pages")}>
      <Button variant="outline" size="sm" disabled={!cursor} onClick={() => setHistory([])}>{t("platformOrgs.first")}</Button>
      <Button variant="outline" size="sm" disabled={!cursor} onClick={() => setHistory(values => values.slice(0, -1))}>{t("platformOrgs.previous")}</Button>
      <Button variant="outline" size="sm" disabled={!next || history.includes(next)}
        onClick={() => { if (next) setHistory(values => [...values, next]); }}>{t("platformOrgs.next")}</Button>
    </nav>}
    {selectedId && <OrganizationDrawer key={selectedId} orgId={selectedId} onApplied={refresh}
      onClose={() => setSelectedId(null)} onRestoreFocus={() => {
        const target = detailTrigger.current?.isConnected ? detailTrigger.current : searchInput.current;
        target?.focus();
      }} />}
  </AdminScreen>;
}

function OrganizationDrawer({ orgId, onApplied, onClose, onRestoreFocus }: {
  orgId: string;
  onApplied: () => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t, locale } = useI18n();
  const [detail, setDetail] = React.useState<OrganizationDetail | null>(null);
  const [selection, setSelection] = React.useState<PlanInput["plan"] | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<Failure | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(true);
  const [request, setRequest] = React.useState({ minimumVersion: 0 });
  const [saved, setSaved] = React.useState<OrganizationRow["plan"] | null>(null);

  function reload(minimumVersion = request.minimumVersion) {
    setRefreshing(true);
    setError(null);
    setRequest({ minimumVersion });
  }

  React.useEffect(() => {
    let active = true;
    void getPlatformOrganization(orgId).then(out => {
      if (!active) return;
      if (out.organization.plan.version < request.minimumVersion) {
        setError("platformOrgs.stale");
        return;
      }
      setDetail(out);
      setError(null);
    }).catch(e => {
      if (!active) return;
      const failure = explain(e);
      if (failure === "platformOrgs.denied" || failure === "platformOrgs.missing") {
        setDetail(null);
        setSaved(null);
      }
      setError(failure);
    }).finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [orgId, request]);

  const organization = detail?.organization;
  const current = organization?.plan;
  const plan = selection ?? current?.plan ?? "ordinary";
  const same = plan === current?.plan;
  const locked = busy || refreshing || error !== null;
  const editable = current && current.enforcement !== "active" && current.billingGeneration == null;

  async function save() {
    if (!editable || locked || !reason.trim() || same) return;
    setBusy(true);
    setSaved(null);
    setError(null);
    try {
      const receipt = await setPlatformOrganizationPlan(orgId, {
        plan, expectedVersion: current.version, reason: reason.trim(),
      });
      if (!operations.setPlan.out.safeParse(receipt).success || receipt.plan !== plan || receipt.version <= current.version) {
        setError("platformOrgs.stale");
        return;
      }
      setSaved(receipt);
      setReason("");
      setSelection(null);
      reload(receipt.version);
      onApplied();
    } catch (e) {
      const failure = explain(e);
      if (failure === "platformOrgs.denied" || failure === "platformOrgs.missing") setDetail(null);
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent hideClose aria-describedby="organization-drawer-description"
      className="left-auto right-0 top-0 h-dvh max-h-dvh w-full max-w-2xl translate-x-0 translate-y-0 rounded-none border-y-0 border-r-0 p-4 sm:p-6"
      onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}>
      <div className="flex items-center justify-between gap-4">
        <DialogTitle>{t("platformOrgs.drawer")}</DialogTitle>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{t("common.close")}</Button>
      </div>
      <DialogDescription id="organization-drawer-description">{t("platformOrgs.description")}</DialogDescription>
      <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto px-1 pb-3 [overflow-wrap:anywhere]">
        {saved && <p role="status" className="text-13 text-success">{t("platformOrgs.confirmed", {
          plan: planLabel(t, saved.plan), version: saved.version,
        })}</p>}
        {error && <div className="space-y-2">
          <p role="alert" className="text-destructive">{t(error)}</p>
          {error !== "platformOrgs.denied" && error !== "platformOrgs.missing" &&
            <Button variant="outline" size="sm" onClick={() => reload()}>{t("platformOrgs.reloadDetail")}</Button>}
        </div>}
        {refreshing && <p role="status">{t(detail ? "platformOrgs.refreshingDetail" : "platformOrgs.loadingDetail")}</p>}
        {organization && detail && <>
          <div>
            <h3 className="font-semibold">{t("platformOrgs.summary", { name: organization.name, count: organization.memberCount })}</h3>
            <p className="text-12 text-muted-foreground">{t("adminCommon.orgId", { id: orgId })}</p>
          </div>
          <p className="text-13">{t("platformOrgs.planVersion", { plan: planStatus(t, organization.plan), version: organization.plan.version })}</p>
          <p className="text-13 text-muted-foreground">{t("platformOrgs.policy")}</p>
          {editable ? <form className="space-y-2 rounded-lg border border-border p-3" onSubmit={event => { event.preventDefault(); void save(); }}>
            <label className="block text-13 font-medium" htmlFor="organization-plan">{t("platformOrgs.plan")}</label>
            <select id="organization-plan" className="h-9 w-full rounded-control border border-input bg-card px-3 text-13 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={plan} disabled={locked} onChange={e => setSelection(e.target.value === "enterprise" ? "enterprise" : "ordinary")}>
              <option value="ordinary">{planLabel(t, "ordinary")}</option><option value="enterprise">{planLabel(t, "enterprise")}</option>
            </select>
            <label className="block text-13 font-medium" htmlFor="plan-change-reason">{t("platformOrgs.reason")}</label>
            <Input id="plan-change-reason" required value={reason} maxLength={reasonLimit} disabled={locked} aria-describedby="plan-feedback"
              onChange={e => setReason(e.target.value)} />
            <div id="plan-feedback" className="flex flex-wrap justify-between gap-2 text-12 text-muted-foreground">
              <span>{same ? t("platformOrgs.same") : !reason.trim() ? t("platformOrgs.required") : null}</span>
              <span className="tabular-nums">{reason.length} / {reasonLimit}</span>
            </div>
            <Button type="submit" variant="primary" disabled={locked || !reason.trim() || same}>{busy ? t("common.saving") : t("platformOrgs.save")}</Button>
          </form> : organization.plan.enforcement !== "active" && <p>{t("platformOrgs.billingManaged")}</p>}
          {/* Keep a confirmed receipt mounted during same-organization refresh. */}
          <fieldset disabled={locked} className="min-w-0">
            <EnterpriseManagementPanel orgId={orgId} orgName={organization.name}
              balance={organization.billingSummary?.wallet.balance} version={organization.plan.version}
              enterprise={organization.billingSummary?.licenseStatus === "enterprise" && organization.plan.enforcement === "active" &&
                organization.plan.billingGeneration === organization.billingSummary.generation}
              onApplied={() => { setSaved(null); reload(); onApplied(); }} />
          </fieldset>
          <AiPolicyPanel orgId={orgId} />
          <AiUsagePanel orgId={orgId} platform />
          <h3 className="font-semibold">{t("platformOrgs.changes")}</h3>
          {detail.changes.length === 0 ? <p>{t("platformOrgs.noChanges")}</p> :
            <ol className="divide-y divide-border">{detail.changes.map(change => <li key={change.version} className="space-y-1 py-2 text-13">
              <p className="font-medium">{t("platformOrgs.change", { version: change.version,
                from: planLabel(t, change.previousPlan), to: planLabel(t, change.plan) })}</p>
              <p className="text-12 text-muted-foreground">
                <time dateTime={change.changedAt}>{new Date(change.changedAt).toLocaleString(locale)}</time> · {t("platformOrgs.actor", { actor: change.actorId })}
              </p>
              <p className="whitespace-pre-wrap">{change.reason}</p>
            </li>)}</ol>}
        </>}
      </div>
    </DialogContent>
  </Dialog>;
}
