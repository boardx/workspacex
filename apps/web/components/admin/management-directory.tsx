"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, Search, SearchX, X } from "lucide-react";
import { adminNavForViewer, type AdminScope } from "@/lib/admin-nav-metadata";
import { adminNavigationGroupKeys } from "@/lib/i18n/namespaces/admin-navigation";
import { useI18n } from "@/lib/i18n/provider";
import { cn } from "@/lib/utils";
import { useOptionalSession } from "@/components/session/session-provider";
import { Button } from "@/components/ui/button";
import { ADMIN_MODULE_ICONS } from "./admin-nav";
import { searchModules } from "./module-search";

const iconTones: Partial<Record<NonNullable<(typeof adminNavigationGroupKeys)[string]>, string>> = {
  "adminNavigation.group.ai": "bg-ai-tint text-ai-tint-foreground",
  "adminNavigation.group.people": "bg-success/10 text-success",
  "adminNavigation.group.operations": "bg-success/10 text-success",
  "adminNavigation.group.personal": "bg-muted text-muted-foreground",
};

export function ManagementDirectory({ scope }: { scope: AdminScope }) {
  const { t } = useI18n();
  const role = useOptionalSession()?.identity?.orgRole ?? null;
  const [category, setCategory] = React.useState("");
  const [query, setQuery] = React.useState("");
  const search = React.useRef<HTMLInputElement>(null);
  const first = React.useRef<HTMLAnchorElement>(null);
  const grid = React.useRef<HTMLDivElement>(null);
  const hint = React.useId();
  const groups = adminNavForViewer(scope, role);
  const matches = searchModules(groups, query);
  const modules = matches.filter(item => !category || item.group === category);
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const filtering = Boolean(query.trim() || category);
  const categories = [
    { group: "", label: t("adminNavigation.allGroups"), count: matches.length },
    ...groups.map(({ group }) => {
      const key = adminNavigationGroupKeys[group];
      return { group, label: key ? t(key) : group, count: matches.filter(item => item.group === group).length };
    }),
  ];

  function moveCard(event: React.KeyboardEvent<HTMLAnchorElement>, index: number) {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !grid.current) return;
    const cards = grid.current.querySelectorAll<HTMLAnchorElement>("[data-module-key]");
    const columns = getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
    const targets: Record<string, number> = {
      Home: 0, End: cards.length - 1, ArrowUp: index - columns, ArrowDown: (Math.floor(index / columns) + 1) * columns < cards.length
        ? Math.min(index + columns, cards.length - 1) : index,
      ArrowLeft: index - 1, ArrowRight: index + 1,
    };
    if (event.key === "Escape") {
      event.preventDefault();
      search.current?.focus();
    } else if (Object.hasOwn(targets, event.key)) {
      event.preventDefault();
      cards[targets[event.key]!]?.focus();
    }
  }

  function reset() {
    setQuery("");
    setCategory("");
    search.current?.focus();
  }

  return (
    <div data-testid="management-directory" className="mx-auto w-full max-w-screen-2xl px-4 py-5 sm:px-6 lg:px-9 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h1 className="text-24 font-semibold tracking-tight lg:text-28">
            {t(scope === "org" ? "adminNavigation.org" : "adminNavigation.platform")}
          </h1>
          <span role="status" className="text-13 tabular-nums text-muted-foreground">
            {t("adminNavigation.moduleCount", { count: modules.length })}
            {filtering && <span> / {t("adminNavigation.ofTotal", { count: total })}</span>}
          </span>
        </div>
        <div className="relative w-full min-w-0 sm:w-64 lg:w-80">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <span className="sr-only" id={hint}>{t("adminNavigation.filterKeys")}</span>
          <input ref={search} aria-describedby={hint} title={t("adminNavigation.filterKeys")} type="text" role="searchbox" value={query} autoComplete="off"
            aria-label={t("adminNavigation.filterModules")} placeholder={t("adminNavigation.filterModules")}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === "Escape") {
                event.preventDefault();
                if (query) setQuery("");
                else reset();
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                grid.current?.querySelector<HTMLAnchorElement>("[data-module-key]:last-child")?.focus();
              }
              if (event.key === "ArrowDown" || event.key === "Enter") {
                event.preventDefault();
                if (event.key === "Enter") first.current?.click();
                else first.current?.focus();
              }
            }}
            className="h-10 w-full rounded-control border border-border bg-card pl-9 pr-10 text-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          {query && <Button variant="ghost" size="icon" className="absolute right-0 top-0 size-10"
            aria-label={t("adminNavigation.clearFind")} onClick={() => { setQuery(""); search.current?.focus(); }}>
            <X aria-hidden className="size-4" />
          </Button>}
        </div>
      </div>
      <div role="group" aria-label={t("adminNavigation.categories")}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[aria-pressed]"));
          const index = buttons.findIndex(button => button === event.target);
          if (index < 0) return;
          const target = { ArrowLeft: (index + buttons.length - 1) % buttons.length,
            ArrowRight: (index + 1) % buttons.length, Home: 0, End: buttons.length - 1 };
          if (Object.hasOwn(target, event.key)) {
            event.preventDefault();
            buttons[target[event.key as keyof typeof target]]?.focus();
          }
        }}
        className="mt-5 flex flex-wrap gap-x-2 gap-y-1 border-b pb-3 lg:mt-6">
        {categories.map(({ group, label, count }) => (
          <button key={group} type="button" aria-pressed={category === group} onClick={() => setCategory(group)}
            className={cn("inline-flex min-h-10 items-center gap-2 rounded-control px-3 text-13 transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8",
              category === group ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            {label}<span className="text-12 tabular-nums">{count}</span>
          </button>
        ))}
        {filtering && modules.length > 0 && <Button size="sm" variant="ghost" className="ml-auto" onClick={reset}>
          {t("adminNavigation.resetModules")}
        </Button>}
      </div>
      <div ref={grid} className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:gap-4 xl:grid-cols-3">
        {modules.map(({ key, href, group }, index) => {
          const Icon = ADMIN_MODULE_ICONS[key];
          const groupKey = adminNavigationGroupKeys[group];
          const tone = (groupKey && iconTones[groupKey]) ?? "bg-accent text-accent-foreground";
          return (
            <Link key={key} ref={index === 0 ? first : undefined} href={href} prefetch={false} data-module-key={key} onKeyDown={e => moveCard(e, index)}
              aria-labelledby={`module-title-${key}`} aria-describedby={`module-desc-${key}`}
              className="group flex min-w-0 items-start gap-3 rounded-card border border-border bg-card p-4 transition-colors duration-fast hover:border-brand-ink/40 hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:p-5">
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-control", tone)}>
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 break-words">
                <h2 id={`module-title-${key}`} className="text-16 font-semibold">{t(`adminNavigation.item.${key}`)}</h2>
                <p id={`module-desc-${key}`} className="mt-1 text-13 leading-5 text-muted-foreground">{t(`adminNavigation.description.${key}`)}</p>
              </div>
              <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors duration-fast group-hover:text-accent-foreground" aria-hidden />
            </Link>
          );
        })}
      </div>
      {!modules.length && <div className="flex flex-col items-center gap-3 rounded-card border border-dashed p-10 text-center">
        <SearchX className="size-6 text-muted-foreground" aria-hidden />
        <p className="text-14">{matches.length ? t("adminNavigation.outsideGroup") : t("adminNavigation.findEmpty")}</p>
        {matches.length > 0 && <Button onClick={() => { setCategory(""); search.current?.focus(); }}>
          {t("adminNavigation.showMatches")}
        </Button>}
        <Button variant="outline" onClick={reset}>{t("adminNavigation.resetModules")}</Button>
      </div>}
    </div>
  );
}
