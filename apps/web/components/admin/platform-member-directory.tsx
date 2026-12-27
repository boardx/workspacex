"use client";
import * as React from "react";
import { OrgRole } from "@repo/contracts/identity";
import { Button } from "@/components/ui/button";
import { PeopleSearch, usePageTarget } from "@/components/org-admin/people-controls";
import { Select, type SelectOption } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/provider";
import type { PlatformMemberRow } from "@/lib/live-platform-members";

export const memberColumns = "xl:grid-cols-[minmax(0,1.3fr)_minmax(0,.72fr)_minmax(0,1.55fr)_minmax(0,.7fr)_minmax(0,.8fr)]";
const filters = ["all", "self", "superuser", "admin", "standard", "verified", "unverified", "unassigned", "multiple"] as const;
const orders = ["registration", "newest", "alphabetical", "organizations"] as const;
const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();

function selectedLabel(options: SelectOption[], value: string) {
  return options.find(option => option.value === value)?.label ?? "";
}

function matchesFilter(member: PlatformMemberRow, filter: string) {
  switch (filter) {
    case "superuser": return member.platformSuperuser;
    case "admin": return member.platformAdmin && !member.platformSuperuser;
    case "standard": return !member.platformAdmin && !member.platformSuperuser;
    case "multiple": return member.memberships.length > 1;
    case "verified": return member.emailVerified;
    case "unverified": return !member.emailVerified;
    case "unassigned": return member.memberships.length === 0;
    default: return true;
  }
}

/** Search stays local. All organization-specific terms and the role must match one membership. */
export function PlatformMemberDirectory({ members, viewerUserId, disabled, children }: {
  members: PlatformMemberRow[];
  viewerUserId: string | null;
  disabled: boolean;
  children: (member: PlatformMemberRow, matching: PlatformMemberRow["memberships"]) => React.ReactNode;
}) {
  const { locale, t } = useI18n();
  const [scope, setScope] = React.useState<string | null>(null);
  React.useEffect(() => {
    const sync = () => {
      setScope(new URLSearchParams(window.location.search).get("organization"));
      setPage(0);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState("all");
  const [role, setRole] = React.useState("all");
  const [order, setOrder] = React.useState("registration");
  const [page, setPage] = React.useState(0);
  const [size, setSize] = React.useState(25);
  const search = React.useRef<HTMLInputElement>(null);
  const index = React.useMemo(() => members.map(member => ({
    member: member.displayName.trim() ? member : { ...member, displayName: member.email || member.userId },
    account: normalize([
      member.userId, member.displayName, member.email,
      t(member.platformSuperuser ? "platformMembers.superuser" : member.platformAdmin ? "platformMembers.admin" : "platformMembers.ordinary"),
    ].join(" ")),
    verification: normalize(t(member.emailVerified ? "platformMembers.verified" : "platformMembers.unverified")).split(/\s+/),
    memberships: member.memberships.map(ms => ({ ms, text: normalize([ms.orgId, ms.orgName, t(`role.${ms.orgRole}`)].join(" ")) })),
  })), [members, t]);
  const visible = React.useMemo(() => {
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const result = index.flatMap(({ member, account, verification, memberships }) => {
      if (filter === "self" && member.userId !== viewerUserId) return [];
      if (!matchesFilter(member, filter)) return [];
      // Chinese labels have no spaces. Keep English word boundaries so "verified" excludes "unverified".
      const rest = terms.filter(term => !account.includes(term) &&
        !verification.some(word => locale === "zh-CN" ? word.includes(term) : word === term));
      const matching = memberships.filter(({ ms, text }) =>
        (!scope || ms.orgId === scope) && (role === "all" || role === ms.orgRole) && rest.every(term => text.includes(term))
      ).map(({ ms }) => ms);
      if ((scope || rest.length || role !== "all") && !matching.length) return [];
      // Keep unrelated role pickers out of filtered results. The dialog respects the URL scope.
      return [{ member: scope ? { ...member, memberships: matching } : member, matching, organizationCount: member.memberships.length }];
    });
    // GET /platform/members guarantees registration order.
    if (order === "newest") result.reverse();
    if (order === "organizations") result.sort((a, b) => b.organizationCount - a.organizationCount);
    if (order === "alphabetical") {
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
      result.sort((a, b) => collator.compare(a.member.displayName, b.member.displayName));
    }
    return result;
  }, [index, query, filter, role, order, locale, scope, viewerUserId]);

  const lastPage = Math.max(0, Math.ceil(visible.length / size) - 1);
  const currentPage = Math.min(page, lastPage);
  const { target, goTo } = usePageTarget(currentPage, setPage);
  const start = currentPage * size;
  const pageRows = visible.slice(start, start + size);

  function clearScope() {
    setPage(0);
    if (scope) {
      setScope(null);
      const url = new URL(window.location.href);
      url.searchParams.delete("organization");
      window.history.replaceState(window.history.state, "", url);
    }
    search.current?.focus();
  }
  function reset() {
    clearScope();
    setQuery("");
    setFilter("all");
    setRole("all");
    setOrder("registration");
  }

  if (!members.length) return null;
  const accountOptions = filters.filter(value => value !== "self" || viewerUserId).map(value => ({
    value, label: t(value === "verified" ? "platformMembers.verified" : `platformMembers.filter.${value}`),
  }));
  const roleOptions = [
    { value: "all", label: t("platformMembers.allRoles") },
    ...OrgRole.options.map(value => ({ value, label: t(`role.${value}`) })),
  ];
  const orderOptions = orders.map(value => ({ value, label: t(`platformMembers.sort.${value}`) }));
  return <>
    <div role="search" aria-label={t("platformMembers.search")} className="flex min-w-0 flex-wrap items-center gap-2">
      <PeopleSearch input={search} label={t("platformMembers.search")} hint={t("platformMembers.search")}
        value={query} disabled={disabled} onChange={value => { setPage(0); setQuery(value); }} />
      <Select className="min-w-0 max-w-full" value={filter} disabled={disabled} onValueChange={value => { setPage(0); setFilter(value); }}
        aria-label={t("platformMembers.status", { value: selectedLabel(accountOptions, filter) })}
        options={accountOptions} />
      <Select className="min-w-0 max-w-full" value={role} disabled={disabled} onValueChange={value => { setPage(0); setRole(value); }}
        aria-label={t("platformMembers.orgRole", { value: selectedLabel(roleOptions, role) })}
        options={roleOptions} />
      <Select className="min-w-0 max-w-full" value={order} disabled={disabled} onValueChange={value => { setPage(0); setOrder(value); }}
        aria-label={t("platformMembers.order", { value: selectedLabel(orderOptions, order) })}
        options={orderOptions} />
      <Button size="sm" variant="ghost" disabled={disabled || (!scope && !query && filter === "all" && role === "all" && order === "registration")} onClick={reset}>
        {t("platformMembers.reset")}
      </Button>
    </div>
    {scope && <div className="flex flex-wrap items-center gap-2">
      <p className="break-all text-13 font-medium">{t("platformMembers.scope", { org: index.flatMap(row => row.member.memberships).find(ms => ms.orgId === scope)?.orgName ?? scope })}</p>
      <Button variant="outline" size="sm" disabled={disabled} onClick={clearScope}>{t("platformMembers.scopeClear")}</Button>
    </div>}
    <p role="status" className="text-12 text-muted-foreground">
      {visible.length ? t("platformMembers.match", { count: visible.length }) : t("platformMembers.noMatch")}
    </p>
    {pageRows.some(row => row.member.memberships.length !== row.matching.length) &&
      <p className="text-12 text-muted-foreground">{t("platformMembers.scopeHint")}</p>}
    {visible.length > 25 && <nav className="flex flex-wrap items-center gap-2 text-12" aria-label={t("platformMembers.pages")}>
      <span role="status" className="mr-auto tabular-nums">{t("platformMembers.range", {
        start: start + 1, end: start + pageRows.length, total: visible.length,
      })}</span>
      <Select value={String(size)} disabled={disabled} className="min-w-0" aria-label={t("platformMembers.pageSize")}
        options={[25, 50, 100].map(n => ({ value: String(n), label: t("platformMembers.perPage", { size: n }) }))}
        onValueChange={value => { setPage(Math.floor(start / Number(value))); setSize(Number(value)); }} />
      {lastPage > 0 && <>
        <Button variant="outline" size="sm" disabled={disabled || !currentPage}
          onClick={() => setPage(0)}>{t("orgPeople.first")}</Button>
        <Button variant="outline" size="sm" disabled={disabled || !currentPage}
          onClick={() => setPage(currentPage - 1)}>{t("platformOrgs.previous")}</Button>
        <Button variant="outline" size="sm" disabled={disabled || currentPage === lastPage}
          onClick={() => setPage(currentPage + 1)}>{t("platformOrgs.next")}</Button>
        <Button variant="outline" size="sm" disabled={disabled || currentPage === lastPage}
          onClick={() => setPage(lastPage)}>{t("orgPeople.last")}</Button>
      </>}
    </nav>}
    {visible.length > 0 && <div className="min-w-0 overflow-hidden rounded-xl border border-border">
      <div aria-hidden className={`hidden items-center gap-3 border-b border-border bg-panel px-4 py-3 text-12 font-medium text-muted-foreground xl:grid ${memberColumns}`}>
        <span>{t("platformMembers.account")}</span><span>{t("platformMembers.identity")}</span>
        <span>{t("platformMembers.orgLabel")}</span><span>{t("platformMembers.since")}</span><span>{t("platformOrgs.actions")}</span>
      </div>
      <ul ref={target} tabIndex={-1} aria-label={t("platformMembers.accounts")}
      className="flex min-w-0 flex-col divide-y divide-border focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" data-testid="admin-platform-members-list">
      {pageRows.map(row => children(row.member, row.matching))}
    </ul></div>}
    {lastPage > 0 && <div className="flex flex-wrap items-center justify-end gap-2 text-12">
      <Button variant="outline" size="sm" disabled={disabled || !currentPage}
        aria-label={t("platformMembers.pages") + " · " + t("platformOrgs.previous")}
        onClick={() => goTo(currentPage - 1)}>{t("platformOrgs.previous")}</Button>
      <span className="tabular-nums">{currentPage + 1} / {lastPage + 1}</span>
      <Button variant="outline" size="sm" disabled={disabled || currentPage === lastPage}
        aria-label={t("platformMembers.pages") + " · " + t("platformOrgs.next")}
        data-testid="platform-member-next-bottom" onClick={() => goTo(currentPage + 1)}>
        {t("platformOrgs.next")}
      </Button>
    </div>}
  </>;
}
