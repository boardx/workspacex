"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, Delete, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { adminNavigationEn, adminNavigationZhCN } from "@/lib/i18n/namespaces/admin-navigation";
import { adminNavForViewer, ADMIN_MODULE_SCOPE, type AdminModuleKey } from "@/lib/admin-nav-metadata";
import { cn } from "@/lib/utils";

const normalized = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[\s/-]+/g, "");

/** Filter authorized navigation entries only. No catalog, member or configuration data is searched. */
export function ManagementSearch({ active, orgRole, platformOperator }: {
  active: AdminModuleKey;
  orgRole: string | null;
  platformOperator: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selection, setSelection] = React.useState(0);
  const field = React.useRef<HTMLInputElement>(null);
  const list = React.useRef<HTMLDivElement>(null);
  const listId = React.useId();
  const current = ADMIN_MODULE_SCOPE[active];
  const other = current === "org" ? "platform" : "org";
  const canSwitch = other === "platform" ? platformOperator : orgRole === "admin";
  const allowed = [
    ...adminNavForViewer(current, orgRole),
    ...(canSwitch ? adminNavForViewer(other, orgRole) : []),
  ];
  const terms = query.toLowerCase().trim().split(/\s+/).map(normalized);
  const matches = allowed.flatMap(({ items, scope }) => items.flatMap(item => {
    const name = `adminNavigation.item.${item.key}` as const;
    const category = scope === "platform" ? "adminNavigation.platform" : "adminNavigation.org";
    const tokens = [item.href, adminNavigationZhCN[name], adminNavigationEn[name], adminNavigationZhCN[category], adminNavigationEn[category]];
    if (!terms.every(term => tokens.some(token => normalized(token).includes(term)))) return [];
    return [{ ...item, title: t(name), scopeLabel: t(category) }];
  }));
  const index = Math.max(0, Math.min(selection, matches.length - 1));

  const update = (text: string) => {
    setQuery(text);
    setSelection(0);
    if (list.current) list.current.scrollTop = 0;
  };
  const toggle = (next: boolean) => { setOpen(next); if (!next) update(""); };
  React.useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey || e.shiftKey ||
          !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k") return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"]') ||
          (e.target instanceof Element && e.target.closest('input,textarea,select,[contenteditable="true"]'))) return;
      e.preventDefault();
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
      <DialogContent className="max-h-[min(70dvh,32rem)] gap-2 p-3 sm:max-w-lg" aria-describedby={undefined}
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
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                move((index + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.click();
              }
            }} />
          {query && <Button size="icon" variant="ghost" title={t("adminNavigation.clearFind")} aria-label={t("adminNavigation.clearFind")}
            onClick={() => { update(""); field.current?.focus(); }}><Delete className="size-4" aria-hidden /></Button>}
        </div>
        <div className="flex justify-between gap-2 border-t px-2 pt-2 text-12 text-muted-foreground">
          <span role="status">{t("adminNavigation.found", { count: matches.length })}</span>
          <span className="hidden sm:inline">{t("adminNavigation.findKeys")}</span>
        </div>
        <div id={listId} ref={list} role="listbox" aria-label={t("adminNavigation.find")}
          className="min-h-0 overflow-y-auto overscroll-contain">
          {matches.map((item, i) =>
            <Link key={item.key} id={listId + "-" + i} href={item.href} prefetch={false} role="option" tabIndex={-1}
              aria-selected={i === index} aria-current={active === item.key ? "page" : undefined}
              onClick={e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) toggle(false); }}
              className={cn("flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-14 transition-colors duration-fast hover:bg-muted",
                i === index && "bg-accent text-accent-foreground")}>
              <span className="flex-1 font-medium">{item.title}</span>
              {active === item.key && <span className="text-11">{t("adminNavigation.here")}</span>}
              <span className="text-12 text-muted-foreground">{item.scopeLabel}</span>
              <ArrowUpRight aria-hidden className="size-4" />
            </Link>
          )}
        </div>
        {!matches.length && <p className="py-6 text-center text-13 text-muted-foreground">{t("adminNavigation.findEmpty")}</p>}
      </DialogContent>
    </Dialog>
  );
}
