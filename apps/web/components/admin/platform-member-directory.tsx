"use client";
import * as React from "react";
import { OrgRole } from "@repo/contracts/identity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { useI18n } from "@/lib/i18n/provider";
import type { PlatformMemberRow } from "@/lib/live-platform-members";

export const memberColumns = "xl:grid-cols-[minmax(0,1.3fr)_minmax(0,.72fr)_minmax(0,1.55fr)_minmax(0,.7fr)_minmax(0,.8fr)]";
const filters = ["all", "superuser", "admin", "unverified", "unassigned"] as const;
const orders = ["registration", "newest", "alphabetical"] as const;
const normalize = (value: string) => value.normalize("NFKC").trim().toLowerCase();

function selectedLabel(options: SelectOption[], value: string) {
  return options.find(option => option.value === value)?.label ?? "";
}

function matchesFilter(member: PlatformMemberRow, filter: string) {
  switch (filter) {
    case "superuser": return member.platformSuperuser;
    case "admin": return member.platformAdmin && !member.platformSuperuser;
    case "unverified": return !member.emailVerified;
    case "unassigned": return member.memberships.length === 0;
    default: return true;
  }
}

/** Search stays local. All organization-specific terms and the role must match one membership. */
export function PlatformMemberDirectory({ members, disabled, children }: {
  members: PlatformMemberRow[];
  disabled: boolean;
  children: (member: PlatformMemberRow) => React.ReactNode;
}) {
  const { locale, t } = useI18n();
  const [scope, setScope] = React.useState<string | null>(null);
  React.useEffect(() => {
    setScope(new URLSearchParams(window.location.search).get("organization"));
  }, []);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState("all");
  const [role, setRole] = React.useState("all");
  const [order, setOrder] = React.useState("registration");
  const search = React.useRef<HTMLInputElement>(null);
  const index = React.useMemo(() => members.map(member => ({
    member,
    account: normalize([member.userId, member.displayName, member.email].join(" ")),
    memberships: member.memberships.map(ms => ({ id: ms.orgId, role: ms.orgRole, text: normalize([ms.orgId, ms.orgName].join(" ")) })),
  })), [members]);
  const visible = React.useMemo(() => {
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const result = index.filter(({ member, account, memberships }) => {
      if (!matchesFilter(member, filter)) return false;
      const rest = terms.filter(term => !account.includes(term));
      if (!scope && !rest.length && role === "all") return true;
      return memberships.some(ms => (!scope || ms.id === scope) && (role === "all" || role === ms.role) && rest.every(term => ms.text.includes(term)));
    }).map(({ member }) => scope
      ? { ...member, memberships: member.memberships.filter(ms => ms.orgId === scope) }
      : member);
    // GET /platform/members guarantees registration order.
    if (order === "newest") result.reverse();
    if (order === "alphabetical") {
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
      result.sort((a, b) => collator.compare(a.displayName, b.displayName));
    }
    return result;
  }, [index, query, filter, role, order, locale, scope]);

  function reset() {
    if (scope) {
      setScope(null);
      const url = new URL(window.location.href);
      url.searchParams.delete("organization");
      window.history.replaceState(window.history.state, "", url);
    }
    setQuery("");
    setFilter("all");
    setRole("all");
    setOrder("registration");
    search.current?.focus();
  }

  if (!members.length) return null;
  const accountOptions = filters.map(value => ({ value, label: t(`platformMembers.filter.${value}`) }));
  const roleOptions = [
    { value: "all", label: t("platformMembers.allRoles") },
    ...OrgRole.options.map(value => ({ value, label: t(`role.${value}`) })),
  ];
  const orderOptions = orders.map(value => ({ value, label: t(`platformMembers.sort.${value}`) }));
  return <>
    <div role="search" aria-label={t("platformMembers.search")} className="flex min-w-0 flex-wrap items-center gap-2">
      <Input ref={search} type="search" className="basis-full sm:basis-60 sm:flex-1" autoComplete="off" disabled={disabled}
        value={query} aria-label={t("platformMembers.search")} placeholder={t("platformMembers.search")}
        onChange={event => setQuery(event.target.value)} />
      <Select className="min-w-0 max-w-full" value={filter} disabled={disabled} onValueChange={setFilter}
        aria-label={t("platformMembers.status", { value: selectedLabel(accountOptions, filter) })}
        options={accountOptions} />
      <Select className="min-w-0 max-w-full" value={role} disabled={disabled} onValueChange={setRole}
        aria-label={t("platformMembers.orgRole", { value: selectedLabel(roleOptions, role) })}
        options={roleOptions} />
      <Select className="min-w-0 max-w-full" value={order} disabled={disabled} onValueChange={setOrder}
        aria-label={t("platformMembers.order", { value: selectedLabel(orderOptions, order) })}
        options={orderOptions} />
      <Button size="sm" variant="ghost" disabled={disabled || (!scope && !query && filter === "all" && role === "all" && order === "registration")} onClick={reset}>
        {t("platformMembers.reset")}
      </Button>
    </div>
    {scope && <p className="break-all text-13 font-medium">{t("platformMembers.scope", { org: index.flatMap(row => row.member.memberships).find(ms => ms.orgId === scope)?.orgName ?? scope })}</p>}
    <p role="status" className="text-12 text-muted-foreground">
      {visible.length ? t("platformMembers.match", { count: visible.length }) : t("platformMembers.noMatch")}
    </p>
    {visible.length > 0 && <div className="min-w-0 overflow-hidden rounded-xl border border-border">
      <div aria-hidden className={`hidden items-center gap-3 border-b border-border bg-panel px-4 py-3 text-12 font-medium text-muted-foreground xl:grid ${memberColumns}`}>
        <span>{t("platformMembers.account")}</span><span>{t("platformMembers.identity")}</span>
        <span>{t("platformMembers.orgLabel")}</span><span>{t("platformMembers.since")}</span><span>{t("platformOrgs.actions")}</span>
      </div>
      <ul aria-label={t("platformMembers.accounts")}
      className="flex min-w-0 flex-col divide-y divide-border" data-testid="admin-platform-members-list">
      {visible.map(children)}
    </ul></div>}
  </>;
}
