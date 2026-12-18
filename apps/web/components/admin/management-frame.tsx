"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Building2, ChevronRight, Globe, Menu, PanelLeft } from "lucide-react";
import { useOptionalSession } from "@/components/session/session-provider";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { MAIN_CONTENT_ID } from "@/components/shell/skip-to-content";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ADMIN_MODULE_META, ADMIN_MODULE_SCOPE, ADMIN_NAV, type AdminModuleKey, type AdminScope } from "@/lib/admin-nav-metadata";
import { usePlatformAccess } from "@/lib/live-platform-access";
import { useI18n } from "@/lib/i18n/provider";
import { adminNavigationGroupKeys } from "@/lib/i18n/namespaces/admin-navigation";
import type { Identity } from "@/lib/identity";
import { cn } from "@/lib/utils";
import { ManagementContext } from "./management-context";

const counterparts: Partial<Record<AdminModuleKey, AdminModuleKey>> = {
  agent: "org-agent", "org-agent": "agent",
  skill: "org-skill", "org-skill": "skill",
  platform: "org-members", "org-members": "platform",
};

export function managementDestination(active: AdminModuleKey, target: AdminScope) {
  const candidate = counterparts[active];
  const key = candidate && ADMIN_MODULE_SCOPE[candidate] === target ? candidate : target === "platform" ? "agent" : "overview";
  return ADMIN_MODULE_META[key].href;
}

export function ManagementFrame({ identity, navigation, account, organization, children }: {
  identity: Identity;
  navigation: React.ReactNode;
  account: React.ReactNode;
  organization: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const session = useOptionalSession()?.session;
  const access = usePlatformAccess(session?.userId ?? null, session?.sessionToken);
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  // The caller passes the same AdminNav element for server routes and client-only template screens.
  const active = React.isValidElement<{active: AdminModuleKey}>(navigation) ? navigation.props.active : "overview";
  const scope = ADMIN_MODULE_SCOPE[active];
  const group = ADMIN_NAV.find(g => g.items.some(item => item.key === active));
  const groupKey = group && adminNavigationGroupKeys[group.group];
  const scopeTitle = t(scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org");
  const org = scope === "org" && active !== "local";
  const organizationBound = org || active === "model" || active === "mcp";
  const showNavigation = scope !== "platform" || access?.platformOperator;
  const page = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    setMobileOpen(false);
    if (page.current) page.current.scrollTop = 0;
  }, [active]);
  React.useEffect(() => {
    const media = window.matchMedia?.("(min-width: 768px)");
    const close = () => { if (media?.matches) setMobileOpen(false); };
    media?.addEventListener?.("change", close);
    return () => media?.removeEventListener?.("change", close);
  }, []);

  const sidebar = (
    <div className="flex h-full min-h-0 flex-col bg-panel" onClick={e => {
      if (e.target instanceof Element && e.target.closest("a[href]")) setMobileOpen(false);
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
          const shared = "flex min-h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-control px-1 text-12";
          return current ?
            <span key={key} aria-current="true" className={cn(shared,"bg-card font-semibold shadow-sm")}>{label}</span> :
            <Link key={key} data-testid={`admin-scope-${key}`} href={managementDestination(active,key)}
              className={cn(shared,"text-muted-foreground hover:bg-card hover:text-foreground")}>{label}</Link>;
        })}
      </div>
      {showNavigation ? navigation : <div className="flex-1" />}
      <div className="mx-3 shrink-0 border-t py-2">
        <Link href="/home" className="flex items-center gap-2 rounded-control px-2 py-2 text-13 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" />{t("adminNavigation.back")}
        </Link>
        {mobileOpen && <LanguageSwitcher className="my-2 w-full" />}
        <div className="flex items-center gap-3 px-2 py-1.5 [&>button]:mt-0">
          {account}
          <div className="min-w-0 text-13 font-medium">
            <div className="truncate">{identity.displayName}</div>
            <div className="truncate text-11 font-normal text-muted-foreground">{organizationBound ? identity.org.name : active === "local" ? t("adminNavigation.group.personal") : scopeTitle}</div>
          </div>
        </div>
      </div>
    </div>
  );

  return <ManagementContext.Provider value>
    {!collapsed && <aside id="management-sidebar" data-testid="shell-left-panel" className="hidden w-56 shrink-0 border-r md:block xl:w-60">{!mobileOpen && sidebar}</aside>}
    <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
      <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-72 max-w-[90vw] translate-x-0 translate-y-0 gap-0 rounded-none border-0 p-0" aria-describedby={undefined}
        onCloseAutoFocus={e => {e.preventDefault();trigger.current?.focus();}}>
        <DialogTitle className="sr-only">{scopeTitle}</DialogTitle>
        {mobileOpen && sidebar}
      </DialogContent>
    </Dialog>
    <div className="flex min-w-0 flex-1 flex-col bg-card">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b px-3 text-13 text-muted-foreground sm:gap-3 lg:px-7">
        <Button ref={trigger} variant="ghost" size="icon" className="md:hidden" data-testid="admin-mobile-menu"
          aria-label={t("adminNavigation.open")} aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}><Menu aria-hidden className="size-4" /></Button>
        <Button variant="ghost" size="icon" className="hidden md:inline-flex" data-testid={collapsed ? "shell-left-expand" : "shell-left-collapse"}
          aria-label={t(collapsed ? "ui.expandLeftPanel" : "ui.collapseLeftPanel")} aria-expanded={!collapsed} onClick={() => setCollapsed(old=>!old)}><PanelLeft aria-hidden className="size-4" /></Button>
        <span className="shrink-0 md:border-l md:pl-4">{scopeTitle}</span>
        {organizationBound && <span className="max-w-48 truncate">{identity.org.name}</span>}
        <ChevronRight aria-hidden className="size-3 shrink-0"/>
        <span className="truncate font-medium text-foreground">{groupKey && active !== "overview" ? t(groupKey) : t(`adminNavigation.item.${active}`)}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <LanguageSwitcher className="hidden sm:block" />
          {organizationBound && organization}
          <Link href="/home" className="rounded-control p-2 transition-colors duration-fast hover:bg-muted" aria-label={t("adminNavigation.back")} title={t("adminNavigation.back")}><ArrowLeft className="size-4" aria-hidden/></Link>
        </div>
      </header>
      <main key={organizationBound ? identity.org.id : scope} ref={page} id={MAIN_CONTENT_ID} data-testid="shell-main" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
        {children}
      </main>
    </div>
  </ManagementContext.Provider>;
}
