"use client";
import { OperatorSessionBoundary } from "./operator-session-boundary";
import * as React from "react";
import { Building2, ChevronRight, Users } from "lucide-react";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Select } from "@/components/ui/select";
import { PlatformConfirmation, PlatformLink, PlatformTab } from "./platform-controls";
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

function tier(row: OrganizationRow) {
  const license = row.billingSummary?.licenseStatus;
  return license === "active" ? "team" : license === "expired" ? "expired" : row.plan.plan ?? "unconfigured";
}

function tierLabel(t: Translate, row: OrganizationRow) {
  const name = tier(row);
  return name === "team" || name === "expired" ? t(`platformOrgs.${name}`) : planStatus(t, row.plan);
}

function useSplitView() {
  const [split, setSplit] = React.useState(false);
  React.useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 1280px)");
    const update = () => setSplit(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return split;
}

/** lint-no-backend-badge:backed-by-children — real catalog, detail and plan APIs in this screen. */
export function PlatformOrganizationsScreen(props: { state: UiState }) {
  const firstView = React.useRef<object | null>(null);
  return <OperatorSessionBoundary><OrganizationsBody {...props} firstView={firstView} /></OperatorSessionBoundary>;
}

function OrganizationsBody({ state, firstView }: { state: UiState; firstView: React.MutableRefObject<object | null> }) {
  const { t, locale } = useI18n();
  const [search, setSearch] = React.useState("");
  const [query, setQuery] = React.useState("");
  // Only retain cursor history. Going back requires a fresh authorized read.
  const [history, setHistory] = React.useState<string[]>([]);
  const [data, setData] = React.useState<OrganizationList | null>(null);
  const [error, setError] = React.useState<Failure | null>(null);
  const [revision, setRevision] = React.useState(0);
  const detailTrigger = React.useRef<HTMLButtonElement | null>(null);
  const table = React.useRef<HTMLDivElement>(null);
  const searchInput = React.useRef<HTMLInputElement | null>(null);
  const split = useSplitView();
  const [planFilter, setPlanFilter] = React.useState("all");
  const [zeroMembers, setZeroMembers] = React.useState(false);
  const [sort, setSort] = React.useState("sortDefault");
  const filtered = zeroMembers || planFilter !== "all";
  const rows = data?.organizations.filter(row =>
    (!zeroMembers || row.memberCount === 0) && (planFilter === "all" || tier(row) === planFilter)
  ) ?? [];
  const pendingSearch = search.trim() !== query;
  if (sort === "sortMembers" || sort === "sortFewest") {
    rows.sort((a, b) => (sort === "sortFewest" ? 1 : -1) * (a.memberCount - b.memberCount));
  }
  if (sort === "sortBalance" || sort === "sortHighest") rows.sort((a, b) => {
    const left = a.billingSummary?.wallet.balance;
    const right = b.billingSummary?.wallet.balance;
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return sort === "sortHighest" ? right - left : left - right;
  });
  if (sort === "sortName") rows.sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }));
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const view = React.useRef({});
  React.useEffect(() => {
    // A session change remounts the directory inside OperatorSessionBoundary.
    // A deep link belongs only to the account that initially opened this page.
    const url = new URL(window.location.href);
    firstView.current ??= view.current;
    if (firstView.current !== view.current) {
      if (url.searchParams.has("organization")) {
        url.searchParams.delete("organization");
        window.history.replaceState(window.history.state, "", url);
      }
      return;
    }
    const linked = url.searchParams.get("organization");
    if (linked && linked.length <= 200 && linked !== "." && linked !== "..") setSelectedId(linked);
  }, [firstView]);
  const activeId = selectedId ?? (split ? rows[0]?.orgId : null);
  const activeOrg = React.useRef(activeId);
  React.useEffect(() => { activeOrg.current = activeId; }, [activeId]);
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
  function selectOrganization(id: string | null) {
    setSelectedId(id);
    const url = new URL(window.location.href);
    if (id || url.searchParams.has("organization")) {
      if (id) url.searchParams.set("organization", id);
      else url.searchParams.delete("organization");
      window.history.replaceState(window.history.state, "", url);
    }
  }
  function clearSelection() { selectOrganization(null); }
  function changeOrder(value: string) {
    if (activeId) setSelectedId(activeId);
    setSort(value);
  }
  function navigateRows(event: React.KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const fromSearch = event.target === searchInput.current;
    if (event.key === "Escape") {
      event.preventDefault();
      if (!fromSearch) searchInput.current?.focus();
      else if (search !== query) setSearch(query);
      else if (query) applyQuery("");
      return;
    }
    if (fromSearch && (pendingSearch || !["ArrowDown", "ArrowUp"].includes(event.key))) return;
    const buttons = Array.from(table.current?.querySelectorAll<HTMLButtonElement>("button[data-org-detail]") ?? []);
    if (!buttons.length) return;
    const index = buttons.findIndex(btn => btn === event.target);
    if (!fromSearch && index < 0) return;
    const targets = {
      Home: 0, End: buttons.length - 1, ArrowUp: fromSearch ? buttons.length - 1 : index - 1, ArrowDown: index + 1,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    const destination = targets[event.key as keyof typeof targets];
    if (destination < 0) searchInput.current?.focus();
    else buttons[destination]?.focus();
  }
  function applyQuery(value: string) {
    setHistory([]);
    clearSelection();
    setSearch(value);
    setQuery(value);
    refresh();
  }

  const resetFilters = filtered && <Button size="sm" variant="ghost" onClick={() => {
    clearSelection();
    setPlanFilter("all");
    setZeroMembers(false);
    searchInput.current?.focus();
  }}>{t(zeroMembers ? "platformOrgs.clearFilters" : "platformOrgs.resetFilter")}</Button>;
  const title = t("adminNavigation.item.organizations");
  return <AdminScreen state={state} moduleLabel={title} title={title} hideOrgIdentity liveBacked
    titleAside={<PlatformLink href="/platform-admin/members"><Users aria-hidden className="h-4 w-4" />{t("adminNavigation.item.platform")}</PlatformLink>}
    intro={t("platformOrgs.intro")} emptyHint={t("platformOrgs.noMatch")}
    denialReason={t("platformOrgs.denied")} successMessage={t("platformOrgs.saved")}>
    <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
    <div className="grid min-w-0 gap-4">
    <form role="search" aria-label={title} className="flex min-w-0 flex-wrap items-center gap-2"
      onSubmit={e => { e.preventDefault(); applyQuery(search.trim()); }}>
      <label className="sr-only" htmlFor="organization-search">{t("platformOrgs.searchName")}</label>
      <Input type="search" ref={searchInput} id="organization-search" className="basis-full sm:basis-60 sm:flex-1"
        onKeyDown={navigateRows} aria-describedby="organization-search-keys"
        value={search} maxLength={queryLimit} placeholder={t("platformOrgs.searchName")} onChange={e => setSearch(e.target.value)} />
      <span id="organization-search-keys" className="sr-only">{t("platformOrgs.keys")}</span>
      <Select value={planFilter} aria-label={t("platformOrgs.filter")} onValueChange={value => { clearSelection(); setPlanFilter(value); }}
        options={[{ value: "all", label: t("platformOrgs.allPlans") },
          ...(["ordinary", "team", "expired", "enterprise", "unconfigured"] as const).map(value => ({ value, label: t(`platformOrgs.${value}`) }))]} />
      <Button variant="primary" type="submit" disabled={loading && search.trim() === query}>{t("platformOrgs.search")}</Button>
      <Button type="button" disabled={loading || pendingSearch} variant="outline" onClick={refresh}>{t("adminCommon.refresh")}</Button>
      {(search || query) && <Button variant="ghost" type="button" onClick={() => { applyQuery(""); searchInput.current?.focus(); }}>
        {t("platformOrgs.clear")}
      </Button>}
    </form>
    {pendingSearch && <p role="status" className="text-12 text-muted-foreground">{t("platformOrgs.searchPending")}</p>}
    <div className="flex min-w-0 flex-wrap items-center gap-3 text-13">
      <Select value={sort} className="min-w-0" aria-label={t("platformOrgs.sort")} onValueChange={changeOrder}
        options={ (["sortDefault", "sortMembers", "sortFewest", "sortName", "sortBalance", "sortHighest"] as const).map(key =>
          ({ value: key, label: t(`platformOrgs.${key}`) })) } />
      {sort !== "sortDefault" && <Button variant="ghost" size="sm" onClick={() => changeOrder("sortDefault")}>
        {t("platformOrgs.resetSort")}
      </Button>}
      <Checkbox label={t("platformOrgs.noMembers")} checked={zeroMembers}
        onChange={e => { clearSelection(); setZeroMembers(e.target.checked); }} />
      {(!data?.organizations.length || rows.length > 0) && resetFilters}
    </div>
    {query && <p className="text-13 font-medium [overflow-wrap:anywhere]">{t("platformOrgs.applied", { query })}</p>}
    {error && <p role="alert" className="text-destructive">{t(error)}</p>}
    {loading && <p role="status">{t("platformOrgs.loading")}</p>}
    {data && <>
      {rows.length > 0 && <div ref={table} className="min-w-0 overflow-x-auto rounded-xl border border-border">
        <Table aria-label={title}>
          <TableHeader><TableRow variant="header">
            <TableHead scope="col">{t("platformOrgs.org")}</TableHead>
            <TableHead scope="col">{t("platformOrgs.plan")}</TableHead>
            <TableHead scope="col" className="text-right">{t("platformOrgs.members")}</TableHead>
            <TableHead scope="col" className="hidden text-right sm:table-cell">{t("platformOrgs.balance")}</TableHead>
            <TableHead scope="col" className="px-1"><span className="sr-only">{t("platformOrgs.actions")}</span></TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map((org, index) => <TableRow key={org.orgId} aria-selected={activeId === org.orgId}
              className="relative transition-colors duration-fast hover:bg-muted aria-selected:bg-accent">
            <TableHead scope="row" id={`platform-org-${index}`} className="min-w-20 py-4 [overflow-wrap:anywhere]">
              <div className="flex items-center gap-2">
                <Building2 aria-hidden className="hidden h-8 w-8 shrink-0 rounded-md bg-accent p-1.5 text-brand-ink md:block"/>
                <div><div className="text-13 font-semibold">{org.name}</div><div className="text-11 font-normal text-muted-foreground">{org.orgId}</div></div>
              </div>
            </TableHead>
            <TableCell><Badge tone={tier(org) === "team" ? "ai" : tier(org) === "enterprise" ? "primary" : "neutral"}>{tierLabel(t, org)}</Badge></TableCell>
            <TableCell className="text-right tabular-nums">
              {org.memberCount.toLocaleString(locale)}
              {org.billingSummary && <div className="mt-1 text-11 text-muted-foreground sm:hidden">
                {t("platformOrgs.balance")} {org.billingSummary.wallet.balance.toLocaleString(locale)}
              </div>}
            </TableCell>
            <TableCell className="hidden text-right tabular-nums sm:table-cell">{org.billingSummary?.wallet.balance.toLocaleString(locale) ?? "—"}</TableCell>
            <TableCell className="px-1 text-right">
              <Button variant="ghost" size="icon" data-org-detail onKeyDown={navigateRows} aria-describedby={`platform-org-${index}`} aria-haspopup={split ? undefined : "dialog"}
                aria-pressed={split ? activeId === org.orgId : undefined} aria-label={`${t("platformOrgs.details")} · ${org.name}`}
                className="h-7 w-6 after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
                onClick={event => { detailTrigger.current = event.currentTarget; selectOrganization(org.orgId); }}>
                <ChevronRight aria-hidden className="h-4 w-4" />
              </Button>
            </TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </div>}
      {!rows.length && (data.organizations.length ? <div className="grid justify-items-center gap-3 rounded-xl border border-border p-6 text-13">
        <p role="status">{t(zeroMembers ? "platformOrgs.filterEmpty" : "platformOrgs.noPlanMatch")}</p>
        {resetFilters}
      </div> : <div className="grid justify-items-center gap-3 rounded-xl border border-dashed p-6 text-13">
        <p role="status">{t(cursor ? "platformOrgs.emptyPage" : query ? "platformOrgs.noMatch" : "platformOrgs.empty")}</p>
        {query && !cursor && <Button size="sm" variant="outline" data-testid="organizations-show-all"
          onClick={() => {
            setPlanFilter("all");
            setZeroMembers(false);
            applyQuery("");
            searchInput.current?.focus();
          }}>{t("platformOrgs.showAll")}</Button>}
      </div>)}
      <p role="status" className="text-12 tabular-nums text-muted-foreground">
        {t("platformOrgs.page", { page, count: data.organizations.length })}
        {filtered && <> · <span>{t("platformOrgs.filterResult", { shown: rows.length, total: data.organizations.length })}</span></>}
      </p>
    </>}
    {(next || cursor) && <nav className="flex flex-wrap gap-2" aria-label={t("platformOrgs.pages")}>
      <Button variant="outline" size="sm" disabled={!cursor} onClick={() => { clearSelection(); setHistory([]); }}>{t("platformOrgs.first")}</Button>
      <Button variant="outline" size="sm" disabled={!cursor} onClick={() => { clearSelection(); setHistory(values => values.slice(0, -1)); }}>{t("platformOrgs.previous")}</Button>
      <Button variant="outline" size="sm" disabled={!next || history.includes(next)}
        onClick={() => { clearSelection(); if (next) setHistory(values => [...values, next]); }}>{t("platformOrgs.next")}</Button>
    </nav>}
    </div>
    {activeId && <OrganizationDrawer key={activeId} orgId={activeId} split={split} onApplied={() => {
      // A receipt from a previously selected organization must never reopen its detail.
      if (activeOrg.current !== activeId) return;
      setSelectedId(activeId);
      setPlanFilter("all");
      refresh();
    }}
      onClose={clearSelection} onRestoreFocus={() => {
        const target = detailTrigger.current?.isConnected ? detailTrigger.current : searchInput.current;
        target?.focus();
      }} />}
    </div>
  </AdminScreen>;
}

function OrganizationDrawer({ orgId, onApplied, onClose, onRestoreFocus, split }: {
  split: boolean;
  orgId: string;
  onApplied: () => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t, locale } = useI18n();
  const [detail, setDetail] = React.useState<OrganizationDetail | null>(null);
  const [copyState, setCopyState] = React.useState<"idle" | "copied" | "failed">("idle");
  React.useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 3000);
    return () => window.clearTimeout(timer);
  }, [copyState]);
  const auditInput = React.useRef<HTMLInputElement>(null);
  const [auditQuery, setAuditQuery] = React.useState("");
  const [policyOpened, setPolicyOpened] = React.useState(false);
  const [selection, setSelection] = React.useState<PlanInput["plan"] | null>(null);
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<Failure | null>(null);
  const [confirming, setConfirming] = React.useState(false);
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

  const auditTerms = auditQuery.normalize("NFKC").trim().toLowerCase().split(/\s+/);
  const changes = detail?.changes.filter(change => {
    const text = [
      change.actorId, change.version, change.reason, planLabel(t, change.previousPlan), planLabel(t, change.plan),
    ].join(" ").normalize("NFKC").toLowerCase();
    return auditTerms.every(term => text.includes(term));
  }) ?? [];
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

  const content = (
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-16 font-semibold">{t("platformOrgs.summary", { name: organization.name, count: organization.memberCount })}</h3>
            <p className="text-12 text-muted-foreground">{t("adminCommon.orgId", { id: orgId })}</p>
            </div>
            <Button size="sm" variant="ghost" data-testid="organization-copy-id" onClick={async () => {
              try { await navigator.clipboard.writeText(orgId); setCopyState("copied"); }
              catch { setCopyState("failed"); }
            }}>
              <span aria-live="polite">{t(copyState === "copied" ? "platformOrgs.copied" : "platformOrgs.copyId")}</span>
            </Button>
            {copyState === "failed" && <span role="status" className="text-12 text-muted-foreground">{t("platformOrgs.copyFailed")}</span>}
            <Button size="sm" variant="outline" disabled={locked} onClick={() => reload(organization.plan.version)}>
              {t("platformOrgs.reload")}
            </Button>
            <PlatformLink href={`/platform-admin/members?organization=${encodeURIComponent(orgId)}`}>
              <Users aria-hidden className="h-4 w-4"/>{t("platformOrgs.members")}
            </PlatformLink>
          </div>
          <Tabs defaultValue="plan" className="min-w-0" onValueChange={value => { if (value === "policy") setPolicyOpened(true); }}>
          <TabsList aria-label={t("platformOrgs.drawer")} className="flex min-w-0 flex-wrap gap-x-3">
            <PlatformTab value="plan">{t("platformOrgs.detailsTab")}</PlatformTab>
            <PlatformTab value="policy">{t("platformOrgs.allowance")}</PlatformTab>
            <PlatformTab value="usage">{t("platformOrgs.usage")}</PlatformTab>
            <PlatformTab value="changes">{t("platformOrgs.changes")}</PlatformTab>
          </TabsList>
          <TabsContent value="plan" forceMount className="space-y-3 data-[state=inactive]:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-panel p-4">
            <div><span className="text-12 text-muted-foreground">{t("platformOrgs.balance")}</span>
              <strong className="block text-24 tabular-nums">{organization.billingSummary?.wallet.balance.toLocaleString(locale) ?? "—"}</strong></div>
            <div>
              <Badge tone="primary">{tierLabel(t, organization)}</Badge>
              {organization.billingSummary?.teamPayment && <p className="mt-1 text-12 text-muted-foreground">
                {t("platformOrgs.expires")} · <time dateTime={organization.billingSummary.teamPayment.term.paidPeriodEnd}>
                  {new Date(organization.billingSummary.teamPayment.term.paidPeriodEnd).toLocaleDateString(locale)}
                </time>
              </p>}
            </div>
          </div>
          <p className="text-13">{t("platformOrgs.planVersion", { plan: planStatus(t, organization.plan), version: organization.plan.version })}</p>
          <p className="text-13 text-muted-foreground">{t("platformOrgs.policy")}</p>
          {editable ? <form className="space-y-2 rounded-lg border border-border p-3" onSubmit={event => { event.preventDefault(); if (!locked && !same && reason.trim()) setConfirming(true); }}>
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
            {(selection !== null || reason) && <Button className="ml-2" type="button" variant="ghost" disabled={busy}
              onClick={() => { setSelection(null); setReason(""); }}>{t("platformOrgs.clearEdits")}</Button>}
            {confirming && <PlatformConfirmation title={t("platformOrgs.confirmTitle")} context={organization.name + " · " + orgId}
              confirm={t("platformOrgs.confirmPlan")} cancel={() => setConfirming(false)}
              submit={() => { setConfirming(false); void save(); }}>
              <p className="font-medium">{tierLabel(t, organization)} → {planLabel(t, plan)}</p>
              <p>{t("platformOrgs.reason")} · {reason.trim()}</p>
              <p className="rounded-control bg-warning-tint p-3 text-warning-tint-foreground">{t("platformOrgs.policy")}</p>
            </PlatformConfirmation>}
          </form> : organization.plan.enforcement !== "active" && <p>{t("platformOrgs.billingManaged")}</p>}
          {/* Keep a confirmed receipt mounted during same-organization refresh. */}
          <fieldset disabled={locked} className="min-w-0">
            <EnterpriseManagementPanel orgId={orgId} orgName={organization.name}
              balance={organization.billingSummary?.wallet.balance} version={organization.plan.version}
              enterprise={organization.billingSummary?.licenseStatus === "enterprise" && organization.plan.enforcement === "active" &&
                organization.plan.billingGeneration === organization.billingSummary.generation}
              onApplied={() => { setSaved(null); reload(); onApplied(); }} />
          </fieldset>
          </TabsContent>
          <TabsContent value="policy" forceMount className="data-[state=inactive]:hidden">{policyOpened && <AiPolicyPanel orgId={orgId} />}</TabsContent>
          <TabsContent value="usage" className="min-w-0 overflow-x-auto"><AiUsagePanel orgId={orgId} platform /></TabsContent>
          <TabsContent value="changes">
          {detail.changes.length > 0 && <>
            <Input ref={auditInput} type="search" value={auditQuery} placeholder={t("platformOrgs.auditSearch")}
              aria-label={t("platformOrgs.auditSearch")} onChange={event => setAuditQuery(event.target.value)} />
            {auditQuery && <div className="flex flex-wrap items-center justify-between gap-2">
              <span role="status" className="text-12 tabular-nums text-muted-foreground">
                {t("platformOrgs.auditCount", { count: changes.length, total: detail.changes.length })}
              </span>
              <Button type="button" variant="ghost" size="sm" onClick={() => { setAuditQuery(""); auditInput.current?.focus(); }}>
                {t("platformOrgs.auditClear")}
              </Button>
            </div>}
          </>}
          {changes.length === 0 ? <p role="status">{t(detail.changes.length ? "platformOrgs.auditEmpty" : "platformOrgs.noChanges")}</p> :
            <ol className="divide-y divide-border">{changes.map(change => <li key={change.version} className="space-y-1 py-2 text-13">
              <p className="font-medium">{t("platformOrgs.change", { version: change.version,
                from: planLabel(t, change.previousPlan), to: planLabel(t, change.plan) })}</p>
              <p className="text-12 text-muted-foreground">
                <time dateTime={change.changedAt}>{new Date(change.changedAt).toLocaleString(locale)}</time> · {t("platformOrgs.actor", { actor: change.actorId })}
              </p>
              <p className="whitespace-pre-wrap">{change.reason}</p>
            </li>)}</ol>}
          </TabsContent>
          </Tabs>
        </>}
      </div>
  );

  if (split) return <section aria-label={t("platformOrgs.drawer")} className="min-w-0 rounded-xl border border-border bg-card p-4">{content}</section>;
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent hideClose aria-describedby="organization-drawer-description"
      className="left-auto right-0 top-0 h-dvh max-h-dvh w-full max-w-2xl translate-x-0 translate-y-0 rounded-none border-y-0 border-r-0 p-4 sm:p-6"
      onCloseAutoFocus={event => { event.preventDefault(); onRestoreFocus(); }}>
      <div className="flex items-center justify-between gap-4">
        <DialogTitle>{t("platformOrgs.drawer")}</DialogTitle>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{t("common.close")}</Button>
      </div>
      <DialogDescription id="organization-drawer-description">{t("platformOrgs.description")}</DialogDescription>
      {content}
    </DialogContent>
  </Dialog>;
}
