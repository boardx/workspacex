"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Delete, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { searchModules } from "./module-search";
import { adminNavForViewer, ADMIN_MODULE_SCOPE, type AdminModuleKey, type AdminScope } from "@/lib/admin-nav-metadata";
import { ADMIN_MODULE_ICONS } from "./admin-nav";
import { adminNavigationGroupKeys } from "@/lib/i18n/namespaces/admin-navigation";
import { cn } from "@/lib/utils";

/** Filter authorized navigation entries only. No catalog, member or configuration data is searched. */
export function ManagementSearch({ active, scope, orgRole, platformOperator }: {
  active: AdminModuleKey | null;
  scope?: AdminScope;
  orgRole: string | null;
  platformOperator: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [filterScope, setFilterScope] = React.useState<AdminScope | null>(null);
  const [selection, setSelection] = React.useState(0);
  const opener = React.useRef<HTMLElement | null>(null);
  const field = React.useRef<HTMLInputElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();
  const current = active === null ? scope ?? "org" : ADMIN_MODULE_SCOPE[active];
  const other = current === "org" ? "platform" : "org";
  const canSwitch = other === "platform" ? platformOperator : orgRole === "admin";
  const allowed = [
    ...adminNavForViewer(current, orgRole),
    ...(canSwitch ? adminNavForViewer(other, orgRole) : []),
  ];
  const results = searchModules(allowed, query);
  const matches = results.filter(item => !canSwitch || !filterScope || item.scope === filterScope).map(item => ({
    ...item,
    title: t(`adminNavigation.item.${item.key}`),
    Icon: ADMIN_MODULE_ICONS[item.key],
    description: t(`adminNavigation.description.${item.key}`),
    groupKey: adminNavigationGroupKeys[item.group],
    scopeLabel: t(item.scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org"),
  }));
  const index = Math.max(0, Math.min(selection, matches.length - 1));

  const update = (text: string) => {
    setQuery(text);
    setSelection(0);
    if (list.current) list.current.scrollTop = 0;
  };
  const toggle = (next: boolean) => { setOpen(next); if (!next) { setFilterScope(null); update(""); } };
  React.useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.shiftKey ||
          !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"]') ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable="true"]'))) return;
      e.preventDefault();
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setOpen(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const move = (next: number) => {
    setSelection(next);
    list.current?.children[next]?.scrollIntoView?.({ block: "nearest" });
  };
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" data-testid="management-find" aria-label={t("adminNavigation.find")}
          aria-keyshortcuts="Control+k Meta+k" title={t("adminNavigation.findHint")}
          className="size-10 gap-2 px-0 text-muted-foreground md:h-8 md:w-auto md:px-2 xl:border">
          <Search className="size-4" aria-hidden />
          <span className="hidden xl:inline">{t("adminNavigation.find")}</span>
          <kbd className="hidden rounded border px-1 text-11 xl:inline" aria-hidden>⌘ / Ctrl K</kbd>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[min(90dvh,32rem)] gap-2 overflow-y-auto p-3 sm:max-w-lg"
        onKeyDown={e => {
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k" &&
              !e.nativeEvent.isComposing && !e.repeat) {
            e.preventDefault();
            toggle(false);
          }
        }} aria-describedby={undefined}
        onEscapeKeyDown={e => { if (e.isComposing || e.keyCode === 229) e.preventDefault(); }}
        onCloseAutoFocus={e => {
          const target = opener.current;
          opener.current = null;
          if (target?.isConnected && target !== document.body) { e.preventDefault(); target.focus(); }
        }}
        onOpenAutoFocus={e => { e.preventDefault(); field.current?.focus(); }}>
        <DialogTitle className="sr-only">{t("adminNavigation.find")}</DialogTitle>
        <div className="mr-10 flex items-center gap-2 px-2">
          <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <input ref={field} value={query} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded
            aria-controls={listId} aria-label={t("adminNavigation.find")} placeholder={t("adminNavigation.findPlaceholder")}
            aria-activedescendant={matches.length ? listId + "-" + index : undefined}
            className="h-10 min-w-0 flex-1 rounded-control bg-transparent px-1 text-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={e => update(e.target.value)}
            onKeyDown={e => {
              if (!matches.length || e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (!query && (e.key === "Home" || e.key === "End")) {
                e.preventDefault();
                move(e.key === "Home" ? 0 : matches.length - 1);
              } else if (e.key === "PageDown" || e.key === "PageUp") {
                e.preventDefault();
                const page = Math.max(1, Math.floor((list.current?.clientHeight || 300) / (list.current?.firstElementChild?.clientHeight || 60)));
                move(Math.max(0, Math.min(matches.length - 1, index + (e.key === "PageDown" ? page : -page))));
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                move((index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                const link = list.current?.querySelector<HTMLAnchorElement>('[aria-selected="true"]');
                if (link && (e.ctrlKey || e.metaKey)) window.open(link.href, "_blank", "noopener,noreferrer");
                else link?.click();
              }
            }} />
          {query && <Button size="icon" variant="ghost" title={t("adminNavigation.clearFind")} aria-label={t("adminNavigation.clearFind")}
            onClick={() => { update(""); field.current?.focus(); }}><Delete className="size-4" aria-hidden /></Button>}
        </div>
        {canSwitch && <div role="group" aria-label={t("adminNavigation.scopeLabel")} className="flex shrink-0 flex-wrap gap-1 px-1">
          {([null, current, other] as const).map(key => (
            <Button key={key ?? "all"} size="sm" variant={filterScope === key ? "secondary" : "ghost"}
              data-testid={`find-scope-${key ?? "all"}`} aria-pressed={key === filterScope}
              onClick={() => { setFilterScope(key); update(query); field.current?.focus(); }}>
              {t(key === null ? "adminNavigation.allGroups" : key === "org" ? "adminNavigation.org" : "adminNavigation.platform")}
              <span className="ml-1 tabular-nums">{key ? results.filter(item => item.scope === key).length : results.length}</span>
            </Button>
          ))}
        </div>}
        <div className="flex shrink-0 justify-between gap-2 border-t px-2 pt-2 text-12 text-muted-foreground">
          <span role="status">{t("adminNavigation.found", { count: matches.length })}</span>
          <span className="hidden sm:inline">{t("adminNavigation.findKeys")}</span>
        </div>
        <div id={listId} ref={list} role="listbox" aria-label={t("adminNavigation.find")}
          className="min-h-0 overflow-y-auto overscroll-contain [@media(max-height:350px)]:min-h-24">
          {matches.map((item, i) =>
            <Link key={item.key} id={listId + "-" + i} href={item.href} prefetch={false} role="option" tabIndex={-1}
              onPointerMove={event => { if (event.pointerType !== "touch" && index !== i) setSelection(i); }}
              aria-selected={i === index} aria-current={active === item.key ? "page" : undefined}
              onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) toggle(false); }}
              className={cn("flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-14 transition-colors duration-fast",
                i === index && "bg-accent text-accent-foreground")}>
              <item.Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.title}</span>
                {query.trim() && <span className="block text-12 text-muted-foreground">{item.description}</span>}
              </span>
              {active === item.key && <span className="text-11">{t("adminNavigation.here")}</span>}
              <span className="text-12 text-muted-foreground">
                <span className="block text-right">{item.scopeLabel}</span>
                {item.groupKey && <span className="hidden text-right text-11 sm:block">{t(item.groupKey)}</span>}
              </span>
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          )}
        </div>
        {!matches.length && <div className="space-y-3 py-6 text-center text-13 text-muted-foreground">
          <p>{t(results.length ? "adminNavigation.outsideGroup" : "adminNavigation.findEmpty")}</p>
          <Button size="sm" variant="outline" onClick={() => { setFilterScope(null); update(results.length ? query : ""); field.current?.focus(); }}>
            {t(results.length ? "adminNavigation.showMatches" : "adminNavigation.resetModules")}
          </Button>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
