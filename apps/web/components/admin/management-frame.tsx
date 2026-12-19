"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUp, ArrowLeft, Building2, ChevronLeft, ChevronRight, Globe, LayoutGrid, Menu } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import type { ManagementRail } from "@/components/shell/icon-rail";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { MAIN_CONTENT_ID } from "@/components/shell/skip-to-content";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ADMIN_MODULE_META, ADMIN_MODULE_SCOPE, ADMIN_NAV, ADMIN_SCOPE_META, type AdminModuleKey, type AdminScope } from "@/lib/admin-nav-metadata";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useI18n } from "@/lib/i18n/provider";
import { adminNavigationGroupKeys } from "@/lib/i18n/namespaces/admin-navigation";
import type { Identity } from "@/lib/identity";
import { cn } from "@/lib/utils";
import { ManagementSearch } from "./management-search";
import { ManagementContext } from "./management-context";

const counterparts: Partial<Record<AdminModuleKey, AdminModuleKey>> = {
  agent: "org-agent", "org-agent": "agent",
  skill: "org-skill", "org-skill": "skill",
  platform: "org-members", "org-members": "platform",
};

export function managementDestination(active: AdminModuleKey | null, target: AdminScope) {
  if (active === null) return ADMIN_SCOPE_META[target].rootHref;
  const candidate = counterparts[active];
  return candidate && ADMIN_MODULE_SCOPE[candidate] === target
    ? ADMIN_MODULE_META[candidate].href
    : ADMIN_SCOPE_META[target].rootHref;
}

export function ManagementFrame({ identity, navigation, renderRail, account, organization, children }: {
  identity: Identity;
  navigation: React.ReactNode;
  renderRail: (options: ManagementRail) => React.ReactNode;
  account: React.ReactNode;
  organization: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const session = useOptionalSession()?.session;
  const access = usePlatformAccess(session?.userId ?? null, session?.sessionToken);
  const [collapsed, setCollapsed] = React.useState(false);
  const [showTop, setShowTop] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [desktop, setDesktop] = React.useState<boolean | null>(null);
  const trigger = React.useRef<HTMLButtonElement>(null);
  // The caller passes the same AdminNav element for server routes and client-only template screens.
  const nav = React.isValidElement<{active: AdminModuleKey | null; scope?: AdminScope}>(navigation) ? navigation.props : null;
  const active = nav ? nav.active : "overview";
  const scope = active === null ? nav?.scope ?? "org" : ADMIN_MODULE_SCOPE[active];
  const home = ADMIN_SCOPE_META[scope].rootHref;
  const destination = (target: AdminScope) => target === scope ? home : managementDestination(active, target);
  const preference = "management.sidebar." + scope;
  React.useEffect(() => {
    try { setCollapsed(window.sessionStorage.getItem(preference) === "collapsed"); }
    catch { setCollapsed(false); }
  }, [preference]);
  const toggleSidebar = () => {
    setCollapsed(!collapsed);
    try { window.sessionStorage.setItem(preference, collapsed ? "expanded" : "collapsed"); }
    catch { /* Private browsing can disable storage. Keep the in-memory choice. */ }
  };
  const moduleName = active === null ? t("adminNavigation.allModules") : t(`adminNavigation.item.${active}`);
  const group = ADMIN_NAV.find(g => g.items.some(item => item.key === active));
  const groupKey = group && adminNavigationGroupKeys[group.group];
  const scopeTitle = t(scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org");
  const org = scope === "org" && active !== "local";
  const organizationBound = org || active === "model" || active === "mcp";
  const showNavigation = scope !== "platform" || access?.platformOperator === true;
  const canOpenDirectory = scope === "platform" ? showNavigation : identity.orgRole === "admin";
  const page = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    setMobileOpen(false);
    setShowTop(false);
    if (page.current) page.current.scrollTop = 0;
  }, [active, scope, identity.org.id]);
  React.useEffect(() => {
    const media = window.matchMedia?.("(min-width: 768px)");
    // Mount only one set of organization, notification and account controls.
    const sync = () => {
      const wide = media?.matches ?? true;
      setDesktop(wide);
      if (wide) setMobileOpen(false);
    };
    sync();
    media?.addEventListener?.("change", sync);
    return () => media?.removeEventListener?.("change", sync);
  }, []);

  const mobileMenu = (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto overscroll-contain bg-panel" onClick={e => {
      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.target instanceof Element && e.target.closest("a[href]")) setMobileOpen(false);
    }}>
      <Link href="/home" title={t("adminNavigation.back")} className="flex h-14 shrink-0 items-center gap-2.5 border-b px-5 text-18 font-semibold tracking-tight">
        <Image unoptimized width={25} height={25} src="/favicon-32x32.png" alt="" />WorkSpaceX
      </Link>
      <div role="group" aria-label={t("adminNavigation.scopeLabel")} className="mx-3 mt-3 flex shrink-0 gap-1 rounded-control bg-muted p-1">
        {(["platform", "org"] as const).map(key => {
          const current = scope === key;
          if (!current && !(key === "platform" ? access?.platformOperator : identity.orgRole === "admin")) return null;
          const Icon = key === "org" ? Building2 : Globe;
          const label = <><Icon aria-hidden className="size-4 shrink-0" />{t(key === "platform" ? "adminNavigation.platform" : "adminNavigation.org")}</>;
          const shared = "flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-control px-1 text-center text-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-8";
          const selected = "bg-card font-semibold shadow-sm";
          if (current && (active === null || !canOpenDirectory)) {
            return <span key={key} aria-current="true" className={cn(shared, selected)}>{label}</span>;
          }
          return <Link key={key} data-testid={`admin-scope-${key}`} prefetch={false}
            href={destination(key)} aria-current={current ? "true" : undefined}
            title={current ? t("adminNavigation.allModules") : undefined}
            className={cn(shared, "transition-colors duration-fast", current ? selected : "text-muted-foreground hover:bg-card hover:text-foreground")}>
            {label}
          </Link>;
        })}
      </div>
      {showNavigation ? navigation : <div className="flex-1" />}
      <div className="mx-3 shrink-0 border-t py-2 [@media(max-height:540px)]:py-1">
        <Link href="/home" className="flex items-center gap-2 rounded-control px-2 py-2 text-13 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />{t("adminNavigation.back")}
        </Link>
        <LanguageSwitcher className="my-2 w-full" />
        <div className="flex items-center gap-3 px-2 py-1.5 [&>button]:mt-0">
          {account}
          <div className="min-w-0 text-13 font-medium">
            <div title={identity.displayName} className="truncate">{identity.displayName}</div>
            <div className="truncate text-11 font-normal text-muted-foreground">{organizationBound ? identity.org.name : active === "local" ? t("adminNavigation.group.personal") : scopeTitle}</div>
          </div>
        </div>
      </div>
    </div>
  );

  return <ManagementContext.Provider value>
    {desktop && renderRail({
      activeKey: scope === "org" ? "admin" : "platform-admin",
      destinations: { admin: destination("org"), "platform-admin": destination("platform") },
      platformOperator: access?.platformOperator === true,
    })}
    <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
      <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-72 max-w-[90vw] translate-x-0 translate-y-0 gap-0 rounded-none border-0 p-0" aria-describedby={undefined}
        onCloseAutoFocus={e => {e.preventDefault();trigger.current?.focus();}}>
        <DialogTitle className="sr-only">{scopeTitle}</DialogTitle>
        {mobileOpen && mobileMenu}
      </DialogContent>
    </Dialog>
    <div className="flex min-w-0 flex-1 flex-col bg-card">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 text-13 text-muted-foreground sm:gap-3 md:h-10 md:px-4">
        <Button ref={trigger} variant="ghost" size="icon" className="size-10 shrink-0 md:hidden" data-testid="admin-mobile-menu" aria-haspopup="dialog"
          aria-label={t("adminNavigation.open")} aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu aria-hidden className="size-4" /></Button>
        <div className="flex min-w-0 items-center gap-2">
          {active !== null && canOpenDirectory && <span className="hidden shrink-0 lg:inline">{scopeTitle}</span>}
          {active !== null && canOpenDirectory ? (
            <Link href={home} prefetch={false} data-testid="management-all-modules" title={t("adminNavigation.allModules")}
              aria-label={t("adminNavigation.allModules")}
              className="flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-control transition-colors duration-fast hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-8">
              <LayoutGrid className="size-4" aria-hidden />
              <span className="hidden sm:inline">{t("adminNavigation.allModules")}</span>
            </Link>
          ) : <span className="hidden shrink-0 sm:inline">{scopeTitle}</span>}
          {organizationBound && <span title={identity.org.name} className="hidden max-w-36 truncate lg:inline">{identity.org.name}</span>}
          {groupKey && active !== "overview" && <>
            <ChevronRight aria-hidden className="hidden size-3 shrink-0 xl:inline"/>
            <span className="hidden shrink-0 xl:inline">{t(groupKey)}</span>
          </>}
          <ChevronRight aria-hidden className="hidden size-3 shrink-0 sm:inline"/>
          <div className="min-w-0" title={moduleName}>
            <span className="block truncate text-11 sm:hidden" title={organizationBound ? identity.org.name : scopeTitle}>
              {scopeTitle}{organizationBound ? " · " + identity.org.name : ""}
            </span>
            <span className="block truncate font-medium text-foreground">{moduleName}</span>
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
          {showNavigation && <ManagementSearch key={active ?? scope} active={active} scope={scope} orgRole={identity.orgRole ?? null}
            platformOperator={access?.platformOperator === true} />}
          <LanguageSwitcher className="hidden sm:block md:hidden" />
          {desktop === false && organizationBound && organization}
          <Link href="/home" className="rounded-control p-3 transition-colors md:p-2 duration-fast hover:bg-muted" aria-label={t("adminNavigation.back")} title={t("adminNavigation.back")}><ArrowLeft className="size-4" aria-hidden/></Link>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        {desktop && showNavigation && <div className="relative flex shrink-0 bg-panel">
          <button type="button" aria-controls={collapsed ? undefined : "management-sidebar"}
            data-testid={collapsed ? "shell-left-expand" : "shell-left-collapse"}
            aria-label={t(collapsed ? "ui.expandLeftPanel" : "ui.collapseLeftPanel")} aria-expanded={!collapsed} onClick={toggleSidebar}
            className={cn("flex w-6 items-center justify-center text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              collapsed ? "border-r" : "absolute right-1 top-1 z-10 h-6 rounded-control")}>
            {collapsed ? <ChevronRight aria-hidden className="size-3.5" /> : <ChevronLeft aria-hidden className="size-3.5" />}
          </button>
          {!collapsed && (
            <aside id="management-sidebar" data-testid="shell-left-panel" className="flex w-52 flex-col border-r lg:w-panel">
              {navigation}
            </aside>
          )}
        </div>}
        <main tabIndex={-1} aria-label={moduleName} onScroll={e => {
          const main = e.currentTarget;
          setShowTop(main.scrollTop > main.clientHeight);
        }} key={organizationBound ? identity.org.id : scope} ref={page} id={MAIN_CONTENT_ID} data-testid="shell-main" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
          {active === null && !canOpenDirectory ? (
            <div className="mx-auto flex max-w-lg flex-col items-start gap-4 px-6 py-16">
              <h1 className="text-20 font-semibold">{scopeTitle}</h1>
              {scope === "platform" && access === undefined ? (
                <div role="status" className="space-y-3 text-14 text-muted-foreground">
                  <p>{t("adminNavigation.checkAccess")}</p>
                  <Button variant="outline" size="sm" onClick={() => window.location.reload()}>{t("adminNavigation.retryAccess")}</Button>
                </div>
              ) : <p data-testid="management-directory-denied" role="alert" className="text-14">{t("adminNavigation.denied")}</p>}
              <Link href="/home" className="text-14 underline underline-offset-4">{t("adminNavigation.back")}</Link>
            </div>
          ) : children}
        </main>
      </div>
      {showTop && <Button variant="outline" size="icon" aria-label={t("adminNavigation.top")} title={t("adminNavigation.top")}
        className="absolute bottom-5 right-5 size-10 rounded-full bg-card shadow-sm" onClick={() => {
          if (page.current) {
            page.current.scrollTop = 0;
            page.current.focus({ preventScroll: true });
          }
          setShowTop(false);
        }}>
        <ArrowUp aria-hidden className="size-4" />
      </Button>}
    </div>
  </ManagementContext.Provider>;
}
